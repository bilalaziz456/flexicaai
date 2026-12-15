/**
 * Last-resort password reset, run ON THE SERVER over SSH (owner, 2026-12-14):
 *
 *   npm run user:reset-password -- <username>
 *
 * For the case nothing in the app can answer — the owner, or a full admin who forgot
 * their password before setting up the authenticator. Nobody on the internet can reach
 * this: it needs a shell on the machine and its database URL.
 *
 * Sets a temporary password (printed once, here), makes them choose their own at
 * sign-in, signs them out everywhere, closes any waiting request, and writes the
 * activity log. Forgets remembered devices too. Touches nothing else — not 2FA, not permissions.
 *
 * Standalone (like `db:seed`): own pool, reads .env.local, no "server-only" imports.
 */
import { config } from "dotenv";
import bcrypt from "bcryptjs";
import { randomInt } from "node:crypto";
import { and, eq, isNull } from "drizzle-orm";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";
import { activityLogs, passwordResetRequests, sessions, trustedDevices, users } from "../src/core/db/schema";
import { suggestTemporaryPassword } from "../src/core/auth/reset-request-rules";

config({ path: process.env.APP_ENV ?? ".env.local" });

async function main() {
  const username = (process.argv[2] ?? "").trim().toLowerCase();
  if (!username) throw new Error("Usage: npm run user:reset-password -- <username>");

  const pool = new Pool({ connectionString: process.env.DATABASE_URL });
  const db = drizzle(pool);
  try {
    const [user] = await db
      .select({ id: users.id, role: users.role, clinicId: users.clinicId })
      .from(users)
      .where(and(eq(users.username, username), isNull(users.deletedAt)))
      .limit(1);
    if (!user) throw new Error(`No account with the username "${username}".`);

    const password = suggestTemporaryPassword(() => randomInt(0, 1_000_000) / 1_000_000);
    const passwordHash = await bcrypt.hash(password, 12);
    await db.transaction(async (tx) => {
      await tx
        .update(users)
        .set({ passwordHash, mustChangePassword: true, updatedAt: new Date() })
        .where(eq(users.id, user.id));
      await tx.delete(sessions).where(eq(sessions.userId, user.id));
      await tx.delete(trustedDevices).where(eq(trustedDevices.userId, user.id));
      await tx
        .update(passwordResetRequests)
        .set({ resolvedAt: new Date(), resolution: "reset" })
        .where(and(eq(passwordResetRequests.userId, user.id), isNull(passwordResetRequests.resolvedAt)));
      await tx.insert(activityLogs).values({
        clinicId: user.clinicId,
        actorUserId: null,
        actorName: "server command",
        actorRole: null,
        action: "update",
        entity: "staff",
        entityId: user.id,
        summary: `Password reset from the server for ${username}`,
      });
    });
    console.log(`\nTemporary password for ${username}:  ${password}\n`);
    console.log("They must choose their own at sign-in. Every device they were signed in on is signed out.\n");
  } finally {
    await pool.end();
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
