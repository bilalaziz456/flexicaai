"use server";

import QRCode from "qrcode";
import { redirect } from "next/navigation";
import { requireUser } from "@/core/auth/user";
import { generateBackupCodes, generateTotpSecret, otpauthUrl, verifyTotp } from "@/core/auth/totp";
import { logActivity } from "@/core/audit/log";
import { enableMyTotp, getMyTotpState } from "@/core/users/profile";
import { verifyCurrentUserPassword } from "@/core/auth/reauth";

/**
 * Turning on the authenticator app (TOTP) — shared by the Security page and the
 * required setup screen (/setup-authenticator), so it lives in core (ADR-019: a route
 * group is not a library). Super admins only.
 *
 * The guard is `requireUser` + role, NOT `requireRole`: the owner and full admins are
 * sent to the setup screen BY `requireRole` until this is done, so using it here would
 * refuse the very step that lets them in. A temporary password is still changed first.
 */
async function requireSuperAdminForSetup() {
  const user = await requireUser();
  if (user.role !== "super_admin" || user.impersonation) redirect("/login");
  if (user.mustChangePassword) redirect("/change-password");
  return user;
}

const ISSUER = "FlexicaAI";

export type BeginEnrollState = {
  error?: string;
  secret?: string;
  otpauth?: string;
  /** The `otpauth://` address as an SVG QR code, to scan with the phone. */
  qrSvg?: string;
};

/** Step 1: a fresh secret, its otpauth address and a QR code. Nothing is stored until
 *  a code from the app confirms it. */
export async function beginTotpEnrollment(): Promise<BeginEnrollState> {
  const user = await requireSuperAdminForSetup();
  const secret = generateTotpSecret();
  const otpauth = otpauthUrl({ secret, label: user.email ?? user.username, issuer: ISSUER });
  // Drawn on the server: the secret never needs a third-party QR service, and an SVG
  // is plain markup (no script, no data: URL for the CSP to weigh).
  const qrSvg = await QRCode.toString(otpauth, { type: "svg", margin: 1, errorCorrectionLevel: "M" });
  return { secret, otpauth, qrSvg };
}

export type ConfirmEnrollState = { error?: string; backupCodes?: string[] };

/** Step 2: check a live code against the pending secret, then store it with hashed
 *  backup codes and switch it on. The backup codes are returned ONCE. */
export async function confirmTotpEnrollment(
  _prev: ConfirmEnrollState,
  formData: FormData,
): Promise<ConfirmEnrollState> {
  const user = await requireSuperAdminForSetup();
  const secret = String(formData.get("secret") ?? "");
  const code = String(formData.get("code") ?? "");

  if (!secret) return { error: "This setup expired. Start again." };
  // Replacing an authenticator that is already on (a new phone) also needs the
  // password, so an unattended signed-in browser cannot swap it for someone else's.
  if ((await getMyTotpState(user.id)).enabled) {
    if (!(await verifyCurrentUserPassword(String(formData.get("password") ?? "")))) {
      return { error: "Incorrect password." };
    }
  }
  if (!verifyTotp(secret, code)) {
    return { error: "That code didn't match. Check your authenticator and try again." };
  }

  const { codes, hashes } = generateBackupCodes(10);
  await enableMyTotp(user.id, secret, hashes);
  await logActivity({
    action: "update",
    entity: "session",
    summary: `${user.username} turned on the authenticator app`,
  });
  return { backupCodes: codes };
}
