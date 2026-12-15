import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { cookies, headers } from "next/headers";
import { and, desc, eq, ne } from "drizzle-orm";
import { db } from "@/core/db";
import type { Executor } from "@/core/db/tx";
import { trustedDevices, users } from "@/core/db/schema";
import { notDeleted } from "@/core/db/tenant";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { deviceLabel } from "@/core/auth/device-label";
import { isProduction } from "@/core/lib/env";

/**
 * "Remember this device" at the authenticator step of sign-in (owner, 2026-12-16).
 *
 * A browser that passed the code once — with the tick — skips the CODE on later
 * sign-ins; the password is still asked every time, so a stolen password alone still
 * cannot get in from a new device. No expiry (the owner's call): it lasts until the
 * person forgets it on Security, changes or resets their password, signs out their
 * other devices, or sets the authenticator up again — each of those calls
 * `forgetTrustedDevices`.
 *
 * The cookie holds an opaque token; only its SHA-256 is stored (the `sessions`
 * pattern). Browsers cap a cookie's life at about 400 days, so the cookie is set
 * again on every use: a device in use stays remembered for good.
 */

export const TRUSTED_DEVICE_COOKIE = "flx_td";
const COOKIE_MAX_AGE_S = 400 * 24 * 60 * 60;

const hash = (token: string) => createHash("sha256").update(token).digest("hex");

async function setCookie(token: string) {
  (await cookies()).set(TRUSTED_DEVICE_COOKIE, token, {
    httpOnly: true,
    secure: isProduction,
    sameSite: "lax",
    path: "/",
    maxAge: COOKIE_MAX_AGE_S,
  });
}

/** Is this browser remembered for `userId`? Marks it used and renews the cookie. */
export async function isTrustedDevice(userId: string): Promise<boolean> {
  const token = (await cookies()).get(TRUSTED_DEVICE_COOKIE)?.value;
  if (!token) return false;
  const [row] = await db
    .update(trustedDevices)
    .set({ lastUsedAt: new Date() })
    .where(and(eq(trustedDevices.tokenHash, hash(token)), eq(trustedDevices.userId, userId)))
    .returning({ id: trustedDevices.id });
  if (!row) return false;
  await setCookie(token);
  return true;
}

/** Remember this browser for `userId`. One remembered account per browser: a new
 *  tick replaces the cookie (and the row it pointed at, when it was this user's). */
export async function rememberThisDevice(userId: string): Promise<void> {
  const store = await cookies();
  const old = store.get(TRUSTED_DEVICE_COOKIE)?.value;
  if (old) {
    await db
      .delete(trustedDevices)
      .where(and(eq(trustedDevices.tokenHash, hash(old)), eq(trustedDevices.userId, userId)));
  }
  const token = randomBytes(32).toString("base64url");
  const label = deviceLabel((await headers()).get("user-agent"));
  await db.insert(trustedDevices).values({ userId, tokenHash: hash(token), label });
  await setCookie(token);
}

export type TrustedDevice = { id: string; label: string; createdAt: Date; lastUsedAt: Date; current: boolean };

export async function listTrustedDevices(userId: string): Promise<TrustedDevice[]> {
  const token = (await cookies()).get(TRUSTED_DEVICE_COOKIE)?.value;
  const mine = token ? hash(token) : null;
  const rows = await db
    .select()
    .from(trustedDevices)
    .where(eq(trustedDevices.userId, userId))
    .orderBy(desc(trustedDevices.lastUsedAt));
  return rows.map((r) => ({
    id: r.id,
    label: r.label,
    createdAt: r.createdAt,
    lastUsedAt: r.lastUsedAt,
    current: r.tokenHash === mine,
  }));
}

/** Forget one of the person's own remembered devices. */
export async function forgetTrustedDevice(userId: string, id: string): Promise<boolean> {
  const gone = await db
    .delete(trustedDevices)
    .where(and(eq(trustedDevices.id, id), eq(trustedDevices.userId, userId)))
    .returning({ id: trustedDevices.id });
  return gone.length > 0;
}

/** Forget every remembered device of `userId` — the next sign-in anywhere asks for
 *  the code. Pass a transaction to make it part of a password change. */
export async function forgetTrustedDevices(userId: string, ex: Executor = db): Promise<number> {
  const gone = await ex
    .delete(trustedDevices)
    .where(eq(trustedDevices.userId, userId))
    .returning({ id: trustedDevices.id });
  return gone.length;
}

/** "Sign out other devices": forget every remembered device except this browser. */
export async function forgetOtherTrustedDevices(userId: string): Promise<number> {
  const token = (await cookies()).get(TRUSTED_DEVICE_COOKIE)?.value;
  const gone = await db
    .delete(trustedDevices)
    .where(
      and(eq(trustedDevices.userId, userId), token ? ne(trustedDevices.tokenHash, hash(token)) : undefined),
    )
    .returning({ id: trustedDevices.id });
  return gone.length;
}

/**
 * The username of the owner or full admin this browser is remembered for — so Forgot
 * password can open on the authenticator form for them (owner, 2026-12-16) while
 * everyone else sees only "Send request". Read from the httpOnly cookie on THIS
 * device, so it tells a visitor nothing they could not already see on their own
 * computer. Does not count as a use (no `last_used_at` touch).
 */
export async function rememberedAdminUsername(): Promise<string | null> {
  const token = (await cookies()).get(TRUSTED_DEVICE_COOKIE)?.value;
  if (!token) return null;
  const [row] = await db
    .select({ username: users.username, role: users.role, permissions: users.permissions })
    .from(trustedDevices)
    .innerJoin(users, eq(users.id, trustedDevices.userId))
    .where(
      and(
        eq(trustedDevices.tokenHash, hash(token)),
        eq(users.isActive, true),
        eq(users.totpEnabled, true),
        notDeleted(users.deletedAt),
      ),
    )
    .limit(1);
  if (!row || row.role !== "super_admin" || !canManageTeam({ role: row.role, permissions: row.permissions })) {
    return null;
  }
  return row.username;
}
