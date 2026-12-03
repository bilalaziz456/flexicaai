import { Fragment } from "react";
import { StickyActionBar } from "@/core/ui/action-bar";
import { listClinicDoctors } from "@/core/appointments/doctors";
import { paymentStatusBadge, visitPaymentStatus } from "@/core/billing/payment-status";
import { TabTitle } from "@/core/ui/app-tabs";
import { getAppointmentDetail } from "@/core/appointments/list-query";
import { getClinic } from "@/core/clinics/get-clinic";
import { describeOfferDiscount, offerLabel } from "@/core/appointments/procedure-offer";
import { Breadcrumbs } from "@/core/ui/breadcrumbs";
import { notFound } from "next/navigation";
import { clinicHasFeature } from "@/core/lib/features";
import { getAppointmentBill } from "@/core/billing/bill";
import { getPatientCredit, listAppointmentPayments } from "@/core/billing/payments";
import { getInvoiceForAppointment } from "@/core/billing/invoice";
import { getAppointmentDoctorLines } from "@/core/sales/appointment-lines";
import { PaymentPanel } from "@/app/clinic/payments/payment-panel";
import { LineWaives } from "@/app/clinic/payments/line-waives";
import { Badge } from "@/core/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import { ViewLogger } from "@/core/ui/view-logger";
import { getCurrentUser } from "@/core/auth/user";
import { can } from "@/core/auth/permissions";
import {
  billLineOf, getAppointmentProcedureItems,
  getBookingProcedures,
} from "@/core/appointments/procedures";
import { formInitialLines } from "@/app/clinic/appointments/form-initial";
import {
  computeBill,
  effectiveDiscountValue, effectiveConsultationDiscount,
  formatPkr,
  normalizeDiscountType,
} from "@/core/appointments/fee";
import { AppointmentActions } from "@/app/clinic/appointments/appointment-actions";
import { doctorDayAvailability } from "@/app/clinic/appointments/actions";
import { DeleteAppointmentButton } from "@/app/clinic/appointments/edit-appointment-form";
import { NewAppointmentForm } from "@/app/clinic/appointments/new-appointment-form";
import { APPOINTMENT_STATUS_VARIANT } from "@/core/appointments/status";
import { PrintLinks } from "@/core/ui/print-links";
import { buttonVariants } from "@/core/ui/button";
import { vocabularyLabel } from "@/core/db/vocabulary-cache";
import { offeredPapers } from "@/core/lib/print-papers";
import { appointmentWhatsAppLink } from "@/core/appointments/whatsapp-share-link";
import { MessageCircle } from "lucide-react";

const pad = (n: number) => String(n).padStart(2, "0");

/**
 * Shared appointment detail (used by /clinic/appointments/[id] and
 * /reception/appointments/[id]). Clinic-scoped fetch; edit + status + delete.
 */
export async function AppointmentDetail({
  clinicId,
  appointmentId,
  backHref,
}: {
  clinicId: string;
  appointmentId: string;
  backHref: string;
}) {
  const appt = await getAppointmentDetail(clinicId, appointmentId);
  if (!appt) notFound();

  const [doctors, bookingProcedures, procedureItems] = await Promise.all([
    // `newest` keeps this list in the order it was already in — a display order is
    // still behaviour, and a refactor is not the place to change one.
    listClinicDoctors(clinicId, { order: "newest" }),
    getBookingProcedures(clinicId, { includeServices: true }),
    getAppointmentProcedureItems(clinicId, appointmentId),
  ]);

  // Edit-form prefill: only the items that still map to a selectable procedure
  // (carry each line's quantity + its own discount).
  // Read-only bill: consultation fee + line items (each with its own discount),
  // then the appointment-level discount on the subtotal. A procedure-only visit
  // doesn't charge the consultation fee (chargeConsultation).
  const doctorFee = appt.chargeConsultation
    ? (doctors.find((dd) => dd.id === appt.doctorId)?.consultationFee ?? 0)
    : 0;
  const discountType = normalizeDiscountType(appt.discountType);
  // A discount awaiting approval (or rejected) doesn't apply yet — show the bill at
  // full price with a status note. `discountBlocked` drives that note/badge.
  const discountBlocked =
    appt.discountStatus === "pending" || appt.discountStatus === "rejected";
  const bill = computeBill(
    doctorFee,
    procedureItems.map(billLineOf),
    discountType,
    effectiveDiscountValue(appt.discountStatus, appt.discountValue),
    effectiveConsultationDiscount(appt),
  );

  // Permission gates: hide the controls the current user can't use (the server
  // actions enforce the same, so this is UX, not the security boundary).
  const currentUser = await getCurrentUser();
  const canEdit = currentUser ? can(currentUser, "appointments", "edit") : false;
  const canDelete = currentUser ? can(currentUser, "appointments", "delete") : false;

  // Billing (Finance) — shown when the clinic has the sales feature and the user can
  // view billing. Bill = the approval-gated net; collected + status come from the
  // ledger. The panel handles collect / apply-advance / void / invoice per ACL.
  const clinicRow = await getClinic(clinicId);
  const billingOn =
    clinicHasFeature(clinicRow?.featuresEnabled, "sales") &&
    Boolean(currentUser && can(currentUser, "billing", "view"));
  const [aBill, credit, ledger, invoice] = billingOn
    ? await Promise.all([
        getAppointmentBill(clinicId, appointmentId),
        getPatientCredit(clinicId, appt.patientId),
        listAppointmentPayments(clinicId, appointmentId),
        getInvoiceForAppointment(clinicId, appointmentId),
      ])
    : [null, 0, [], null];

  // Doctor-share per-line waivers (revenue-share) — only for a completed visit, and
  // only visible to a `share_waive` holder (all lines) or the earning doctor (their
  // own). A plain receptionist doesn't see doctor earnings.
  const shareWaiveOn = Boolean(currentUser && can(currentUser, "share_waive", "view"));
  const doctorLines =
    currentUser && appt.status === "completed"
      ? await getAppointmentDoctorLines(clinicId, appointmentId)
      : [];
  const visibleLines = shareWaiveOn
    ? doctorLines
    : doctorLines.filter((l) => l.doctorId === currentUser?.id);
  const canWaiveShares = shareWaiveOn || (currentUser?.role === "doctor" && visibleLines.length > 0);

  const d = appt.scheduledAt;
  const dateStr = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  const timeStr = `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  // The edit form's time picker is constrained to the doctor's windows. Resolving
  // them HERE rather than from an effect when the form mounts costs the same one
  // query — the form is always rendered on this page — and spends it before the
  // paint instead of after it, so the picker never briefly offers a time the doctor
  // does not work. No doctor assigned means nothing to constrain.
  const initialSlots = appt.doctorId
    ? await doctorDayAvailability(appt.doctorId, `${dateStr}T12:00`)
    : null;
  const whenLabel = d.toLocaleString("en-GB", {
    weekday: "short",
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });

  // "Send on WhatsApp" (owner, 2026-11-20): opens the patient's chat in the person's
  // own WhatsApp with the appointment typed in — and the bill, for whoever may see it.
  const waHref =
    currentUser && can(currentUser, "whatsapp", "create")
      ? await appointmentWhatsAppLink(clinicId, appt.id, Boolean(billingOn && can(currentUser, "billing", "view")))
      : null;

  const payStatus =
    billingOn && aBill
      ? visitPaymentStatus({
          bill: aBill.billTotal,
          collected: aBill.collected,
          refunded: (ledger ?? []).filter((e) => e.kind === "refund" && e.method !== "advance").reduce((n, e) => n + e.amount, 0),
          visitStatus: appt.status,
        })
      : null;
  const payBadge = payStatus
    ? paymentStatusBadge(payStatus, {
        outstanding: Math.max(0, aBill?.outstanding ?? 0),
        extra: Math.max(0, (aBill?.collected ?? 0) - (aBill?.billTotal ?? 0)),
        visitStatus: appt.status,
        formatMoney: formatPkr,
      })
    : null;

  return (
    <div className="space-y-6">
      <TabTitle title={`Appt · ${appt.patientName}`} />
      <ViewLogger
        entity="appointment"
        entityId={appt.id}
        summary={`Viewed appointment for ${appt.patientName}`}
      />
      <div>
        <Breadcrumbs items={[{ label: "Appointments", href: backHref }, { label: appt.patientName }]} />
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">{appt.patientName}</h1>
          <Badge variant={APPOINTMENT_STATUS_VARIANT[appt.status] ?? "secondary"}>
            {vocabularyLabel("appointment_statuses", appt.status)}
          </Badge>
          {appt.source === "whatsapp" ? (
            <Badge variant="outline">via WhatsApp</Badge>
          ) : null}
          {appt.discountValue > 0 && appt.discountStatus === "pending" ? (
            <Badge variant="secondary">Discount pending approval</Badge>
          ) : appt.discountValue > 0 && appt.discountStatus === "rejected" ? (
            <Badge variant="destructive">Discount rejected</Badge>
          ) : appt.discountValue > 0 && appt.discountStatus === "approved" ? (
            <Badge variant="outline">Discount approved</Badge>
          ) : null}
          {/* Payment status — derived from the payment records, so it moves the
              moment a payment, refund or cancelled payment is saved. */}
          {payBadge ? <Badge variant={payBadge.variant}>{payBadge.label}</Badge> : null}
        </div>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-sm text-muted-foreground">{whenLabel}</p>
          {/* The patient's token slip (2026-11-20): the appointment number, doctor and
              patient on thermal paper — only once the visit has a number. With billing
              on it sits with the other prints in the Payment card instead. */}
          {!(billingOn && aBill) && (appt.queueNumber != null || waHref) ? (
            <StickyActionBar>
              {appt.queueNumber != null ? (
                <PrintLinks
                  href={`/clinic/appointments/${appt.id}/token`}
                  papers={["thermal"]}
                  single="Print token"
                  afterPrintHref={backHref}
                  className={buttonVariants({ variant: "outline", size: "sm" })}
                />
              ) : null}
              {waHref ? (
                <a href={waHref} target="_blank" rel="noopener noreferrer" className={buttonVariants({ variant: "outline", size: "sm" })}>
                  <MessageCircle className="size-3.5" aria-hidden="true" /> Send on WhatsApp
                </a>
              ) : null}
            </StickyActionBar>
          ) : null}
        </div>
      </div>

      {canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle>Status</CardTitle>
            <CardDescription>Confirm, complete, cancel or mark no-show.</CardDescription>
          </CardHeader>
          <CardContent>
            <AppointmentActions id={appt.id} status={appt.status} />
          </CardContent>
        </Card>
      ) : null}

      {/* Read-only bill: what the patient pays for this visit. Shown whenever
          there's a fee or a procedure; a discount line appears only if applied. */}
      {bill.gross > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle>Bill</CardTitle>
            <CardDescription>
              Consultation fee, procedures, other charges and discount for this visit.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="space-y-2 text-sm">
              {bill.consultation > 0 ? (
                <div className="flex items-center justify-between gap-3">
                  <dt className="min-w-0 truncate text-muted-foreground">
                    Consultation fee
                    {bill.consultationDiscount > 0 ? (
                      <span className="text-primary-text">
                        {" "}· Discount −{formatPkr(bill.consultationDiscount)}
                        {appt.consultationDiscountType === "percent" ? ` (${appt.consultationDiscountValue}%)` : ""}
                      </span>
                    ) : appt.consultationDiscountHeld && appt.consultationDiscountValue > 0 ? (
                      <span className="text-warning-text"> · Discount awaiting approval</span>
                    ) : null}
                  </dt>
                  <dd className="tabular-nums">{formatPkr(bill.consultation - bill.consultationDiscount)}</dd>
                </div>
              ) : null}
              {procedureItems.map((i, idx) => {
                const l = bill.lines[idx];
                // Services and one-off charges are read last, under their own heading.
                const firstOther = i.isService && !procedureItems[idx - 1]?.isService;
                return (
                  <Fragment key={idx}>
                  {firstOther ? (
                    <div className="pt-1 text-xs font-medium uppercase tracking-wide text-muted-foreground">
                      Other charges
                    </div>
                  ) : null}
                  <div className="flex items-center justify-between gap-3">
                    <dt className="min-w-0 truncate text-muted-foreground">
                      {i.name}
                      {i.quantity > 1 ? (
                        <span> × {i.quantity} @ {formatPkr(i.unitPrice)}</span>
                      ) : null}
                      {/* Priced away from the list on this bill (line-price-plan) — staff
                          see both; the patient's invoice shows only the charged price. */}
                      {i.listPrice !== null && i.listPrice !== i.unitPrice ? (
                        <span className="text-xs"> · list {formatPkr(i.listPrice)}</span>
                      ) : null}
                      {/* The clinic offer the line was booked with, then the patient's own
                          discount on top of it — each shown on its own (2026-11-06: one
                          combined figure hid the extra discount). */}
                      {l.offerDiscount > 0 ? (
                        <span className="text-primary-text">
                          {" "}· {offerLabel(clinicRow?.name)} −{formatPkr(l.offerDiscount)}
                          {i.discountType === "percent" ? ` (${describeOfferDiscount(i.discountType, i.discountValue)})` : ""}
                        </span>
                      ) : null}
                      {l.patientDiscount > 0 ? (
                        <span className="text-primary-text">
                          {" "}· Discount −{formatPkr(l.patientDiscount)}
                          {i.patientDiscountType === "percent" ? ` (${i.patientDiscountValue}%)` : ""}
                        </span>
                      ) : i.patientDiscountHeld && i.patientDiscountValue > 0 ? (
                        <span className="text-warning-text"> · Discount awaiting approval</span>
                      ) : null}
                    </dt>
                    <dd className="tabular-nums">{formatPkr(l.net)}</dd>
                  </div>
                  </Fragment>
                );
              })}
              {bill.appointmentDiscount > 0 ? (
                <>
                  <div className="flex items-center justify-between border-t pt-2">
                    <dt className="text-muted-foreground">Subtotal</dt>
                    <dd className="tabular-nums">{formatPkr(bill.subtotal)}</dd>
                  </div>
                  <div className="flex items-center justify-between">
                    <dt className="text-muted-foreground">
                      Discount on the whole visit
                      {discountType === "percent" ? ` (${appt.discountValue}%)` : ""}
                    </dt>
                    <dd className="tabular-nums text-destructive">
                      −{formatPkr(bill.appointmentDiscount)}
                    </dd>
                  </div>
                </>
              ) : null}
              <div className="flex items-center justify-between border-t pt-2 text-base font-medium">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatPkr(bill.net)}</dd>
              </div>
              {discountBlocked && appt.discountValue > 0 ? (
                <div className="rounded-lg border border-warning/35 bg-warning/10 px-3 py-2 text-xs text-warning-text">
                  {appt.discountStatus === "rejected"
                    ? "A discount was entered but was rejected. It is not applied. Edit the appointment to re-submit."
                    : "A discount is awaiting approval and is not applied yet. It will apply once approved."}
                </div>
              ) : null}
            </dl>
          </CardContent>
        </Card>
      ) : null}

      {/* Payment — collect / apply advance / void / invoice (Finance). */}
      {billingOn && aBill ? (
        <Card>
          <CardHeader>
            <CardTitle>Payment</CardTitle>
            <CardDescription>
              What the patient owes for this visit, and what&apos;s been collected.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PaymentPanel
              // After printing the visit's invoice, back to where this page came from.
              afterPrintHref={backHref}
              tokenHref={appt.queueNumber != null ? `/clinic/appointments/${appt.id}/token` : null}
              appointmentId={appt.id}
              billTotal={aBill.billTotal}
              collected={aBill.collected}
              outstanding={aBill.outstanding}
              paymentStatus={aBill.paymentStatus}
              credit={credit}
              ledger={ledger.map((e) => ({
                id: e.id,
                kind: e.kind,
                amount: e.amount,
                method: e.method,
                reference: e.reference,
                note: e.note,
                createdByName: e.createdByName,
                occurredAt: e.occurredAt.toLocaleDateString("en-GB", {
                  day: "2-digit",
                  month: "short",
                  year: "numeric",
                }),
              }))}
              canCollect={Boolean(currentUser && can(currentUser, "billing", "create"))}
              canRefund={Boolean(currentUser && can(currentUser, "refund", "create"))}
              // A cancelled visit owes nothing, so everything it holds is extra.
              extra={
                appt.status === "cancelled" || appt.status === "no_show"
                  ? aBill.collected
                  : Math.max(0, aBill.collected - aBill.billTotal)
              }
              canKeepAsCredit={Boolean(currentUser && can(currentUser, "billing", "edit"))}
              canVoidPayment={Boolean(currentUser && can(currentUser, "billing", "delete"))}
              canVoidRefundEntry={Boolean(currentUser && can(currentUser, "refund", "delete"))}
              canInvoice={Boolean(currentUser && can(currentUser, "billing", "create"))}
              whatsappHref={waHref}
              invoiceLabel={invoice ? (invoice.voided ? `${invoice.label} (void)` : invoice.label) : null}
              invoiceHref={`/clinic/appointments/${appt.id}/invoice`}
              papers={offeredPapers(clinicRow?.invoicePapersEnabled)}
            />
          </CardContent>
        </Card>
      ) : null}

      {/* Doctor share — per-line waive (goodwill; comes off the doctor's earnings). */}
      {visibleLines.length > 0 && canWaiveShares ? (
        <Card>
          <CardHeader>
            <CardTitle>Doctor share</CardTitle>
            <CardDescription>
              Waive a doctor&apos;s share for a line. It comes off their revenue-share earnings.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <LineWaives
              appointmentId={appt.id}
              canWaive={canWaiveShares}
              lines={visibleLines.map((l) => ({
                lineRef: l.lineRef,
                label: l.label,
                doctorName: l.doctorName,
                earned: l.earned,
                waivedActionId: l.waivedActionId,
              }))}
            />
          </CardContent>
        </Card>
      ) : null}

      {canEdit ? (
        <Card>
          <CardHeader>
            <CardTitle>Edit</CardTitle>
            <CardDescription>
              Change the doctor, date &amp; time, duration, procedures or reason.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <NewAppointmentForm
              canChangePrice={Boolean(currentUser && can(currentUser, "bill_price", "edit"))}
              clinicName={clinicRow?.name}
              doctors={doctors}
              initialPatients={[]}
              procedures={bookingProcedures}
              chargesEnabled={clinicHasFeature(clinicRow?.featuresEnabled, "sales")}
              appointmentId={appt.id}
              fixedPatient={{ id: appt.patientId, fullName: appt.patientName }}
              initialSlots={initialSlots}
              initial={{
                doctorId: appt.doctorId ?? "",
                date: dateStr,
                time: timeStr,
                reason: appt.reason ?? "",
                durationMinutes: appt.durationMinutes,
                discountType: discountType,
                discountValue: appt.discountValue,
                discountBorneBy: appt.discountBorneBy,
                discountSplitType: appt.discountSplitType,
                discountSplitValue: appt.discountSplitValue,
                chargeConsultation: appt.chargeConsultation,
                customTime: appt.customTime,
                ...formInitialLines(procedureItems, appt),
              }}
            />
          </CardContent>
        </Card>
      ) : null}

      {canDelete ? (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-destructive">Danger zone</CardTitle>
            <CardDescription>
              Permanently delete this appointment (use Cancel to just call it off).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DeleteAppointmentButton appointmentId={appt.id} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
