import { notFound } from "next/navigation";
import { requireWorkspace } from "@/core/auth/user";
import { getAppointmentForDocument, getInvoiceForAppointment } from "@/core/billing/invoice";
import { getAppointmentBill } from "@/core/billing/bill";
import { billLineOf, getAppointmentProcedureItems } from "@/core/appointments/procedures";
import {
  computeBill,
  effectiveConsultationDiscount,
  effectiveDiscountValue,
  formatPkr,
  normalizeDiscountType,
} from "@/core/appointments/fee";
import { getClinic } from "@/core/clinics/get-clinic";
import { clinicHasFeature } from "@/core/lib/features";
import { can } from "@/core/auth/permissions";
import { displayStaffName } from "@/core/types/auth";
import { formatSpecialties } from "@/core/users/doctor-specialties";
import { formatPhoneForDisplay } from "@/core/lib/phone";
import { formatDateTime12h } from "@/core/lib/date-time";
import { InvoicePrintFrame } from "@/core/ui/invoice-print";
import { BackLink } from "@/core/ui/back-link";
import { BRAND_POWERED_BY } from "@/core/lib/brand";

/** The token's width: the slip the clinic already used (owner, 2026-12-11). */
const TOKEN_WIDTH_MM = 54;

const GENDER: Record<string, string> = { male: "Male", female: "Female", other: "Other" };

/**
 * The appointment TOKEN slip — what the desk hands the patient to wait with.
 *
 * Our own look kept (owner, 2026-11-20): "TOKEN" and the number as big as the slip
 * allows, the doctor and the patient under it. Then what the clinic's old slip carried
 * (owner, 2026-12-11): the clinic's name on top, the appointment's date and time,
 * referred to (doctor and specialty), MR#, phone, gender, invoice number, and the
 * bill — each charge, the total, paid and due. 54 mm wide, like that slip, and thermal
 * only, so the printer feeds a few centimetres and stops.
 *
 * Money only where the clinic bills (`sales`) and for someone who may see bills; anyone
 * else who can see appointments still prints the slip, without it.
 */
export default async function AppointmentTokenPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ print?: string }>;
}) {
  const user = await requireWorkspace("appointments");
  const { clinicId } = user;
  const { id } = await params;
  const { print } = await searchParams;
  const row = await getAppointmentForDocument(clinicId, id);
  if (!row) notFound();

  const clinic = await getClinic(clinicId);
  const showMoney = clinicHasFeature(clinic?.featuresEnabled, "sales") && can(user, "billing", "view");
  const [invoice, items, aBill] = showMoney
    ? await Promise.all([
        getInvoiceForAppointment(clinicId, id),
        getAppointmentProcedureItems(clinicId, id),
        getAppointmentBill(clinicId, id),
      ])
    : [null, [], null];
  const bill = showMoney
    ? computeBill(
        row.chargeConsultation ? (row.doctorFee ?? 0) : 0,
        items.map(billLineOf),
        normalizeDiscountType(row.discountType),
        effectiveDiscountValue(row.discountStatus, row.discountValue),
        effectiveConsultationDiscount(row),
      )
    : null;

  const doctor =
    row.doctorName || row.doctorUsername
      ? displayStaffName(row.doctorPrefix, row.doctorName, row.doctorUsername ?? "")
      : null;
  const specialty = formatSpecialties(row.doctorSpecialties);
  const gender = row.patientGender ? (GENDER[row.patientGender] ?? row.patientGender) : null;

  // The bill as the slip lists it: each charge at what the patient pays for it.
  const charges: { label: string; amount: number }[] = bill
    ? [
        ...(bill.consultation > 0
          ? [{ label: "Consultation fee", amount: bill.consultation - bill.consultationDiscount }]
          : []),
        ...items.map((it, i) => ({
          label: it.quantity > 1 ? `${it.name} × ${it.quantity}` : it.name,
          amount: bill.lines[i]?.net ?? it.unitPrice * it.quantity,
        })),
        ...(bill.appointmentDiscount > 0 ? [{ label: "Discount", amount: -bill.appointmentDiscount }] : []),
      ]
    : [];

  return (
    <div className="mx-auto max-w-md space-y-4">
      <div className="no-print">
        <BackLink href={`/clinic/appointments/${id}`}>Back to appointment</BackLink>
      </div>
      <InvoicePrintFrame
        fileName={row.queueNumber != null ? `Token ${row.queueNumber}` : "Token"}
        defaultFormat="thermal"
        allowed={["thermal"]}
        serverPrintPaper={print ?? null}
        sheetWidthMm={TOKEN_WIDTH_MM}
        // Printed as its own PDF, so the paper is only as long as the slip (owner,
        // 2026-12-11) — not the receipt driver's 210 mm page. No EarlyPrint for that reason.
        printAsPdf
        // The slip carries its own, tighter credit line: the frame's (a heavy rule and
        // a gap above it) was a third of the slip's length (owner, 2026-11-20).
        credit={false}
      >
        <div className="leading-tight">
          {/* ── Who issued it, and the token itself ── */}
          <div className="text-center">
            {clinic?.name ? <div className="text-[1.25em] font-bold">{clinic.name}</div> : null}
            <div className="mt-1 text-[0.75em] font-semibold tracking-[0.3em] uppercase">Token</div>
            <div className="text-[4.2em] leading-none font-bold tabular-nums">
              {row.queueNumber != null ? row.queueNumber : "—"}
            </div>
            {doctor ? <div className="mt-1 text-[1.05em] font-bold">{doctor}</div> : null}
            <div className="text-[1em]">{row.patientName}</div>
            <div className="mt-0.5 text-[0.9em] font-semibold tabular-nums">{formatDateTime12h(row.scheduledAt)}</div>
          </div>

          {/* ── The details the clinic's own slip carried ── */}
          <dl className="mt-1.5 space-y-0.5 border-t border-dashed border-black pt-1 text-[0.88em]">
            {specialty ? <Detail label="Referred to" value={specialty} /> : null}
            {row.patientMrnLabel ? <Detail label="MR#" value={row.patientMrnLabel} /> : null}
            {row.patientPhone ? <Detail label="Phone" value={formatPhoneForDisplay(row.patientPhone)} /> : null}
            {gender ? <Detail label="Gender" value={gender} /> : null}
            {invoice ? <Detail label="Invoice#" value={invoice.label} /> : null}
          </dl>

          {/* ── The bill ── */}
          {bill && aBill && aBill.billTotal > 0 ? (
            <div className="mt-1.5 border-t border-dashed border-black pt-1 text-[0.88em]">
              {charges.map((c, i) => (
                <Line key={i} label={c.label} value={c.amount < 0 ? `−${formatPkr(-c.amount)}` : formatPkr(c.amount)} />
              ))}
              <div className="mt-0.5 border-t border-black pt-0.5">
                <Line label="Total" value={formatPkr(aBill.billTotal)} strong />
                <Line label="Paid" value={formatPkr(aBill.collected)} />
                {aBill.outstanding > 0 ? <Line label="Due" value={formatPkr(aBill.outstanding)} strong /> : null}
              </div>
            </div>
          ) : null}

          <div className="mt-1.5 border-t border-black pt-0.5 text-center text-[0.68em] font-semibold">{BRAND_POWERED_BY}</div>
        </div>
      </InvoicePrintFrame>
    </div>
  );
}

function Detail({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex gap-1">
      <dt className="shrink-0 font-bold">{label}:</dt>
      <dd className="min-w-0 break-words">{value}</dd>
    </div>
  );
}

function Line({ label, value, strong }: { label: string; value: string; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-2 ${strong ? "font-bold" : ""}`}>
      <span className="min-w-0 break-words">{label}</span>
      <span className="shrink-0 tabular-nums">{value}</span>
    </div>
  );
}
