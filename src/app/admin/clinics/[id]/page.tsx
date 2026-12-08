import { getClinic } from "@/core/clinics/get-clinic";
import { nextMrnLabel } from "@/core/patients/mrn-series";
import { listAllClinicUsers } from "@/core/users/clinic-staff";
import Link from "next/link";
import { notFound } from "next/navigation";
import { EmptyState } from "@/core/ui/empty-state";
import { Breadcrumbs } from "@/core/ui/breadcrumbs";
import { Download, Upload, Users } from "lucide-react";
import { buttonVariants } from "@/core/ui/button";
import { cn } from "@/core/lib/utils";
import { SectionRail, type RailSection } from "@/core/ui/section-rail";
import { SPECIALTY_CATALOG } from "@/config/modules";
import { CLINIC_FEATURES } from "@/core/lib/features";
import { resourcesForClinic } from "@/core/auth/permissions";
import { requireAdminCapability } from "@/core/auth/user";
import { canAdmin, canManageBilling, canManageTeam, canSeeBilling, managesClinic } from "@/core/auth/admin-permissions";
import { getClinicBilling } from "@/core/admin/billing";
import { listInvoicesForClinic } from "@/core/admin/clinic-invoices";
import { isoDaysFromToday, localIsoDate } from "@/core/admin/invoice-status";
import { listAssignableTeam } from "@/core/admin/assignment";
import { Badge } from "@/core/ui/badge";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/core/ui/table";
import { ClinicSettingsForm } from "./clinic-settings-form";
import { ClinicLogoForm } from "./clinic-logo-form";
import { ClinicLetterheadForm } from "./clinic-letterhead-form";
import { ClinicLifecycle } from "./clinic-lifecycle";
import { ClinicAssignee } from "./clinic-assignee";
import { ImpersonateClinic } from "./impersonate-clinic";
import { ClinicContactForm } from "./clinic-contact-form";
import { ClinicBilling } from "./clinic-billing";
import { ClinicFees } from "./clinic-fees";
import { clinicHasBeenBilled } from "@/core/admin/billing";
import { getClinicFees } from "@/core/admin/clinic-fees";
import { ClinicCapabilities } from "./clinic-capabilities";
import { ClinicLogAccess } from "./clinic-log-access";
import { FlashToast } from "@/core/ui/toast";
import { ClinicAnalyticsDialog } from "./clinic-analytics-dialog";
import { ClinicPublicContact } from "./clinic-public-contact";
import { ClinicLocationForm } from "./clinic-location-form";
import { StaffActions } from "./staff-actions";
import { DeleteClinic } from "./delete-clinic";
import { getCityName, listCities } from "@/core/clinics/cities";
import { getPatientAppListing } from "@/core/clinics/patient-app";
import { PatientAppManager } from "@/core/ui/patient-app-manager";
import { setClinicPatientAppAdmin, setDoctorPatientAppAdmin } from "./patient-app-actions";

/** Super Admin: manage one clinic — toggle specialties, view its staff. */
export default async function ClinicDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; invoice?: string }>;
}) {
  const { id } = await params;
  // `created`: set by createClinicWithAdmin, which now lands here rather than on the
  // list. `invoice`: "Record payment" on the invoices page — the payment form opens
  // filled in for that invoice.
  const { created, invoice: invoiceParam } = await searchParams;

  const clinic = await getClinic(id);

  if (!clinic) notFound();

  // Viewing a clinic needs clinics:view (redirects otherwise).
  const admin = await requireAdminCapability("clinics:view");
  // Visibility scope: a non-full-access team member may only open clinics
  // assigned to them (owner + super_admin see all).
  if (!managesClinic(admin, clinic)) notFound();
  // Billing card: visible to billing VISIBILITY (owner/sales/billing/support), and
  // editable only with a billing manage action (sales sees it read-only).
  const showBilling = canSeeBilling(admin);
  const canManageBillingCard = canManageBilling(admin);
  const [billing, invoices] = showBilling
    ? await Promise.all([getClinicBilling(clinic.id), listInvoicesForClinic(clinic.id)])
    : [null, []];
  // One-time fees (training, implementation… 0152): their own permission, `fees:view`.
  const showFees = canAdmin(admin, "fees:view");
  const fees = showFees ? await getClinicFees(clinic.id) : null;
  // Serve the preview via a route (not a data URI) so the large image isn't a prop on
  // the server-action-using logo form. `v` busts the cache after an upload.
  const logo = clinic.logoKey
    ? `/api/admin/clinics/${clinic.id}/logo?v=${clinic.updatedAt.getTime()}`
    : null;
  const team = await listAssignableTeam();
  const patientApp = await getPatientAppListing(clinic.id);
  // The city list feeds the combobox; the name renders whatever this clinic already has.
  const [cityOptions, cityName] = await Promise.all([listCities(), getCityName(clinic.cityId)]);

  // Tenant-scoped: this clinic's staff only (byClinic = the isolation boundary).
  const staff = await listAllClinicUsers(id);

  // Mirrors the guards below, so the rail can never point at a card this admin
  // cannot see — the bug the patient record's rail was written to avoid.
  const railSections: RailSection[] = [
    { id: "subscription", label: "Subscription", group: "Account" },
    { id: "logo", label: "Logo", group: "Account" },
    { id: "letterhead", label: "Letterhead", group: "Account" },
    { id: "plan", label: "Plan & features", group: "Account" },
    ...(billing ? [{ id: "billing", label: "Billing", group: "Account" }] : []),
    ...(fees ? [{ id: "fees", label: "One-time fees", group: "Account" }] : []),
    { id: "manager", label: "Account manager", group: "Relationship" },
    { id: "contact", label: "Owner & contact", group: "Relationship" },
    { id: "public", label: "Patient-facing", group: "Relationship" },
    ...(patientApp?.enabled ? [{ id: "patient-app", label: "Patient app", group: "Relationship" }] : []),
    { id: "capabilities", label: "Capabilities", group: "Access" },
    { id: "log-access", label: "Activity-log access", group: "Access" },
    { id: "staff", label: "Staff", group: "Access" },
    { id: "danger", label: "Danger zone", group: "Danger" },
  ];

  return (
    <div className="space-y-6">
      <FlashToast message={created ? "Clinic created." : null} />
      <div>
        <Breadcrumbs items={[{ label: "Clinics", href: "/admin" }, { label: clinic.name }]} />
        <div className="mt-2 flex flex-wrap items-center justify-between gap-3">
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">{clinic.name}</h1>
          <div className="flex flex-wrap items-center gap-2">
            <ClinicAnalyticsDialog clinicId={clinic.id} />
            {canAdmin(admin, "import:create") ? (
              <Link
                href={`/admin/clinics/${clinic.id}/import`}
                title="Upload this clinic's records from a CSV or Excel file"
                className={cn(buttonVariants({ variant: "outline" }))}
              >
                <Upload aria-hidden="true" />
                Import data
              </Link>
            ) : null}
            <a
              href={`/api/admin/clinics/${clinic.id}/export`}
              title="Downloads this clinic's records as a JSON file"
              className={cn(buttonVariants({ variant: "outline" }))}
            >
              <Download aria-hidden="true" />
              Export data
            </a>
          </div>
        </div>
      </div>

      <div className="grid gap-6 lg:grid-cols-[13rem_minmax(0,1fr)] lg:items-start">
        <SectionRail sections={railSections} />
        <div className="min-w-0 space-y-6">

      <Card id="subscription" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Subscription & access</CardTitle>
          <CardDescription>
            Control whether this clinic can use the app. Suspending, cancelling or an
            expired trial locks out all its staff immediately.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ClinicLifecycle
            clinicId={clinic.id}
            status={clinic.status}
            trialEndsAt={clinic.trialEndsAt ? clinic.trialEndsAt.toISOString() : null}
            canPause={canManageTeam(admin)}
            canStartTrial={clinic.status === "active" && !(await clinicHasBeenBilled(clinic.id))}
            defaultTrialEnd={
              clinic.status === "trial" && clinic.trialEndsAt && clinic.trialEndsAt > new Date()
                ? localIsoDate(clinic.trialEndsAt)
                : isoDaysFromToday(30)
            }
            minTrialEnd={isoDaysFromToday(1)}
            trialNoticeEnabled={clinic.trialNoticeEnabled}
            canToggleTrialNotice
          />
          <div className="mt-4 border-t pt-4">
            <ImpersonateClinic clinicId={clinic.id} />
          </div>
        </CardContent>
      </Card>

      <Card id="logo" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Logo</CardTitle>
          <CardDescription>
            Printed at the top of this clinic&apos;s invoices and receipts.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ClinicLogoForm clinicId={clinic.id} logo={logo} />
        </CardContent>
      </Card>

      <Card id="letterhead" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Letterhead</CardTitle>
          <CardDescription>
            The clinic&apos;s own letterhead, that typed prescriptions are printed on.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ClinicLetterheadForm
            clinicId={clinic.id}
            hasLetterhead={Boolean(clinic.letterheadKey)}
            margins={{
              top: clinic.letterheadTopMm,
              bottom: clinic.letterheadBottomMm,
              left: clinic.letterheadLeftMm,
              right: clinic.letterheadRightMm,
            }}
            version={clinic.updatedAt.getTime()}
          />
        </CardContent>
      </Card>

      <Card id="plan" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Plan &amp; features</CardTitle>
          <CardDescription>
            Name, specialties, the optional features included for this clinic, and its
            configuration: what the clinic <span className="font-medium">has</span>.
            Access control (who can do what) is below.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ClinicSettingsForm
            clinicId={clinic.id}
            name={clinic.name}
            catalog={SPECIALTY_CATALOG}
            features={CLINIC_FEATURES}
            modulesEnabled={clinic.modulesEnabled}
            featuresEnabled={clinic.featuresEnabled}
            trashRetentionDays={clinic.trashRetentionDays}
            whatsappPhoneNumberId={clinic.whatsappPhoneNumberId}
            whatsappDisplayNumber={clinic.whatsappDisplayNumber}
            whatsappSenderName={clinic.whatsappSenderName}
            nextMrn={nextMrnLabel(clinic)}
          />
        </CardContent>
      </Card>

      {billing ? (
        <Card id="billing" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Billing</CardTitle>
            <CardDescription>
              Subscription price, paid-through date and carried-forward balance. Recording
              a payment extends paid-through, and overdue past grace flips the clinic to
              past-due (locking staff out).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ClinicBilling
              clinicId={clinic.id}
              monthlyPrice={billing.clinic.monthlyPrice}
              billingCycle={billing.clinic.billingCycle}
              graceDays={billing.clinic.graceDays}
              commitmentAt={billing.clinic.commitmentAt ? billing.clinic.commitmentAt.toISOString() : null}
              commitmentNote={billing.clinic.commitmentNote}
              balance={{
                billingStatus: billing.balance.billingStatus,
                paidThrough: billing.balance.paidThrough.toISOString(),
                monthsPaid: billing.balance.monthsPaid,
                totalPaid: billing.balance.totalPaid,
                accrued: billing.balance.accrued,
                owed: billing.balance.owed,
                credit: billing.balance.credit,
                daysRemaining: billing.balance.daysRemaining,
                daysOverdue: billing.balance.daysOverdue,
              }}
              payments={billing.payments.map((p) => ({
                id: p.id,
                amount: p.amount,
                kind: p.kind,
                method: p.method,
                reference: p.reference,
                monthsCovered: p.monthsCovered,
                note: p.note,
                occurredAt: p.occurredAt.toISOString(),
                recordedByName: p.recordedByName,
                invoiceId: p.invoiceId,
                feeAmount: p.feeAmount,
                discountOfInvoiceId: p.discountOfInvoiceId,
              }))}
              invoices={invoices.map((i) => ({
                id: i.id,
                label: i.label,
                periodStart: i.periodStart,
                periodEnd: i.periodEnd,
                dueOn: i.dueOn,
                // What the clinic owes on it — tax included.
                amount: i.total,
                paid: i.paid,
              }))}
              today={localIsoDate(new Date())}
              prefillInvoiceId={invoices.some((i) => i.id === invoiceParam) ? invoiceParam : undefined}
              canLinkPayments={canAdmin(admin, "billing:edit")}
              canManage={canManageBillingCard}
              paymentNoticeEnabled={clinic.paymentNoticeEnabled}
              paymentReminderDays={clinic.paymentReminderDays}
              canToggleNotice
              feesOwed={fees?.owed ?? 0}
            />
          </CardContent>
        </Card>
      ) : null}

      {fees ? (
        <Card id="fees" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>One-time fees</CardTitle>
            <CardDescription>
              Training, implementation and other one-off charges: what this clinic was charged
              and what it has paid. Owed on top of the subscription, never counted as months paid.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ClinicFees
              clinicId={clinic.id}
              fees={fees.fees.map((f) => ({
                id: f.id,
                label: f.label,
                amount: f.amount,
                chargedOn: f.chargedOn,
                createdByName: f.createdByName,
                invoiceLabel: f.invoiceLabel,
                paid: f.paid,
                owed: f.owed,
              }))}
              charged={fees.charged}
              paid={fees.paid}
              owed={fees.owed}
              today={localIsoDate(new Date())}
              canCreate={canAdmin(admin, "fees:create")}
              canDelete={canAdmin(admin, "fees:delete")}
            />
          </CardContent>
        </Card>
      ) : null}

      <Card id="manager" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Account manager</CardTitle>
          <CardDescription>
            The team member who owns this clinic on our side, for &ldquo;my clinics&rdquo; and
            payment-due / follow-up updates.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ClinicAssignee
            clinicId={clinic.id}
            assignedTo={team.some((m) => m.id === clinic.assignedTo) ? clinic.assignedTo : null}
            team={team}
            // Has the clinic been told about the assignment it currently has? That is
            // exactly `assigned_at IS NULL` inverted, so the tick can show what is
            // actually stored instead of resetting itself on every page load.
            announced={clinic.assignedAt !== null}
          />
        </CardContent>
      </Card>

      <Card id="contact" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Owner &amp; contact</CardTitle>
          <CardDescription>
            Who owns this clinic and how to reach them, where it is, its data region
            and timezone, plus private internal notes.
          </CardDescription>
          {/* A clinic made before the city was required (PA-CL-8) is filled in once,
              here; the patient app cannot list it in any city search until then. */}
          {clinic.cityId === null ? (
            <p className="text-sm text-destructive">No city set — required. Patients cannot find this clinic by city until it is.</p>
          ) : null}
        </CardHeader>
        <CardContent>
          <ClinicContactForm
            cityOptions={cityOptions}
            clinicId={clinic.id}
            contact={{
              ownerName: clinic.ownerName,
              ownerEmail: clinic.ownerEmail,
              ownerPhone: clinic.ownerPhone,
              country: clinic.country,
              province: clinic.province,
              city: cityName,
              address: clinic.address,
              region: clinic.region,
              timezone: clinic.timezone,
              notes: clinic.notes,
            }}
          />
        </CardContent>
      </Card>

      <Card id="public" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Patient-facing details</CardTitle>
          <CardDescription>
            What a patient is told over WhatsApp when they ask where the clinic is or
            when it opens. Distinct from the billing address above, which prints on our
            invoices to them. The clinic can change these itself; set them here so the
            answers work from their first day.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ClinicPublicContact
            clinicId={clinic.id}
            address={clinic.publicAddress}
            hours={clinic.openingHours}
            readOnly={!canAdmin(admin, "clinics:edit")}
          />
          <div className="mt-6 border-t pt-5">
            <ClinicLocationForm
              clinicId={clinic.id}
              latitude={clinic.latitude}
              longitude={clinic.longitude}
              readOnly={!canAdmin(admin, "clinics:edit")}
            />
          </div>
        </CardContent>
      </Card>

      {/* Patient app (owner, 2026-12-09): whether patients can find this clinic and
          each doctor. The clinic admin sets the same switches on /clinic/patient-app.
          Shown only once the clinic has the Patient app feature (Plan & features). */}
      {patientApp?.enabled ? (
        <div id="patient-app" className="scroll-mt-32">
          <PatientAppManager
            clinicName={clinic.name}
            listing={patientApp}
            canEdit={canAdmin(admin, "clinics:edit")}
            doctorHref={null}
            setClinic={setClinicPatientAppAdmin.bind(null, clinic.id)}
            setDoctor={setDoctorPatientAppAdmin.bind(null, clinic.id)}
          />
        </div>
      ) : null}

      <div className="space-y-4">
        <div>
          <h2 className="text-lg font-semibold">Access control</h2>
          <p className="text-sm text-muted-foreground">
            The ceiling on what this clinic&apos;s staff can <span className="font-medium">do</span>{" "}
            and <span className="font-medium">see</span>, independent of the plan features above.
          </p>
        </div>

        <Card id="capabilities" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Capabilities</CardTitle>
            <CardDescription>
              Which actions this clinic&apos;s staff may perform. Disabling one turns off
              that button for every user here (the ceiling their own per-user permissions
              sit within).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ClinicCapabilities
              clinicId={clinic.id}
              resources={resourcesForClinic(clinic.featuresEnabled)}
              capabilities={clinic.capabilities}
            />
          </CardContent>
        </Card>

        <Card id="log-access" className="scroll-mt-32">
          <CardHeader>
            <CardTitle>Activity-log access</CardTitle>
            <CardDescription>
              Which parts of the audit log the clinic admin can see on their Logs page.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ClinicLogAccess clinicId={clinic.id} logAccess={clinic.logAccess} />
          </CardContent>
        </Card>
      </div>

      <Card id="staff" className="scroll-mt-32">
        <CardHeader>
          <CardTitle>Staff</CardTitle>
          <CardDescription>
            {staff.length} account{staff.length === 1 ? "" : "s"}. The clinic
            admin adds doctors and receptionists from their own panel.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {staff.length === 0 ? (
            <EmptyState
              compact
              icon={Users}
              title="No staff accounts yet"
              description="The clinic admin adds doctors and receptionists from their own panel — you do not create them here."
            />
          ) : (
            <>
              {/* Desktop: full table. */}
              <div className="hidden md:block">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Name</TableHead>
                      <TableHead>Username</TableHead>
                      <TableHead>Role</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {staff.map((u) => (
                      <TableRow key={u.id}>
                        <TableCell className="font-medium">
                          {u.fullName ?? "—"}
                        </TableCell>
                        <TableCell>{u.username}</TableCell>
                        <TableCell>
                          <Badge variant="secondary">{u.role}</Badge>
                        </TableCell>
                        <TableCell>
                          {u.isActive ? (
                            "Active"
                          ) : (
                            <span className="text-muted-foreground">Disabled</span>
                          )}
                        </TableCell>
                        <TableCell>
                          <StaffActions
                            userId={u.id}
                            username={u.username}
                            fullName={u.fullName}
                            isActive={u.isActive}
                          />
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </div>

              {/* Mobile: stacked cards — no horizontal scroll; icon-only actions. */}
              <ul className="divide-y divide-border/60 rounded-lg border border-border/60 md:hidden">
                {staff.map((u) => (
                  <li key={u.id} className="space-y-2 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-medium">{u.fullName ?? "—"}</span>
                      <Badge variant="secondary">{u.role}</Badge>
                    </div>
                    <div className="text-sm text-muted-foreground">
                      @{u.username} · {u.isActive ? "Active" : "Disabled"}
                    </div>
                    <StaffActions
                      userId={u.id}
                      username={u.username}
                      fullName={u.fullName}
                      isActive={u.isActive}
                    />
                  </li>
                ))}
              </ul>
            </>
          )}
        </CardContent>
      </Card>

      <Card id="danger" className="scroll-mt-32 border-destructive/40">
        <CardHeader>
          <CardTitle className="text-destructive">Danger zone</CardTitle>
          <CardDescription>
            Permanently delete this clinic and all its data: staff, patients,
            appointments, visits and recalls. This cannot be undone.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <DeleteClinic clinicId={clinic.id} clinicName={clinic.name} />
        </CardContent>
      </Card>

        </div>
      </div>
    </div>
  );
}
