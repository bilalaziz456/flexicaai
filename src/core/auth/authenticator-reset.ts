import "server-only";

import { and, eq, isNull, lt, or } from "drizzle-orm";
import { db } from "@/core/db";
import { notDeleted } from "@/core/db/tenant";
import { users } from "@/core/db/schema";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { consumeBackupCode, totpStepFor } from "@/core/auth/totp";
import { mintResetToken } from "@/core/auth/password-reset";
import { logActivityAs } from "@/core/audit/log";
import { retryAfterLabel, totpResetByIp, totpResetByUser } from "@/core/security/rate-limit";

/**
 * A super admin resets their own forgotten password with their authenticator app
 * (owner, 2026-12-14). Only the owner and full admins (every capability) may — the
 * same people for whom the authenticator is required. Everyone else files a request.
 *
 * Every refusal is the SAME words, whatever went wrong — unknown username, not a super
 * admin, no authenticator, wrong or reused code — so the page never says who is a
 * super admin. Five tries per username (and twenty per address) in 15 minutes.
 * A code is accepted once: its 30-second step is stored (`users.totp_last_step`).
 *
 * Success mints a 10-minute, single-use reset token; the next screen sets the
 * password, which signs out every device.
 */

export const CODE_REFUSED = "That code didn't work. Check the time on your phone and try the newest code.";
const TOKEN_MINUTES = 10;

export type AuthenticatorResetResult =
  | { ok: true; token: string }
  | { error: string; locked?: boolean };

export async function verifyAuthenticatorForReset(args: {
  username: string;
  code: string;
  backup: boolean;
  ip: string;
}): Promise<AuthenticatorResetResult> {
  const username = args.username.trim().toLowerCase();
  const userKey = `totp-reset:user:${username}`;
  const ipKey = `totp-reset:ip:${args.ip}`;
  const gate = [totpResetByUser.peek(userKey), totpResetByIp.peek(ipKey)];
  if (gate.some((g) => g.blocked)) {
    const ms = Math.max(...gate.map((g) => g.retryAfterMs));
    return { error: `Too many tries. Wait ${retryAfterLabel(ms)}, then try again.`, locked: true };
  }
  const refuse = (): AuthenticatorResetResult => {
    totpResetByUser.hit(userKey);
    totpResetByIp.hit(ipKey);
    const now = totpResetByUser.peek(userKey);
    return now.blocked
      ? { error: `Too many tries. Wait ${retryAfterLabel(now.retryAfterMs)}, then try again.`, locked: true }
      : { error: CODE_REFUSED };
  };
  if (!username || !args.code.trim()) return refuse();

  const [user] = await db
    .select({
      id: users.id,
      role: users.role,
      permissions: users.permissions,
      isActive: users.isActive,
      username: users.username,
      fullName: users.fullName,
      totpEnabled: users.totpEnabled,
      totpSecret: users.totpSecret,
      totpBackup: users.totpBackup,
      totpLastStep: users.totpLastStep,
    })
    .from(users)
    .where(and(eq(users.username, username), notDeleted(users.deletedAt)))
    .limit(1);
  const eligible =
    user && user.isActive && user.role === "super_admin" && canManageTeam(user) && user.totpEnabled && user.totpSecret;
  if (!user || !eligible || !user.totpSecret) return refuse();

  if (args.backup) {
    const before = user.totpBackup ?? [];
    const remaining = consumeBackupCode(before, args.code);
    if (!remaining) return refuse();
    await db.update(users).set({ totpBackup: remaining, updatedAt: new Date() }).where(eq(users.id, user.id));
  } else {
    const step = totpStepFor(user.totpSecret, args.code);
    if (step == null) return refuse();
    // Claim the step: only a NEWER step than the last one used can win, so the same
    // code (or a racing second submit) is refused.
    const claimed = await db
      .update(users)
      .set({ totpLastStep: step })
      .where(and(eq(users.id, user.id), or(isNull(users.totpLastStep), lt(users.totpLastStep, step))))
      .returning({ id: users.id });
    if (claimed.length === 0) return refuse();
  }

  totpResetByUser.reset(userKey);
  const token = await mintResetToken(user.id, TOKEN_MINUTES);
  await logActivityAs(
    { clinicId: null, userId: user.id, name: user.username ?? username, role: user.role },
    {
      action: "update",
      entity: "session",
      summary: `${user.username ?? username} proved themselves with ${args.backup ? "a backup code" : "their authenticator"} to reset their password`,
    },
  );
  return { ok: true, token };
}

/**
 * Does this username reset with the authenticator — an active owner or full admin with
 * it turned on? Forgot password asks this after the username is typed and sends them to
 * the code instead of filing a request (owner's call, 2026-12-16: one form for everyone,
 * nothing about authenticators shown to people who have none). The owner accepted that
 * this tells the page which usernames are full admins; the request limits (3 an hour per
 * username, 20 per 15 minutes per address) bound how fast anyone can test names.
 */
export async function resetsWithAuthenticator(username: string): Promise<boolean> {
  const name = username.trim().toLowerCase();
  if (!name) return false;
  const [user] = await db
    .select({ role: users.role, permissions: users.permissions, isActive: users.isActive, totpEnabled: users.totpEnabled })
    .from(users)
    .where(and(eq(users.username, name), notDeleted(users.deletedAt)))
    .limit(1);
  return Boolean(user && user.isActive && user.role === "super_admin" && user.totpEnabled && canManageTeam(user));
}
