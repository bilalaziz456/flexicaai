"use server";

import { closeResetRequests } from "@/core/auth/reset-requests";
import { LETTERHEAD_MIME_EXT, MAX_LETTERHEAD_BYTES } from "@/core/clinics/letterhead";
import { report } from "@/core/observability";
import { setClinicMrnSeries } from "@/core/patients/mrn";
import { parseStartingMrn } from "@/core/patients/mrn-series";
import { PHONE_ERROR, toE164 } from "@/core/lib/phone";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { zodErrorMessage } from "@/core/lib/zod-error";
import { requireAdminCapability } from "@/core/auth/user";
import { hashPassword } from "@/core/auth/password";
import { verifyCurrentUserPassword } from "@/core/auth/reauth";
import { setSessionImpersonation } from "@/core/auth/session";
import { consumeBackupCode, verifyTotp } from "@/core/auth/totp";
import { logActivityAs } from "@/core/audit/log";
import {
  createClinicWithAdmin as createClinicWithAdminRecord,
  findAssignableManager,
  clinicOfClinicUser,
  getLiveClinic,
  resetClinicUserPassword,
  setClinicStatusFields,
  setClinicUserActive,
  softDeleteClinic,
  updateClinicFields,
  updateClinicUserProfile,
} from "@/core/admin/clinics";
import { getClinic } from "@/core/clinics/get-clinic";
import type { Clinic } from "@/core/db/schema";
import { localIsoDate } from "@/core/admin/invoice-status";
import { isLiveInvoiceOfClinic, setPaymentInvoice } from "@/core/admin/clinic-invoices";
import { accountManagerFields } from "@/core/clinics/account-manager";
import { getMyTotpSecrets, setMyBackupCodes } from "@/core/users/profile";
import { getTeamMember } from "@/core/admin/team";
import { availableSpecialtyIds } from "@/config/modules";
import { CLINIC_FEATURE_IDS } from "@/core/lib/features";
import { clinicLockedSince, isClinicStatus, isClinicUsable, type ClinicStatus } from "@/core/clinics/status";
import { cancelRecallsMissedWhileLocked } from "@/core/recall";
import { clinicHasBeenBilled } from "@/core/admin/billing";
import { permId, resourcesForClinic, sanitizePermissions } from "@/core/auth/permissions";
import { recordClinicPayment, setPaymentCommitment, setPaymentNoticeEnabled, setPaymentReminderDays, syncClinicBillingStatus, voidClinicPayment } from "@/core/admin/billing";
import { setHealthFollowup } from "@/core/admin/health";
import { canManageTeam, managesClinic } from "@/core/auth/admin-permissions";
import { addClinicFee, clinicFeesOwed, invoiceFeesOwed, voidClinicFee } from "@/core/admin/clinic-fees";
import { FEE_KINDS, defaultFeeShare, feeLineLabel, type FeeKind } from "@/core/admin/clinic-fee-rules";
import { saveClinicFile, deleteFileByKey } from "@/core/integrations/storage";
import { LOGO_EXT, MAX_LOGO_BYTES } from "@/core/clinics/logo-limits";
import { backfillClinicSales } from "@/core/sales/ledger";
import { logActivity } from "@/core/audit/log";
import { sanitizeLogAccess } from "@/core/audit/access";
import { USERNAME_REGEX } from "@/core/types/auth";
import { PAYMENT_METHODS } from "@/core/finance/payment-methods";
import { BILLING_CYCLE_CODES, CLINIC_PAYMENT_KIND_CODES } from "@/core/db/vocabulary-seed";
import { parsePublicContact } from "@/core/clinics/public-contact";
import { setPublicContact } from "@/core/clinics/settings";
import { resolveClinicCity } from "@/core/clinics/cities";
import { LOCATION_REQUIRED, parseClinicLocation } from "@/core/clinics/location";
import { getClinicAnalytics, type ClinicAnalytics } from "@/core/admin/clinic-analytics";
import { recordPriceChange } from "@/core/admin/billing";

export type AdminActionState = { error?: string; saved?: boolean; needsTotp?: boolean };

/** True for a Postgres unique-constraint violation (e.g. duplicate username). */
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

const createClinicSchema = z.object({
  clinicName: z.string().trim().min(2, "Clinic name is required."),
  adminFullName: z.string().trim().min(2, "Admin name is required."),
  adminUsername: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(32, "Username must be at most 32 characters.")
    .transform((s) => s.toLowerCase())
    .refine((s) => USERNAME_REGEX.test(s), {
      message: "Username may use lowercase letters, digits, and . _ - only.",
    }),
  adminPassword: z.string().min(8, "Password must be at least 8 characters."),
});

/**
 * Creates a clinic with its selected specialties, plus that clinic's first
 * Clinic Admin — the core B2B onboarding action (CLAUDE.md §6, Product decision).
 * Both rows are written in ONE transaction so we never leave a clinic without an
 * admin (or vice-versa).
 *
 * DRIZZLE: straightforward inserts in a transaction — the query builder's job.
 */
export async function createClinicWithAdmin(
  _prevState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  await requireAdminCapability("clinics:create");

  const parsed = createClinicSchema.safeParse({
    clinicName: formData.get("clinicName"),
    adminFullName: formData.get("adminFullName"),
    adminUsername: formData.get("adminUsername"),
    adminPassword: formData.get("adminPassword"),
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  // Only "available" specialties may be enabled; anything else is dropped.
  const allowed = new Set(availableSpecialtyIds());
  const modulesEnabled = formData
    .getAll("modules")
    .map(String)
    .filter((id) => allowed.has(id));

  // Optional account manager (a valid, non-deleted super-admin).
  const assigneeId = String(formData.get("assignedTo") ?? "").trim() || null;
  let assignedTo: string | null = null;
  if (assigneeId) {
    const found = await findAssignableManager(assigneeId);
    if (!found) return { error: "Not a valid team member for account manager." };
    assignedTo = found;
  }

  // Public address + opening hours, optional at creation. Same parser the clinic's
  // own settings page uses, so the two forms cannot disagree about what a valid week is.
  const contact = parsePublicContact(formData);
  if (!contact.ok) return { error: contact.error };

  // Map location, REQUIRED (owner, 2026-12-04) — the patient's "Get directions" link.
  const pinned = parseClinicLocation(String(formData.get("location") ?? "").slice(0, 300));
  if ("error" in pinned) return { error: pinned.error };
  if (!pinned.location) return { error: LOCATION_REQUIRED };

  // Province + city, REQUIRED (owner, 2026-12-06, PA-CL-8) — the patient app finds a
  // clinic by its city. Resolved before the clinic exists, so a missing one is a form
  // error, not a clinic made without it. A brand-new town is created here.
  const place = await resolveClinicCity(formData.get("province"), formData.get("city"));
  if ("error" in place) return { error: place.error };

  // Starting MRN, as the clinic wants it ("GS-00000001"); empty = FA-100001. Checked
  // BEFORE the clinic is created, so a typo is a form error rather than a clinic
  // half-set-up. A new clinic has no patients, so it cannot collide.
  const startingMrn = String(formData.get("startingMrn") ?? "").trim();
  if (startingMrn) {
    const series = parseStartingMrn(startingMrn);
    if ("error" in series) return { error: series.error };
  }

  // Free trial (owner, 2026-11-17): ticked, the clinic starts on trial today and its
  // access ends at the end of the chosen day.
  let trialEndsAt: Date | null = null;
  if (formData.get("trial") === "on") {
    const end = parseTrialEnd(String(formData.get("trialEndsOn") ?? ""));
    if ("error" in end) return { error: end.error };
    trialEndsAt = end.date;
  }

  const passwordHash = await hashPassword(parsed.data.adminPassword);

  let newClinicId: string;
  try {
    newClinicId = await createClinicWithAdminRecord({
      clinicName: parsed.data.clinicName,
      modulesEnabled,
      assignedTo,
      adminUsername: parsed.data.adminUsername,
      adminPasswordHash: passwordHash,
      adminFullName: parsed.data.adminFullName,
      publicAddress: contact.values.publicAddress,
      openingHours: contact.values.openingHours,
      location: pinned.location,
      province: place.province,
      cityId: place.cityId,
      trialEndsAt,
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { error: "That username is already in use." };
    }
    throw err;
  }

  if (startingMrn) {
    const set = await setClinicMrnSeries(newClinicId, startingMrn);
    if ("error" in set) report(new Error(set.error), { op: "admin.createClinic.mrn", clinicId: newClinicId });
  }

  // Optional logo picked at creation — save it now the clinic has an id. Invalid
  // files are skipped silently (the clinic is already created; it can be fixed on
  // the clinic's Logo card).
  const logoFile = formData.get("logo");
  if (logoFile instanceof File && logoFile.size > 0) {
    const ext = LOGO_EXT[logoFile.type];
    if (ext && logoFile.size <= MAX_LOGO_BYTES) {
      const key = await saveClinicFile(newClinicId, "logo", Buffer.from(await logoFile.arrayBuffer()), ext);
      await updateClinicFields(newClinicId, { logoKey: key });
    }
  }

  await logActivity({
    action: "create",
    entity: "clinic",
    entityId: newClinicId,
    clinicId: newClinicId,
    summary: `Created clinic “${parsed.data.clinicName}” with admin @${parsed.data.adminUsername}${
      trialEndsAt ? ` on a free trial until ${localIsoDate(trialEndsAt)}` : ""
    }`,
  });
  // Land on the clinic itself, not the list. The form captures only a name, its
  // modules and an admin login; the subscription, plan, billing, capabilities and
  // contact details all live on the detail page, so creating one is never the end of
  // the job — sending the user back to the list just makes them hunt for the row they
  // have this second created. The list is still revalidated so it is fresh whenever
  // they do return to it.
  revalidatePath("/admin");
  redirect(`/admin/clinics/${newClinicId}?created=1`);
}

const clinicSettingsSchema = z.object({
  name: z.string().trim().min(2, "Clinic name is required."),
  // How long trashed records stay in the clinic-level Trash (super-admin-set).
  trashRetentionDays: z.coerce
    .number({ message: "Enter a number of days." })
    .int("Whole days only.")
    .min(1, "At least 1 day.")
    .max(3650, "That's too long (max 3650 days)."),
  // Per-clinic WhatsApp SENDER (Meta Cloud API) — provisioned by the super admin.
  whatsappPhoneNumberId: z.string().trim().max(64).optional(),
  // Stored as E.164 like every other number (it was free text).
  whatsappDisplayNumber: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v) => (v ? toE164(v) : { phone: null, valid: true }))
    .refine((r) => r.valid, { message: PHONE_ERROR })
    .transform((r) => r.phone ?? undefined),
  whatsappSenderName: z.string().trim().max(120).optional(),
});

/**
 * Saves a clinic's core super-admin settings in one call — name, specialties
 * (`modules`), optional features (`features`), trash retention and the WhatsApp
 * sender. Unknown ids in any group are dropped. Access control (capabilities +
 * log access) has its own saves. Only the super admin can change these.
 */
/**
 * A team member who is not a full admin acts only on the clinics they manage (owner,
 * 2026-11-14: an account manager may switch the voice scribe or clinical notes off for
 * THEIR clinics, not anyone's). The clinic page already hides the others; this is the
 * server's half, because an action can be called without the page.
 */
const NOT_YOUR_CLINIC = "You can only change clinics you manage.";
type AdminUser = Awaited<ReturnType<typeof requireAdminCapability>>;

/**
 * The live clinic, if this admin may act on it — every action that names a clinic
 * starts here (2026-11-14), so an account manager's reach is the clinics they manage
 * however the action is called.
 */
async function clinicYouManage(admin: AdminUser, clinicId: string) {
  const clinic = await getLiveClinic(clinicId);
  if (!clinic) return { error: "Clinic not found." } as const;
  if (!managesClinic(admin, clinic)) return { error: NOT_YOUR_CLINIC } as const;
  return { clinic } as const;
}

/** The same, for an action that names a clinic's staff member. */
async function clinicUserYouManage(admin: AdminUser, userId: string) {
  const clinicId = await clinicOfClinicUser(userId);
  if (!clinicId) return { error: "Staff member not found." } as const;
  return clinicYouManage(admin, clinicId);
}

export async function updateClinic(
  clinicId: string,
  _prevState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  // Before anything is written (the MRN series below saves on its own).
  const scope = await getClinic(clinicId);
  if (!scope) return { error: "Clinic not found." };
  if (!managesClinic(admin, scope)) return { error: NOT_YOUR_CLINIC };

  const parsed = clinicSettingsSchema.safeParse({
    name: formData.get("name"),
    trashRetentionDays: formData.get("trashRetentionDays") ?? 30,
    whatsappPhoneNumberId: formData.get("whatsappPhoneNumberId") ?? undefined,
    whatsappDisplayNumber: formData.get("whatsappDisplayNumber") ?? undefined,
    whatsappSenderName: formData.get("whatsappSenderName") ?? undefined,
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  // The clinic's next MRN — changing it starts a new series for NEW patients only.
  // First, so a refused series ("already used") stops the save with nothing changed.
  const startingMrn = String(formData.get("startingMrn") ?? "").trim();
  let mrnChanged = false;
  if (startingMrn) {
    const set = await setClinicMrnSeries(clinicId, startingMrn);
    if ("error" in set) return { error: set.error };
    mrnChanged = set.changed;
  }

  const specialtyAllowed = new Set(availableSpecialtyIds());
  const modulesEnabled = formData
    .getAll("modules")
    .map(String)
    .filter((id) => specialtyAllowed.has(id));

  const featureAllowed = new Set<string>(CLINIC_FEATURE_IDS);
  const featuresEnabled = formData
    .getAll("features")
    .map(String)
    .filter((id) => featureAllowed.has(id));

  // Was the sales feature off before this save? If so, and it's on now, we backfill
  // the ledger below so the report shows history the moment the feature is enabled.
  // `getClinic`, NOT `getLiveClinic`: this read has never filtered `deleted_at`,
  // unlike the other admin actions, and adding that guard here would be a silent
  // behaviour change smuggled in with a refactor. Worth settling deliberately one day
  // — a trashed clinic arguably should not be editable — but not as a side effect.
  const before = await getClinic(clinicId);
  const salesNewlyEnabled =
    featuresEnabled.includes("sales") &&
    !(before?.featuresEnabled ?? []).includes("sales");

  // Capability upkeep: if this clinic has a RESTRICTED capability whitelist and a
  // feature is newly enabled, allow that feature's slugs by default — otherwise
  // the new feature's actions would be silently disabled. (No-op when capabilities
  // is NULL = all allowed, the common case.)
  let capabilities = before?.capabilities ?? null;
  if (capabilities) {
    const newlyUsable = usableCapabilitySlugs(featuresEnabled).filter(
      (s) => !usableCapabilitySlugs(before?.featuresEnabled ?? null).includes(s),
    );
    if (newlyUsable.length) {
      capabilities = sanitizePermissions([...capabilities, ...newlyUsable]);
    }
  }

  try {
    await updateClinicFields(clinicId, {
      name: parsed.data.name,
      modulesEnabled,
      featuresEnabled,
      capabilities,
      trashRetentionDays: parsed.data.trashRetentionDays,
      // Per-clinic WhatsApp sender (empty → cleared). phone_number_id is unique
      // across clinics (the inbound routing key) — a duplicate is rejected below.
      whatsappPhoneNumberId: parsed.data.whatsappPhoneNumberId || null,
      whatsappDisplayNumber: parsed.data.whatsappDisplayNumber || null,
      whatsappSenderName: parsed.data.whatsappSenderName || null,
      updatedAt: new Date(),
    });
  } catch (err) {
    const code = (err as { cause?: { code?: string }; code?: string })?.cause?.code ??
      (err as { code?: string })?.code;
    if (code === "23505") {
      return { error: "That WhatsApp number id is already assigned to another clinic." };
    }
    throw err;
  }

  // Snapshot sales for the clinic's already-completed appointments (idempotent).
  if (salesNewlyEnabled) {
    await backfillClinicSales(clinicId);
  }

  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Updated settings for clinic “${parsed.data.name}”${mrnChanged ? ` (next MRN ${startingMrn.toUpperCase()})` : ""}`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  // Features + log access change what the clinic admin's own panel/nav shows.
  revalidatePath("/clinic", "layout");
  // Save IN PLACE. This card sits on a long detail page beside a dozen others —
  // billing, capabilities, contact, logo — every one of which returns { saved } and
  // shows its own toast. Redirecting to the clinics list made this the only control
  // that threw you off the page you were working on, and off the very clinic you were
  // editing. The revalidate calls above already refresh what changed.
  return { saved: true };
}

/**
 * Sets a clinic's lifecycle status (super-admin control plane, Feature 2). Moving
 * to a NON-usable status (suspended / past_due / cancelled) revokes all staff
 * sessions so access is cut immediately — the `requireRole` login-block then keeps
 * them out on every subsequent request. Moving to `active` clears the suspend
 * fields. super-admin only; audited.
 */
export async function setClinicStatus(
  clinicId: string,
  status: string,
  reason?: string,
  password?: string,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  if (!isClinicStatus(status)) return { error: "Unknown status." };
  const target = status as ClinicStatus;

  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const before = scoped.clinic;

  const now = new Date();
  const nowUnusable = !isClinicUsable({ status: target, trialEndsAt: null });

  // PAUSING access (any transition to an unusable status — suspend / past_due /
  // cancel) is deliberately restricted: only the owner / a full super-admin may do
  // it (NOT an account manager), and it requires a password step-up. Overdue clinics
  // are never auto-paused — this is the only path that locks a clinic out.
  if (nowUnusable) {
    if (!canManageTeam(admin)) {
      return { error: "Only the owner or a super admin can pause a clinic’s access." };
    }
    if (!(await verifyCurrentUserPassword(password ?? ""))) {
      return { error: "Incorrect password." };
    }
  }

  // Field bookkeeping: record when suspended (+ why), and when (re)activated.
  const patch: Record<string, unknown> = { status: target, updatedAt: now };
  // First time it enters trial → stamp the trial start (never overwrite an earlier one).
  if (target === "trial" && !before.trialStartAt) patch.trialStartAt = now;
  if (target === "suspended") {
    patch.suspendedAt = now;
    patch.suspendReason = reason?.trim() || null;
  } else if (target === "active") {
    // Billing starts ONCE. Resuming a paused clinic used to restart it from today,
    // which wiped what it owed and turned its past payments into credit. A trial
    // clinic starts billing now; one that was billed from creation (no date stored)
    // keeps that anchor.
    patch.activatedAt = before.activatedAt ?? (before.status === "trial" ? now : before.createdAt);
    patch.suspendedAt = null;
    patch.suspendReason = null;
  } else if (target === "past_due" || target === "cancelled") {
    patch.suspendReason = reason?.trim() || null;
  }

  await setClinicStatusFields(clinicId, patch, nowUnusable);
  if (!nowUnusable) await startFromScratchIfWasLocked(before);

  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Set clinic “${before.name}” status ${before.status} → ${target}${
      reason?.trim() ? ` (${reason.trim()})` : ""
    }`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  revalidatePath("/clinic", "layout");
  return { saved: true };
}

/**
 * Extends (or starts) a clinic's trial by N days and sets status to `trial`.
 * Base is the later of now / the current trial end, so extending never shortens
 * an active trial. Re-enables a suspended clinic (status becomes usable). Audited.
 */
export async function extendTrial(
  clinicId: string,
  days: number,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  const n = Math.trunc(Number(days));
  if (!Number.isFinite(n) || n < 1 || n > 365) {
    return { error: "Enter 1–365 days." };
  }

  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const before = scoped.clinic;

  const now = Date.now();
  const base = Math.max(now, before.trialEndsAt?.getTime() ?? now);
  const newEnd = new Date(base + n * 24 * 60 * 60 * 1000);

  await updateClinicFields(clinicId, {
      status: "trial",
      // Stamp the trial start the first time (starting or extending a fresh trial).
      trialStartAt: before.trialStartAt ?? new Date(),
      trialEndsAt: newEnd,
      // Extending re-enables access — clear any suspension.
      suspendedAt: null,
      suspendReason: null,
      updatedAt: new Date(),
    });
  await startFromScratchIfWasLocked(before);

  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Extended trial for “${before.name}” by ${n} day${n === 1 ? "" : "s"} (until ${newEnd.toISOString().slice(0, 10)})`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  revalidatePath("/clinic", "layout");
  return { saved: true };
}

/** Every `resource:action` slug a clinic with these features can use. */
function usableCapabilitySlugs(featuresEnabled: string[] | null): string[] {
  return resourcesForClinic(featuresEnabled).flatMap((r) =>
    r.actions.map((a) => permId(r.id, a)),
  );
}

/**
 * Sets a clinic's capability WHITELIST (super-admin granular control, Feature 3):
 * the `resource:action` slugs the clinic is allowed to use. `can()` intersects
 * these with each user's own permissions, so dropping a slug disables that action
 * for EVERY user in the clinic. When ALL usable slugs are allowed we store NULL
 * ("all") — the clean default that also lets a later-enabled feature work without
 * revisiting. super-admin only; audited.
 */
export async function setClinicCapabilities(
  clinicId: string,
  slugs: string[],
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");

  const before = await getLiveClinic(clinicId);
  if (!before) return { error: "Clinic not found." };
  if (!managesClinic(admin, before)) return { error: NOT_YOUR_CLINIC };

  const usable = usableCapabilitySlugs(before.featuresEnabled);
  const usableSet = new Set(usable);
  // Keep only recognised slugs the clinic can actually use.
  const checked = sanitizePermissions(slugs).filter((s) => usableSet.has(s));
  // All usable allowed → NULL (unrestricted); otherwise store the explicit whitelist.
  const capabilities = checked.length >= usable.length ? null : checked;

  await updateClinicFields(clinicId, { capabilities, updatedAt: new Date() });

  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: capabilities
      ? `Restricted clinic “${before.name}” capabilities (${capabilities.length}/${usable.length} actions allowed)`
      : `Cleared clinic “${before.name}” capability restrictions (all allowed)`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  // Capabilities change what every staff member's nav + buttons show.
  revalidatePath("/clinic", "layout");
  return { saved: true };
}

/**
 * Sets a clinic's ACTIVITY-LOG ACCESS — the log ACTION categories the clinic admin
 * may see on /clinic/logs. Empty = no log access at all. Part of "Access control"
 * alongside capabilities. super-admin only; audited.
 */
export async function setClinicLogAccess(
  clinicId: string,
  ids: string[],
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");

  const before = await getLiveClinic(clinicId);
  if (!before) return { error: "Clinic not found." };
  if (!managesClinic(admin, before)) return { error: NOT_YOUR_CLINIC };

  const logAccess = sanitizeLogAccess(ids);
  await updateClinicFields(clinicId, { logAccess, updatedAt: new Date() });

  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: logAccess.length
      ? `Set clinic “${before.name}” log access (${logAccess.length} categor${logAccess.length === 1 ? "y" : "ies"})`
      : `Removed clinic “${before.name}” log access`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/clinic", "layout");
  return { saved: true };
}

const contactSchema = z.object({
  ownerName: z.string().trim().max(160).optional(),
  ownerEmail: z
    .string()
    .trim()
    .max(200)
    .optional()
    .refine((v) => !v || z.string().email().safeParse(v).success, {
      message: "Enter a valid email address.",
    }),
  ownerPhone: z
    .string()
    .trim()
    .max(40)
    .optional()
    .transform((v) => (v ? toE164(v) : { phone: null, valid: true }))
    .refine((r) => r.valid, { message: PHONE_ERROR })
    .transform((r) => r.phone ?? undefined),
  country: z.string().trim().max(80).optional(),
  province: z.string().trim().max(40).optional(),
  city: z.string().trim().max(80).optional(),
  address: z.string().trim().max(400).optional(),
  region: z.string().trim().max(40).optional(),
  timezone: z.string().trim().min(1).max(64),
  notes: z.string().trim().max(4000).optional(),
});

/**
 * Saves a clinic's owner / contact / region / timezone / internal notes
 * (super-admin control plane, Feature 4). Empty fields are stored as NULL. The
 * timezone is used for availability + reminder day-bounds (see the deploy caveat
 * in .claude/database.md). super-admin only; audited.
 */
/**
 * The clinic's PATIENT-FACING address and opening hours.
 *
 * Kept apart from `updateClinicContact` above, which owns the CRM/bill-to address that
 * prints on our own subscription invoices. A group's billing may go to a head office
 * while patients need the branch, so one field could not serve both and there is no
 * fallback between them: sending a patient to a billing address because it was the only
 * one we had is a worse failure than saying nothing.
 *
 * The clinic admin edits the same two columns on /clinic/settings. Two authorised
 * editors, last write wins — and the clinic's own words should generally win, which is
 * why this exists to PREFILL at onboarding rather than to own the field.
 */
/**
 * The clinic scorecard, loaded when the analytics dialog opens.
 *
 * An ACTION rather than page data: the card runs about a dozen aggregates over the
 * clinic's whole history, and most visits to a clinic page are to change a setting,
 * not to read this. Paying for it on every load would slow the page for everyone.
 *
 * Gated on `clinics:view` — the same capability that lets someone open the clinic at
 * all. It exposes no more than the page already does, just aggregated.
 */
export async function loadClinicAnalytics(
  clinicId: string,
  months: number | null = 3,
): Promise<{ data: ClinicAnalytics } | { error: string }> {
  await requireAdminCapability("clinics:view");
  const data = await getClinicAnalytics(clinicId, { months });
  if (!data) return { error: "Clinic not found." };
  return { data };
}

export async function updateClinicPublicContact(
  clinicId: string,
  _prevState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");

  const parsed = parsePublicContact(formData);
  if (!parsed.ok) return { error: parsed.error };

  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const before = scoped.clinic;

  await setPublicContact(clinicId, parsed.values);

  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    // No values in the summary: the address is the clinic's, and there is no reason to
    // copy it into a second place that is read by other people.
    summary: `Updated public address and opening hours for clinic “${before.name}”`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  // The clinic's own settings page renders the same two columns.
  revalidatePath("/clinic/settings");
  return { saved: true };
}

/**
 * The clinic's pin on the map (owner, 2026-12-04) — the "Get directions" link in the
 * patient's WhatsApp messages. Super admin or the clinic's account manager
 * (`clinicYouManage`). Pasted as one "latitude, longitude" value and read by the same
 * pure parser the form uses. Required: it can be corrected but not cleared.
 */
export async function updateClinicLocation(
  clinicId: string,
  _prevState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  const raw = formData.get("location");
  const parsed = parseClinicLocation(typeof raw === "string" ? raw.slice(0, 300) : "");
  if ("error" in parsed) return { error: parsed.error };
  // Required (owner, 2026-12-04): a pin can be corrected, never cleared.
  if (!parsed.location) return { error: LOCATION_REQUIRED };

  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };

  await updateClinicFields(clinicId, {
    latitude: parsed.location.latitude,
    longitude: parsed.location.longitude,
    updatedAt: new Date(),
  });
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Set the map location for clinic “${scoped.clinic.name}”`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

export async function updateClinicContact(
  clinicId: string,
  _prevState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");

  const parsed = contactSchema.safeParse({
    ownerName: formData.get("ownerName") ?? undefined,
    ownerEmail: formData.get("ownerEmail") ?? undefined,
    ownerPhone: formData.get("ownerPhone") ?? undefined,
    country: formData.get("country") ?? undefined,
    province: formData.get("province") ?? undefined,
    city: formData.get("city") ?? undefined,
    address: formData.get("address") ?? undefined,
    region: formData.get("region") ?? undefined,
    timezone: formData.get("timezone") ?? "Asia/Karachi",
    notes: formData.get("notes") ?? undefined,
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }
  const d = parsed.data;
  const orNull = (v?: string) => (v && v.length ? v : null);

  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const before = scoped.clinic;

  // The city is TYPED, so it is resolved to a row here — found or created. REQUIRED
  // (owner, 2026-12-06, PA-CL-8), like the map pin: the patient app finds a clinic by
  // its city, so it can be corrected here but never cleared. A clinic saved before the
  // rule has to have it filled in the next time this card is saved. A city without a
  // province cannot be filed (two Mirpurs), so the province is required with it.
  const place = await resolveClinicCity(d.province, d.city);
  if ("error" in place) return { error: place.error };
  const { province, cityId } = place;

  await updateClinicFields(clinicId, {
      ownerName: orNull(d.ownerName),
      ownerEmail: orNull(d.ownerEmail),
      ownerPhone: orNull(d.ownerPhone),
      country: orNull(d.country),
      province,
      cityId,
      address: orNull(d.address),
      region: orNull(d.region),
      timezone: d.timezone,
      notes: orNull(d.notes),
      updatedAt: new Date(),
    });

  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Updated owner & contact for clinic “${before.name}”`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/**
 * Starts a READ-ONLY impersonation ("view as clinic", Feature 5): the super-admin's
 * session gets `impersonated_clinic_id`, so they resolve as a view-only clinic_admin
 * of that clinic (see getCurrentUser). STEP-UP: re-enter the password, plus a TOTP /
 * backup code when the super-admin has 2FA (Feature 1). Heavily audited — patient
 * data. Redirects into the clinic workspace on success.
 */
export async function startImpersonation(
  clinicId: string,
  password: string,
  totp?: string,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("impersonate:view");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };

  if (!(await verifyCurrentUserPassword(password))) {
    return { error: "Incorrect password." };
  }

  // 2FA step-up for a super-admin who enrolled it (Feature 1 deferred item).
  const me = await getMyTotpSecrets(admin.id);
  if (me?.totpEnabled && me.totpSecret) {
    const code = (totp ?? "").trim();
    if (!code) return { error: "Enter your 6-digit authenticator code.", needsTotp: true };
    let ok = verifyTotp(me.totpSecret, code);
    if (!ok) {
      const remaining = consumeBackupCode(me.totpBackup ?? [], code);
      if (remaining) {
        ok = true;
        await setMyBackupCodes(admin.id, remaining);
      }
    }
    if (!ok) return { error: "Invalid authentication code.", needsTotp: true };
  }

  const clinic = await getLiveClinic(clinicId);
  if (!clinic) return { error: "Clinic not found." };

  await setSessionImpersonation(clinicId);

  // Log against the clinic (transparency in its own log) as the REAL super-admin.
  await logActivityAs(
    { clinicId, userId: admin.id, name: admin.username, role: "super_admin" },
    {
      action: "login",
      entity: "clinic",
      entityId: clinicId,
      summary: `Started viewing clinic “${clinic.name}” as support (impersonation)`,
    },
  );
  revalidatePath("/clinic", "layout");
  redirect("/clinic");
}


const priceSchema = z.object({
  monthlyPrice: z.coerce.number().int("Whole PKR only.").min(0, "Cannot be negative.").max(100_000_000),
  billingCycle: z.enum(BILLING_CYCLE_CODES),
  graceDays: z.coerce.number().int().min(0, "Cannot be negative.").max(365),
});

/** Sets a clinic's subscription price / expected cycle / grace days (Feature 6).
 *  Re-syncs the billing status (a price/grace change can flip active↔past_due). */
export async function setClinicPrice(
  clinicId: string,
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("billing:edit");
  const parsed = priceSchema.safeParse({
    monthlyPrice: formData.get("monthlyPrice") ?? 0,
    billingCycle: formData.get("billingCycle") ?? "monthly",
    graceDays: formData.get("graceDays") ?? 7,
  });
  if (!parsed.success) return { error: zodErrorMessage(parsed.error) };

  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const before = scoped.clinic;

  await updateClinicFields(clinicId, {
      monthlyPrice: parsed.data.monthlyPrice,
      billingCycle: parsed.data.billingCycle,
      graceDays: parsed.data.graceDays,
      updatedAt: new Date(),
    });
  // Record the change so past months keep the price they were billed at. Only when the
  // figure actually moved — saving the grace days alone must not create a price event,
  // or the history fills with rows that changed nothing.
  if (parsed.data.monthlyPrice !== before.monthlyPrice) {
    await recordPriceChange(clinicId, parsed.data.monthlyPrice, admin.id, admin.fullName);
  }
  await syncClinicBillingStatus(clinicId);

  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Set billing for “${before.name}”: ${parsed.data.monthlyPrice} PKR / ${parsed.data.billingCycle}, grace ${parsed.data.graceDays}d`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  return { saved: true };
}

const clinicPaymentSchema = z.object({
  amount: z.coerce.number().int("Whole PKR only.").positive("Amount must be positive."),
  kind: z.enum(CLINIC_PAYMENT_KIND_CODES).optional(),
  method: z.enum(PAYMENT_METHODS).optional(),
  reference: z.string().trim().max(120).optional(),
  note: z.string().trim().max(500).optional(),
  occurredAt: z.string().trim().optional(),
  // Follow-up: when the clinic promised to clear any REMAINING balance.
  commitmentAt: z.string().trim().optional(),
  commitmentNote: z.string().trim().max(300).optional(),
  // The subscription invoice this payment is for (optional).
  invoiceId: z.string().uuid("Pick an invoice from the list.").optional(),
  // How much of it is for one-time fees (0152). Empty = automatic: fees first.
  feeAmount: z.coerce.number().int().min(0, "The fee part can't be negative.").optional(),
});

/** Records a manual clinic→FlexicaAI payment (extends paid-through) — Feature 6. */
export async function recordClinicPaymentAction(
  clinicId: string,
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("billing:create");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const parsed = clinicPaymentSchema.safeParse({
    amount: formData.get("amount"),
    kind: formData.get("kind") || undefined,
    method: formData.get("method") || undefined,
    reference: formData.get("reference") || undefined,
    note: formData.get("note") || undefined,
    occurredAt: formData.get("occurredAt") || undefined,
    commitmentAt: formData.get("commitmentAt") || undefined,
    commitmentNote: formData.get("commitmentNote") || undefined,
    invoiceId: formData.get("invoiceId") || undefined,
    feeAmount: formData.get("feeAmount") || undefined,
  });
  if (!parsed.success) return { error: zodErrorMessage(parsed.error) };
  if (parsed.data.invoiceId && !(await isLiveInvoiceOfClinic(parsed.data.invoiceId, clinicId))) {
    return { error: "That invoice is not one of this clinic's, or it was voided." };
  }
  if (parsed.data.feeAmount !== undefined && parsed.data.feeAmount > parsed.data.amount) {
    return { error: "The one-time fee part can't be more than the amount." };
  }

  const occurredAt = parsed.data.occurredAt ? new Date(parsed.data.occurredAt) : undefined;
  if (occurredAt && Number.isNaN(occurredAt.getTime())) return { error: "Invalid date." };
  const commitmentAt = parsed.data.commitmentAt ? new Date(parsed.data.commitmentAt) : null;
  if (commitmentAt && Number.isNaN(commitmentAt.getTime())) return { error: "Invalid follow-up date." };
  const kind = parsed.data.kind ?? "payment";
  // The part for one-time fees: as typed, or — left empty on a payment — fees FIRST
  // (owner, 2026-11-17): what the invoice it is recorded against still owes on its
  // fees, else what the clinic still owes on its fees. A refund or credit is all
  // subscription unless a fee part is typed.
  const feeAmount =
    parsed.data.feeAmount ??
    (kind === "payment"
      ? defaultFeeShare(
          parsed.data.amount,
          parsed.data.invoiceId ? await invoiceFeesOwed(parsed.data.invoiceId) : await clinicFeesOwed(clinicId),
        )
      : 0);

  const res = await recordClinicPayment({
    clinicId,
    amount: parsed.data.amount,
    kind,
    method: parsed.data.method,
    reference: parsed.data.reference,
    note: parsed.data.note,
    occurredAt,
    recordedBy: admin.id,
    recordedByName: admin.username,
    // A refund/credit isn't a promise to pay — only carry a follow-up on a payment.
    commitmentAt: kind === "payment" ? commitmentAt : null,
    commitmentNote: kind === "payment" ? parsed.data.commitmentNote : undefined,
    invoiceId: parsed.data.invoiceId ?? null,
    feeAmount,
  });
  if ("error" in res) return { error: res.error };

  const verb = kind === "refund" ? "Refunded" : kind === "credit" ? "Credited" : "Recorded payment";
  await logActivity({
    action: "create",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `${verb} clinic ${parsed.data.amount} PKR${feeAmount > 0 && kind !== "credit" ? ` (${feeAmount} for one-time fees)` : ""}`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  revalidatePath("/admin/finance/invoices");
  return { saved: true };
}

/**
 * Ties an already-recorded payment to one of the clinic's subscription invoices, or
 * unties it (`invoiceId` null) — for payments recorded before invoices had a status,
 * or against the wrong invoice. The amount is untouched, so the clinic's balance does
 * not move; only which invoice shows as paid does.
 */
export async function setClinicPaymentInvoiceAction(
  clinicId: string,
  paymentId: string,
  invoiceId: string | null,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("billing:edit");
  const ids = z.object({ paymentId: z.string().uuid(), invoiceId: z.string().uuid().nullable() }).safeParse({ paymentId, invoiceId });
  if (!ids.success) return { error: "Invalid payment or invoice." };
  const c = await getClinic(clinicId);
  if (!c) return { error: "Clinic not found." };
  if (!managesClinic(admin, c)) {
    return { error: "You can only change billing for clinics you manage." };
  }
  const res = await setPaymentInvoice(clinicId, ids.data.paymentId, ids.data.invoiceId);
  if ("error" in res) return { error: res.error };
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: ids.data.invoiceId ? "Linked a clinic payment to a subscription invoice" : "Unlinked a clinic payment from its subscription invoice",
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin/finance/invoices");
  return { saved: true };
}

/**
 * Assigns (or clears) a clinic's account manager — a team member (super-admin).
 *
 * `notify` false assigns WITHOUT telling the clinic, for a temporary cover while a
 * colleague is away. It defaults to true so a caller that omits it announces the
 * change, which is what everybody expects; forgetting the argument cannot produce
 * silence. Clearing the manager never notifies either way.
 */
export async function setClinicAssigneeAction(
  clinicId: string,
  assigneeId: string | null,
  notify = true,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };

  let assigned: string | null = null;
  let name = "unassigned";
  if (assigneeId) {
    const m = await getTeamMember(assigneeId);
    if (!m) return { error: "Not a valid team member." };
    assigned = m.id;
    name = m.fullName ?? m.username;
  }

  // Read the CURRENT manager first, purely so the audit line can be true. Saving the
  // same manager with `notify` false is a real and useful action — it clears
  // `assigned_at`, which stops a notice the clinic is looking at right now — but
  // logging that as "Assigned clinic to X" would record a reassignment that never
  // happened. One extra read on an infrequent action, for a trail that does not lie.
  const before = await getClinic(clinicId);
  const unchanged = assigned !== null && before?.assignedTo === assigned;

  await updateClinicFields(clinicId, accountManagerFields(assigned, { notify }));
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    // Whether the clinic was told is part of what happened, so the trail records it.
    // Otherwise a silent handover is indistinguishable from an announced one later.
    summary: !assigned
      ? "Cleared the clinic's account manager"
      : unchanged
        ? `Stopped the account-manager notice for ${name}`
        : `Assigned clinic to ${name}${notify ? "" : " (clinic not notified)"}`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  return { saved: true };
}

/**
 * Set or clear a clinic's health follow-up (the churn / usage-flag snooze on the
 * Owner Overview). A future date parks the clinic under "Following up"; an empty
 * date clears it. Gated by `metrics:view` (whoever sees the alerts); a scoped team
 * member may only action clinics assigned to them.
 */
export async function setHealthFollowupAction(
  clinicId: string,
  input: { at?: string | null; note?: string | null },
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("metrics:view");

  // Scope: a non-full admin (account manager) may only action their own clinics.
  const c = await getLiveClinic(clinicId);
  if (!c) return { error: "Clinic not found." };
  if (!managesClinic(admin, c)) {
    return { error: "You can only follow up on clinics assigned to you." };
  }

  const at = input.at ? new Date(input.at) : null;
  if (at && Number.isNaN(at.getTime())) return { error: "Invalid follow-up date." };
  const note = input.note?.trim() || null;

  await setHealthFollowup(clinicId, at, note);
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: at ? `Set health follow-up for ${c.name}` : `Cleared health follow-up for ${c.name}`,
  });
  revalidatePath("/admin/overview");
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/**
 * Set or clear a clinic's PAYMENT follow-up (the promised-payment date + note on an
 * overdue subscription) from the Overview dues list — no payment recorded. Gated by
 * `billing:edit`; a scoped team member may only action clinics assigned to them.
 */
export async function setPaymentCommitmentAction(
  clinicId: string,
  input: { at?: string | null; note?: string | null },
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("billing:edit");

  const c = await getLiveClinic(clinicId);
  if (!c) return { error: "Clinic not found." };
  if (!managesClinic(admin, c)) {
    return { error: "You can only follow up on clinics assigned to you." };
  }

  const at = input.at ? new Date(input.at) : null;
  if (at && Number.isNaN(at.getTime())) return { error: "Invalid follow-up date." };
  const note = input.note?.trim() || null;

  await setPaymentCommitment(clinicId, at, note);
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: at ? `Set payment follow-up for ${c.name}` : `Cleared payment follow-up for ${c.name}`,
  });
  revalidatePath("/admin/overview");
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/**
 * Enable/disable the SOFT payment-due/overdue notice shown to a clinic's own staff.
 * Available to the owner / full super-admin and the clinic's ACCOUNT MANAGER (scoped),
 * mirroring the follow-up actions. Does not affect the super-admin dues list or the
 * hard `past_due` lock. Gated by `metrics:view` (every admin sub-role holds it).
 */
export async function setPaymentNoticeEnabledAction(
  clinicId: string,
  enabled: boolean,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("metrics:view");

  const c = await getLiveClinic(clinicId);
  if (!c) return { error: "Clinic not found." };
  if (!managesClinic(admin, c)) {
    return { error: "You can only change clinics assigned to you." };
  }

  await setPaymentNoticeEnabled(clinicId, enabled);
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `${enabled ? "Enabled" : "Disabled"} the payment-due notice for ${c.name}`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/**
 * Show or hide the "Free trial · ends …" pill to a clinic's staff (0153, owner
 * 2026-11-17). Same audience as the payment-notice switch: the owner / full admin and
 * the clinic's account manager. Hiding it never changes when the trial ends.
 */
export async function setTrialNoticeEnabledAction(
  clinicId: string,
  enabled: boolean,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("metrics:view");
  const c = await getLiveClinic(clinicId);
  if (!c) return { error: "Clinic not found." };
  if (!managesClinic(admin, c)) return { error: "You can only change clinics assigned to you." };

  await updateClinicFields(clinicId, { trialNoticeEnabled: enabled, updatedAt: new Date() });
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `${enabled ? "Showed" : "Hid"} the free-trial notice for ${c.name}`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/clinic", "layout");
  return { saved: true };
}

/**
 * Set how many days before the paid-through date a clinic shows in the "payment coming
 * up" list. Same audience/scope as the payment-notice toggle (owner / full super-admin /
 * the clinic's account manager). 0 disables the pre-due heads-up for the clinic.
 */
export async function setPaymentReminderDaysAction(
  clinicId: string,
  days: number,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("metrics:view");

  const c = await getLiveClinic(clinicId);
  if (!c) return { error: "Clinic not found." };
  if (!managesClinic(admin, c)) {
    return { error: "You can only change clinics assigned to you." };
  }

  const n = Math.trunc(Number(days));
  if (!Number.isFinite(n) || n < 0 || n > 90) return { error: "Enter 0–90 days." };

  await setPaymentReminderDays(clinicId, n);
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Set payment reminder to ${n} day${n === 1 ? "" : "s"} before due for ${c.name}`,
  });
  revalidatePath("/admin/overview");
  revalidatePath("/admin");
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/** Owner/super-admin/account-manager: shared access check for editing a clinic's
 *  logo — full admin OR the clinic's assigned account manager. */
async function assertCanEditClinicLogo(
  clinicId: string,
): Promise<{ error: string } | { logoKey: string | null }> {
  const admin = await requireAdminCapability("clinics:edit");
  const c = await getLiveClinic(clinicId);
  if (!c) return { error: "Clinic not found." };
  if (!managesClinic(admin, c)) {
    return { error: "You can only change clinics assigned to you." };
  }
  return { logoKey: c.logoKey };
}

/** Upload / replace a clinic's logo (owner/super-admin/account-manager). B&W in print. */
export async function uploadClinicLogo(
  clinicId: string,
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const gate = await assertCanEditClinicLogo(clinicId);
  if ("error" in gate) return gate;

  const file = formData.get("logo");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose an image to upload." };
  const ext = LOGO_EXT[file.type];
  if (!ext) return { error: "Use a JPG, PNG or WebP image." };
  if (file.size > MAX_LOGO_BYTES) return { error: "Image must be under 2 MB." };

  const data = Buffer.from(await file.arrayBuffer());
  const key = await saveClinicFile(clinicId, "logo", data, ext);
  await updateClinicFields(clinicId, { logoKey: key, updatedAt: new Date() });
  if (gate.logoKey && gate.logoKey !== key) await deleteFileByKey(gate.logoKey);

  await logActivity({ action: "update", entity: "clinic", entityId: clinicId, clinicId, summary: "Updated the clinic logo" });
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/** Remove a clinic's logo (prints revert to no logo). */
export async function removeClinicLogo(clinicId: string): Promise<AdminActionState> {
  const gate = await assertCanEditClinicLogo(clinicId);
  if ("error" in gate) return gate;
  await updateClinicFields(clinicId, { logoKey: null, updatedAt: new Date() });
  if (gate.logoKey) await deleteFileByKey(gate.logoKey);
  await logActivity({ action: "update", entity: "clinic", entityId: clinicId, clinicId, summary: "Removed the clinic logo" });
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/**
 * Upload / replace the clinic's LETTERHEAD — a blank A4 page (PDF, PNG or JPG) that
 * typed prescriptions are printed on (owner's call, 2026-10-14). Account manager (or a
 * full admin), the same rule as the logo.
 */
export async function uploadClinicLetterhead(
  clinicId: string,
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const gate = await assertCanEditClinicLogo(clinicId);
  if ("error" in gate) return gate;
  const c = await getLiveClinic(clinicId);
  const old = c?.letterheadKey ?? null;

  const file = formData.get("letterhead");
  if (!(file instanceof File) || file.size === 0) return { error: "Choose the letterhead file." };
  const ext = LETTERHEAD_MIME_EXT[file.type];
  if (!ext) return { error: "Use a PDF, PNG or JPG of the blank A4 letterhead." };
  if (file.size > MAX_LETTERHEAD_BYTES) return { error: "The letterhead must be under 5 MB." };

  const key = await saveClinicFile(clinicId, "letterhead", Buffer.from(await file.arrayBuffer()), ext);
  await updateClinicFields(clinicId, { letterheadKey: key, updatedAt: new Date() });
  if (old && old !== key) await deleteFileByKey(old);

  await logActivity({ action: "update", entity: "clinic", entityId: clinicId, clinicId, summary: "Updated the clinic letterhead" });
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/** Removes the letterhead — prescriptions go back to the plain header. */
export async function removeClinicLetterhead(clinicId: string): Promise<AdminActionState> {
  const gate = await assertCanEditClinicLogo(clinicId);
  if ("error" in gate) return gate;
  const c = await getLiveClinic(clinicId);
  await updateClinicFields(clinicId, { letterheadKey: null, updatedAt: new Date() });
  if (c?.letterheadKey) await deleteFileByKey(c.letterheadKey);
  await logActivity({ action: "update", entity: "clinic", entityId: clinicId, clinicId, summary: "Removed the clinic letterhead" });
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

const marginsSchema = z.object({
  top: z.coerce.number().int("Whole millimetres.").min(0).max(150, "Top margin: up to 150 mm."),
  bottom: z.coerce.number().int("Whole millimetres.").min(0).max(150, "Bottom margin: up to 150 mm."),
  left: z.coerce.number().int("Whole millimetres.").min(0).max(60, "Left margin: up to 60 mm."),
  right: z.coerce.number().int("Whole millimetres.").min(0).max(60, "Right margin: up to 60 mm."),
});

/** Where the writing goes on the letterhead: the four margins, in mm. */
export async function setLetterheadMargins(
  clinicId: string,
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const gate = await assertCanEditClinicLogo(clinicId);
  if ("error" in gate) return gate;
  const parsed = marginsSchema.safeParse({
    top: formData.get("top"),
    bottom: formData.get("bottom"),
    left: formData.get("left"),
    right: formData.get("right"),
  });
  if (!parsed.success) return { error: zodErrorMessage(parsed.error) };
  const m = parsed.data;
  // The box the writing goes in must still be there: A4 is 297 × 210 mm.
  if (m.top + m.bottom > 230) return { error: "Top and bottom margins leave no room to write." };
  if (m.left + m.right > 150) return { error: "Left and right margins leave no room to write." };
  await updateClinicFields(clinicId, {
    letterheadTopMm: m.top,
    letterheadBottomMm: m.bottom,
    letterheadLeftMm: m.left,
    letterheadRightMm: m.right,
    updatedAt: new Date(),
  });
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Letterhead margins set to ${m.top}/${m.bottom}/${m.left}/${m.right} mm (top/bottom/left/right)`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  return { saved: true };
}

/** Voids (soft-deletes) a clinic payment — Feature 6. */
export async function voidClinicPaymentAction(
  clinicId: string,
  paymentId: string,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("billing:delete");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const res = await voidClinicPayment(clinicId, paymentId, admin.id);
  if ("error" in res) return { error: res.error };

  await logActivity({
    action: "delete",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: "Voided a clinic payment",
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  return { saved: true };
}

const updateStaffSchema = z.object({
  fullName: z.string().trim().min(2, "Name is required."),
  username: z
    .string()
    .trim()
    .min(3, "Username must be at least 3 characters.")
    .max(32, "Username must be at most 32 characters.")
    .transform((s) => s.toLowerCase())
    .refine((s) => USERNAME_REGEX.test(s), {
      message: "Username may use lowercase letters, digits, and . _ - only.",
    }),
});

/** Edits a staff member's display name and login username. */
export async function updateStaffProfile(
  userId: string,
  _prevState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  const scoped = await clinicUserYouManage(admin, userId);
  if ("error" in scoped) return { error: scoped.error };

  const parsed = updateStaffSchema.safeParse({
    fullName: formData.get("fullName"),
    username: formData.get("username"),
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  try {
    await updateClinicUserProfile(userId, {
      fullName: parsed.data.fullName,
      username: parsed.data.username,
    });
  } catch (err) {
    if (isUniqueViolation(err)) {
      return { error: "That username is already in use." };
    }
    throw err;
  }

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: `Edited a staff profile (@${parsed.data.username})`,
  });
  revalidatePath("/admin", "layout");
  return { saved: true };
}

const resetPasswordSchema = z.object({
  password: z.string().min(8, "Password must be at least 8 characters."),
});

/**
 * Resets a user's password to a new temporary one and forces them to change it
 * on next login. Also revokes their existing sessions so the old password (and
 * any active session) can no longer be used.
 */
export async function resetUserPassword(
  userId: string,
  _prevState: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  const scoped = await clinicUserYouManage(admin, userId);
  if ("error" in scoped) return { error: scoped.error };

  const parsed = resetPasswordSchema.safeParse({
    password: formData.get("password"),
  });
  if (!parsed.success) {
    return { error: zodErrorMessage(parsed.error) };
  }

  const passwordHash = await hashPassword(parsed.data.password);
  await resetClinicUserPassword(userId, passwordHash);
  await closeResetRequests(userId, admin.id);

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: "Reset a user's password",
  });
  return { saved: true };
}

/**
 * Suspends or reactivates an account. Suspending also revokes active sessions so
 * access is cut immediately (a disabled user also fails getSessionUser's check).
 */
export async function setUserActive(
  userId: string,
  isActive: boolean,
  _formData: FormData,
): Promise<void> {
  const admin = await requireAdminCapability("clinics:edit");
  // A form action with nothing to show an error in: a refused one changes nothing.
  // The button is only drawn on the clinics this admin can see.
  const scoped = await clinicUserYouManage(admin, userId);
  if ("error" in scoped) return;

  // A CLINIC ADMIN's active state cascades to their whole clinic in ONE action:
  // suspending takes the clinic offline (staff suspended + logged out), reactivating
  // brings it back. See `setClinicUserActive` for why that is one transaction.
  await setClinicUserActive(userId, isActive);

  await logActivity({
    action: "update",
    entity: "staff",
    entityId: userId,
    summary: isActive ? "Reactivated an account" : "Suspended an account",
  });
  // We don't know the clinic id here; refresh the whole admin area.
  revalidatePath("/admin", "layout");
}

/**
 * Trashes a clinic and everything under it. SOFT delete: the clinic + all its
 * live users, patients, appointments, visits, recalls, procedures and doctor
 * leave are marked deleted under one group (children flagged cascade), so Restore
 * reverts exactly this set. All the clinic's sessions are hard-revoked (staff are
 * locked out) and its sale rows voided. Nothing is physically removed — only a
 * super-admin legal purge (Phase 3) can do that. The UI confirms by name.
 */
export async function deleteClinic(
  clinicId: string,
  password: string,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:delete");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };

  // Step-up auth: re-verify the super admin's own password before wiping a clinic.
  if (!(await verifyCurrentUserPassword(password))) {
    return { error: "Incorrect password." };
  }

  const removed = await softDeleteClinic(clinicId, admin.id);
  if (!removed) return { error: "Clinic not found." };

  await logActivity({
    action: "delete",
    entity: "clinic",
    entityId: clinicId,
    clinicId: null,
    summary: "Moved a clinic and all its data to Trash",
  });
  revalidatePath("/admin");
  redirect("/admin?deleted=1");
}

const clinicFeeSchema = z.object({
  kind: z.enum(FEE_KINDS.map((k) => k.code) as [FeeKind, ...FeeKind[]], { message: "Pick what the fee is for." }),
  description: z.string().trim().max(200).optional(),
  amount: z.coerce.number({ message: "Enter the fee as a number." }).int().positive("Enter a fee greater than zero."),
  chargedOn: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the date."),
});

/**
 * Adds a one-time fee — training, implementation… (0152, owner 2026-11-17). Full
 * admins on any clinic; anyone else (an account manager) only on the clinics they
 * manage. It is owed on top of the subscription and billed by ticking it on an invoice.
 */
export async function addClinicFeeAction(
  clinicId: string,
  _prev: AdminActionState,
  formData: FormData,
): Promise<AdminActionState> {
  const admin = await requireAdminCapability("fees:create");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const parsed = clinicFeeSchema.safeParse({
    kind: formData.get("kind"),
    description: formData.get("description") || undefined,
    amount: formData.get("amount"),
    chargedOn: formData.get("chargedOn"),
  });
  if (!parsed.success) return { error: zodErrorMessage(parsed.error) };
  await addClinicFee({
    clinicId,
    kind: parsed.data.kind,
    description: parsed.data.description ?? null,
    amount: parsed.data.amount,
    chargedOn: parsed.data.chargedOn,
    actor: { id: admin.id, name: admin.username },
  });
  await logActivity({
    action: "create",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Added a one-time fee: ${feeLineLabel(parsed.data.kind, parsed.data.description)} ${parsed.data.amount} PKR`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin/finance/invoices");
  return { saved: true };
}

/** Removes a one-time fee not yet on a live invoice (to Trash). */
export async function voidClinicFeeAction(clinicId: string, feeId: string): Promise<AdminActionState> {
  const admin = await requireAdminCapability("fees:delete");
  if (!z.string().uuid().safeParse(feeId).success) return { error: "Fee not found." };
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const res = await voidClinicFee(clinicId, feeId, admin.id);
  if ("error" in res) return { error: res.error };
  await logActivity({
    action: "delete",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Removed a one-time fee: ${res.label} ${res.amount} PKR`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin/finance/invoices");
  return { saved: true };
}

/**
 * A clinic coming back — trial extended or activated, resumed — starts FROM SCRATCH
 * (owner, 2026-11-17): the recalls that fell due while it was locked are cancelled, not
 * sent late. Only when it really was locked; a usable clinic loses nothing.
 */
async function startFromScratchIfWasLocked(
  before: Pick<Clinic, "id" | "status" | "trialEndsAt" | "suspendedAt">,
): Promise<void> {
  if (isClinicUsable(before)) return;
  try {
    await cancelRecallsMissedWhileLocked(before.id, clinicLockedSince(before));
  } catch (e) {
    report(e, { op: "admin.clinicReturn.recalls", clinicId: before.id });
  }
}

/** A trial end date from a form: a real day, after today, within two years. */
function parseTrialEnd(raw: string): { date: Date } | { error: string } {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return { error: "Pick the date the trial ends." };
  // Access ends at the END of that day, so "ends 16 Dec" means the clinic can work all of 16 Dec.
  const date = new Date(`${raw}T23:59:59`);
  if (Number.isNaN(date.getTime())) return { error: "Pick the date the trial ends." };
  if (raw <= localIsoDate(new Date())) return { error: "The trial must end after today." };
  const limit = new Date();
  limit.setFullYear(limit.getFullYear() + 2);
  if (date > limit) return { error: "A trial can't run for more than two years." };
  return { date };
}

/**
 * Sets the date a clinic's trial ends — any day after today, longer or shorter
 * (owner, 2026-11-17). The super admin, or the clinic's account manager. Ending a trial
 * TODAY cuts the clinic off, which is pausing access, so that is `endTrialNow`
 * (owner / full admin, with a password) and not reachable from here.
 */
export async function setTrialEndDate(clinicId: string, endsOn: string): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const before = scoped.clinic;
  if (before.status !== "trial") return { error: "This clinic is not on a trial." };
  const end = parseTrialEnd(endsOn);
  if ("error" in end) return { error: end.error };

  await updateClinicFields(clinicId, {
    trialStartAt: before.trialStartAt ?? new Date(),
    trialEndsAt: end.date,
    updatedAt: new Date(),
  });
  await startFromScratchIfWasLocked(before);
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Set the trial for “${before.name}” to end on ${endsOn}${
      before.trialEndsAt ? ` (was ${localIsoDate(before.trialEndsAt)})` : ""
    }`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  revalidatePath("/clinic", "layout");
  return { saved: true };
}

/**
 * Puts an ACTIVE clinic that has never been billed on a free trial ending `endsOn` —
 * for a clinic created without the trial tick. Refused once it has a payment or an
 * invoice: trial stops billing, and months it already owes must stay owed.
 */
export async function startTrial(clinicId: string, endsOn: string): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const before = scoped.clinic;
  if (before.status !== "active") return { error: "Only an active clinic can be put on a trial." };
  if (await clinicHasBeenBilled(clinicId)) {
    return { error: "This clinic already has payments or invoices, so it can't go on a trial." };
  }
  const end = parseTrialEnd(endsOn);
  if ("error" in end) return { error: end.error };

  await updateClinicFields(clinicId, {
    status: "trial",
    trialStartAt: new Date(),
    trialEndsAt: end.date,
    // Billing starts again from activation.
    activatedAt: null,
    updatedAt: new Date(),
  });
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Started a free trial for “${before.name}” until ${endsOn}`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  revalidatePath("/clinic", "layout");
  return { saved: true };
}

/**
 * Ends a clinic's trial NOW — its staff are signed out and locked out. That is pausing
 * access, so the same rule: the owner or a full admin, confirming with their password.
 */
export async function endTrialNow(clinicId: string, password: string): Promise<AdminActionState> {
  const admin = await requireAdminCapability("clinics:edit");
  const scoped = await clinicYouManage(admin, clinicId);
  if ("error" in scoped) return { error: scoped.error };
  const before = scoped.clinic;
  if (before.status !== "trial") return { error: "This clinic is not on a trial." };
  if (!canManageTeam(admin)) return { error: "Only the owner or a super admin can end a trial early." };
  if (!(await verifyCurrentUserPassword(password ?? ""))) return { error: "Incorrect password." };

  await setClinicStatusFields(clinicId, { trialEndsAt: new Date(), updatedAt: new Date() }, true);
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `Ended the trial for “${before.name}” today`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/admin");
  revalidatePath("/clinic", "layout");
  return { saved: true };
}
