"use server";

import { closeResetRequests, dismissClinicResetRequest } from "@/core/auth/reset-requests";
import {
  PROFILE_CONFLICT_MESSAGE,
  personFactDifferences,
  theirValuesFor,
  type PersonFacts,
  type ProfileConflict,
} from "@/core/users/doctor-profile-match";
import { parseDoctorSpecialties } from "@/core/users/doctor-specialties";
import {
  parseDoctorProfile,
  storedQualifications,
  type DoctorProfileValues,
  type DoctorQualification,
} from "@/core/users/doctor-profile";
import { checkAvatarFile } from "@/core/users/avatar-file";
import type { DoctorTreatment } from "@/core/users/doctor-treatments";
import { getClinic } from "@/core/clinics/get-clinic";
import { doctorTreatmentsFor } from "@/config/modules";
import type { ModuleId } from "@/core/types/module";
import { report } from "@/core/observability";
import { NATIONAL_ID_REQUIRED, OFFERED_NATIONAL_ID_CODES, parseNationalId } from "@/core/users/national-id";
import {
  NationalIdSecretMissingError,
  storeNationalId,
  type StoredNationalId,
} from "@/core/users/national-id-hash";
import { doctorLookupByUser, retryAfterLabel, throttle } from "@/core/security/rate-limit";
import { saveUserFile, deleteFileByKey } from "@/core/integrations/storage";
import { getMyProfile, updateMyDoctorProfile as updateMyDoctorProfileRecord } from "@/core/users/profile";
import { redirect } from "next/navigation";
import { toE164, PHONE_ERROR } from "@/core/lib/phone";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { zodErrorMessage } from "@/core/lib/zod-error";
import { requireClinicAdmin, requireRole, requireWorkspace } from "@/core/auth/user";
import { can, type PermAction } from "@/core/auth/permissions";
import type { CurrentUser } from "@/core/types/auth";
import { hashPassword } from "@/core/auth/password";
import { verifyCurrentUserPassword } from "@/core/auth/reauth";
import {
  assertNotLastAdmin,
  createClinicStaff,
  findDoctorProfileElsewhere,
  getDoctorNationalIdHash,
  findEditableStaff,
  getClinicStaffMember,
  resetClinicStaffPassword,
  setUpClinicStaffLogin,
  setClinicStaffAvatarKey,
  setClinicStaffActive,
  setClinicStaffPermissions,
  setDoctorShareRates,
  softDeleteClinicStaff,
  updateClinicStaffProfile,
} from "@/core/users/clinic-staff";
import {
  createPatient as createPatientRecord,
  softDeletePatient,
  updatePatient as updatePatientRecord,
} from "@/core/patients/manage";
import { setAvgVisitValue, setWhatsappSignature } from "@/core/clinics/settings";
import { replaceDoctorProcedureShares } from "@/core/appointments/share-config";
import { TIME_RE, timeToMinutes, type DayAvailability } from "@/core/lib/availability";
import { dobFromAgeField } from "@/core/lib/age";
import { logActivity } from "@/core/audit/log";
import { setDoctorNotesApproval } from "@/core/clinical/note-approval";
import { CLINIC_STAFF_ROLES, STAFF_PREFIXES, USERNAME_REGEX } from "@/core/types/auth";
import { sanitizePermissions } from "@/core/auth/permissions";
import { getDoctorActivity, type DoctorActivity } from "@/core/users/doctor-activity";
import { resolveActivityRange } from "@/core/users/activity-range";

export type ClinicActionState = { error?: string; saved?: boolean; profileConflict?: ProfileConflict };

/**
 * PA-CL-11 (owner, 2026-12-10): a doctor's PERSON facts (practising since,
 * qualifications, registration, About, languages) should be the same at every clinic
 * they work at. Before saving, compare with their most recently saved copy elsewhere and,
 * when they differ, send the differences back instead of saving — unless the form
 * says "keep mine" (`profileCheck=keep`). Never names the other clinic. Specialties
 * and treatments are never compared: they may honestly differ per clinic.
 */
async function profileConflictFor(
  clinicId: string,
  values: DoctorProfileValues,
  nationalIdHash: string | null,
  formData: FormData,
): Promise<ClinicActionState | null> {
  if (!nationalIdHash || formData.get("profileCheck") === "keep") return null;
  const other = await findDoctorProfileElsewhere(clinicId, nationalIdHash);
  if (!other) return null;
  const theirs: PersonFacts = {
    fullName: null,
    qualifications: storedQualifications(other.qualifications),
    practisingSinceYear: other.practisingSinceYear,
    practisingSinceMonth: other.practisingSinceMonth,
    registrationBody: other.registrationBody,
    registrationNumber: other.registrationNumber,
    about: other.about,
    languages: other.languages,
  };
  const differences = personFactDifferences({ ...values, fullName: null }, theirs);
  if (differences.length === 0) return null;
  return {
    error: PROFILE_CONFLICT_MESSAGE,
    profileConflict: { differences, posted: values, useTheirs: theirValuesFor(differences, theirs) },
  };
}

/** Drizzle-friendly mutable copy of the manageable-staff role list. */

/** Validates the doctor schedule JSON emitted by DoctorScheduleFields. */
const availabilitySchema = z
  .array(
    z
      .object({
        weekday: z.number().int().min(0).max(6),
        start: z.string().regex(TIME_RE, "Invalid time."),
        end: z.string().regex(TIME_RE, "Invalid time."),
        // Optional, defaulting to consultation: schedules saved before window
        // kinds existed have no `kind` and must keep validating as they did.
        kind: z.enum(["consultation", "procedure"]).optional().default("consultation"),
      })
      .refine((d) => (timeToMinutes(d.start) ?? 0) < (timeToMinutes(d.end) ?? 0), {
        message: "End time must be after start time.",
      }),
  )
  // A weekday may have several windows (e.g. 09:00–12:00 and 16:00–19:00).
  .max(70);

const dailyLimitSchema = z.coerce
  .number({ message: "Invalid daily limit." })
  .int("Whole number only.")
  .min(0, "Cannot be negative.")
  .max(500, "That's too large.");

const feeSchema = z.coerce
  .number({ message: "Invalid fee." })
  .int("Whole rupees only.")
  .min(0, "Cannot be negative.")
  .max(10_000_000, "That's too large.");

/**
 * Parses the doctor config fields (working hours + daily limit + fee) from a
 * form. Returns an error string on invalid input, or the parsed values.
 */
function parseDoctorSchedule(
  formData: FormData,
):
  | { error: string }
  | {
      availability: DayAvailability[];
      dailyLimit: number;
      fee: number;
      flexibleHours: boolean;
    } {
  const rawAvail = formData.get("availability");
  let availability: DayAvailability[] = [];
  if (typeof rawAvail === "string" && rawAvail.trim()) {
    let json: unknown;
    try {
      json = JSON.parse(rawAvail);
    } catch {
      return { error: "Invalid schedule." };
    }
    const parsed = availabilitySchema.safeParse(json);
    if (!parsed.success) {
      return { error: parsed.error.issues[0]?.message ?? "Invalid schedule." };
    }
    availability = parsed.data;
  }

  const limit = dailyLimitSchema.safeParse(formData.get("dailyLimit") ?? 0);
  if (!limit.success) {
    return { error: limit.error.issues[0]?.message ?? "Invalid daily limit." };
  }

  const fee = feeSchema.safeParse(formData.get("fee") ?? 0);
  if (!fee.success) {
    return { error: fee.error.issues[0]?.message ?? "Invalid fee." };
  }

  const flexibleHours = formData.get("flexibleHours") === "true";

  return { availability, dailyLimit: limit.data, fee: fee.data, flexibleHours };
}

/** The treatments a doctor of this clinic may list — its modules' lists (PA-CL-9). */
async function clinicTreatmentList(clinicId: string): Promise<DoctorTreatment[]> {
  const clinic = await getClinic(clinicId);
  return doctorTreatmentsFor((clinic?.modulesEnabled ?? []) as ModuleId[]);
}

/** The constraint a unique violation hit, so two unique fields get two messages. */
function uniqueViolationConstraint(err: unknown): string | null {
  let e: unknown = err;
  for (let depth = 0; depth < 5 && e; depth++) {
    if (typeof e === "object" && e !== null && (e as { code?: string }).code === "23505") {
      return (e as { constraint?: string }).constraint ?? "";
    }
    e = (e as { cause?: unknown })?.cause;
  }
  return null;
}

const SAME_NATIONAL_ID_ERROR =
  "Another team member at this clinic already has this national identity number.";

/** The message for a unique violation on a staff save. */
function staffUniqueError(err: unknown): string {
  return uniqueViolationConstraint(err) === "users_clinic_national_id_unique"
    ? SAME_NATIONAL_ID_ERROR
    : "That username is already in use.";
}

/**
 * The doctor form's national identity number (PA-CL-11) → what is stored. Empty
 * means "keep the saved one" when there is one, and is refused when there is not —
 * required on Add and on Edit, like the profile.
 */
function nationalIdFromForm(
  formData: FormData,
  hasSaved: boolean,
): { stored: StoredNationalId | null } | { error: string } {
  const parsed = parseNationalId(formData.get("nationalIdCountry"), formData.get("nationalIdNumber"));
  if ("error" in parsed) return { error: parsed.error };
  if ("empty" in parsed) return hasSaved ? { stored: null } : { error: NATIONAL_ID_REQUIRED };
  // The form offers only these; a post naming another country did not come from it.
  if (!OFFERED_NATIONAL_ID_CODES.includes(parsed.country)) {
    return { error: "Enter the doctor's Pakistan CNIC." };
  }
  try {
    return { stored: storeNationalId(parsed.country, parsed.digits) };
  } catch (err) {
    if (!(err instanceof NationalIdSecretMissingError)) throw err;
    report(err, { op: "staff.nationalIdSecretMissing" });
    return {
      error:
        "The national identity number cannot be saved yet: FlexicaAI's server is missing a setting. Please tell your account manager.",
    };
  }
}

function isUniqueViolation(err: unknown): boolean {
  // Drizzle wraps the pg error, so the Postgres code (23505 = unique_violation)
  // may sit on `err` OR on a nested `err.cause`. Walk the cause chain.
  let e: unknown = err;
  for (let depth = 0; depth < 5 && e; depth++) {
    if (
      typeof e === "object" &&
      e !== null &&
      "code" in e &&
      (e as { code?: string }).code === "23505"
    ) {
      return true;
    }
    e = (e as { cause?: unknown })?.cause;
  }
  return false;
}

const emptyToNull = (v: FormDataEntryValue | null): string | null => {
  const s = typeof v === "string" ? v.trim() : "";
  return s.length ? s : null;
};

/**
 * Saves the clinic's WhatsApp SIGNATURE (footer) that feeds the Cloud API
 * templates' {{signature}} var, appended to every message. Clinic-scoped; needs
 * `settings:edit`. The sending NUMBER itself is provisioned by the super admin.
 */
export async function updateWhatsappSettings(
  _prev: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const user = await requireWorkspace("settings", "edit");

  await setWhatsappSignature(
    user.clinicId,
    emptyToNull(formData.get("signature"))?.slice(0, 200) ?? null,
  );

  await logActivity({
    action: "update",
    entity: "settings",
    summary: "Updated WhatsApp signature",
  });
  revalidatePath("/clinic/whatsapp");
  return { saved: true };
}

/**
 * Every clinic team member's mobile — doctor, receptionist, manager, clinic admin —
 * REQUIRED on Add and Edit (owner, 2026-12-11), shown on the Team list. The column
 * stays nullable (members added before have none); like the doctor profile, an older
 * member cannot be saved until a number is typed. One rule for every phone box:
 * `toE164(...).valid`, stored E.164.
 */
const staffPhoneField = z
  .string()
  .trim()
  .min(1, "A mobile number is required.")
  .transform((raw) => toE164(raw))
  .refine((r) => r.valid && r.phone, { message: PHONE_ERROR })
  .transform((r) => r.phone as string);

const createStaffSchema = z.object({
  fullName: z.string().trim().min(2, "Name is required."),
  // Optional title/prefix; an unrecognised value is dropped, not rejected.
  prefix: z.enum(STAFF_PREFIXES).optional().catch(undefined),
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(32, "Username must be at most 32 characters.")
    .transform((s) => s.toLowerCase())
    .refine((s) => USERNAME_REGEX.test(s), {
      message: "Username may use lowercase letters, digits, and . _ - only.",
    }),
  // Includes clinic_admin since 2026-08-26 — a clinic can have more than one person
  // who runs it, and the alternative was a shared login, which destroys the audit
  // trail. The floor of one active admin is enforced on suspend/delete, not here.
  role: z.enum(CLINIC_STAFF_ROLES),
  phone: staffPhoneField,
  password: z.string().min(8, "Password must be at least 8 characters."),
});

/** Creates a staff member — any clinic role, including a peer admin. */
export async function createStaff(
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();

  const parsed = createStaffSchema.safeParse({
    fullName: formData.get("fullName"),
    prefix: formData.get("prefix") || undefined,
    username: formData.get("username"),
    role: formData.get("role"),
    phone: formData.get("phone") ?? "",
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }
  // Title is mandatory when creating staff (so names always show as "Dr. …").
  if (!parsed.data.prefix) return { error: "Select a title." };

  // Doctors carry a working-hours schedule + daily cap + fee; receptionists don't.
  let availability: DayAvailability[] = [];
  let dailyLimit = 0;
  let fee = 0;
  let flexibleHours = false;
  let specialties: string[] = [];
  let profile: DoctorProfileValues | undefined;
  let nationalId: StoredNationalId | undefined;
  if (parsed.data.role === "doctor") {
    const schedule = parseDoctorSchedule(formData);
    if ("error" in schedule) return { error: schedule.error };
    availability = schedule.availability;
    dailyLimit = schedule.dailyLimit;
    fee = schedule.fee;
    flexibleHours = schedule.flexibleHours;
    const named = parseDoctorSpecialties(formData.getAll("specialty"), { required: true });
    if ("error" in named) return { error: named.error };
    specialties = named.specialties;
    // Profile for patients (PA-CL-4): every part optional since 2026-12-11; what is
    // typed is still checked. A missing degree / practising since shows as
    // "Profile incomplete" on the Team list.
    const parsedProfile = parseDoctorProfile(formData, new Date(), await clinicTreatmentList(clinicId));
    if ("error" in parsedProfile) return { error: parsedProfile.error };
    profile = parsedProfile.values;
    // PA-CL-11: required, and never stored as typed.
    const id = nationalIdFromForm(formData, false);
    if ("error" in id) return { error: id.error };
    nationalId = id.stored ?? undefined;
    const conflict = await profileConflictFor(clinicId, profile, nationalId?.nationalIdHash ?? null, formData);
    if (conflict) return conflict;
  }

  const passwordHash = await hashPassword(parsed.data.password);
  let createdId: string | undefined;
  try {
    createdId = await createClinicStaff(clinicId, {
      username: parsed.data.username,
      passwordHash,
      role: parsed.data.role,
      prefix: parsed.data.prefix ?? null,
      fullName: parsed.data.fullName,
      phone: parsed.data.phone,
      // Permissions chosen on the create form (prefilled from role defaults).
      permissions: sanitizePermissions(formData.getAll("perm").map(String)),
      availability,
      flexibleHours,
      dailyAppointmentLimit: dailyLimit,
      consultationFee: fee,
      specialties,
      // Never shown in the patient app from here: a new account has no photo yet,
      // and the app needs one (missingForPatientApp).
      ...(profile ? { profile: { ...profile, showInPatientApp: false } } : {}),
      ...(nationalId ? { nationalId } : {}),
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { error: staffUniqueError(err) };
    }
    throw err;
  }

  await logActivity({
    action: "create",
    entity: "staff",
    entityId: createdId,
    summary: `Added ${parsed.data.role} ${parsed.data.fullName} (@${parsed.data.username})`,
  });
  revalidatePath("/clinic/staff");
  // Land on the list with a flash flag so it can show a success toast.
  redirect("/clinic/staff?created=1");
}

/**
 * Suspends/reactivates a staff member — only within the admin's clinic. The
 * clinic_id condition means a crafted userId from another clinic matches 0 rows.
 */
export async function setStaffActive(
  userId: string,
  isActive: boolean,
  _formData: FormData,
): Promise<void> {
  const { clinicId } = await requireClinicAdmin();

  // Admins are peers and may suspend one another — but never the last one, or the
  // clinic loses its own staff and settings pages with no way back short of the
  // super admin. This returns void (it is a form action), so a refusal has nowhere
  // to render: the UI hides the control instead, and this is the backstop for a
  // stale page or a hand-made POST.
  if (!isActive && (await assertNotLastAdmin(clinicId, userId, "suspend"))) return;

  await setClinicStaffActive(clinicId, userId, isActive);

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: isActive ? "Reactivated a team member account" : "Suspended a team member account",
  });
  // "layout" scope refreshes both the list and the staff detail page.
  revalidatePath("/clinic/staff", "layout");
}

/**
 * Trashes a staff member — clinic-scoped and limited to doctors/receptionists/
 * managers (a clinic admin can never delete another admin or themselves). SOFT
 * delete: the row is marked deleted (recoverable from Trash) and their sessions
 * are hard-revoked so they can't stay logged in. Appointments/visits keep the
 * (now-trashed) doctor reference, so history and names are preserved; the doctor
 * no longer appears in pickers (those filter out trashed rows).
 */
export async function deleteStaff(
  userId: string,
  password: string,
): Promise<ClinicActionState> {
  const admin = await requireClinicAdmin();
  const { clinicId } = admin;

  // Step-up auth: re-verify the admin's own password before deleting.
  if (!(await verifyCurrentUserPassword(password))) {
    return { error: "Incorrect password." };
  }

  // Never leave the clinic without an active admin — including the case of an admin
  // deleting themselves, which the id makes look like any other delete.
  const lastAdmin = await assertNotLastAdmin(clinicId, userId, "delete");
  if (lastAdmin) return { error: lastAdmin };

  // Revokes their login too — sessions are ephemeral, not trashed.
  await softDeleteClinicStaff(clinicId, userId, admin.id);

  await logActivity({
    action: "delete",
    entity: "staff",
    entityId: userId,
    summary: "Moved a team member to Trash",
  });
  revalidatePath("/clinic/staff");
  redirect("/clinic/staff");
}

const resetStaffSchema = z.object({
  password: z.string().min(8, "Password must be at least 8 characters."),
});

const setUpLoginSchema = z.object({
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(32, "Username must be at most 32 characters.")
    .transform((s) => s.toLowerCase())
    .refine((s) => USERNAME_REGEX.test(s), { message: "Username may use lowercase letters, digits, and . _ - only." }),
  password: z.string().min(8, "Password must be at least 8 characters."),
});

/**
 * Sets the login of a member saved without one (an imported doctor, owner
 * 2026-12-12): username + temporary password together; they change it at first
 * sign-in. Refused for a member who already has a login.
 */
export async function setUpStaffLogin(
  userId: string,
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();
  const parsed = setUpLoginSchema.safeParse({ username: formData.get("username"), password: formData.get("password") });
  if (!parsed.success) return { error: zodErrorMessage(parsed.error) };
  let matched: boolean;
  try {
    matched = await setUpClinicStaffLogin(clinicId, userId, parsed.data.username, await hashPassword(parsed.data.password));
  } catch (e) {
    if (uniqueViolationConstraint(e) !== null) return { error: staffUniqueError(e) };
    throw e;
  }
  if (!matched) return { error: "This team member already has a login. Use Reset password to change it." };
  await logActivity({ action: "update", entity: "staff", entityId: userId, summary: "Set up a team member's login" });
  revalidatePath("/clinic/staff");
  revalidatePath(`/clinic/staff/${userId}`);
  return { saved: true };
}

/** Resets a staff member's password to a temp one (clinic-scoped) + forces change. */
export async function resetStaffPassword(
  userId: string,
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const admin = await requireClinicAdmin();
  const { clinicId } = admin;

  const parsed = resetStaffSchema.safeParse({
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  const passwordHash = await hashPassword(parsed.data.password);
  await resetClinicStaffPassword(clinicId, userId, passwordHash);
  // Any "I forgot my password" request of theirs is answered by this.
  await closeResetRequests(userId, admin.id);

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: "Reset a team member's password",
  });
  revalidatePath("/clinic/staff");
  revalidatePath(`/clinic/staff/${userId}`);
  return { saved: true };
}

/** "Not them": close a forgotten-password request without changing anything — the
 *  admin checked, and it was not that person asking. */
export async function dismissStaffResetRequest(userId: string): Promise<void> {
  const admin = await requireClinicAdmin();
  const closed = await dismissClinicResetRequest(admin.clinicId, userId, admin.id);
  if (closed) {
    await logActivity({
      action: "update",
      entity: "staff",
      entityId: userId,
      summary: "Dismissed a password reset request",
    });
  }
  revalidatePath("/clinic/staff");
  revalidatePath(`/clinic/staff/${userId}`);
}

const updateStaffSchema = z.object({
  fullName: z.string().trim().min(2, "Name is required."),
  prefix: z.enum(STAFF_PREFIXES).optional().catch(undefined),
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(32, "Username must be at most 32 characters.")
    .transform((s) => s.toLowerCase())
    .refine((s) => USERNAME_REGEX.test(s), {
      message: "Username may use lowercase letters, digits, and . _ - only.",
    }),
  phone: staffPhoneField,
});

/**
 * Edits a staff member in ONE save — name + username, plus (for doctors) their
 * working-hours schedule, daily cap, fee and flexible-hours flag. Clinic-scoped
 * and limited to doctors/receptionists, so a clinic admin can never edit another
 * admin (or themselves) through this; a userId from another clinic matches 0
 * rows. (Password reset, suspend, delete and leave stay separate actions.)
 */
export async function updateStaffProfile(
  userId: string,
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();

  const parsed = updateStaffSchema.safeParse({
    fullName: formData.get("fullName"),
    prefix: formData.get("prefix") || undefined,
    username: formData.get("username"),
    phone: formData.get("phone") ?? "",
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  // Fetch the (clinic-scoped, editable) member so we know whether to also save a
  // doctor schedule from the same form.
  const member = await findEditableStaff(clinicId, userId);
  if (!member) return { error: "Team member not found." };

  // Only doctors carry a schedule; a bad schedule blocks the whole save (same as
  // the create form).
  let scheduleValues:
    | ({
        availability: DayAvailability[];
        flexibleHours: boolean;
        dailyAppointmentLimit: number;
        consultationFee: number;
        specialties: string[];
      } & DoctorProfileValues &
        Partial<StoredNationalId>)
    | null = null;
  let nationalIdChanged = false;
  if (member.role === "doctor") {
    const schedule = parseDoctorSchedule(formData);
    if ("error" in schedule) return { error: schedule.error };
    const named = parseDoctorSpecialties(formData.getAll("specialty"), { required: true });
    if ("error" in named) return { error: named.error };
    // The same optional profile as Add (owner, 2026-12-11); what is typed is checked.
    const profile = parseDoctorProfile(formData, new Date(), await clinicTreatmentList(clinicId));
    if ("error" in profile) return { error: profile.error };
    const record = await getClinicStaffMember(clinicId, userId);
    const id = nationalIdFromForm(formData, Boolean(record?.hasNationalId));
    if ("error" in id) return { error: id.error };
    nationalIdChanged = id.stored !== null;
    const conflict = await profileConflictFor(
      clinicId,
      profile.values,
      id.stored?.nationalIdHash ?? (await getDoctorNationalIdHash(clinicId, userId)),
      formData,
    );
    if (conflict) return conflict;
    scheduleValues = {
      availability: schedule.availability,
      flexibleHours: schedule.flexibleHours,
      dailyAppointmentLimit: schedule.dailyLimit,
      consultationFee: schedule.fee,
      specialties: named.specialties,
      // Not whether the doctor is listed in the patient app: that is the Patient
      // app page's (core/clinics/patient-app.ts), so saving a profile never changes it.
      ...profile.values,
      ...(id.stored ?? {}),
    };
  }

  try {
    const saved = await updateClinicStaffProfile(clinicId, userId, {
      fullName: parsed.data.fullName,
      prefix: parsed.data.prefix ?? null,
      username: parsed.data.username,
      phone: parsed.data.phone,
      ...(scheduleValues ?? {}),
    });
    if (!saved) return { error: "Team member not found." };
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { error: staffUniqueError(err) };
    }
    throw err;
  }

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    // Says THAT the identity number changed, never what to (§10).
    summary: `Edited team member ${parsed.data.fullName} (@${parsed.data.username})${
      nationalIdChanged ? " — national identity number set" : ""
    }`,
  });
  revalidatePath("/clinic/staff");
  revalidatePath(`/clinic/staff/${userId}`);
  // Stay on the profile and toast, matching updateStaffPermissions below. Editing a
  // name or username is usually one of several changes an admin makes to the same
  // person (permissions, schedule, password), and bouncing to the list after each
  // one meant navigating back in every time.
  return { saved: true };
}

/**
 * Saves a staff member's per-user permissions (the V/C/E/D grid). Clinic-scoped
 * and limited to manageable staff, so an admin can never touch another clinic's
 * users or themselves. Unknown slugs are dropped; the stored (possibly empty)
 * array replaces the role defaults for that user. Stays on the page (toast).
 */
export async function updateStaffPermissions(
  userId: string,
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();

  const permissions = sanitizePermissions(formData.getAll("perm").map(String));

  const member = await findEditableStaff(clinicId, userId);
  if (!member) return { error: "Team member not found." };

  await setClinicStaffPermissions(clinicId, userId, permissions);

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: `Updated permissions for ${member.fullName ?? member.username}`,
  });
  revalidatePath(`/clinic/staff/${userId}`);
  return { saved: true };
}

/**
 * Resets a staff member's permissions to their role defaults by clearing the
 * override (`permissions` = NULL) — so they follow the role's defaults going
 * forward. Clinic-scoped + manageable staff only. Persists immediately.
 */
export async function resetStaffPermissions(
  userId: string,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();

  const member = await setClinicStaffPermissions(clinicId, userId, null);
  if (!member) return { error: "Team member not found." };

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: `Reset permissions to role defaults for ${member.fullName ?? member.username}`,
  });
  revalidatePath(`/clinic/staff/${userId}`);
  return { saved: true };
}

const sharePctSchema = z.coerce
  .number({ message: "Enter a percentage." })
  .int("Whole percent only.")
  .min(0, "Cannot be negative.")
  .max(100, "Cannot exceed 100.");

/**
 * Saves a doctor's REVENUE-SHARE config — consultation %, default procedure %,
 * their "discounts need approval" switch, and the per-procedure rate overrides.
 * Clinic-scoped and doctor-only (a foreign or non-doctor id matches 0 rows). The
 * overrides arrive as hidden `override` fields encoded "<procedureId>:<pct>"; an
 * empty rate means "no override" (use the default) and is simply not submitted, so
 * a stored 0 stays distinct from unset. Stays on the page (toast).
 */
/** The clinic admin's per-doctor switch: notes others write for this doctor's patients
 *  wait for their approval (2026-11-14). */
export async function updateDoctorNotesApproval(
  doctorId: string,
  _prev: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();
  const needs = formData.get("notesNeedApproval") === "on";
  if (!(await setDoctorNotesApproval(clinicId, doctorId, needs))) return { error: "Doctor not found." };
  await logActivity({
    action: "update",
    entity: "user",
    entityId: doctorId,
    summary: needs ? "Notes for this doctor's patients now need their approval" : "Notes for this doctor's patients no longer need their approval",
  });
  revalidatePath(`/clinic/staff/${doctorId}`);
  return { saved: true };
}

export async function updateDoctorShares(
  doctorId: string,
  _prev: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();

  const consult = sharePctSchema.safeParse(formData.get("consultationSharePct") ?? 0);
  if (!consult.success) {
    return { error: consult.error.issues[0]?.message ?? "Invalid consultation share." };
  }
  const proc = sharePctSchema.safeParse(formData.get("procedureSharePct") ?? 0);
  if (!proc.success) {
    return { error: proc.error.issues[0]?.message ?? "Invalid procedure share." };
  }
  const needsApproval = formData.get("discountNeedsApproval") === "on";

  // Confirm the target is a doctor in this clinic before writing anything.
  const member = await findEditableStaff(clinicId, doctorId, { role: "doctor" });
  if (!member) return { error: "Doctor not found." };

  const overrides = formData
    .getAll("override")
    .map(String)
    .map((raw) => {
      const [procedureId, pct] = raw.split(":");
      return { procedureId, sharePct: Math.max(0, Math.min(100, Number(pct) || 0)) };
    })
    .filter((o) => o.procedureId);

  await setDoctorShareRates(clinicId, doctorId, {
    consultationSharePct: consult.data,
    procedureSharePct: proc.data,
    discountNeedsApproval: needsApproval,
  });
  await replaceDoctorProcedureShares(clinicId, doctorId, overrides);

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: doctorId,
    summary: `Updated revenue share for ${member.fullName ?? member.username}`,
  });
  revalidatePath(`/clinic/staff/${doctorId}`);
  return { saved: true };
}

const createPatientSchema = z.object({
  fullName: z.string().trim().min(2, "Patient name is required."),
  // Required: WhatsApp is the whole patient channel, so a patient without a number
  // cannot be reminded, sent a prescription, or recalled. A family member with no
  // mobile of their own uses the household number — several patients may share one.
  phone: z
    .string()
    .trim()
    .min(1, "Enter a mobile number, e.g. 03450186111.")
    .transform((v) => toE164(v).phone ?? "")
    .refine((v) => toE164(v).valid && v !== "", PHONE_ERROR),
});

/**
 * Patient management is shared by the clinic admin AND any clinic staff granted
 * the `patients` permission (e.g. a doctor). Returns the user + clinic id + which
 * panel's patients base to redirect/revalidate (a doctor lands in /doctor/patients).
 */
async function requirePatientAccess(
  action: PermAction,
): Promise<{ user: CurrentUser; clinicId: string; home: string }> {
  const user = await requireRole(["clinic_admin", "doctor", "receptionist", "manager"]);
  if (!user.clinicId) redirect("/login?error=no_access");
  const home = "/clinic/patients";
  if (!can(user, "patients", action)) redirect(home);
  return { user, clinicId: user.clinicId, home };
}

/** Registers a patient in the caller's clinic. */
export async function createPatient(
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { user, clinicId, home } = await requirePatientAccess("create");

  const parsed = createPatientSchema.safeParse({
    fullName: formData.get("fullName"),
    phone: formData.get("phone"),
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  const createdPatient = await createPatientRecord(clinicId, {
    fullName: parsed.data.fullName,
    // Stored E.164, so every way the same number can be typed converges and
    // inbound WhatsApp can find it.
    phone: parsed.data.phone,
    email: emptyToNull(formData.get("email")),
    // Patients are entered by age; we store the derived birth date (see age.ts).
    dateOfBirth: dobFromAgeField(formData.get("age")),
    gender: emptyToNull(formData.get("gender")),
    address: emptyToNull(formData.get("address")),
    reference: emptyToNull(formData.get("reference")),
    dataConsent: formData.get("dataConsent") === "on",
  });

  await logActivity({
    action: "create",
    entity: "patient",
    entityId: createdPatient.id,
    summary: `Registered patient ${parsed.data.fullName}`,
  });
  revalidatePath(home);
  // Registered from "Create patient" in the search box: the desk is mid-booking, so
  // carry on to the appointment form with this patient chosen. Only if they may
  // book — otherwise that page would bounce them, and the list is the better landing.
  // Which save button was pressed: Save & create appointment / Save & create invoice
  // continue with this patient already chosen and today's date; plain Save goes back
  // to the list. Each re-checks its own permission — the button only being hidden is
  // not the gate.
  const then = formData.get("then");
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  if (then === "book" && can(user, "appointments", "create")) {
    redirect(`/clinic/appointments/new?patientId=${createdPatient.id}&date=${today}&patientCreated=1`);
  }
  if (then === "invoice" && can(user, "billing", "create") && can(user, "appointments", "create")) {
    // New invoice starts at now on its own; it re-checks the sales feature itself.
    redirect(`/clinic/invoices/new?patientId=${createdPatient.id}&patientCreated=1`);
  }
  redirect(`${home}?created=1`);
}

const updatePatientSchema = createPatientSchema;

/** Edits a patient's details — clinic-scoped (a foreign id matches 0 rows). */
export async function updatePatient(
  patientId: string,
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId, home } = await requirePatientAccess("edit");

  const parsed = updatePatientSchema.safeParse({
    fullName: formData.get("fullName"),
    phone: formData.get("phone"),
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  const saved = await updatePatientRecord(clinicId, patientId, {
    fullName: parsed.data.fullName,
    phone: parsed.data.phone,
    email: emptyToNull(formData.get("email")),
    dateOfBirth: dobFromAgeField(formData.get("age")),
    gender: emptyToNull(formData.get("gender")),
    address: emptyToNull(formData.get("address")),
    reference: emptyToNull(formData.get("reference")),
    dataConsent: formData.get("dataConsent") === "on",
  });
  if (!saved) return { error: "Patient not found." };

  await logActivity({
    action: "update",
    entity: "patient",
    entityId: patientId,
    summary: `Edited patient ${parsed.data.fullName}`,
  });
  revalidatePath(home);
  revalidatePath(`${home}/${patientId}`);
  // Stay on the patient and toast, matching the staff profile. Editing details is
  // usually one of several things done to the same patient — chart, appointments,
  // payments — and bouncing to the list after each one meant navigating back in
  // every time. Nothing read the `?updated=1` flash either, so the redirect was
  // costing a page and buying nothing.
  return { saved: true };
}

/**
 * Trashes a patient and everything under them. SOFT delete (CLAUDE.md soft-delete
 * policy): the patient + their live appointments, visits and recalls are marked
 * deleted under one delete group (children flagged as cascade) so Restore reverts
 * exactly this set; their sale rows are voided (the ledger is derived, not
 * soft-deletable). Clinic-scoped + step-up password. Recoverable from Trash.
 */
export async function deletePatient(
  patientId: string,
  password: string,
): Promise<ClinicActionState> {
  const { user, clinicId, home } = await requirePatientAccess("delete");

  if (!(await verifyCurrentUserPassword(password))) {
    return { error: "Incorrect password." };
  }

  const removed = await softDeletePatient(clinicId, patientId, user.id);
  if (!removed) return { error: "Patient not found." };

  await logActivity({
    action: "delete",
    entity: "patient",
    entityId: patientId,
    summary: "Moved a patient and their records to Trash",
  });
  revalidatePath(home);
  redirect(`${home}?deleted=1`);
}

const clinicSettingsSchema = z.object({
  avgVisitValue: z.coerce
    .number({ message: "Enter a number." })
    .int("Whole rupees only.")
    .min(0, "Cannot be negative.")
    .max(100_000_000, "That's too large."),
});

/** Owner setting: average revenue per visit — drives the "Revenue Recovered" metric. */
export async function updateClinicSettings(
  _prev: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();

  const parsed = clinicSettingsSchema.safeParse({
    avgVisitValue: formData.get("avgVisitValue"),
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  await setAvgVisitValue(clinicId, parsed.data.avgVisitValue);

  await logActivity({
    action: "update",
    entity: "settings",
    summary: `Set average visit value to Rs ${parsed.data.avgVisitValue}`,
  });
  revalidatePath("/clinic");
  return { saved: true };
}

/**
 * The doctor activity card's figures over a chosen window.
 *
 * A server action rather than a query string, because this card sits on a page of
 * EDITABLE FORMS. Pushing `?activityPeriod=…` would re-render the whole staff record
 * — working hours, permissions, revenue share — to change four numbers in one card,
 * and would put a half-typed name at the mercy of reconciliation. Fetching just this
 * leaves the rest of the page, and anything in progress on it, untouched. It is the
 * shape the clinic scorecard already uses for the same reason.
 *
 * `requireClinicAdmin()` matches the gate the card is rendered behind. A manager can
 * hold `staff:view` and open this page; what one colleague has been doing is not
 * something that permission was granted for.
 */
export async function loadDoctorActivity(
  doctorId: string,
  period: string,
  from?: string,
  to?: string,
): Promise<{ data: DoctorActivity; from: string; to: string } | { error: string }> {
  const { clinicId } = await requireClinicAdmin();

  // The doctor must be one of OUR staff. `findEditableStaff` is the same lookup the
  // page does, so an id from another clinic gets the same answer here as there.
  const member = await findEditableStaff(clinicId, doctorId);
  if (!member || member.role !== "doctor") return { error: "Doctor not found." };

  const range = resolveActivityRange(period, from, to);
  return {
    data: await getDoctorActivity(clinicId, doctorId, range),
    from: range.from,
    to: range.to,
  };
}

/**
 * A DOCTOR editing their own profile for patients, from Settings (owner,
 * 2026-12-08): qualifications, practising since, registration, About, languages and
 * treatments — never fee, hours, specialties, permissions or whether they are listed
 * in the patient app, which stay with the clinic admin. Same rules as the staff form.
 */
export async function updateMyDoctorProfile(
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const user = await requireWorkspace();
  if (user.role !== "doctor" || !user.clinicId) {
    return { error: "Only a doctor has a profile for patients." };
  }
  const me = await getMyProfile(user.id);
  if (!me) return { error: "Account not found." };

  const profile = parseDoctorProfile(formData, new Date(), await clinicTreatmentList(user.clinicId));
  if ("error" in profile) return { error: profile.error };
  const conflict = await profileConflictFor(
    user.clinicId,
    profile.values,
    await getDoctorNationalIdHash(user.clinicId, user.id),
    formData,
  );
  if (conflict) return conflict;
  const saved = await updateMyDoctorProfileRecord(user.id, user.clinicId, profile.values);
  if (!saved) return { error: "Only a doctor has a profile for patients." };

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: user.id,
    summary: "Updated their profile for patients",
  });
  revalidatePath("/clinic/settings");
  revalidatePath(`/clinic/staff/${user.id}`);
  return { saved: true };
}

/**
 * A clinic admin setting a team member's picture from their staff record — the same
 * picture the person sets in Settings, and the one patients see on a doctor's profile
 * (owner, 2026-12-08: one picture). Same file rules as a person's own upload.
 */
export async function uploadStaffAvatar(
  userId: string,
  _prevState: ClinicActionState,
  formData: FormData,
): Promise<ClinicActionState> {
  const { clinicId } = await requireClinicAdmin();
  const member = await findEditableStaff(clinicId, userId);
  if (!member) return { error: "Team member not found." };

  const file = formData.get("avatar");
  const checked = checkAvatarFile(file);
  if ("error" in checked) return checked;
  const key = await saveUserFile(userId, "avatar", Buffer.from(await (file as File).arrayBuffer()), checked.ext);

  // The old file goes only AFTER the new key is stored.
  const previousKey = await setClinicStaffAvatarKey(clinicId, userId, key);
  if (previousKey === undefined) {
    await deleteFileByKey(key);
    return { error: "Team member not found." };
  }
  if (previousKey && previousKey !== key) await deleteFileByKey(previousKey);

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: `Updated the picture of ${member.fullName ?? member.username}`,
  });
  revalidatePath(`/clinic/staff/${userId}`);
  revalidatePath("/clinic/staff");
  return { saved: true };
}

/** Removes a team member's picture (which also takes a doctor out of the patient app). */
export async function removeStaffAvatar(userId: string): Promise<void> {
  const { clinicId } = await requireClinicAdmin();
  const member = await findEditableStaff(clinicId, userId);
  if (!member) return;
  const previousKey = await setClinicStaffAvatarKey(clinicId, userId, null);
  if (previousKey) await deleteFileByKey(previousKey);
  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: `Removed the picture of ${member.fullName ?? member.username}`,
  });
  revalidatePath(`/clinic/staff/${userId}`);
  revalidatePath("/clinic/staff");
}

export type ProfileToCopy = {
  qualifications: DoctorQualification[];
  practisingSinceYear: number | null;
  practisingSinceMonth: number | null;
  registrationBody: string | null;
  registrationNumber: string | null;
  about: string | null;
  languages: string[];
  treatments: string[];
  treatmentExtras: string[];
};

/**
 * "This doctor already has a profile on FlexicaAI — copy it?" (PA-CL-11, owner
 * 2026-12-08). The clinic admin has typed a doctor's national identity number on Add
 * or Edit; if an ACTIVE account at another clinic has the same one, its profile for
 * patients comes back to fill the form — the fields patients can already see and
 * nothing else (no clinic name, fee, hours, shares or patients). Everything stays
 * editable, and once saved each clinic's copy is its own. Throttled: the number is
 * the key, and a script must not be able to walk it.
 */
export async function findProfileToCopy(
  country: string,
  number: string,
): Promise<{ profile: ProfileToCopy | null } | { error: string }> {
  const { clinicId, id: userId } = await requireClinicAdmin();
  const gate = throttle(doctorLookupByUser, `doctor-lookup:${userId}`);
  if (!gate.ok) return { error: `Too many look-ups. Please try again in ${retryAfterLabel(gate.retryAfterMs)}.` };

  const parsed = parseNationalId(country, number);
  if (!("digits" in parsed)) return { profile: null };
  let hash: string;
  try {
    hash = storeNationalId(parsed.country, parsed.digits).nationalIdHash;
  } catch (err) {
    if (err instanceof NationalIdSecretMissingError) return { profile: null };
    throw err;
  }
  const found = await findDoctorProfileElsewhere(clinicId, hash);
  if (!found) return { profile: null };
  return {
    profile: {
      qualifications: storedQualifications(found.qualifications),
      practisingSinceYear: found.practisingSinceYear,
      practisingSinceMonth: found.practisingSinceMonth,
      registrationBody: found.registrationBody,
      registrationNumber: found.registrationNumber,
      about: found.about,
      languages: found.languages,
      // Ids from another clinic's modules are dropped by the form if this clinic's
      // list lacks them; extras come across as typed.
      treatments: found.treatments,
      treatmentExtras: found.treatmentExtras,
    },
  };
}
