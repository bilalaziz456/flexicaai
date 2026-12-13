import "server-only";

import { and, desc, eq, gt, isNull, ne, sql } from "drizzle-orm";
import { db } from "@/core/db";
import { byClinic, notDeleted } from "@/core/db/tenant";
import { unscoped } from "@/core/db/tenant-guard";
import { clinics, passwordResetRequests, users } from "@/core/db/schema";
import { notifyMany } from "@/core/notifications/in-app";
import { report } from "@/core/observability";
import { displayStaffName } from "@/core/types/auth";
import {
  adminSeesRequest,
  RESET_REQUEST_TTL_DAYS,
  routeResetRequest,
  type ResetRoute,
} from "@/core/auth/reset-request-rules";

/**
 * Forgotten-password REQUESTS — CORE (owner, 2026-12-14). The sign-in screen files
 * one; whoever may reset that person sees it and sets a temporary password, which the
 * person replaces at sign-in. Nothing is emailed, texted or sent on WhatsApp.
 * Routing is the pure `reset-request-rules.ts`.
 */

const openSql = () =>
  and(
    isNull(passwordResetRequests.resolvedAt),
    gt(passwordResetRequests.lastRequestedAt, sql`now() - make_interval(days => ${RESET_REQUEST_TTL_DAYS})`),
  );

/**
 * File (or refresh) a request for the account with this username. Returns nothing the
 * caller could show: the page says the same thing either way. A suspended, deleted or
 * unknown account files nothing.
 */
export async function fileResetRequest(identifier: string): Promise<void> {
  const username = identifier.trim().toLowerCase();
  if (!username) return;

  // Before sign-in no clinic is known; the lookups are bounded by the username and
  // the requester's own clinic row.
  await unscoped("forgot password: file a request for one username", async () => {
    const [user] = await db
      .select({
        id: users.id,
        role: users.role,
        clinicId: users.clinicId,
        isActive: users.isActive,
        prefix: users.prefix,
        fullName: users.fullName,
        username: users.username,
      })
      .from(users)
      .where(and(eq(users.username, username), notDeleted(users.deletedAt)))
      .limit(1);
    if (!user || !user.isActive) return;

    let manager: { id: string; canSignIn: boolean } | null = null;
    if (user.role === "clinic_admin" && user.clinicId) {
      const [row] = await db
        .select({ id: users.id, isActive: users.isActive, role: users.role, deletedAt: users.deletedAt })
        .from(clinics)
        .innerJoin(users, eq(clinics.assignedTo, users.id))
        .where(eq(clinics.id, user.clinicId))
        .limit(1);
      if (row) manager = { id: row.id, canSignIn: row.isActive && !row.deletedAt && row.role === "super_admin" };
    }
    const { route, assigneeId } = routeResetRequest(user, manager);

    const isNew = await db.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: passwordResetRequests.id, lastRequestedAt: passwordResetRequests.lastRequestedAt })
        .from(passwordResetRequests)
        .where(and(eq(passwordResetRequests.userId, user.id), isNull(passwordResetRequests.resolvedAt)))
        .limit(1)
        .for("update");
      const fresh =
        existing && Date.now() - existing.lastRequestedAt.getTime() < RESET_REQUEST_TTL_DAYS * 86_400_000;
      if (existing && fresh) {
        // Asking again refreshes the one waiting request; it does not add another.
        await tx
          .update(passwordResetRequests)
          .set({
            lastRequestedAt: new Date(),
            requestCount: sql`${passwordResetRequests.requestCount} + 1`,
            route,
            assigneeId,
            clinicId: user.clinicId,
          })
          .where(eq(passwordResetRequests.id, existing.id));
        return false;
      }
      if (existing) {
        await tx
          .update(passwordResetRequests)
          .set({ resolvedAt: new Date(), resolution: "expired" })
          .where(eq(passwordResetRequests.id, existing.id));
      }
      await tx.insert(passwordResetRequests).values({ userId: user.id, clinicId: user.clinicId, route, assigneeId });
      return true;
    });

    // The bell, for a clinic's admins. The company panel has no bell: its people see
    // the request on Overview and on Password requests.
    if (isNew && route === "clinic_admins" && user.clinicId) {
      try {
        const admins = await db
          .select({ id: users.id })
          .from(users)
          .where(
            byClinic(
              users.clinicId,
              user.clinicId,
              notDeleted(users.deletedAt),
              eq(users.isActive, true),
              eq(users.role, "clinic_admin"),
              ne(users.id, user.id),
            ),
          );
        const name = displayStaffName(user.prefix, user.fullName, user.username ?? "");
        await notifyMany(
          user.clinicId,
          admins.map((a) => a.id),
          {
            type: "password.reset_requested",
            title: "Password reset requested",
            body: `${name} asked for a password reset. Set a temporary password on their record.`,
            entity: "staff",
            entityId: user.id,
            link: `/clinic/staff/${user.id}`,
          },
        );
      } catch (e) {
        report(e, { op: "auth.resetRequest.notify", clinicId: user.clinicId, ids: { userId: user.id } });
      }
    }
  });
}

// ---- The clinic's side ------------------------------------------------------

/** The clinic's staff who are waiting for a reset (doctor / receptionist / manager). */
export async function openClinicResetRequests(
  clinicId: string,
): Promise<Map<string, Date>> {
  const rows = await db
    .select({ userId: passwordResetRequests.userId, at: passwordResetRequests.lastRequestedAt })
    .from(passwordResetRequests)
    .where(
      byClinic(passwordResetRequests.clinicId, clinicId, eq(passwordResetRequests.route, "clinic_admins"), openSql()),
    );
  return new Map(rows.map((r) => [r.userId, r.at]));
}

/** This staff member's waiting request, if any — for the notice on their record. */
export async function openClinicResetRequest(
  clinicId: string,
  userId: string,
): Promise<{ at: Date; count: number } | null> {
  const [row] = await db
    .select({ at: passwordResetRequests.lastRequestedAt, count: passwordResetRequests.requestCount })
    .from(passwordResetRequests)
    .where(
      byClinic(
        passwordResetRequests.clinicId,
        clinicId,
        eq(passwordResetRequests.userId, userId),
        eq(passwordResetRequests.route, "clinic_admins"),
        openSql(),
      ),
    )
    .limit(1);
  return row ?? null;
}

/** "Not them": close a clinic request without changing anything. */
export async function dismissClinicResetRequest(clinicId: string, userId: string, byUserId: string): Promise<boolean> {
  const done = await db
    .update(passwordResetRequests)
    .set({ resolvedAt: new Date(), resolvedBy: byUserId, resolution: "dismissed" })
    .where(
      byClinic(
        passwordResetRequests.clinicId,
        clinicId,
        eq(passwordResetRequests.userId, userId),
        eq(passwordResetRequests.route, "clinic_admins"),
        isNull(passwordResetRequests.resolvedAt),
      ),
    )
    .returning({ id: passwordResetRequests.id });
  return done.length > 0;
}

// ---- The company's side -----------------------------------------------------

export type AdminResetRequest = {
  id: string;
  userId: string;
  name: string;
  username: string;
  role: string;
  clinicId: string | null;
  clinicName: string | null;
  route: ResetRoute;
  assigneeId: string | null;
  lastRequestedAt: Date;
  requestCount: number;
};

/** The requests this admin may act on: all of them for a full admin, otherwise the
 *  clinic admins of the clinics they manage. */
export async function openAdminResetRequests(admin: { id: string; fullAdmin: boolean }): Promise<AdminResetRequest[]> {
  const rows = await unscoped("admin: password reset requests across clinics", () =>
    db
      .select({
        id: passwordResetRequests.id,
        userId: passwordResetRequests.userId,
        prefix: users.prefix,
        fullName: users.fullName,
        username: users.username,
        role: users.role,
        clinicId: passwordResetRequests.clinicId,
        clinicName: clinics.name,
        route: passwordResetRequests.route,
        assigneeId: passwordResetRequests.assigneeId,
        lastRequestedAt: passwordResetRequests.lastRequestedAt,
        requestCount: passwordResetRequests.requestCount,
      })
      .from(passwordResetRequests)
      .innerJoin(users, and(eq(users.id, passwordResetRequests.userId), notDeleted(users.deletedAt)))
      .leftJoin(clinics, eq(clinics.id, passwordResetRequests.clinicId))
      .where(and(ne(passwordResetRequests.route, "clinic_admins"), openSql()))
      .orderBy(desc(passwordResetRequests.lastRequestedAt)),
  );
  return rows
    .map((r) => ({
      ...r,
      name: displayStaffName(r.prefix, r.fullName, r.username ?? ""),
      username: r.username ?? "",
      route: r.route as ResetRoute,
    }))
    .filter((r) => adminSeesRequest(admin, r));
}

export async function getAdminResetRequest(
  admin: { id: string; fullAdmin: boolean },
  requestId: string,
): Promise<AdminResetRequest | null> {
  const all = await openAdminResetRequests(admin);
  return all.find((r) => r.id === requestId) ?? null;
}

/** "Not them", from the company panel — only a request this admin may see. */
export async function dismissAdminResetRequest(
  admin: { id: string; fullAdmin: boolean },
  requestId: string,
): Promise<boolean> {
  const r = await getAdminResetRequest(admin, requestId);
  if (!r) return false;
  await unscoped("admin dismisses a password reset request", () =>
    db
      .update(passwordResetRequests)
      .set({ resolvedAt: new Date(), resolvedBy: admin.id, resolution: "dismissed" })
      .where(and(eq(passwordResetRequests.id, requestId), isNull(passwordResetRequests.resolvedAt))),
  );
  return true;
}

// ---- Closing --------------------------------------------------------------

/**
 * Close every waiting request of this person once their password has been reset —
 * by anyone, by any route (a clinic admin, the super admin, the authenticator).
 * Best-effort: the reset itself already happened, so a failure here is reported, not
 * thrown; the request then simply expires.
 */
export async function closeResetRequests(userId: string, byUserId: string | null): Promise<void> {
  try {
    await unscoped("close a person's password reset requests", () =>
      db
        .update(passwordResetRequests)
        .set({ resolvedAt: new Date(), resolvedBy: byUserId, resolution: "reset" })
        .where(and(eq(passwordResetRequests.userId, userId), isNull(passwordResetRequests.resolvedAt))),
    );
  } catch (e) {
    report(e, { op: "auth.resetRequest.close", ids: { userId } });
  }
}
