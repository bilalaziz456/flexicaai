import { getMyProfile } from "@/core/users/profile";
import { SectionsView, type ViewSection } from "@/core/ui/sections-view";
import { nextMrnLabel } from "@/core/patients/mrn-series";
import { requireWorkspace } from "@/core/auth/user";
import { getClinic } from "@/core/clinics/get-clinic";
import { getAccountManagerContact } from "@/core/clinics/account-manager";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import {
  AvatarForm,
  ProfileForm,
  PasswordForm,
} from "@/core/ui/account-forms";
import { PrintingForm } from "./printing-form";
import { PublicContactForm } from "./public-contact-form";
import { DiscountDefaultForm } from "./discount-default-form";
import { ConsultationDefaultForm } from "./consultation-default-form";
import { ItemPickersForm } from "./item-pickers-form";
import { itemPickerKeysAllowed, itemPickersOf } from "@/core/users/item-pickers";
import { can } from "@/core/auth/permissions";
import { discountDefaultOf } from "@/core/clinics/discount-default";
import { getThemeCookie } from "@/core/theme/server";
import { ThemeToggle } from "@/core/ui/theme-toggle";
import { MyDoctorProfileForm } from "./doctor-profile-form";
import { qualificationSuggestions, storedQualifications } from "@/core/users/doctor-profile";
import { doctorQualificationsFor, doctorTreatmentsFor, specialtyCatalogFor } from "@/config/modules";
import type { ModuleId } from "@/core/types/module";

function initialsOf(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase() ?? "")
    .join("");
}

/**
 * Settings — the signed-in user's own account: profile, picture and password.
 * In-panel (keeps the sidebar). Every clinic user manages their OWN account, so
 * this is not permission-gated; the actions are self-scoped (requireUser).
 */
export default async function ClinicSettingsPage() {
  const current = await requireWorkspace();
  const [u, theme] = await Promise.all([getMyProfile(current.id), getThemeCookie()]);
  if (!u) return null;

  const displayName = u.fullName ?? u.username;
  // Clinic-wide printing default — clinic admin only (an operational choice that
  // depends on the clinic's own printer).
  const clinic =
    current.role === "clinic_admin" && current.clinicId ? await getClinic(current.clinicId) : null;
  // Same gate as the clinic-wide sections below: who the clinic's commercial contact
  // is belongs with billing and printing, not on a receptionist's own account page.
  const contact = clinic ? await getAccountManagerContact(clinic.id) : null;

  // The sections, for the tablet's two panes and the phone's list (SectionsView). Each
  // id matches its card below; a card not rendered is not listed.
  // A doctor edits their own profile for patients here (PA-CL-4, owner 2026-12-08).
  const isDoctor = current.role === "doctor";
  const doctorClinic = isDoctor && current.clinicId ? await getClinic(current.clinicId) : null;
  const treatmentOptions = isDoctor
    ? doctorTreatmentsFor((doctorClinic?.modulesEnabled ?? []) as ModuleId[])
    : [];
  const specialtyCatalog = isDoctor
    ? specialtyCatalogFor((doctorClinic?.modulesEnabled ?? []) as ModuleId[])
    : [];
  const degreeSuggestions = isDoctor
    ? qualificationSuggestions(doctorQualificationsFor((doctorClinic?.modulesEnabled ?? []) as ModuleId[]))
    : [];

  // Search box or tick boxes for procedures / services — for whoever books or bills.
  const pickerKeys = itemPickerKeysAllowed({
    appointments: can(current, "appointments", "create") || can(current, "appointments", "edit"),
    invoices: can(current, "billing", "create") || can(current, "billing", "edit"),
  });

  const sections: ViewSection[] = [
    { id: "profile", title: "Profile", hint: "Name and contact" },
    { id: "picture", title: "Profile picture", hint: "Your photo" },
    ...(isDoctor
      ? [{ id: "patient-profile", title: "Profile for patients", hint: "Degrees, experience, languages" }]
      : []),
    { id: "appearance", title: "Appearance", hint: "Light, dark or system" },
    ...(pickerKeys.length > 0
      ? [{ id: "item-pickers", title: "Procedures & services", hint: "Search box or tick boxes" }]
      : []),
    { id: "password", title: "Password", hint: "Change your password" },
    ...(contact ? [{ id: "account-manager", title: "Account manager", hint: "Who looks after your account" }] : []),
  ];
  // The clinic-wide sections, which only a clinic admin gets (`clinic` is null otherwise).
  const clinicSections: ViewSection[] = clinic
    ? [
        { id: "clinic-details", title: "Clinic details", hint: "Name and contact on paper" },
        { id: "mrn", title: "Patient numbers (MRN)", hint: "How patient numbers look" },
        { id: "consultation-fee", title: "Consultation fee", hint: "Ticked on new appointments / invoices" },
        { id: "discounts", title: "Discounts", hint: "Who bears a new discount" },
        { id: "printing", title: "Printing", hint: "Paper sizes" },
      ]
    : [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">Settings</h1>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">Your profile, password and appearance.</p>
      </div>
      <SectionsView sections={[...sections, ...clinicSections]}>

      <Card id="picture">
        <CardHeader>
          <CardTitle>Profile picture</CardTitle>
          <CardDescription>Shown next to your name in the app.</CardDescription>
        </CardHeader>
        <CardContent>
          <AvatarForm
            initials={initialsOf(displayName)}
            hasAvatar={Boolean(u.avatarKey)}
            version={u.avatarKey ?? "none"}
          />
        </CardContent>
      </Card>

      <Card id="profile">
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Your name, title, contact number and email.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm
            prefix={u.prefix}
            fullName={u.fullName}
            email={u.email}
            phone={u.phone}
            phoneRequired={u.role === "super_admin"}
            username={u.username}
            usernameNote={
              current.role === "clinic_admin"
                ? undefined
                : "Your login username is managed by your clinic admin."
            }
          />
        </CardContent>
      </Card>

      {isDoctor ? (
        <Card id="patient-profile">
          <CardHeader>
            <CardTitle>Profile for patients</CardTitle>
            <CardDescription>
              What the FlexicaAI patient app will show about you. Your picture above is
              your photo there. Fee, hours and specialties are set by your clinic admin.
              {u.registrationNumber ? null : " Registration number not added."}
            </CardDescription>
          </CardHeader>
          <CardContent>
            <MyDoctorProfileForm
              profile={{
                qualifications: storedQualifications(u.qualifications),
                practisingSinceYear: u.practisingSinceYear,
                practisingSinceMonth: u.practisingSinceMonth,
                registrationBody: u.registrationBody,
                registrationNumber: u.registrationNumber,
                about: u.about,
                languages: u.languages,
                treatments: u.treatments,
                treatmentExtras: u.treatmentExtras,
              }}
              degreeSuggestions={degreeSuggestions}
              treatmentOptions={treatmentOptions}
              specialties={u.specialties ?? []}
              specialtyCatalog={specialtyCatalog}
            />
          </CardContent>
        </Card>
      ) : null}

      {/* Light / Dark / System lives here, not on the top bar (owner, 2026-12-03): it is
          chosen once, and it is personal, so it sits with the person's own settings. */}
      <Card id="appearance">
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Light, dark, or follow this device&apos;s setting. Saved to your account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeToggle initial={theme} labelled />
        </CardContent>
      </Card>

      {pickerKeys.length > 0 && u ? (
        <Card id="item-pickers">
          <CardHeader>
            <CardTitle>Procedures &amp; services</CardTitle>
            <CardDescription>
              How you pick procedures and services on an appointment and an invoice: a search box, or a tick box
              for each.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ItemPickersForm value={itemPickersOf(u.itemPickers)} keys={pickerKeys} />
          </CardContent>
        </Card>
      ) : null}

      <Card id="password">
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>Change your login password.</CardDescription>
        </CardHeader>
        <CardContent>
          <PasswordForm />
        </CardContent>
      </Card>

      {/* Who looks after this account on our side. The PERMANENT answer — the notice
          in the workspace announces a change and then expires, this stays. Without it
          a clinic that needed help three months after the change has nowhere to look. */}
      {contact ? (
        <Card id="account-manager">
          <CardHeader>
            <CardTitle>Account manager</CardTitle>
            <CardDescription>
              {contact.kind === "manager"
                ? "Your contact at FlexicaAI for anything about your account."
                : // Deliberately NOT "no account manager is assigned": one may well be,
                  // and simply have no contact details on file yet. The clinic cannot
                  // act on that distinction and should not be shown our internal gap.
                  "For anything about your account, reach us here."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-1">
            {contact.name ? <p className="font-medium">{contact.name}</p> : null}
            {contact.phone ? (
              <p>
                <a className="tabular-nums underline underline-offset-4" href={`tel:${contact.phone}`}>
                  {contact.phone}
                </a>
              </p>
            ) : null}
            {contact.email ? (
              <p>
                <a className="underline underline-offset-4" href={`mailto:${contact.email}`}>
                  {contact.email}
                </a>
              </p>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {clinic ? (
        <Card id="mrn">
          <CardHeader>
            <CardTitle>Patient numbers (MRN)</CardTitle>
            <CardDescription>
              Every new patient gets the next number in this series. Your account manager
              sets the series; ask them to change it.
            </CardDescription>
          </CardHeader>
          <CardContent className="text-sm">
            Next patient&apos;s MRN:{" "}
            <span className="font-mono font-medium">{nextMrnLabel(clinic)}</span>
          </CardContent>
        </Card>
      ) : null}

      {clinic ? (
        <Card id="clinic-details">
          <CardHeader>
            <CardTitle>Clinic details</CardTitle>
            <CardDescription>
              The address and opening hours patients are told when they ask on WhatsApp.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PublicContactForm
              address={clinic.publicAddress}
              hours={clinic.openingHours ?? null}
            />
          </CardContent>
        </Card>
      ) : null}

      {clinic ? (
        <Card id="consultation-fee">
          <CardHeader>
            <CardTitle>Consultation fee</CardTitle>
            <CardDescription>
              Whether a new appointment, and a new invoice, start with the doctor&apos;s consultation fee ticked.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <ConsultationDefaultForm
              value={{ appointment: clinic.consultationTickedOnAppointment, invoice: clinic.consultationTickedOnInvoice }}
            />
          </CardContent>
        </Card>
      ) : null}

      {clinic ? (
        <Card id="discounts">
          <CardHeader>
            <CardTitle>Discounts</CardTitle>
            <CardDescription>
              Who bears a new discount: the clinic, the doctor, or both.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <DiscountDefaultForm value={discountDefaultOf(clinic)} />
          </CardContent>
        </Card>
      ) : null}

      {clinic ? (
        <Card id="printing">
          <CardHeader>
            <CardTitle>Printing</CardTitle>
            <CardDescription>
              Which paper sizes your print screens offer, and which one opens first.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <PrintingForm
              paper={clinic.invoicePaper ?? "a4"}
              enabled={clinic.invoicePapersEnabled}
            />
          </CardContent>
        </Card>
      ) : null}
      </SectionsView>
    </div>
  );
}
