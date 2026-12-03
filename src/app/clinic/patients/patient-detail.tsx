import { DictationPlayer } from "@/core/ui/dictation-player";
import {
  getPatient,
  getPatientAppointmentsPage,
  listPatientPrescriptionVisits,
  listPatientVisits,
} from "@/core/patients/manage";
import { Pagination } from "@/core/ui/pagination";
import { parsePage } from "@/core/lib/pagination";
import { getPatientPaymentsPage } from "@/core/billing/account";
import Link from "next/link";
import { TabTitle } from "@/core/ui/app-tabs";
import { notFound } from "next/navigation";
import { CalendarDays, CalendarPlus, ClipboardList, PenLine, ReceiptText } from "lucide-react";
import { getClinic } from "@/core/clinics/get-clinic";
import { clinicalRecordFor } from "@/config/modules";
import { medicineSuggestions } from "@/core/clinical/medicines";
import { listPrescriptionAppointmentOptions, listPrescriptions, visitsWithPrescription } from "@/core/patients/prescriptions";
import { listClinicDoctors } from "@/core/appointments/doctors";
import { PrescriptionsCard } from "./prescriptions-card";
import { EditSavedNoteButton } from "./edit-saved-note";
import { DeleteSavedNoteButton } from "./delete-saved-note";
import { BackLink } from "@/core/ui/back-link";
import { EmptyState } from "@/core/ui/empty-state";
import { Badge } from "@/core/ui/badge";
import { buttonVariants } from "@/core/ui/button";
import { cn } from "@/core/lib/utils";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import { ViewLogger } from "@/core/ui/view-logger";
import { AllergyBanner } from "@/core/ui/allergy-banner";
import { SectionRail, type RailSection } from "@/core/ui/section-rail";
import { ageFromDob } from "@/core/lib/age";
import { APPOINTMENT_STATUS_VARIANT } from "@/core/appointments/status";
import { getPatientAccount } from "@/core/billing/account";
import { getMedicalHistory, getPatientAllergies } from "@/core/patients/medical-history";
import type { MedicalHistoryData } from "@/core/lib/medical-history";
import { listAttachments, getPhotoConsent } from "@/core/patients/attachments";
import { listPlans, suggestPlanDoctorId } from "@/core/patients/treatment-plans";
import { getBookingProcedures } from "@/core/appointments/procedures";
import { treatmentTemplatesFor } from "@/config/modules";
import { MedicalHistoryCard } from "./medical-history-card";
import { MedicalHistoryDocuments } from "./medical-history-documents";
import { AttachmentsCard, type AttachmentRow } from "./attachments-card";
import { TreatmentPlansCard, type PlanRow } from "./treatment-plans-card";
import { LabTrackerCard, type LabCaseRow } from "./lab-tracker-card";
import { DeletePatientButton, EditPatientForm } from "./[id]/patient-admin";
import { PatientChartCard } from "./patient-chart-card";
import { PerioChartCard } from "./perio-chart-card";
import { OpeningBalanceForm } from "./opening-balance-form";
import { vocabularyLabel } from "@/core/db/vocabulary-cache";
import { DownloadLink } from "@/core/ui/download-link";
import { PrintLinks } from "@/core/ui/print-links";
import { PATIENT_DOCUMENT_PAPERS } from "@/core/lib/print-papers";
import { asPlanBearer } from "@/core/patients/plan-bill";

/**
 * Shared patient detail — used by the clinic-admin panel and any panel that
 * surfaces patients (e.g. a doctor granted `patients`). `backHref` is the list to
 * return to; `canEdit`/`canDelete` gate the edit form and delete (view-only shows
 * the details read-only).
 */
/** Rows-per-page for the profile's Recent payments; the first is the default. */
const PAYMENT_PAGE_SIZES = [10, 20, 50, 100] as const;
const APPOINTMENT_PAGE_SIZES = [10, 20, 50, 100] as const;

export async function PatientDetail({
  clinicId,
  patientId,
  backHref,
  canEdit,
  canDelete,
  canBook = false,
  bookPath,
  canInvoice = false,
  invoicePath,
  viewerId,
  canViewClinical = false,
  canEditClinical = false,
  canEditSavedNotes = false,
  whatsappFrom = null,
  canDeleteSavedNotes = false,
  writeNoteHref,
  canViewPrescriptions = false,
  canCreatePrescriptions = false,
  canEditPrescriptions = false,
  canDeletePrescriptions = false,
  canViewAttachments = false,
  canUploadAttachments = false,
  canDeleteAttachments = false,
  canViewPlans = false,
  canCreatePlans = false,
  canEditPlans = false,
  canDeletePlans = false,
  canViewLab = false,
  canCreateLab = false,
  canEditLab = false,
  canDeleteLab = false,
  showFinancials = false,
  canRecordPayment = false,
  paymentsPaging,
  appointmentsPaging,
}: {
  clinicId: string;
  patientId: string;
  backHref: string;
  canEdit: boolean;
  canDelete: boolean;
  /** Show a "Create appointment" action — needs `appointments:create` and the
   *  new-appointment page path (`bookPath`). */
  canBook?: boolean;
  bookPath?: string;
  /** Show a "Create invoice" action beside it — the New invoice form with this
   *  patient already chosen. Needs billing + booking grants and the sales feature
   *  (decided by the caller), and the new-invoice page path. */
  canInvoice?: boolean;
  invoicePath?: string;
  /** The signed-in user. Clinical history shows approved notes to everyone, and
   *  unapproved drafts only to the doctor who dictated them. Omit and the history
   *  is approved-only. */
  viewerId?: string;
  /** Show the clinical history (visit notes) — needs `clinical:view` (§10). */
  canViewClinical?: boolean;
  /** Allow editing the chart (existing conditions) — needs `clinical:edit`. */
  canEditClinical?: boolean;
  /** "Edit" on a saved note, dictated or typed — needs `clinical:edit` (2026-11-19). */
  canEditSavedNotes?: boolean;
  /** "Delete" (to Trash) on a saved note — needs `clinical:delete` (2026-11-20). */
  canDeleteSavedNotes?: boolean;
  /** "Send on WhatsApp" on prescriptions and plans, as text from the person's own
   *  WhatsApp (2026-11-20) — set only for someone holding `whatsapp:create`. */
  whatsappFrom?: { clinicName: string; contact: string | null } | null;
  /** Where "Write note" goes — set only for someone holding `clinical:create`. */
  writeNoteHref?: string;
  /** Show the patient's prescription history (reprint) — needs `prescriptions:view`.
   *  Independent of clinical: front desk may reprint without seeing full notes. */
  canViewPrescriptions?: boolean;
  /** Typed prescriptions (the desk enters what the doctor wrote) — `prescriptions:*`. */
  canCreatePrescriptions?: boolean;
  canEditPrescriptions?: boolean;
  canDeletePrescriptions?: boolean;
  /** Clinical attachments (imaging/docs) — `attachments` view/create/delete. */
  canViewAttachments?: boolean;
  canUploadAttachments?: boolean;
  canDeleteAttachments?: boolean;
  /** Treatment plans — `plans` view/create/edit/delete. */
  canViewPlans?: boolean;
  canCreatePlans?: boolean;
  canEditPlans?: boolean;
  canDeletePlans?: boolean;
  /** Lab cases — `lab` view/create/edit/delete. */
  canViewLab?: boolean;
  canCreateLab?: boolean;
  canEditLab?: boolean;
  canDeleteLab?: boolean;
  /** Show the Finance account card (sales feature + billing:view). */
  showFinancials?: boolean;
  /** Allow recording an opening-balance payment (billing:create). */
  canRecordPayment?: boolean;
  /** `?payPage` / `?paySize` for the Recent payments list (10 / 20 / 50 / 100). */
  paymentsPaging?: { page?: string; size?: string };
  /** `?apptPage` / `?apptSize` for the Appointments list (10 / 20 / 50 / 100). */
  appointmentsPaging?: { page?: string; size?: string };
}) {
  const patient = await getPatient(clinicId, patientId);
  if (!patient) notFound();
  const share = whatsappFrom
    ? { patientName: patient.fullName, phone: patient.phone, clinicName: whatsappFrom.clinicName, contact: whatsappFrom.contact }
    : null;

  const apptPage = parsePage(appointmentsPaging?.page);
  const apptSize = (APPOINTMENT_PAGE_SIZES as readonly number[]).includes(Number(appointmentsPaging?.size))
    ? Number(appointmentsPaging?.size)
    : APPOINTMENT_PAGE_SIZES[0];
  const { rows: appts, total: apptTotal } = await getPatientAppointmentsPage(clinicId, patientId, {
    offset: (apptPage - 1) * apptSize,
    limit: apptSize,
  });
  // Each list pages on its own keys; every pager carries ALL of them, so paging one
  // never sends the other back to its first page.
  const pagingParams = {
    payPage: paymentsPaging?.page,
    paySize: paymentsPaging?.size,
    apptPage: appointmentsPaging?.page,
    apptSize: appointmentsPaging?.size,
  };

  // Clinical history — the visit record timeline. Phase 0 reads the existing
  // `visits` (transcript + module-shaped note); later phases add the structured
  // chart. Gated by `clinical:view` (§6). Newest first.
  //
  // APPROVED notes only, plus the viewer's OWN drafts. A draft is unreviewed AI
  // output, and the rule is that it never counts as the record until a doctor has
  // signed it off, so it must not read as clinical fact to a manager or to another
  // doctor. The author is the exception: a scribe session that ends before approval
  // (tab closed, called away) leaves a draft row, and this timeline is the only
  // place its text is legible — filtering it from the author too would make what
  // they dictated unreachable. Their own drafts stay, badged Draft.
  const clinicalVisits = canViewClinical
    ? await listPatientVisits(clinicId, patientId, viewerId ?? null)
    : [];

  // Prescription history — reprint list, gated by `prescriptions:view` (independent
  // of clinical:view, so the front desk can reprint without seeing full notes). Only
  // APPROVED visits with ≥1 drug; we project ONLY the drug lines out of the note so no
  // other clinical data reaches a prescriptions-only viewer. Newest first.
  type RxLine = { drug: string; dosage: string | null; duration: string | null };
  type RxVisit = { visitId: string; date: Date | null; doctor: string; drugs: RxLine[] };
  const prescriptionVisits: RxVisit[] = canViewPrescriptions
    ? (
        await listPatientPrescriptionVisits(clinicId, patientId)
      ).flatMap((v) => {
        const note = (v.note && typeof v.note === "object" ? v.note : {}) as Record<string, unknown>;
        const drugs: RxLine[] = (Array.isArray(note.prescriptions) ? (note.prescriptions as Record<string, unknown>[]) : [])
          .map((p) => ({
            drug: typeof p.drug === "string" ? p.drug.trim() : "",
            dosage: typeof p.dosage === "string" ? p.dosage : null,
            duration: typeof p.duration === "string" ? p.duration : null,
          }))
          .filter((p) => p.drug.length > 0);
        if (drugs.length === 0) return [];
        const doctor =
          v.doctorName || v.doctorUsername
            ? `${v.doctorPrefix ? `${v.doctorPrefix}. ` : ""}${v.doctorName ?? v.doctorUsername}`
            : "—";
        return [{ visitId: v.id, date: v.visitDate, doctor, drugs }];
      })
    : [];

  // Typed prescriptions + what their form needs (owner's call, 2026-10-14).
  const dateLabel = (d: Date) => d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const localYmd = (d: Date) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const [typedRx, rxDoctors, rxAppointments] = canViewPrescriptions
    ? await Promise.all([
        listPrescriptions(clinicId, patientId),
        listClinicDoctors(clinicId),
        listPrescriptionAppointmentOptions(clinicId, patientId),
      ])
    : [[], [], []];
  const todayYmd = localYmd(new Date());
  const todaysAppt = rxAppointments.find((a) => localYmd(a.scheduledAt) === todayYmd) ?? null;
  const convertedVisits = await visitsWithPrescription(clinicId, prescriptionVisits.map((g) => g.visitId));

  // The clinic's enabled modules — drives every module-agnostic clinical section
  // (chart / perio / plans / lab), resolved via the contract (core never knows dental).
  const clinicModulesRow = await getClinic(clinicId);
  // Patient documents print on A4 only, so each gets a single Print button.
  const papers = PATIENT_DOCUMENT_PAPERS;
  const modulesEnabled: string[] = clinicModulesRow?.modulesEnabled ?? [];
  // What medicine fields suggest: the clinic's own, then the master list with this
  // clinic's specialties first. One read for the prescription and history forms.
  const medicineList = await medicineSuggestions(clinicId, modulesEnabled);
  const mrnLabel = patient.mrnLabel;

  let clinicalRecord: ReturnType<typeof clinicalRecordFor> = undefined;
  let currentChart: unknown = null;
  if (canViewClinical) {
    clinicalRecord = clinicalRecordFor(modulesEnabled);
    if (clinicalRecord) currentChart = await clinicalRecord.loadChart(clinicId, patientId);
  }
  // Per-visit structured changes (e.g. tooth 16 caries→RCT) for the timeline.
  const visitChangeMap: Record<string, string[]> = clinicalRecord
    ? await clinicalRecord.visitChanges(clinicId, patientId)
    : {};

  // Periodontal chart (dental) — latest exam + BOP trend.
  let latestPerio: unknown = null;
  let perioTrend: { examDate: Date; bop: number; maxPocket: number }[] = [];
  if (clinicalRecord?.perio) {
    latestPerio = await clinicalRecord.perio.loadLatest(clinicId, patientId);
    perioTrend = await clinicalRecord.perio.trend(clinicId, patientId);
  }

  // Allergies drive the safety banner — visible to anyone viewing the patient (§6).
  // The full medical history card is clinical-gated.
  const allergies = await getPatientAllergies(clinicId, patientId);
  const medHistory: MedicalHistoryData | null = canViewClinical
    ? await getMedicalHistory(clinicId, patientId)
    : null;

  // Clinical attachments (imaging/docs) + photo-consent — gated by `attachments:view`.
  const attachmentRows = canViewAttachments ? await listAttachments(clinicId, patientId) : [];
  const photoConsent = canViewAttachments ? await getPhotoConsent(clinicId, patientId) : false;
  const attachments: AttachmentRow[] = attachmentRows.map((a) => ({
    id: a.id,
    kind: a.kind,
    caption: a.caption,
    mime: a.mime,
    isPhoto: a.isPhoto,
    uploadedByName: a.uploadedByName,
    createdAt: a.createdAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }),
  }));
  // Medical-history documents sit with the history; the imaging gallery shows the rest.
  const historyDocuments = attachments.filter((a) => a.kind === "history");
  const imagingAttachments = attachments.filter((a) => a.kind !== "history");

  // Treatment plans — gated by `plans:view`. Procedures + templates power the builder.
  const planRows = canViewPlans ? await listPlans(clinicId, patientId) : [];
  const planProcedures = canViewPlans ? await getBookingProcedures(clinicId) : [];
  // The plan's optional doctor — the clinic's active doctors (the one already on a
  // plan stays readable through its name even if they have since left).
  const planDoctors = canViewPlans
    ? (await listClinicDoctors(clinicId)).filter((d) => d.isActive).map((d) => ({ value: d.id, label: d.name }))
    : [];
  const planDefaultDoctorId = canCreatePlans
    ? await suggestPlanDoctorId(clinicId, patientId, viewerId ? { id: viewerId, isDoctor: planDoctors.some((d) => d.value === viewerId) } : null)
    : null;
  const planTemplates = canViewPlans ? treatmentTemplatesFor(modulesEnabled).map((t) => t.name) : [];
  const plans: PlanRow[] = planRows.map((p) => ({
    id: p.id,
    title: p.title,
    status: p.status,
    note: p.note,
    doctorId: p.doctorId,
    discountType: p.discountType,
    discountValue: p.discountValue,
    borneBy: asPlanBearer(p.discountBorneBy),
    splitType: p.discountSplitType,
    splitValue: p.discountSplitValue,
    items: p.items.map((i) => ({
      id: i.id,
      name: i.name,
      tooth: i.tooth,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      status: i.status,
      offerType: i.offerType,
      offerValue: i.offerValue,
      discountType: i.discountType,
      discountValue: i.discountValue,
    })),
  }));

  // Lab cases (dental) — module-agnostic via the clinicalRecord `lab` bundle.
  let labStatuses: string[] = [];
  let labItemTypes: string[] = [];
  let labCaseRows: LabCaseRow[] = [];
  const labBundle = canViewLab ? clinicalRecordFor(modulesEnabled)?.lab : undefined;
  if (labBundle) {
    labStatuses = labBundle.statuses;
    labItemTypes = labBundle.itemTypes;
    const d = (x: Date | null) => (x ? x.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : null);
    labCaseRows = (await labBundle.loadCases(clinicId, patientId)).map((c) => ({
      id: c.id, labName: c.labName, labContactName: c.labContactName, labContactPhone: c.labContactPhone,
      item: c.item, tooth: c.tooth, shade: c.shade,
      status: c.status, dueAt: d(c.dueAt), cost: c.cost, createdAt: d(c.createdAt) ?? "",
      // The editable values the row's Edit form starts from.
      dueYmd: c.dueAt ? localYmd(c.dueAt) : "", note: c.note,
    }));
  }

  const account = showFinancials ? await getPatientAccount(clinicId, patientId) : null;
  // Recent payments, paged on their own keys so nothing else on the profile moves.
  const payPage = parsePage(paymentsPaging?.page);
  const paySize = (PAYMENT_PAGE_SIZES as readonly number[]).includes(Number(paymentsPaging?.size))
    ? Number(paymentsPaging?.size)
    : PAYMENT_PAGE_SIZES[0];
  const payments = showFinancials
    ? await getPatientPaymentsPage(clinicId, patientId, { offset: (payPage - 1) * paySize, limit: paySize })
    : null;
  const money = (n: number) =>
    new Intl.NumberFormat("en-PK", {
      style: "currency",
      currency: "PKR",
      maximumFractionDigits: 0,
    }).format(n);
  const dayFmt = (d: Date) =>
    d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
  const KIND_LABEL: Record<string, string> = {
    payment: "Payment",
    advance: "Advance",
    advance_applied: "Advance applied",
    refund: "Refund",
    opening: "Opening balance payment",
  };

  const fmt = (d: Date) =>
    d.toLocaleString("en-GB", {
      weekday: "short",
      day: "2-digit",
      month: "short",
      hour: "2-digit",
      minute: "2-digit",
    });

  // Mirrors the guards below exactly — a rail that lists a section the viewer's
  // permissions hide would scroll them to nothing.
  const railSections: RailSection[] = [
    ...(account ? [{ id: "account", label: "Account", group: "Overview", tab: "Billing" }] : []),
    { id: "details", label: "Details", group: "Overview", tab: "Overview" },
    ...(canViewClinical && medHistory
      ? [{ id: "medical-history", label: "Medical history", group: "Overview", tab: "Overview" }]
      : []),
    ...(canViewClinical
      ? [{ id: "clinical-history", label: "Clinical history", group: "Clinical", tab: "Visits" }]
      : []),
    ...(canViewPrescriptions
      ? [{ id: "prescriptions", label: "Prescriptions", group: "Clinical", tab: "Rx" }]
      : []),
    ...(canViewClinical && clinicalRecord
      ? [{ id: "odontogram", label: "Odontogram", group: "Clinical", tab: "Chart" }]
      : []),
    ...(canViewClinical && clinicalRecord?.perio
      ? [{ id: "perio", label: "Periodontal chart", group: "Clinical", tab: "Chart" }]
      : []),
    ...(canViewAttachments
      ? [{ id: "imaging", label: "Imaging & documents", group: "Records", tab: "Chart" }]
      : []),
    ...(canViewPlans
      ? [{ id: "treatment-plans", label: "Treatment plans", group: "Records", tab: "Plans" }]
      : []),
    ...(canViewLab && labBundle
      ? [{ id: "lab-cases", label: "Lab cases", group: "Records", tab: "Plans" }]
      : []),
    { id: "appointments", label: "Appointments", group: "Records", tab: "Visits" },
    // Its own group: deleting a patient is not a record, and listing it under
    // "Records" put a destructive action one line below Appointments as though it
    // were the next thing to read.
    ...(canDelete ? [{ id: "danger", label: "Danger zone", group: "Danger", tab: "Overview" }] : []),
  ];

  return (
    <div className="space-y-6">
      <TabTitle title={`Patient · ${patient.fullName}`} />
      <ViewLogger
        entity="patient"
        entityId={patient.id}
        summary={`Viewed patient ${patient.fullName}`}
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <BackLink href={backHref}>
            Back to patients
          </BackLink>
          <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em]">{patient.fullName}</h1>
          {mrnLabel ? (
            <p className="text-sm font-medium tabular-nums text-muted-foreground">{mrnLabel}</p>
          ) : null}
          <p className="text-sm text-muted-foreground">{patient.phone ?? "No phone"}</p>
          {patient.reference ? (
            <p className="text-sm text-muted-foreground">
              Reference: {patient.reference}
            </p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {canInvoice && invoicePath ? (
            // Shown on a phone too: the floating button there is for appointments.
            <Link
              href={`${invoicePath}?patientId=${patient.id}`}
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              <ReceiptText className="size-4" aria-hidden="true" />
              Create invoice
            </Link>
          ) : null}
          {canBook && bookPath ? (
            <Link
              href={`${bookPath}?patientId=${patient.id}`}
              className={cn(buttonVariants(), "hidden sm:inline-flex")}
            >
              <CalendarPlus className="size-4" aria-hidden="true" />
              Create appointment
            </Link>
          ) : null}
        </div>
      </div>

      <AllergyBanner allergies={allergies} />

      {/* The record itself, with a sticky index beside it. Twelve stacked cards and
          ~6,200px meant reaching the odontogram was a scroll past the whole account,
          the details and every visit. Tabs were the obvious alternative and were
          rejected: this is a clinical record, and tabs would hide four fifths of it
          behind a click, drop it out of Ctrl+F and take it off the printed page. */}
      <div className="grid grid-cols-[minmax(0,1fr)] gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start">
        <SectionRail sections={railSections} tabOrder={["Overview", "Visits", "Chart", "Plans", "Rx", "Billing"]} />
        <div className="min-w-0 space-y-6">
      {account ? (
        <Card id="account" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Account</CardTitle>
            <CardDescription>
              Billed, collected and outstanding across this patient&apos;s visits (cancelled and no-shows excluded).
            </CardDescription>
            {/* Print and Download on one row: a card header stacks its children. */}
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <PrintLinks
              href={`/clinic/patients/${patient.id}/statement`}
              papers={papers}
              single="Print statement"
              className="min-h-7"
            />
            <DownloadLink href={`/clinic/patients/${patient.id}/statement`} label="Download statement" className="min-h-7" />
            </div>
          </CardHeader>
          <CardContent className="space-y-4">
            {/* Figures separated by hairlines rather than four sunken boxes — the
                same treatment the dashboard's supporting stats use. A well is a
                RECESS, which suits an input or a secondary grouping; these are the
                headline numbers of the card, and recessing them put the figures on
                the card's lowest plane. It also meant almost the whole card body was
                grey, so the white card read as a grey block with white gutters. */}
            <div className="grid grid-cols-2 divide-x divide-y divide-border/60 overflow-hidden rounded-lg border border-border/60 sm:grid-cols-4 sm:divide-y-0">
              {[
                { label: "Billed", value: money(account.totals.billed) },
                { label: "Collected", value: money(account.totals.collected) },
                ...(account.openingBalance > 0
                  ? [{ label: "Opening balance", value: money(account.openingBalance) }]
                  : []),
                {
                  label: "Outstanding",
                  value: money(account.totals.outstanding),
                  // Why this can be more than Receivables: a booked visit still ahead
                  // is owed by the patient but is not a receivable until it happens.
                  note:
                    account.totals.upcoming > 0
                      ? `incl. ${money(account.totals.upcoming)} for upcoming visits`
                      : null,
                },
                { label: "Advance payment", value: money(account.credit) },
              ].map((s: { label: string; value: string; note?: string | null }) => (
                <div key={s.label} className="p-3">
                  <div className="text-xs text-muted-foreground">{s.label}</div>
                  <div className="text-lg font-semibold tabular-nums">{s.value}</div>
                  {s.note ? <div className="text-xs text-muted-foreground">{s.note}</div> : null}
                </div>
              ))}
            </div>

            {canRecordPayment && account.openingBalance > 0 ? (
              <div className="rounded-lg border well p-3">
                <p className="mb-2 text-sm font-medium">Settle opening balance (pre-FlexicaAI dues)</p>
                <OpeningBalanceForm key={account.openingBalance} patientId={patient.id} owed={account.openingBalance} />
              </div>
            ) : null}

            {account.visits.some((v) => v.outstanding > 0) ? (
              <div>
                <p className="mb-1 text-sm font-medium">Outstanding visits</p>
                <ul className="divide-y divide-border/60 rounded-lg border border-border/60 text-sm">
                  {account.visits
                    .filter((v) => v.outstanding > 0)
                    .map((v) => (
                      <li key={v.id} className="flex items-center justify-between gap-3 px-3 py-2">
                        <span className="flex items-center gap-1.5">
                          <Link
                            href={`/clinic/appointments/${v.id}`}
                            className="underline underline-offset-4"
                          >
                            {dayFmt(v.scheduledAt)}
                          </Link>
                          {v.upcoming ? <Badge variant="outline">Upcoming</Badge> : null}
                        </span>
                        <span className="text-muted-foreground">
                          {money(v.collected)} / {money(v.bill)} ·{" "}
                          <span className="font-medium text-foreground">
                            {money(v.outstanding)} left
                          </span>
                        </span>
                      </li>
                    ))}
                </ul>
              </div>
            ) : null}

            {payments && payments.total > 0 ? (
              <div className="space-y-2">
                <p className="mb-1 text-sm font-medium">Recent payments</p>
                <ul className="divide-y divide-border/60 rounded-lg border border-border/60 text-sm">
                  {payments.rows.map((p) => (
                    <li key={p.id} className="flex items-center justify-between gap-3 px-3 py-2">
                      <span>
                        {KIND_LABEL[p.kind] ?? p.kind}
                        {p.method ? <span className="text-muted-foreground"> · {p.method}</span> : null}
                      </span>
                      <span className="text-muted-foreground">
                        {dayFmt(p.occurredAt)} ·{" "}
                        <span className="font-medium tabular-nums text-foreground">
                          {p.kind === "refund" ? "−" : ""}
                          {money(p.amount)}
                        </span>
                      </span>
                    </li>
                  ))}
                </ul>
                <Pagination
                  page={payPage}
                  pageSize={paySize}
                  total={payments.total}
                  basePath={`/clinic/patients/${patientId}`}
                  searchParams={pagingParams}
                  unit="payment"
                  pageParam="payPage"
                  sizeParam="paySize"
                  sizeOptions={PAYMENT_PAGE_SIZES}
                />
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      <Card id="details" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Details</CardTitle>
          <CardDescription>
            {canEdit ? "Edit the patient's information." : "Patient information."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {canEdit ? (
            <EditPatientForm
              patient={{
                id: patient.id,
                fullName: patient.fullName,
                phone: patient.phone,
                email: patient.email,
                dateOfBirth: patient.dateOfBirth,
                gender: patient.gender,
                address: patient.address,
                reference: patient.reference,
                dataConsent: patient.dataConsent,
              }}
            />
          ) : (
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Phone</dt>
                <dd>{patient.phone ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Email</dt>
                <dd>{patient.email ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Age</dt>
                <dd>{ageFromDob(patient.dateOfBirth) ?? "—"}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Gender</dt>
                <dd className="capitalize">{patient.gender ?? "—"}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Address</dt>
                <dd>{patient.address ?? "—"}</dd>
              </div>
              <div className="sm:col-span-2">
                <dt className="text-muted-foreground">Reference</dt>
                <dd>{patient.reference ?? "—"}</dd>
              </div>
            </dl>
          )}
        </CardContent>
      </Card>

      {canViewClinical && medHistory ? (
        <Card id="medical-history" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Medical history</CardTitle>
            <CardDescription>
              Allergies, conditions, medications and documents: reviewed before treatment.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <MedicalHistoryCard
              history={medHistory}
              patientId={patient.id}
              canEdit={canEditClinical}
              medicineSuggestions={medicineList}
            />
            {canViewAttachments ? (
              <div className="mt-6 border-t pt-5">
                <MedicalHistoryDocuments
                  documents={historyDocuments}
                  patientId={patient.id}
                  canUpload={canUploadAttachments}
                  canDelete={canDeleteAttachments}
                />
              </div>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {canViewClinical ? (
        <Card id="clinical-history" className="scroll-mt-32">
          <CardHeader>
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div>
                <CardTitle>Clinical history</CardTitle>
                <CardDescription>
                  The patient&apos;s visit records. Chief complaint, findings, diagnosis and
                  treatment.
                </CardDescription>
              </div>
              {writeNoteHref ? (
                <Link href={writeNoteHref} className={buttonVariants({ size: "sm", variant: "outline" })}>
                  <PenLine className="size-4" aria-hidden="true" />
                  Write note
                </Link>
              ) : null}
            </div>
          </CardHeader>
          <CardContent>
            {clinicalVisits.length === 0 ? (
              <EmptyState
                compact
                icon={ClipboardList}
                title="No clinical notes yet"
                description="Notes appear here once a visit is written, or dictated and approved."
              />
            ) : (
              <ol className="divide-y divide-border/60 rounded-lg border border-border/60">
                {clinicalVisits.map((v) => {
                  const note = (v.note && typeof v.note === "object" ? v.note : {}) as {
                    chiefComplaint?: string | null;
                    diagnosis?: string | null;
                    clinicalNotes?: string | null;
                    // A specialty's finding names a tooth ({ tooth, finding }); core's generic
                    // note (a clinic with no specialty, 2026-11-20) stores plain text.
                    findings?: (string | { tooth?: string | null; finding?: string | null })[];
                    treatmentPerformed?: string[];
                    treatmentPlan?: string[];
                    imported?: boolean;
                    summary?: string | null;
                    doctorName?: string | null;
                  };
                  const findings = (Array.isArray(note.findings) ? note.findings : [])
                    .map((f) =>
                      typeof f === "string"
                        ? f.trim()
                        : f && typeof f === "object"
                          ? f.tooth
                            ? `${f.tooth}: ${f.finding ?? ""}`.trim()
                            : (f.finding ?? "").trim()
                          : "",
                    )
                    .filter(Boolean);
                  const performed = Array.isArray(note.treatmentPerformed)
                    ? note.treatmentPerformed
                    : [];
                  const doctor =
                    v.doctorName || v.doctorUsername
                      ? `${v.doctorPrefix ? `${v.doctorPrefix}. ` : ""}${v.doctorName ?? v.doctorUsername}`
                      : note.doctorName || "—";
                  // Shown ONLY when the signer differs from the clinician who
                  // dictated — i.e. an adopted stranded draft (D-18). On every
                  // ordinary note the two are the same person and one name is the
                  // honest rendering; repeating it would just add noise.
                  const approvedBy =
                    v.approvedById && v.approvedById !== v.doctorId && v.approvedByName
                      ? `${v.approvedByPrefix ? `${v.approvedByPrefix}. ` : ""}${v.approvedByName}`
                      : null;
                  // Written for another doctor's patient (2026-11-14): name that doctor.
                  const forDoctor =
                    v.treatingDoctorId && v.treatingDoctorId !== v.doctorId && v.treatingName
                      ? `${v.treatingPrefix ? `${v.treatingPrefix}. ` : ""}${v.treatingName}`
                      : null;
                  return (
                    <li
                      key={v.id}
                      className="p-3 text-sm"
                    >
                      <div className="mb-1 flex flex-wrap items-center justify-between gap-2">
                        <span className="font-medium">
                          {v.visitDate ? dayFmt(v.visitDate) : "—"}
                          <span className="text-muted-foreground"> · {doctor}</span>
                          {forDoctor ? (
                            <span className="text-muted-foreground"> · for {forDoctor}&apos;s patient</span>
                          ) : null}
                          {approvedBy ? (
                            <span className="text-muted-foreground">
                              {" "}
                              · approved by {approvedBy}
                            </span>
                          ) : null}
                          {v.editedAt ? (
                            <span className="text-muted-foreground">
                              {" "}
                              · edited
                              {v.editedByName ? ` by ${v.editedByPrefix ? `${v.editedByPrefix}. ` : ""}${v.editedByName}` : ""}
                              {" "}on {dayFmt(v.editedAt)}
                            </span>
                          ) : null}
                        </span>
                        {v.status === "approved" && ((canEditSavedNotes && !note.imported) || canDeleteSavedNotes) ? (
                          <span className="flex items-center gap-1">
                            {canEditSavedNotes && !note.imported ? (
                              <EditSavedNoteButton visitId={v.id} medicineSuggestions={medicineList} />
                            ) : null}
                            {canDeleteSavedNotes ? <DeleteSavedNoteButton visitId={v.id} /> : null}
                          </span>
                        ) : null}
                        {/* A badge marks the EXCEPTION, never the norm. This list is
                            approved notes plus the viewer's own unsigned ones, so
                            "Approved" printed on almost every row said nothing and
                            cost the one thing a badge is for: a "Draft" two rows
                            down stopped being visible, because the eye gives up on a
                            column that always reads the same. Approved is now silent
                            — the date and the clinician already say what the row is,
                            and an adopted draft still names its signer beside them.
                            `transcribing` and `failed` reach only their own author
                            (ADR-020) and are named rather than lumped into "Draft":
                            a run that died is not a note awaiting a signature. */}
                        {note.imported ? (
                          <Badge variant="outline">Imported</Badge>
                        ) : v.status === "pending_approval" ? (
                          <Badge variant="warning">Waiting for {forDoctor ?? "the doctor"}&apos;s approval</Badge>
                        ) : v.status === "returned" ? (
                          <Badge variant="secondary">Sent back to you</Badge>
                        ) : v.status === "draft" ? (
                          <Badge variant="secondary">Draft</Badge>
                        ) : v.status === "transcribing" ? (
                          <Badge variant="secondary">Writing the note…</Badge>
                        ) : v.status === "failed" ? (
                          // `warning`, not `destructive`: the scribe workspace calls
                          // this same run retryable and words it the same way. A
                          // record the reader can fix with one click should not be
                          // the loudest thing on the page.
                          <Badge variant="warning">Scribe failed</Badge>
                        ) : null}
                      </div>
                      {v.hasAudio && !note.imported ? (
                        <DictationPlayer src={`/api/clinical/visit-audio/${v.id}`} className="mb-1.5" />
                      ) : null}
                      {note.imported && note.summary ? (
                        <p className="whitespace-pre-line">{note.summary}</p>
                      ) : null}
                      {note.chiefComplaint ? (
                        <p>
                          <span className="text-muted-foreground">Chief complaint: </span>
                          {note.chiefComplaint}
                        </p>
                      ) : null}
                      {note.diagnosis ? (
                        <p>
                          <span className="text-muted-foreground">Diagnosis: </span>
                          {note.diagnosis}
                        </p>
                      ) : null}
                      {note.clinicalNotes ? (
                        <p className="whitespace-pre-line">
                          <span className="text-muted-foreground">Clinical notes: </span>
                          {note.clinicalNotes}
                        </p>
                      ) : null}
                      {findings.length > 0 ? (
                        <p>
                          <span className="text-muted-foreground">Findings: </span>
                          {findings.join("; ")}
                        </p>
                      ) : null}
                      {performed.length > 0 ? (
                        <p>
                          <span className="text-muted-foreground">Treatment: </span>
                          {performed.join("; ")}
                        </p>
                      ) : null}
                      {(visitChangeMap[v.id]?.length ?? 0) > 0 ? (
                        <p>
                          <span className="text-muted-foreground">Chart changes: </span>
                          {visitChangeMap[v.id].join(" · ")}
                        </p>
                      ) : null}
                      {!note.chiefComplaint &&
                      !note.diagnosis &&
                      !note.clinicalNotes &&
                      !note.summary &&
                      findings.length === 0 &&
                      performed.length === 0 ? (
                        <p className="text-muted-foreground">Clinical note recorded.</p>
                      ) : null}
                    </li>
                  );
                })}
              </ol>
            )}
          </CardContent>
        </Card>
      ) : null}

      {canViewPrescriptions ? (
        <Card id="prescriptions" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Prescriptions</CardTitle>
            <CardDescription>
              The doctor&apos;s prescriptions, printed on the clinic&apos;s letterhead, and those from approved visit notes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PrescriptionsCard
              share={share}
              patientId={patient.id}
              typed={typedRx.map((t) => ({
                id: t.id,
                prescribedOn: t.prescribedOn,
                dateLabel: dateLabel(new Date(`${t.prescribedOn}T12:00:00`)),
                doctorId: t.doctorId,
                doctorName: t.doctorName,
                appointmentId: t.appointmentId,
                items: t.items,
                notes: t.notes,
                createdByName: t.createdByName,
                fromVisitNote: Boolean(t.visitId),
              }))}
              // A note whose medicines became a prescription is listed once, as that
              // prescription (with every option) — not again here (2026-10-24).
              generated={prescriptionVisits.filter((g) => !convertedVisits.has(g.visitId)).map((g) => ({
                visitId: g.visitId,
                dateLabel: g.date ? dayFmt(g.date) : "—",
                sortKey: g.date ? localYmd(g.date) : "0000-00-00",
                doctor: g.doctor,
                drugs: g.drugs,
              }))}
              doctors={rxDoctors.filter((d) => d.isActive).map((d) => ({ value: d.id, label: d.name }))}
              appointments={rxAppointments.map((a) => ({
                value: a.id,
                label: `${dateLabel(a.scheduledAt)} ${a.scheduledAt.toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}`,
                doctorId: a.doctorId,
              }))}
              defaults={{
                date: todayYmd,
                appointmentId: todaysAppt?.id ?? null,
                doctorId: todaysAppt?.doctorId ?? null,
              }}
              allergies={allergies}
              medicineSuggestions={medicineList}
              can={{ create: canCreatePrescriptions, edit: canEditPrescriptions, delete: canDeletePrescriptions }}
            />
          </CardContent>
        </Card>
      ) : null}

      {canViewClinical && clinicalRecord ? (
        <Card id="odontogram" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Odontogram</CardTitle>
            <CardDescription>The patient&apos;s current tooth chart.</CardDescription>
            <div className="flex flex-wrap items-center gap-x-5 gap-y-1">
            <PrintLinks
              href={`${backHref}/${patient.id}/chart-print`}
              papers={papers}
              single="Print chart"
              className="min-h-7"
            />
            <DownloadLink href={`${backHref}/${patient.id}/chart-print`} label="Download chart" className="min-h-7" />
            </div>
          </CardHeader>
          <CardContent>
            <PatientChartCard
              chart={currentChart}
              patientId={patient.id}
              modulesEnabled={modulesEnabled}
              canEdit={canEditClinical}
            />
          </CardContent>
        </Card>
      ) : null}

      {canViewClinical && clinicalRecord?.perio ? (
        <Card id="perio" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Periodontal chart</CardTitle>
            <CardDescription>
              Pocket depths, bleeding, mobility &amp; furcation. Latest exam.
            </CardDescription>
          </CardHeader>
          <CardContent>
            {perioTrend.length > 1 ? (
              <p className="mb-3 text-xs text-muted-foreground">
                BOP trend: {perioTrend.map((p) => `${p.bop}%`).join(" → ")}
              </p>
            ) : null}
            <PerioChartCard
              latest={latestPerio}
              patientId={patient.id}
              modulesEnabled={modulesEnabled}
              canEdit={canEditClinical}
            />
          </CardContent>
        </Card>
      ) : null}

      {canViewAttachments ? (
        <Card id="imaging" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Imaging &amp; documents</CardTitle>
            <CardDescription>X-rays, clinical photos, documents and consent forms.</CardDescription>
          </CardHeader>
          <CardContent>
            <AttachmentsCard
              attachments={imagingAttachments}
              patientId={patient.id}
              photoConsent={photoConsent}
              canUpload={canUploadAttachments}
              canDelete={canDeleteAttachments}
            />
          </CardContent>
        </Card>
      ) : null}

      {canViewPlans ? (
        <Card id="treatment-plans" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Treatment plans</CardTitle>
            <CardDescription>
              Multi-visit courses: priced, tooth-tagged, feed the visit bill when scheduled.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TreatmentPlansCard
              share={share}
              modulesEnabled={modulesEnabled}
              chart={currentChart}
              plans={plans}
              procedures={planProcedures}
              doctors={planDoctors}
              defaultDoctorId={planDefaultDoctorId}
              clinicName={clinicModulesRow?.name ?? null}
              templates={planTemplates}
              patientId={patient.id}
              estimateBase={`${backHref}/${patient.id}/estimate`}
              canCreate={canCreatePlans}
              canEdit={canEditPlans}
              canDelete={canDeletePlans}
            />
          </CardContent>
        </Card>
      ) : null}

      {canViewLab && labBundle ? (
        <Card id="lab-cases" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Lab cases</CardTitle>
            <CardDescription>Crowns, dentures &amp; appliances. Status → &ldquo;ready&rdquo; WhatsApp.</CardDescription>
          </CardHeader>
          <CardContent>
            <LabTrackerCard
              cases={labCaseRows}
              statuses={labStatuses}
              itemTypes={labItemTypes}
              patientId={patient.id}
              canCreate={canCreateLab}
              canEdit={canEditLab}
              canDelete={canDeleteLab}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card id="appointments" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Appointments</CardTitle>
          <CardDescription>
            {apptTotal} appointment{apptTotal === 1 ? "" : "s"}.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {appts.length === 0 ? (
            <EmptyState
              compact
              icon={CalendarDays}
              title="No appointments yet"
              description="Book one from the button above and it will be listed here."
            />
          ) : (
            <ul className="divide-y divide-border/60 rounded-lg border border-border/60">
              {appts.map((a) => (
                <li
                  key={a.id}
                  className="flex items-center justify-between gap-2 p-2.5 text-sm"
                >
                  <span>
                    {fmt(a.scheduledAt)}
                    <span className="text-muted-foreground">
                      {" · "}
                      {a.doctorName ?? a.doctorUsername ?? "Any doctor"}
                    </span>
                  </span>
                  <Badge variant={APPOINTMENT_STATUS_VARIANT[a.status] ?? "secondary"}>
                    {vocabularyLabel("appointment_statuses", a.status)}
                  </Badge>
                </li>
              ))}
            </ul>
          )}
          {apptTotal > 0 ? (
            <Pagination
              page={apptPage}
              pageSize={apptSize}
              total={apptTotal}
              basePath={`/clinic/patients/${patientId}`}
              searchParams={pagingParams}
              unit="appointment"
              pageParam="apptPage"
              sizeParam="apptSize"
              sizeOptions={APPOINTMENT_PAGE_SIZES}
            />
          ) : null}
        </CardContent>
      </Card>

      {canDelete ? (
        <Card id="danger" className="border-destructive/40 scroll-mt-32">
          <CardHeader>
            <CardTitle className="text-destructive">Danger zone</CardTitle>
            <CardDescription>
              Permanently delete this patient and all their appointments, visits and
              recalls. This cannot be undone.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DeletePatientButton patientId={patient.id} name={patient.fullName} />
          </CardContent>
        </Card>
      ) : null}

        </div>
      </div>

      {/* Mobile: a floating "create appointment" action (icon only), mirroring the
          list FABs. The header button covers desktop. */}
      {canBook && bookPath ? (
        <Link
          href={`${bookPath}?patientId=${patient.id}`}
          aria-label="Create appointment"
          className={cn(
            buttonVariants({ size: "icon" }),
            "fixed bottom-[calc(1.5rem+var(--bottom-bar-h,0px))] right-6 z-50 size-14 rounded-full shadow-lg sm:hidden",
          )}
        >
          <CalendarPlus className="size-6" aria-hidden="true" />
        </Link>
      ) : null}
    </div>
  );
}
