import "server-only";

import { eq, or, sql } from "drizzle-orm";
import { db } from "@/core/db";
import { clinics, invoices } from "@/core/db/schema";
import { SETTLEMENT_PARTY_ROWS, appointmentSourceId } from "@/core/db/vocabulary-seed";
import { patientSearchSql } from "@/core/patients/search-sql";
import { parseDocNumber } from "@/core/billing/doc-number";
import { formatInvoiceNo } from "@/core/billing/invoice";
import type { ResolvedRange } from "@/core/sales/report";

/**
 * Revenue shares visit by visit (owner, 2026-12-11): for each patient visit money came
 * in for in the period — the bill before discount, the discount, what was received,
 * the doctor's share, the part of the discount the doctor bore, what the doctor
 * earned, and what the clinic kept.
 *
 * Read straight from the ledgers the rest of the shares page reads, so the columns add
 * up to its totals: `sales` (gross / discount / net, on the day received),
 * `sale_shares` (each doctor's share) and doctor `discount_settlements` (signed: − =
 * the doctor bears part of a discount). All three are dated, and the period filters
 * each by its own date, the way the page's totals do.
 *
 * `doctorId` scopes the list to the visits that doctor earned or bore on (a doctor's own
 * view passes their id). The visit's bill figures and the clinic's part stay the
 * VISIT's, since a visit with several doctors is one bill.
 */
export type ShareVisitRow = {
  appointmentId: string;
  occurredAt: Date;
  patientName: string;
  patientMrn: string | null;
  doctorNames: string;
  /** When the visit (appointment or invoice) was added, and last edited (null = never). */
  createdAt: Date;
  editedAt: Date | null;
  /** The visit's invoice number as printed ("INV-100023"), null when none was issued. */
  invoiceLabel: string | null;
  /** Its invoice was voided (the visit cancelled after payment, say). */
  invoiceVoided: boolean;
  /** Where the visit was made: New invoice, New appointment, or a patient's WhatsApp
   *  request. Visits from before 2026-12-12 are "appointment" — nothing recorded which. */
  origin: ShareVisitOrigin;
  /** The bill before discount, what came off it, and what was received. */
  gross: number;
  discount: number;
  net: number;
  /** The doctor's (or, unscoped, all doctors') share before any discount they bear
   *  (owner, 2026-12-12: a split at their own share % shows Rs 400, −100, Rs 300). */
  share: number;
  /** What the discount cost the doctor: negative when they bore some, whether it
   *  came off through the share on the discounted bill or as a settlement. */
  discountBorne: number;
  /** share + discountBorne. */
  doctorEarned: number;
  /** What the clinic kept: received − every doctor's earning on the visit. */
  clinicKept: number;
};

export type ShareVisitOrigin = "invoice" | "appointment" | "whatsapp";

/** The By visit card's own filters (owner, 2026-12-12). */
export type ShareVisitFilters = {
  /** Patient name, phone, MRN or the clinic's ref — or an invoice number, exactly. */
  q?: string;
  origin?: ShareVisitOrigin;
  /** "with" = a discount came off · "none" = no discount · "doctor" = the doctor bore some. */
  discount?: "with" | "none" | "doctor";
};

export type ShareVisitTotals = Omit<
  ShareVisitRow,
  "appointmentId" | "occurredAt" | "patientName" | "patientMrn" | "doctorNames" | "invoiceLabel" | "invoiceVoided" | "origin" | "createdAt" | "editedAt"
> & {
  visits: number;
};

const DOCTOR_PARTY = SETTLEMENT_PARTY_ROWS.find((r) => r.code === "doctor")!.id;

export async function listShareVisits(
  clinicId: string,
  range: ResolvedRange,
  doctorId: string | null,
  filters: ShareVisitFilters = {},
): Promise<{ rows: ShareVisitRow[]; totals: ShareVisitTotals }> {
  const { start, end } = range;
  const [clinic] = await db
    .select({ invoicePrefix: clinics.invoicePrefix, mrnPrefix: clinics.mrnPrefix })
    .from(clinics)
    .where(eq(clinics.id, clinicId))
    .limit(1);
  const invoicePrefix = clinic?.invoicePrefix ?? "";
  // The search is the app's one "which patient is this?" predicate, ORed with this
  // card's own document — the invoice number, matched exactly (`doc-number.ts`).
  const q = filters.q?.trim();
  const doc = q ? parseDocNumber(q, invoicePrefix) : null;
  const search = q
    ? or(patientSearchSql(q, clinic?.mrnPrefix ?? "", { mrn: !doc }), doc ? eq(invoices.invoiceNo, doc.no) : undefined)
    : undefined;
  const originCond =
    filters.origin === "invoice"
      ? sql`a.source = ${appointmentSourceId("invoice")}`
      : filters.origin === "whatsapp"
        ? sql`a.source = ${appointmentSourceId("whatsapp")}`
        : filters.origin === "appointment"
          ? sql`a.source = ${appointmentSourceId("staff")}`
          : undefined;
  const discountCond =
    filters.discount === "with"
      ? sql`v.discount > 0`
      : filters.discount === "none"
        ? sql`v.discount = 0`
        : filters.discount === "doctor"
          ? sql`v.borne < 0`
          : undefined;
  const result = await db.execute(sql`
    with s as (
      select appointment_id, sum(gross_amount)::int as gross, sum(discount_amount)::int as discount,
             sum(net_amount)::int as net, max(occurred_at) as at
      from sales
      where clinic_id = ${clinicId} and occurred_at >= ${start} and occurred_at < ${end}
      group by appointment_id
    ),
    sh as (
      select appointment_id, doctor_id, max(doctor_name) as doctor_name, sum(share_amount)::int as share,
             max(occurred_at) as at
      from sale_shares
      where clinic_id = ${clinicId} and occurred_at >= ${start} and occurred_at < ${end}
      group by appointment_id, doctor_id
    ),
    ds as (
      select appointment_id, doctor_id, max(doctor_name) as doctor_name, sum(settlement_amount)::int as borne,
             sum(gross_share)::int as gross_share, max(occurred_at) as at
      from discount_settlements
      where clinic_id = ${clinicId} and party_id = ${DOCTOR_PARTY}
        and occurred_at >= ${start} and occurred_at < ${end}
      group by appointment_id, doctor_id
    ),
    -- The doctor's share on the WHOLE visit (any date), to find what the discount
    -- really cost them: their share before it (gross_share) less what they earned.
    -- The settlement alone is only the part ABOVE what the share on the discounted
    -- bill already took off, which is 0 for a split at the doctor's own share %.
    sh_all as (
      select appointment_id, doctor_id, sum(share_amount)::int as share
      from sale_shares
      where clinic_id = ${clinicId} and appointment_id in (select appointment_id from ds)
      group by appointment_id, doctor_id
    ),
    per_doctor as (
      select coalesce(sh.appointment_id, ds.appointment_id) as appointment_id,
             coalesce(sh.doctor_id, ds.doctor_id) as doctor_id,
             coalesce(sh.doctor_name, ds.doctor_name) as doctor_name,
             coalesce(sh.share, 0) as share, coalesce(ds.borne, 0) as borne,
             case when ds.gross_share is null then coalesce(ds.borne, 0)
                  else least(0, coalesce(sh_all.share, 0) + ds.borne - ds.gross_share) end as cut,
             greatest(sh.at, ds.at) as at
      from sh full join ds on ds.appointment_id = sh.appointment_id and ds.doctor_id is not distinct from sh.doctor_id
      left join sh_all on sh_all.appointment_id = ds.appointment_id and sh_all.doctor_id is not distinct from ds.doctor_id
    ),
    visit_doctors as (
      select appointment_id,
             sum(share + borne)::int as all_earned,
             -- Shown as: share before the discount, its cut, earned (= share + borne).
             sum(case when ${doctorId}::uuid is null or doctor_id = ${doctorId}::uuid then share + borne - cut else 0 end)::int as share,
             sum(case when ${doctorId}::uuid is null or doctor_id = ${doctorId}::uuid then cut else 0 end)::int as borne,
             bool_or(${doctorId}::uuid is null or doctor_id = ${doctorId}::uuid) as mine,
             string_agg(distinct doctor_name, ', ') as doctor_names,
             max(at) as at
      from per_doctor group by appointment_id
    ),
    v as (
      select coalesce(s.appointment_id, vd.appointment_id) as appointment_id,
             coalesce(s.gross, 0) as gross, coalesce(s.discount, 0) as discount, coalesce(s.net, 0) as net,
             coalesce(vd.share, 0) as share, coalesce(vd.borne, 0) as borne,
             coalesce(vd.all_earned, 0) as all_earned, vd.doctor_names,
             greatest(s.at, vd.at) as at, coalesce(vd.mine, false) as mine
      from s full join visit_doctors vd on vd.appointment_id = s.appointment_id
    )
    select v.appointment_id, v.at, v.gross, v.discount, v.net, v.share, v.borne, v.all_earned,
           coalesce(v.doctor_names, a_doc.full_name, '') as doctor_names,
           patients.full_name as patient_name, patients.mrn_label,
           invoices.invoice_no, invoices.voided_at is not null as invoice_voided, a.source,
           a.created_at, a.edited_at
    from v
    join appointments a on a.id = v.appointment_id and a.clinic_id = ${clinicId}
    join patients on patients.id = a.patient_id and patients.clinic_id = ${clinicId}
    left join users a_doc on a_doc.id = a.doctor_id
    -- One live invoice per visit (a deleted one is gone; a voided one keeps its number).
    left join invoices on invoices.appointment_id = a.id and invoices.clinic_id = ${clinicId}
      and invoices.deleted_at is null
    where (${doctorId}::uuid is null or v.mine or a.doctor_id = ${doctorId}::uuid)
      ${search ? sql`and (${search})` : sql``}
      ${originCond ? sql`and ${originCond}` : sql``}
      ${discountCond ? sql`and ${discountCond}` : sql``}
    -- The visit added LAST on top (owner, 2026-12-12): the money day is the same for
    -- every visit paid that day, so it left them in no useful order.
    order by a.created_at desc
  `);

  const rows: ShareVisitRow[] = (result.rows as Record<string, unknown>[]).map((r) => {
    const net = Number(r.net);
    const share = Number(r.share);
    const borne = Number(r.borne);
    return {
      appointmentId: String(r.appointment_id),
      occurredAt: new Date(r.at as string),
      patientName: String(r.patient_name ?? ""),
      patientMrn: (r.mrn_label as string | null) ?? null,
      doctorNames: String(r.doctor_names ?? ""),
      createdAt: new Date(r.created_at as string),
      editedAt: r.edited_at ? new Date(r.edited_at as string) : null,
      invoiceLabel: r.invoice_no == null ? null : formatInvoiceNo(invoicePrefix, Number(r.invoice_no)),
      invoiceVoided: Boolean(r.invoice_voided),
      origin: originOf(Number(r.source)),
      gross: Number(r.gross),
      discount: Number(r.discount),
      net,
      share,
      discountBorne: borne,
      doctorEarned: share + borne,
      clinicKept: net - Number(r.all_earned),
    };
  });
  const sum = (k: keyof ShareVisitTotals & keyof ShareVisitRow) => rows.reduce((t, r) => t + (r[k] as number), 0);
  return {
    rows,
    totals: {
      visits: rows.length,
      gross: sum("gross"),
      discount: sum("discount"),
      net: sum("net"),
      share: sum("share"),
      discountBorne: sum("discountBorne"),
      doctorEarned: sum("doctorEarned"),
      clinicKept: sum("clinicKept"),
    },
  };
}

function originOf(sourceId: number): ShareVisitOrigin {
  if (sourceId === appointmentSourceId("invoice")) return "invoice";
  if (sourceId === appointmentSourceId("whatsapp")) return "whatsapp";
  return "appointment";
}
