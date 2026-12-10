import "server-only";

import { outstandingSql, paymentStatusSql, refundedSql } from "@/core/billing/payment-status-sql";
import type { VisitPaymentStatus } from "@/core/billing/payment-status";
import { parseDocNumber } from "@/core/billing/doc-number";
import { and, desc, eq, gte, inArray, isNotNull, isNull, lt, or, sql } from "drizzle-orm";
import { db } from "@/core/db";
import type { Executor } from "@/core/db/tx";
import { clinicHasFeature } from "@/core/lib/features";
import { report } from "@/core/observability";
import { byClinic, notDeleted } from "@/core/db/tenant";
import { appointmentProcedures, appointments, clinics, invoices, patients, users } from "@/core/db/schema";
import { appointmentNetSql, consultationDiscountColumns } from "@/core/appointments/bill-sql";
import { patientSearchSql } from "@/core/patients/search-sql";
import { appointmentHasProcedureSql, procedureTotals } from "@/core/appointments/procedures";

/**
 * Invoices — CORE (Finance). One live invoice per appointment. The number is a
 * per-clinic sequential integer that RESETS each calendar year (allocated by locking
 * the clinic row `SELECT … FOR UPDATE` and bumping `next_invoice_no`, so two
 * receptionists issuing at once never collide). Rendered `<prefix><number>`, e.g.
 * "INV-100005" — one running series per clinic that NEVER resets (owner's call,
 * 2026-10-12; it used to restart every January as "INV-2026-0000005"). The bill amount is NOT stored — it's derived from
 * `computeBill` at render time (see core/billing/bill.ts).
 */

/** Who issued it. `id` null = issued by the system (a WhatsApp booking confirmed). */
type Actor = { id: string | null; name: string };

/** Matches a typed invoice number exactly (see `parseDocNumber`); false if none. */
function invoiceNumberSql(q: string, prefix: string) {
  const doc = parseDocNumber(q, prefix);
  if (!doc) return sql`false`;
  return eq(invoices.invoiceNo, doc.no);
}

/** Printable invoice number — `<prefix><number>`, e.g. "INV-100005". The series
 *  starts at 100001 per clinic and never resets. */
export function formatInvoiceNo(prefix: string | null | undefined, no: number): string {
  return `${prefix ?? ""}${no}`;
}

/** Where a clinic's invoice and receipt series start (migration 0121). */
export const DOCUMENT_SERIES_START = 100001;

/** Payment-receipt number — same shape as an invoice number, different series/prefix. */
export const formatReceiptNo = formatInvoiceNo;

export type IssuedInvoice = {
  id: string;
  invoiceNo: number;
  label: string; // e.g. "INV-100005"
  issuedAt: Date;
  /** The visit was cancelled or became a no-show; the number is kept, marked void. */
  voided: boolean;
  /** Set when a PERSON deleted it (not the automatic void of a cancellation). */
  deleted: { byName: string | null; at: Date; reason: string | null } | null;
};

/** The live invoice for an appointment, if one has been issued. */
export async function getInvoiceForAppointment(
  clinicId: string,
  appointmentId: string,
): Promise<IssuedInvoice | null> {
  const [row] = await db
    .select({
      id: invoices.id,
      invoiceNo: invoices.invoiceNo,
      invoiceYear: invoices.invoiceYear,
      issuedAt: invoices.issuedAt,
      voidedAt: invoices.voidedAt,
      voidedBy: invoices.voidedBy,
      voidedByName: invoices.voidedByName,
      voidReason: invoices.voidReason,
      prefix: clinics.invoicePrefix,
    })
    .from(invoices)
    .innerJoin(clinics, eq(clinics.id, invoices.clinicId))
    .where(
      byClinic(
        invoices.clinicId,
        clinicId,
        notDeleted(invoices.deletedAt),
        eq(invoices.appointmentId, appointmentId),
      ),
    )
    .limit(1);
  if (!row) return null;
  return {
    id: row.id,
    invoiceNo: row.invoiceNo,
    label: formatInvoiceNo(row.prefix, row.invoiceNo),
    issuedAt: row.issuedAt,
    voided: row.voidedAt !== null,
    deleted:
      row.voidedAt && row.voidedBy
        ? { byName: row.voidedByName, at: row.voidedAt, reason: row.voidReason }
        : null,
  };
}

/**
 * Voids (or, with `voided` false, restores) the invoices of these appointments — the
 * visit was cancelled or became a no-show, or was brought back. The number is never
 * deleted or reused: a void invoice stays in the register, marked, so the sequence
 * still accounts for it, and restoring brings back the SAME number. Takes the caller's
 * transaction so the status change and its invoice move together (ADR-016).
 */
export async function setInvoicesVoid(
  exec: Executor,
  clinicId: string,
  appointmentIds: string[],
  voided: boolean,
  reason?: string,
): Promise<void> {
  if (appointmentIds.length === 0) return;
  await exec
    .update(invoices)
    .set(voided ? { voidedAt: new Date(), voidReason: reason ?? null } : { voidedAt: null, voidReason: null })
    .where(
      byClinic(
        invoices.clinicId,
        clinicId,
        notDeleted(invoices.deletedAt),
        inArray(invoices.appointmentId, appointmentIds),
        // A DELETED invoice (voided by a person) is left alone either way: bringing
        // its visit back must not resurrect an invoice somebody deleted on purpose.
        isNull(invoices.voidedBy),
      ),
    );
}

/**
 * Gives a visit its invoice number automatically (owner's call, 2026-10-12): at
 * booking for staff bookings, and when the front desk CONFIRMS a WhatsApp request —
 * not when the patient sends it, so declined or spam requests use up no numbers.
 * Only for clinics with billing (the `sales` feature), like the manual button.
 * Idempotent, and best-effort: a numbering hiccup must never fail the booking or the
 * confirmation, so a failure is reported and the "Create invoice #" button remains.
 */
export async function autoIssueInvoice(clinicId: string, appointmentId: string, actor: Actor): Promise<void> {
  try {
    const [c] = await db
      .select({ features: clinics.featuresEnabled })
      .from(clinics)
      .where(eq(clinics.id, clinicId))
      .limit(1);
    if (!clinicHasFeature(c?.features, "sales")) return;
    const res = await issueInvoice(clinicId, appointmentId, actor);
    if ("error" in res) report(new Error(res.error), { op: "billing.invoice.autoIssue", clinicId, ids: { appointmentId } });
  } catch (e) {
    report(e, { op: "billing.invoice.autoIssue", clinicId, ids: { appointmentId } });
  }
}

export type InvoiceListRow = {
  id: string;
  label: string; // e.g. "INV-100042"
  invoiceNo: number;
  issuedAt: Date;
  issuedByName: string | null;
  patientId: string;
  patientName: string;
  patientPhone: string | null;
  appointmentId: string;
  amount: number; // derived bill (computeBill mirror), never stored
  /** Cancelled / no-show visit: listed, marked void, and left out of the total. */
  voided: boolean;
  /** Deleted by a person from the Invoices page (also `voided`). */
  deleted: { byName: string | null; at: Date; reason: string | null } | null;
  collected: number;
  refunded: number;
  visitStatus: string;
  /** What it is for — "Consultation, Composite filling, Room (per day)"; "" when nothing. */
  forText: string;
};
/** `rows` is ONE PAGE; `count` and `totalBilled` describe the whole filtered set. */
export type InvoiceList = {
  rows: InvoiceListRow[];
  count: number;
  totalBilled: number;
  /** Still owed across the filtered (non-void) invoices: Σ max(0, bill − collected). */
  totalOutstanding: number;
  /** Money taken against these invoices (payments + advance applied), BEFORE refunds. */
  moneyIn: number;
  /** Money given back against these invoices. */
  refunds: number;
  /** moneyIn − refunds = Σ amount_collected. */
  net: number;
};
export const INVOICE_STATES = ["active", "deleted", "void"] as const;
export type InvoiceState = (typeof INVOICE_STATES)[number];
export function asInvoiceState(v: string | null | undefined): InvoiceState | undefined {
  return (INVOICE_STATES as readonly string[]).includes(v ?? "") ? (v as InvoiceState) : undefined;
}

export type InvoiceListFilters = {
  from?: Date;
  toExclusive?: Date;
  q?: string;
  /** The payment badge (core/billing/payment-status.ts). */
  payment?: VisitPaymentStatus;
  /** active = not void · deleted = deleted by a person · void = voided by a
   *  cancellation / no-show. */
  state?: InvoiceState;
  /** Only invoices carrying this catalog procedure or service (by id, so a renamed
   *  one still finds the visits booked under its old name). */
  procedureId?: string;
  limit?: number;
  offset?: number;
};

/**
 * The invoice register — every live invoice, newest number first, with the derived
 * bill amount (the shared `appointmentNetSql`, so it matches the printed invoice
 * and every other money view). Search matches invoice number OR patient name/phone;
 * an optional issued-date range narrows it. Clinic-scoped; for lookup + reprint.
 */
export async function getInvoicesList(
  clinicId: string,
  filters: InvoiceListFilters = {},
): Promise<InvoiceList> {
  const [clinic] = await db
    .select({ prefix: clinics.invoicePrefix, mrnPrefix: clinics.mrnPrefix })
    .from(clinics)
    .where(eq(clinics.id, clinicId))
    .limit(1);
  const prefix = clinic?.prefix ?? "";
  const mrnPrefix = clinic?.mrnPrefix ?? "";

  const conds = [notDeleted(invoices.deletedAt)];
  if (filters.from) conds.push(gte(invoices.issuedAt, filters.from));
  if (filters.toExclusive) conds.push(lt(invoices.issuedAt, filters.toExclusive));
  if (filters.q) {
    conds.push(
      or(
        // Who the patient is — name, phone, the clinic's own ref, MRN — shared with
        // receivables and the payments ledger, so one search behaves the same on all
        // three screens (`core/patients/search-sql.ts`).
        patientSearchSql(filters.q, mrnPrefix, { mrn: !parseDocNumber(filters.q) }),
        // What this SCREEN owns: the invoice number — matched EXACTLY
        // (`doc-number.ts`): "INV-100005" or "100005" find invoice 100005, not every
        // number with those digits in it.
        invoiceNumberSql(filters.q, prefix),
      )!,
    );
  }

  const pt = procedureTotals(clinicId);
  // Filtering by the badge needs the bill, so it is added after `pt` exists.
  if (filters.payment) conds.push(paymentStatusSql(filters.payment, appointmentNetSql(pt)));
  if (filters.state === "active") conds.push(isNull(invoices.voidedAt));
  if (filters.state === "deleted") conds.push(and(isNotNull(invoices.voidedAt), isNotNull(invoices.voidedBy))!);
  if (filters.state === "void") conds.push(and(isNotNull(invoices.voidedAt), isNull(invoices.voidedBy))!);
  if (filters.procedureId) conds.push(appointmentHasProcedureSql(filters.procedureId));
  const where = byClinic(invoices.clinicId, clinicId, and(...conds));

  // THE SUMMARY IS AGGREGATED OVER THE WHOLE FILTERED SET, NOT OVER THE PAGE.
  // `count` and `totalBilled` used to be `list.length` and a reduce over the rows,
  // which was correct only while the list was unbounded. Paging the rows without
  // moving these would have quietly turned "312 invoices · Rs 4.1m" into "20
  // invoices · Rs 260,000" — a header that contradicts its own filter, and the exact
  // failure ADR-024 names (a total that disagrees with the pages beneath it).
  // Joined rather than correlated: this aggregates across every matching invoice,
  // which is ADR-030's rule for which form to use.
  const [summary] = await db
    .select({
      count: sql<number>`count(*)::int`,
      // A void invoice stays listed (marked) but bills nothing.
      totalBilled: sql<number>`coalesce(sum(${appointmentNetSql(pt)}) filter (where ${isNull(invoices.voidedAt)}), 0)::int`,
      // What patients still owe on these invoices. A void invoice (cancelled visit)
      // owes nothing — money held there is a refund due, not a debt.
      totalOutstanding: sql<number>`coalesce(sum(${outstandingSql(appointmentNetSql(pt))}) filter (where ${isNull(invoices.voidedAt)}), 0)::int`,
      // Money actually moved, void invoices included — cash taken on a visit later
      // cancelled was still taken, and its refund still went out.
      // `amount_collected` is already NET of refunds, so money in = collected + refunded.
      net: sql<number>`coalesce(sum(${appointments.amountCollected}), 0)::int`,
      refunds: sql<number>`coalesce(sum(${refundedSql()}), 0)::int`,
    })
    .from(invoices)
    .innerJoin(appointments, eq(appointments.id, invoices.appointmentId))
    .innerJoin(patients, eq(patients.id, invoices.patientId))
    // `users` IS REQUIRED HERE, even though the summary selects no column from it:
    // `appointmentNetSql` reads `users.consultation_fee`, so a summary that joins
    // only what it visibly selects fails at RUNTIME with a missing-FROM error. The
    // row query below must therefore carry the identical join set, or the two answer
    // slightly different questions about the same filter.
    .leftJoin(users, eq(users.id, appointments.doctorId))
    .leftJoin(pt, eq(pt.appointmentId, appointments.id))
    .where(where);

  const rows = await db
    .select({
      id: invoices.id,
      invoiceNo: invoices.invoiceNo,
      invoiceYear: invoices.invoiceYear,
      issuedAt: invoices.issuedAt,
      issuedByName: invoices.issuedByName,
      patientId: patients.id,
      patientName: patients.fullName,
      patientPhone: patients.phone,
      appointmentId: appointments.id,
      amount: appointmentNetSql(pt),
      voidedAt: invoices.voidedAt,
      voidedBy: invoices.voidedBy,
      voidedByName: invoices.voidedByName,
      voidReason: invoices.voidReason,
      // For the payment badge (core/billing/payment-status.ts): what has been taken,
      // what was given back, and where the visit stands.
      collected: appointments.amountCollected,
      visitStatus: appointments.status,
      refunded: sql<number>`${refundedSql()}::int`,
      // WHAT the invoice is for — "Consultation, Composite filling, Room (per day)"
      // (owner's call, 2026-10-18): procedures first, then services, by name.
      // Correlated, which is right here: it runs for the page of rows only (ADR-030).
      forText: sql<string | null>`concat_ws(', ',
        case when ${appointments.chargeConsultation} and coalesce(${users.consultationFee}, 0) > 0 then 'Consultation' end,
        (select string_agg(${appointmentProcedures.name}, ', ' order by ${appointmentProcedures.isService}, ${appointmentProcedures.name})
           from ${appointmentProcedures}
          where ${appointmentProcedures.appointmentId} = ${appointments.id}
            and ${appointmentProcedures.clinicId} = ${clinicId}))`,
    })
    .from(invoices)
    .innerJoin(appointments, eq(appointments.id, invoices.appointmentId))
    .innerJoin(patients, eq(patients.id, invoices.patientId))
    .leftJoin(users, eq(users.id, appointments.doctorId))
    .leftJoin(pt, eq(pt.appointmentId, appointments.id))
    .where(where)
    .orderBy(desc(invoices.invoiceNo))
    .limit(filters.limit ?? 100)
    .offset(filters.offset ?? 0);

  const list = rows.map((r) => ({
    id: r.id,
    label: formatInvoiceNo(prefix, r.invoiceNo),
    invoiceNo: r.invoiceNo,
    issuedAt: r.issuedAt,
    issuedByName: r.issuedByName,
    patientId: r.patientId,
    patientName: r.patientName,
    patientPhone: r.patientPhone,
    appointmentId: r.appointmentId,
    amount: Number(r.amount),
    voided: r.voidedAt !== null,
    deleted:
      r.voidedAt && r.voidedBy
        ? { byName: r.voidedByName, at: r.voidedAt, reason: r.voidReason }
        : null,
    collected: r.collected,
    refunded: Number(r.refunded),
    visitStatus: r.visitStatus,
    forText: r.forText || "",
  }));
  return {
    rows: list,
    count: Number(summary?.count ?? 0),
    totalBilled: Number(summary?.totalBilled ?? 0),
    totalOutstanding: Number(summary?.totalOutstanding ?? 0),
    moneyIn: Number(summary?.net ?? 0) + Number(summary?.refunds ?? 0),
    refunds: Number(summary?.refunds ?? 0),
    net: Number(summary?.net ?? 0),
  };
}

/**
 * Issue (or return the existing) invoice for an appointment. Idempotent — a second
 * call returns the invoice already issued. Allocates the next per-clinic number
 * atomically. Clinic-scoped.
 */
export async function issueInvoice(
  clinicId: string,
  appointmentId: string,
  actor: Actor,
): Promise<{ error: string } | IssuedInvoice> {
  const existing = await getInvoiceForAppointment(clinicId, appointmentId);
  if (existing) return existing;

  const [appt] = await db
    .select({ patientId: appointments.patientId, status: appointments.status })
    .from(appointments)
    .where(
      byClinic(
        appointments.clinicId,
        clinicId,
        notDeleted(appointments.deletedAt),
        eq(appointments.id, appointmentId),
      ),
    )
    .limit(1);
  if (!appt) return { error: "Appointment not found." };
  const gone = appt.status === "cancelled" || appt.status === "no_show";

  return db.transaction(async (tx) => {
    // Lock the clinic row so the number allocation serializes.
    const [c] = await tx
      .select({ next: clinics.nextInvoiceNo, prefix: clinics.invoicePrefix, year: clinics.invoiceYear })
      .from(clinics)
      .where(eq(clinics.id, clinicId))
      .for("update")
      .limit(1);
    if (!c) return { error: "Clinic not found." };

    // One running series that never resets. `invoice_year` is still stamped (the
    // year it was issued) but is no longer part of the number or its uniqueness.
    const currentYear = new Date().getFullYear();
    const allocated = Math.max(c.next, DOCUMENT_SERIES_START);
    await tx
      .update(clinics)
      .set({ nextInvoiceNo: allocated + 1, invoiceYear: currentYear, updatedAt: new Date() })
      .where(eq(clinics.id, clinicId));

    const [inv] = await tx
      .insert(invoices)
      .values({
        clinicId,
        appointmentId,
        patientId: appt.patientId,
        invoiceNo: allocated,
        invoiceYear: currentYear,
        issuedBy: actor.id,
        issuedByName: actor.name,
        // Issued for a visit that is already cancelled / a no-show (a late payment, or
        // the manual button): born void, so it is accounted for but bills nothing.
        ...(gone ? { voidedAt: new Date(), voidReason: appt.status === "no_show" ? "No-show" : "Cancelled" } : {}),
      })
      .returning({ id: invoices.id, issuedAt: invoices.issuedAt });

    return {
      id: inv.id,
      invoiceNo: allocated,
      label: formatInvoiceNo(c.prefix, allocated),
      issuedAt: inv.issuedAt,
      voided: gone,
      deleted: null,
    };
  });
}

/**
 * Everything a printed invoice or receipt puts on the page — CORE per ADR-014.
 *
 * ONE query for both documents. They were selecting the same joins and all but three
 * of the same columns in two places, and two printed money documents disagreeing about
 * a visit is the worst possible place for a drifted query. The status is here for the
 * invoice (it refuses to print a cancelled visit) and the receipt numbers for the
 * receipt; each caller reads what it needs.
 *
 * The bill itself is NOT selected — it is derived at render from `computeBill`, the
 * same formula the lists aggregate in SQL (ADR-015).
 */
export async function getAppointmentForDocument(clinicId: string, appointmentId: string) {
  const [row] = await db
    .select({
      status: appointments.status,
      scheduledAt: appointments.scheduledAt,
      editedAt: appointments.editedAt,
      queueNumber: appointments.queueNumber,
      receiptNo: appointments.receiptNo,
      receiptYear: appointments.receiptYear,
      chargeConsultation: appointments.chargeConsultation,
      discountType: appointments.discountType,
      discountValue: appointments.discountValue,
      discountStatus: appointments.discountStatus,
      ...consultationDiscountColumns,
      patientName: patients.fullName,
      patientPhone: patients.phone,
      patientMrn: patients.mrn,
      patientMrnLabel: patients.mrnLabel,
      patientCreatedAt: patients.createdAt,
      patientGender: patients.gender,
      doctorPrefix: users.prefix,
      doctorName: users.fullName,
      doctorUsername: users.username,
      doctorFee: users.consultationFee,
      doctorSpecialties: users.specialties,
    })
    .from(appointments)
    .innerJoin(patients, eq(patients.id, appointments.patientId))
    .leftJoin(users, eq(users.id, appointments.doctorId))
    .where(
      byClinic(
        appointments.clinicId,
        clinicId,
        notDeleted(appointments.deletedAt),
        eq(appointments.id, appointmentId),
      ),
    )
    .limit(1);
  return row ?? null;
}
