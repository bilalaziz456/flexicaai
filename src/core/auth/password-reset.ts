import "server-only";

import { forgetTrustedDevices } from "@/core/auth/trusted-device";
import { createHash, randomBytes } from "crypto";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/core/db";
import { passwordResetTokens, sessions, users } from "@/core/db/schema";
import { hashPassword } from "@/core/auth/password";

/**
 * Password-reset TOKENS — CORE. Opaque (32 random bytes), stored only as their SHA-256
 * (like sessions), single-use, short-lived; consuming one sets the password and revokes
 * every session of that person.
 *
 * Nothing is emailed (owner, 2026-12-14: we send no email, text or WhatsApp). A token
 * is minted only after a super admin proves themselves with their authenticator app
 * (`core/auth/authenticator-reset.ts`) and is handed straight to the next screen.
 * Everyone else files a request instead (`core/auth/reset-requests.ts`).
 */

const hashToken = (raw: string): string => createHash("sha256").update(raw).digest("hex");

/** A fresh single-use token for this user, valid for `ttlMinutes`. Returns the raw
 *  token (only its hash is stored). */
export async function mintResetToken(userId: string, ttlMinutes: number): Promise<string> {
  const raw = randomBytes(32).toString("hex");
  await db.insert(passwordResetTokens).values({
    userId,
    tokenHash: hashToken(raw),
    expiresAt: new Date(Date.now() + ttlMinutes * 60_000),
  });
  return raw;
}

/** True (with the user id) if the token is unused and unexpired; else null. */
export async function validateResetToken(raw: string): Promise<{ userId: string } | null> {
  if (!raw) return null;
  const [row] = await db
    .select({
      userId: passwordResetTokens.userId,
      expiresAt: passwordResetTokens.expiresAt,
      usedAt: passwordResetTokens.usedAt,
    })
    .from(passwordResetTokens)
    .where(eq(passwordResetTokens.tokenHash, hashToken(raw)))
    .limit(1);
  if (!row || row.usedAt || row.expiresAt <= new Date()) return null;
  return { userId: row.userId };
}

/**
 * Consume a token and set the new password — atomic. Re-checks validity under lock,
 * sets the bcrypt hash, marks the token (and the user's other unused tokens) used,
 * clears `must_change_password`, and REVOKES all the user's sessions.
 */
export async function consumeResetToken(
  raw: string,
  newPassword: string,
): Promise<{ ok: true; userId: string } | { error: string }> {
  if (!raw || newPassword.length < 8) {
    return { error: "Password must be at least 8 characters." };
  }
  const tokenHash = hashToken(raw);
  return db.transaction(async (tx) => {
    const [row] = await tx
      .select({
        id: passwordResetTokens.id,
        userId: passwordResetTokens.userId,
        expiresAt: passwordResetTokens.expiresAt,
        usedAt: passwordResetTokens.usedAt,
      })
      .from(passwordResetTokens)
      .where(eq(passwordResetTokens.tokenHash, tokenHash))
      .limit(1)
      .for("update");
    if (!row || row.usedAt || row.expiresAt <= new Date()) {
      return { error: "This reset has expired. Start again from Forgot password." };
    }

    const passwordHash = await hashPassword(newPassword);
    await tx.update(users).set({ passwordHash, mustChangePassword: false }).where(eq(users.id, row.userId));
    // Burn every outstanding token for this user (including the one just used).
    await tx
      .update(passwordResetTokens)
      .set({ usedAt: new Date() })
      .where(and(eq(passwordResetTokens.userId, row.userId), isNull(passwordResetTokens.usedAt)));
    // A reset implies possible compromise → drop all sessions; they must log in fresh.
    await tx.delete(sessions).where(eq(sessions.userId, row.userId));
    await forgetTrustedDevices(row.userId, tx);
    return { ok: true, userId: row.userId };
  });
}
