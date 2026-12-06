import "server-only";

import { DEFAULT_CLINIC_FEATURES } from "@/core/lib/features";

import { and, eq, inArray, isNotNull, isNull, ne } from "drizzle-orm";
import { db } from "@/core/db";
import {
  appointments,
  clinics,
  discountSettlements,
  doctorLeaves,
  patients,
  procedures,
  recalls,
  saleShares,
  sales,
  sessions,
  users,
  visits,
} from "@/core/db/schema";
import { notDeleted } from "@/core/db/tenant";
import { newDeleteGroup, softDeleteValues } from "@/core/db/soft-delete";
import { accountManagerFields } from "@/core/clinics/account-manager";
import { unscoped } from "@/core/db/tenant-guard";
import type { ClinicHour } from "@/core/lib/clinic-hours";

/**
 * The COMPANY writing to a clinic's record — CORE per ADR-014.
 *
 * Distinct from `core/clinics/settings`, which is a clinic changing its own settings.
 * Same table again, different authority: this file can suspend an account, grant
 * capabilities and set a price, and none of that should be reachable from a
 * clinic-side action. Cross-tenant by definition, so every function says `unscoped`
 * with its reason rather than leaving the guard to flag it (ADR-005 / ADR-018).
 */

/**
 * A LIVE clinic's full row — the read every admin action makes before it writes, both
 * to build the audit line ("status X → Y") and as a guard.
 *
 * `notDeleted` is that guard, and it is why this is not `getClinic`: a trashed clinic
 * belongs in the admin Trash, and letting a stale form act on one would edit a record
 * the company has already retired.
 */
export async function getLiveClinic(clinicId: string) {
  return unscoped("super admin reads one clinic", async () => {
    const [row] = await db
      .select()
      .from(clinics)
      .where(and(eq(clinics.id, clinicId), notDeleted(clinics.deletedAt)))
      .limit(1);
    return row ?? null;
  });
}

/**
 * Applies field changes to a clinic.
 *
 * Takes an opaque `values` object deliberately: the caller has already validated the
 * form and worked out the patch (a status change computes several dependent fields at
 * once), and re-listing those columns here would be a second place for them to drift.
 */
export async function updateClinicFields(
  clinicId: string,
  values: Record<string, unknown>,
): Promise<void> {
  await unscoped("super admin updates one clinic", async () => {
    await db
      .update(clinics)
      .set(values)
      .where(eq(clinics.id, clinicId));
  });
}

/**
 * Creates a clinic and its first admin in ONE transaction.
 *
 * They belong together: a clinic with no way to sign in is not an account, it is a row
 * nobody can reach, and the failure that produces it (a duplicate username) is common
 * enough that the caller catches it by name.
 */
export async function createClinicWithAdmin(input: {
  clinicName: string;
  modulesEnabled: string[];
  assignedTo: string | null;
  adminUsername: string;
  adminPasswordHash: string;
  adminFullName: string;
  // Set at onboarding when the sales call already produced them, so the WhatsApp
  // assistant can answer "where are you?" and "what are your timings?" from day one
  // instead of sending every such message to a person until the clinic logs in.
  publicAddress?: string | null;
  openingHours?: ClinicHour[] | null;
  /** The clinic's map pin — required by the New clinic form (2026-12-04). */
  location?: { latitude: number; longitude: number } | null;
  /** Where the clinic is — required by the New clinic form (2026-12-06, PA-CL-8). */
  province?: string | null;
  cityId?: number | null;
  /** Start the clinic on a free trial ending then (owner, 2026-11-17). Absent = active. */
  trialEndsAt?: Date | null;
}): Promise<string> {
  return unscoped("super admin creates a clinic", async () =>
    db.transaction(async (tx) => {
      const [clinic] = await tx
        .insert(clinics)
        .values({
          name: input.clinicName,
          modulesEnabled: input.modulesEnabled,
          featuresEnabled: [...DEFAULT_CLINIC_FEATURES],
          // Through the paired helper like every other assignment write, so a clinic
          // created WITH a manager carries the date too. That is what puts the contact
          // notice in front of them during onboarding — the fortnight they are most
          // likely to need somebody to call and least likely to know who.
          ...accountManagerFields(input.assignedTo),
          publicAddress: input.publicAddress ?? null,
          openingHours: input.openingHours ?? null,
          latitude: input.location?.latitude ?? null,
          longitude: input.location?.longitude ?? null,
          province: input.province ?? null,
          cityId: input.cityId ?? null,
          ...(input.trialEndsAt
            ? { status: "trial" as const, trialStartAt: new Date(), trialEndsAt: input.trialEndsAt }
            : {}),
        })
        .returning({ id: clinics.id });

      await tx.insert(users).values({
        clinicId: clinic.id,
        username: input.adminUsername,
        passwordHash: input.adminPasswordHash,
        role: "clinic_admin",
        fullName: input.adminFullName,
        // Temp password — force them to set their own on first login.
        mustChangePassword: true,
      });
      return clinic.id;
    }),
  );
}

/**
 * Sets a clinic's lifecycle status, revoking every staff session in the SAME
 * transaction when the new status is not usable.
 *
 * That pairing is the point. `requireRole` blocks a suspended clinic on the next
 * request, but a session that survived the status change is a user still working
 * inside an account the company has just cut off — so the two facts become true
 * together or not at all.
 */
export async function setClinicStatusFields(
  clinicId: string,
  patch: Record<string, unknown>,
  revokeSessions: boolean,
): Promise<void> {
  await unscoped("super admin changes a clinic's status", async () => {
    await db.transaction(async (tx) => {
      await tx.update(clinics).set(patch).where(eq(clinics.id, clinicId));
      if (!revokeSessions) return;
      const staff = await tx
        .select({ id: users.id })
        .from(users)
        .where(eq(users.clinicId, clinicId));
      const ids = staff.map((s) => s.id);
      if (ids.length) await tx.delete(sessions).where(inArray(sessions.userId, ids));
    });
  });
}

/** An ACTIVE super admin, for validating an account-manager choice. */
export async function findAssignableManager(userId: string): Promise<string | null> {
  return unscoped("super admin assigns an account manager", async () => {
    const [row] = await db
      .select({ id: users.id })
      .from(users)
      .where(
        and(eq(users.id, userId), eq(users.role, "super_admin"), notDeleted(users.deletedAt)),
      )
      .limit(1);
    return row?.id ?? null;
  });
}

/** The admin's own 2FA backup hashes — impersonation asks for a step-up code. */
export async function getAdminTotpBackup(userId: string): Promise<string[] | null> {
  const [row] = await db
    .select({ backup: users.totpBackup })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return row?.backup ?? null;
}

/** Consumes one backup code by storing the remaining hashes. */
export async function setAdminTotpBackup(userId: string, remaining: string[]): Promise<void> {
  await db.update(users).set({ totpBackup: remaining }).where(eq(users.id, userId));
}

/**
 * The COMPANY editing a clinic's staff account — a fourth authority over `users`,
 * alongside self-service, the company's own team, and a clinic editing its employees.
 *
 * Deliberately NOT clinic-scoped: the super admin is helping a clinic that cannot help
 * itself (a locked-out owner, a forgotten password), so the id comes from the admin's
 * own clinic-detail page rather than from a tenant context.
 */
export async function updateClinicUserProfile(
  userId: string,
  input: { fullName: string; username: string },
): Promise<void> {
  await unscoped("super admin edits a clinic user", async () => {
    await db
      .update(users)
      .set({ ...input, updatedAt: new Date() })
      .where(clinicUserOnly(userId));
  });
}

/**
 * These three act on a CLINIC's staff only. A row with no clinic is the company's own
 * team — the owner included — and was reachable here by id until 2026-11-14: anyone
 * holding `clinics:edit` could reset the owner's password. Matching nothing is the
 * refusal; the actions check first and say so (`clinicOfClinicUser`).
 */
function clinicUserOnly(userId: string) {
  return and(eq(users.id, userId), isNotNull(users.clinicId), notDeleted(users.deletedAt));
}

/** The clinic a clinic user belongs to; null for the company's team or no such user. */
export async function clinicOfClinicUser(userId: string): Promise<string | null> {
  if (!/^[0-9a-f-]{36}$/i.test(userId)) return null;
  return unscoped("super admin finds a clinic user's clinic", async () => {
    const [row] = await db.select({ clinicId: users.clinicId }).from(users).where(clinicUserOnly(userId)).limit(1);
    return row?.clinicId ?? null;
  });
}

/** New password + forced change, revoking their sessions in the same transaction. */
export async function resetClinicUserPassword(
  userId: string,
  passwordHash: string,
): Promise<void> {
  await unscoped("super admin resets a clinic user's password", async () => {
    await db.transaction(async (tx) => {
      const changed = await tx
        .update(users)
        .set({ passwordHash, mustChangePassword: true, updatedAt: new Date() })
        .where(clinicUserOnly(userId))
        .returning({ id: users.id });
      if (changed.length > 0) await tx.delete(sessions).where(eq(sessions.userId, userId));
    });
  });
}

/**
 * Suspends or reactivates one account — and CASCADES when that account is the clinic's
 * LAST admin.
 *
 * Suspending a clinic's only admin takes the clinic offline in one action (staff
 * suspended and logged out); reactivating brings it back. That cascade is the whole
 * reason this is a transaction: an owner suspended while their staff stay logged in
 * has not been taken offline, they have just lost their own login.
 *
 * **"Last" is the load-bearing word, and it was added when clinics gained more than one
 * admin (2026-08-26).** This function originally cascaded on ANY `clinic_admin`, which
 * was correct while a clinic had exactly one — the admin WAS the clinic. With peer
 * admins that reading breaks badly: suspending one partner would have suspended every
 * doctor and receptionist and thrown them out mid-shift, while the other admin sat
 * there able to sign in. So the cascade now fires only when nobody is left who can
 * administer the clinic, which is the condition it always actually meant.
 *
 * Sessions are revoked only on SUSPEND. Reactivating gives people their access back;
 * it has no business ending sessions that were never cut.
 */
export async function setClinicUserActive(userId: string, isActive: boolean): Promise<void> {
  await unscoped("super admin suspends or reactivates a clinic user", async () => {
    await db.transaction(async (tx) => {
      const [target] = await tx
        .update(users)
        .set({ isActive, updatedAt: new Date() })
        .where(clinicUserOnly(userId))
        .returning({ role: users.role, clinicId: users.clinicId });
      if (!target) return;

      if (!isActive) await tx.delete(sessions).where(eq(sessions.userId, userId));
      if (target?.role !== "clinic_admin" || !target.clinicId) return;

      // Read through the SAME transaction (ADR-016 / core/db/tx.ts): the target's own
      // row was just updated above, and on the pool this count would still see the
      // pre-update value and mis-decide the cascade.
      const otherAdmins = await tx
        .select({ id: users.id })
        .from(users)
        .where(
          and(
            eq(users.clinicId, target.clinicId),
            eq(users.role, "clinic_admin"),
            eq(users.isActive, true),
            isNull(users.deletedAt),
            ne(users.id, userId),
          ),
        )
        .limit(1);
      // Another admin can still run the clinic — this was one account, not the clinic.
      if (otherAdmins.length > 0) return;

      const staff = await tx
        .update(users)
        .set({ isActive, updatedAt: new Date() })
        .where(
          and(
            eq(users.clinicId, target.clinicId),
            inArray(users.role, ["doctor", "receptionist"]),
          ),
        )
        .returning({ id: users.id });
      if (!isActive) {
        const ids = staff.map((s) => s.id);
        if (ids.length) await tx.delete(sessions).where(inArray(sessions.userId, ids));
      }
    });
  });
}

/**
 * Trashes a whole clinic: the row, every live child of it, its staff's sessions and
 * its realised-revenue ledgers — in ONE transaction.
 *
 * Three rules, and each is the reason a step is where it is:
 *
 * - The cascade touches only rows still LIVE, under one `delete_group`, so Restore
 *   reverts exactly this batch and a record trashed earlier on its own keeps its own
 *   group rather than being revived along with the clinic.
 * - Sessions are DELETED, not soft-deleted: they are ephemeral, and a clinic whose
 *   staff stay signed in after the account is retired has not been retired.
 * - `sales`, `sale_shares` and `discount_settlements` are hard-deleted because they
 *   are derived state (ADR-016), re-backfilled if the clinic comes back. Trashed
 *   copies would just be a second source of truth for money.
 *
 * Returns false when no live clinic matched, so the caller can say "not found" rather
 * than reporting success over nothing.
 */
export async function softDeleteClinic(clinicId: string, actorId: string): Promise<boolean> {
  const group = newDeleteGroup();
  const parent = softDeleteValues(actorId, group);
  const child = softDeleteValues(actorId, group, true);

  return unscoped("super admin trashes a whole clinic", async () => {
    let found = true;
    await db.transaction(async (tx) => {
      const [row] = await tx
        .update(clinics)
        .set(parent)
        .where(and(eq(clinics.id, clinicId), notDeleted(clinics.deletedAt)))
        .returning({ id: clinics.id });
      if (!row) {
        found = false;
        return;
      }

      for (const [table, deletedAt] of [
        [users, users.deletedAt],
        [patients, patients.deletedAt],
        [appointments, appointments.deletedAt],
        [visits, visits.deletedAt],
        [recalls, recalls.deletedAt],
        [procedures, procedures.deletedAt],
        [doctorLeaves, doctorLeaves.deletedAt],
      ] as const) {
        await tx
          .update(table)
          .set(child)
          .where(and(eq(table.clinicId, clinicId), notDeleted(deletedAt)));
      }

      const staff = await tx.select({ id: users.id }).from(users).where(eq(users.clinicId, clinicId));
      const staffIds = staff.map((s) => s.id);
      if (staffIds.length) await tx.delete(sessions).where(inArray(sessions.userId, staffIds));

      await tx.delete(sales).where(eq(sales.clinicId, clinicId));
      await tx.delete(saleShares).where(eq(saleShares.clinicId, clinicId));
      await tx.delete(discountSettlements).where(eq(discountSettlements.clinicId, clinicId));
    });
    return found;
  });
}
