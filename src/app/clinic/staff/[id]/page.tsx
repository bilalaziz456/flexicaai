import { getClinic } from "@/core/clinics/get-clinic";
import { openClinicResetRequest } from "@/core/auth/reset-requests";
import { ResetRequestNotice } from "@/core/ui/reset-request-notice";
import { formatDateTime12h } from "@/core/lib/date-time";
import { countryCodeForClinic, describeSavedNationalId } from "@/core/users/national-id";
import type { ModuleId } from "@/core/types/module";
import {
  doctorQualificationsFor,
  doctorSpecialtiesFor,
  doctorTreatmentsFor,
  specialtyCatalogFor,
} from "@/config/modules";
import {
  missingForPatientApp,
  qualificationSuggestions,
  storedQualifications,
} from "@/core/users/doctor-profile";
import { AvatarForm } from "@/core/ui/account-forms";
import { staffInitials } from "@/core/types/auth";
import { specialtySuggestions, formatSpecialties } from "@/core/users/doctor-specialties";
import { assertNotLastAdmin, getClinicStaffMember, listClinicSpecialties } from "@/core/users/clinic-staff";
import { listUpcomingLeaves } from "@/core/appointments/availability";
import { notFound } from "next/navigation";
import { Ban, CalendarClock, CalendarOff, Percent, RotateCcw, ShieldCheck, Stethoscope } from "lucide-react";
import { requireWorkspace } from "@/core/auth/user";
import {
  dismissStaffResetRequest,
  removeStaffAvatar,
  resetStaffPassword,
  setStaffActive,
  uploadStaffAvatar,
} from "@/app/clinic/actions";
import { DoctorLeaves } from "@/app/clinic/schedule/doctor-leaves";
import { getBookingProcedures } from "@/core/appointments/procedures";
import { getDoctorActivity } from "@/core/users/doctor-activity";
import { resolveActivityRange } from "@/core/users/activity-range";
import { DEFAULT_ACTIVITY_PERIOD } from "@/core/users/activity-periods";
import { DoctorActivityCard } from "./doctor-activity-card";
import { countOpenDrafts } from "@/core/clinical/drafts";
import { getDoctorProcedureOverrides } from "@/core/appointments/share-config";
import { CLINIC_STAFF_ROLES } from "@/core/types/auth";
import {
  defaultPermissionsForRole,
  grantableResourcesForClinic,
} from "@/core/auth/permissions";
import { PermissionsGrid } from "./permissions-grid";
import { BackLink } from "@/core/ui/back-link";
import { Badge } from "@/core/ui/badge";
import { Button } from "@/core/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import { ViewLogger } from "@/core/ui/view-logger";
import { vocabularyLabel } from "@/core/db/vocabulary-cache";
import {
  DeleteStaffButton,
  DoctorSharesForm,
  NotesApprovalForm,
  EditStaffForm,
  ResetPasswordForm,
  SetUpLoginForm,
} from "./staff-admin";

/**
 * Clinic Admin: open a staff member and manage everything in one place — edit
 * profile, (doctors) working hours + daily cap + fee, reset password, suspend/
 * reactivate, and delete. Clinic-scoped, any clinic role including a peer admin —
 * except that the LAST active admin cannot be suspended or deleted.
 */
export default async function StaffDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const viewer = await requireWorkspace("staff");
  const { clinicId } = viewer;
  // Viewing is `staff:view`; managing (edit / permissions / password / suspend /
  // delete) is clinic-admin-only — a manager can't escalate their own access.
  const isAdmin = viewer.role === "clinic_admin";
  const { id } = await params;

  const member = await getClinicStaffMember(clinicId, id);

  // Clinic-scoped, and only roles a clinic admin may manage (which now includes
  // clinic_admin — admins are peers). A super_admin id still 404s here.
  if (!member || !(CLINIC_STAFF_ROLES as readonly string[]).includes(member.role)) {
    notFound();
  }

  const label = member.fullName ?? member.username;
  // "I forgot my password", waiting for a clinic admin (owner, 2026-12-14). A clinic
  // admin's own request goes to the account manager, never to their fellow admins.
  const resetRequest = isAdmin && member.hasLogin ? await openClinicResetRequest(clinicId, member.id) : null;

  // Admins are peers and can manage each other — but the clinic must never be left
  // with none, so the last active admin's suspend and delete controls are withheld.
  // Computed here, once, because two cards below branch on it.
  const isLastAdmin =
    member.role === "clinic_admin" &&
    Boolean(await assertNotLastAdmin(clinicId, member.id, "delete"));

  // Permission grid inputs: the resources this clinic can use, and the member's
  // effective permissions (their overrides, or the role defaults when unset).
  const clinic = await getClinic(clinicId);
  const permResources = grantableResourcesForClinic(clinic?.featuresEnabled, clinic?.capabilities);
  const roleDefaults = defaultPermissionsForRole(member.role);
  // The Specialties field's suggestions: this clinic's own names first.
  const specialtyOptions =
    isAdmin && member.role === "doctor"
      ? specialtySuggestions(
          await listClinicSpecialties(clinicId),
          doctorSpecialtiesFor((clinic?.modulesEnabled ?? []) as ModuleId[]),
        )
      : [];
  const effectivePermissions = member.permissions ?? roleDefaults;

  // Profile for patients (PA-CL-4). The jsonb is read through its schema, never trusted.
  const isDoctor = member.role === "doctor";
  const qualifications = storedQualifications(member.qualifications);
  const hasPhoto = Boolean(member.avatarKey);
  const profileMissing = isDoctor
    ? missingForPatientApp({
        specialties: member.specialties,
        qualifications,
        practisingSinceYear: member.practisingSinceYear,
        hasPhoto,
        hasNationalId: member.hasNationalId,
      })
    : [];
  const degreeSuggestions =
    isAdmin && isDoctor
      ? qualificationSuggestions(doctorQualificationsFor((clinic?.modulesEnabled ?? []) as ModuleId[]))
      : [];

  // What this doctor has been doing, for the activity card. Clinic admin only —
  // a manager holding `staff:view` can open this page, and one colleague's output
  // is not something the viewing permission was granted for.
  //
  // The opening window is three months: long enough that a quiet fortnight does not
  // read as a collapse, short enough to describe what is happening NOW. The reader
  // widens it from the card; this render is what they see before touching anything,
  // so it is done on the SERVER rather than fetched after paint.
  const activityRange = resolveActivityRange(DEFAULT_ACTIVITY_PERIOD);
  const activity =
    isAdmin && member.role === "doctor"
      ? await getDoctorActivity(clinicId, member.id, activityRange)
      : null;

  // Current + upcoming leave for doctors.
  const now = new Date();
  const p = (n: number) => String(n).padStart(2, "0");
  const today = `${now.getFullYear()}-${p(now.getMonth() + 1)}-${p(now.getDate())}`;
  const leaves =
    member.role === "doctor"
      ? await listUpcomingLeaves(clinicId, today, { doctorId: member.id })
      : [];

  // Revenue-share config inputs (doctors only): the clinic's priced procedures for
  // per-procedure rate overrides (empty unless the `sales` feature is on) and this
  // doctor's existing overrides.
  const shareProcedures =
    isAdmin && member.role === "doctor"
      ? await getBookingProcedures(clinicId)
      : [];
  const shareOverrides =
    isAdmin && member.role === "doctor"
      ? await getDoctorProcedureOverrides(clinicId, member.id)
      : [];
  const overrideMap: Record<string, number> = {};
  for (const o of shareOverrides) overrideMap[o.procedureId] = o.sharePct;

  return (
    <div className="space-y-6">
      <ViewLogger
        entity="staff"
        entityId={member.id}
        summary={`Viewed staff member ${label}`}
      />
      <div>
        <BackLink href="/clinic/staff">
          Back to team
        </BackLink>
        <div className="mt-2 flex flex-wrap items-center gap-3">
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">{label}</h1>
          <Badge variant="secondary">{vocabularyLabel("user_roles", member.role)}</Badge>
          {member.isActive ? (
            <Badge variant="outline">Active</Badge>
          ) : (
            <Badge variant="destructive">Suspended</Badge>
          )}
        </div>
        {member.role === "doctor" && member.specialties.length > 0 ? (
          <p className="mt-1 text-sm text-muted-foreground">{formatSpecialties(member.specialties)}</p>
        ) : null}
        {isDoctor ? (
          <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
            {profileMissing.length > 0 ? (
              <Badge variant="outline">Profile incomplete: add {profileMissing.join(", ")}</Badge>
            ) : member.showInPatientApp ? (
              <Badge variant="outline">Shown in the patient app</Badge>
            ) : (
              <Badge variant="outline">Not shown in the patient app</Badge>
            )}
            {member.registrationNumber ? null : (
              <span className="text-muted-foreground">Registration number not added</span>
            )}
          </div>
        ) : null}
      </div>

      {resetRequest ? (
        <ResetRequestNotice
          name={label}
          when={formatDateTime12h(resetRequest.at)}
          resetAction={resetStaffPassword.bind(null, member.id)}
          dismissAction={dismissStaffResetRequest.bind(null, member.id)}
        />
      ) : null}

      {!isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>Details</CardTitle>
            <CardDescription>
              Read-only: ask a clinic admin to make changes.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <dl className="grid gap-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-muted-foreground">Username</dt>
                <dd>@{member.username}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Role</dt>
                <dd>{vocabularyLabel("user_roles", member.role)}</dd>
              </div>
              <div>
                <dt className="text-muted-foreground">Status</dt>
                <dd>{member.isActive ? "Active" : "Suspended"}</dd>
              </div>
              {member.role === "doctor" && member.fee > 0 ? (
                <div>
                  <dt className="text-muted-foreground">Consultation fee</dt>
                  <dd>Rs {new Intl.NumberFormat("en-PK").format(member.fee)}</dd>
                </div>
              ) : null}
            </dl>
          </CardContent>
        </Card>
      ) : null}

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle>Photo</CardTitle>
            <CardDescription>
              {isDoctor
                ? "The doctor's picture in the app — and the photo patients see on their profile. They can also change it themselves in Settings."
                : "Shown next to their name in the app. They can also change it themselves in Settings."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <AvatarForm
              initials={staffInitials(member.fullName, member.username)}
              hasAvatar={hasPhoto}
              version={member.avatarKey ?? "none"}
              upload={uploadStaffAvatar.bind(null, member.id)}
              remove={removeStaffAvatar.bind(null, member.id)}
              imageUrl={`/api/staff/${member.id}/avatar`}
              savedMessage="Photo updated."
            />
          </CardContent>
        </Card>
      ) : null}

      {isAdmin ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              {member.role === "doctor" ? (
                <CalendarClock
                  className="size-5 text-muted-foreground"
                  aria-hidden="true"
                />
              ) : null}
              Details
            </CardTitle>
            <CardDescription>
              {member.role === "doctor"
                ? "Name, mobile, login, working hours, daily cap, fee and profile for patients. Saved together."
                : "Name, mobile number and login username."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <EditStaffForm
              userId={member.id}
              prefix={member.prefix}
              fullName={member.fullName}
              username={member.username}
              phone={member.phone}
              role={member.role}
              availability={member.availability}
              dailyLimit={member.dailyLimit}
              fee={member.fee}
              flexibleHours={member.flexibleHours}
              specialties={member.specialties}
              specialtyOptions={specialtyOptions}
              profile={{
                qualifications,
                practisingSinceYear: member.practisingSinceYear,
                practisingSinceMonth: member.practisingSinceMonth,
                registrationBody: member.registrationBody,
                registrationNumber: member.registrationNumber,
                about: member.about,
                languages: member.languages,
                treatments: member.treatments,
                treatmentExtras: member.treatmentExtras,
              }}
              degreeSuggestions={degreeSuggestions}
              nationalIdCountry={member.nationalIdCountry ?? countryCodeForClinic(clinic?.country)}
              savedNationalId={describeSavedNationalId(member.nationalIdCountry, member.nationalIdMasked)}
              treatmentOptions={doctorTreatmentsFor((clinic?.modulesEnabled ?? []) as ModuleId[])}
              specialtyCatalog={specialtyCatalogFor((clinic?.modulesEnabled ?? []) as ModuleId[])}
            />
          </CardContent>
        </Card>
      ) : null}

      {activity ? (
        <DoctorActivityCard
          doctorId={member.id}
          initial={activity}
          initialFrom={activityRange.from}
          initialTo={activityRange.to}
        />
      ) : null}

      {isAdmin && member.role === "doctor" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <CalendarOff className="size-5 text-muted-foreground" aria-hidden="true" />
              Leave &amp; vacation
            </CardTitle>
            <CardDescription>
              Mark days off. Appointments in the range are cancelled and no new
              bookings are allowed on those days.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DoctorLeaves doctorId={member.id} leaves={leaves} />
          </CardContent>
        </Card>
      ) : null}

      {isAdmin && member.role === "doctor" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Stethoscope className="size-5 text-muted-foreground" aria-hidden="true" />
              Clinical notes
            </CardTitle>
            <CardDescription>
              Who checks the notes written for this doctor&apos;s patients.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <NotesApprovalForm userId={member.id} notesNeedApproval={member.notesNeedApproval} />
          </CardContent>
        </Card>
      ) : null}

      {isAdmin && member.role === "doctor" ? (
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              <Percent className="size-5 text-muted-foreground" aria-hidden="true" />
              Revenue share
            </CardTitle>
            <CardDescription>
              The doctor&apos;s cut of the consultation fee and of procedures, with
              optional per-procedure rates. Used to split each completed visit
              between the doctor and the clinic.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DoctorSharesForm
              userId={member.id}
              consultationSharePct={member.consultationSharePct}
              procedureSharePct={member.procedureSharePct}
              discountNeedsApproval={member.discountNeedsApproval}
              procedures={shareProcedures}
              initialOverrides={overrideMap}
            />
          </CardContent>
        </Card>
      ) : null}

      {isAdmin ? (
        <>
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            <ShieldCheck className="size-5 text-muted-foreground" aria-hidden="true" />
            Permissions
          </CardTitle>
          <CardDescription>
            {/* The WHOLE sentence is one expression on purpose. Mixing `{expr}` with
                adjacent JSX text drops the space between them — the original
                `{member.role} can do` rendered as "clinic_admincan do", and moving
                the interpolation just moved the join to "can do.Tick". One string
                has no boundary to lose. the database's label also keeps the enum slug off
                the screen. */}
            {`What this ${vocabularyLabel("user_roles", member.role).toLowerCase()} can do. Tick View / Create / Edit / Delete per module. View is required for the others. Starts from the role's defaults until you change it.`}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PermissionsGrid
            userId={member.id}
            resources={permResources}
            initial={effectivePermissions}
            roleDefaults={roleDefaults}
          />
        </CardContent>
      </Card>

      {member.hasLogin ? (
        <Card>
          <CardHeader>
            <CardTitle>Password</CardTitle>
            <CardDescription>
              Set a temporary password. They must change it at next login.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ResetPasswordForm userId={member.id} />
          </CardContent>
        </Card>
      ) : (
        // Added without a login (an imported doctor, owner 2026-12-12).
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2">
              Login <Badge variant="warning">No login yet</Badge>
            </CardTitle>
            <CardDescription>
              {label} cannot sign in yet. Choose their username and a temporary password; they
              set their own the first time they sign in.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <SetUpLoginForm userId={member.id} suggestedUsername={member.username} />
          </CardContent>
        </Card>
      )}

      <Card>
        <CardHeader>
          <CardTitle>Account access</CardTitle>
          <CardDescription>
            {isLastAdmin
              ? "This is the clinic's only active admin. Add another admin before suspending or deleting this account — otherwise nobody can reach the team or settings."
              : member.isActive
                ? "Suspend to block sign-in and end active sessions immediately."
                : "This account is suspended. Reactivate to restore access."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          {/* Hidden rather than disabled-with-a-tooltip: there is nothing the admin
              can do here until they add a second admin, and the server refuses it
              anyway. `setStaffActive` returns void, so a refusal has nowhere to
              render — the control must not be offered in the first place. */}
          {isLastAdmin ? (
            <p className="text-sm text-muted-foreground">
              Suspending is unavailable while this is the last admin.
            </p>
          ) : (
            <form action={setStaffActive.bind(null, member.id, !member.isActive)}>
              <Button type="submit" variant="outline">
                {member.isActive ? (
                  <>
                    <Ban className="size-4" aria-hidden="true" /> Suspend
                  </>
                ) : (
                  <>
                    <RotateCcw className="size-4" aria-hidden="true" /> Reactivate
                  </>
                )}
              </Button>
            </form>
          )}
        </CardContent>
      </Card>

      {/* The whole card goes when this is the last admin — deleting them would leave
          the clinic unable to reach staff or settings at all, and only the super
          admin could undo it. The action refuses too; this stops the offer. */}
      {isLastAdmin ? null : (
        <Card className="border-destructive/40">
          <CardHeader>
            <CardTitle className="text-destructive">Danger zone</CardTitle>
            <CardDescription>
              Permanently delete this staff member. Visit history is kept, and their
              sessions end immediately. This cannot be undone.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DeleteStaffButton
              userId={member.id}
              label={label}
              openDrafts={await countOpenDrafts(clinicId, member.id)}
            />
          </CardContent>
        </Card>
      )}
        </>
      ) : null}
    </div>
  );
}
