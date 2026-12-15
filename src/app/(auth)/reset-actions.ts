"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { zodErrorMessage } from "@/core/lib/zod-error";
import { consumeResetToken } from "@/core/auth/password-reset";
import { resetsWithAuthenticator, verifyAuthenticatorForReset } from "@/core/auth/authenticator-reset";
import { closeResetRequests, fileResetRequest } from "@/core/auth/reset-requests";
import { RESET_REQUEST_SENT } from "@/core/auth/reset-request-rules";
import { resetByIdentifier, resetByIp } from "@/core/security/rate-limit";
import type { AuthActionState } from "@/core/auth/actions";
import { RESET_COOKIE } from "./reset-cookie";

/**
 * Forgot password (owner, 2026-12-14) — nothing is emailed, texted or sent on
 * WhatsApp. Two ways back in:
 *  - a REQUEST, which waits in the app for whoever may set this person a temporary
 *    password (`core/auth/reset-requests.ts`);
 *  - a super admin's AUTHENTICATOR code, which leads straight to a new password
 *    (`core/auth/authenticator-reset.ts`).
 */


async function clientIp(): Promise<string> {
  const h = await headers();
  return h.get("x-forwarded-for")?.split(",")[0]?.trim() || h.get("x-real-ip") || "unknown";
}

export type RequestResetState = AuthActionState & {
  sent?: boolean;
  /** The owner or a full admin: show the authenticator step for this username. */
  authenticatorFor?: string;
};

/**
 * Forgot password's one form. An owner or full admin goes on to their authenticator
 * code; everyone else files a request and sees the same "Request sent" whether or not
 * the username exists. `force=1` (an admin who lost their phone AND backup codes)
 * files a request for them too — it goes to the other full admins.
 */
export async function requestResetAction(
  _prev: RequestResetState,
  formData: FormData,
): Promise<RequestResetState> {
  const identifier = String(formData.get("identifier") ?? "").trim();
  if (!identifier) return { error: "Type your username." };

  const ip = await clientIp();
  const idKey = `reset:id:${identifier.toLowerCase()}`;
  const ipKey = `reset:ip:${ip}`;
  // Over the limit, nothing is filed — but the answer stays the same.
  if (resetByIdentifier.peek(idKey).blocked || resetByIp.peek(ipKey).blocked) {
    return { sent: true, message: RESET_REQUEST_SENT };
  }
  resetByIdentifier.hit(idKey);
  resetByIp.hit(ipKey);

  if (formData.get("force") !== "1" && (await resetsWithAuthenticator(identifier))) {
    return { authenticatorFor: identifier.trim().toLowerCase() };
  }
  await fileResetRequest(identifier);
  return { sent: true, message: RESET_REQUEST_SENT };
}

export type AuthenticatorResetState = { error?: string; locked?: boolean };

/** A super admin's username + authenticator (or backup) code → the new-password screen. */
export async function authenticatorResetAction(
  _prev: AuthenticatorResetState,
  formData: FormData,
): Promise<AuthenticatorResetState> {
  const result = await verifyAuthenticatorForReset({
    username: String(formData.get("username") ?? ""),
    code: String(formData.get("code") ?? ""),
    backup: formData.get("backup") === "1",
    ip: await clientIp(),
  });
  if ("error" in result) return { error: result.error, locked: result.locked };

  const jar = await cookies();
  jar.set(RESET_COOKIE, result.token, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "strict",
    path: "/reset-password",
    maxAge: 10 * 60,
  });
  redirect("/reset-password");
}

const resetSchema = z
  .object({
    password: z.string().min(8, "Password must be at least 8 characters."),
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: "Passwords do not match.",
    path: ["confirmPassword"],
  });

/** Set the new password from the waiting token, then send the person to sign in. */
export async function submitResetAction(
  _prev: AuthActionState,
  formData: FormData,
): Promise<AuthActionState> {
  const parsed = resetSchema.safeParse({
    password: formData.get("password"),
    confirmPassword: formData.get("confirmPassword"),
  });
  if (!parsed.success) return { error: zodErrorMessage(parsed.error) };

  const jar = await cookies();
  const token = jar.get(RESET_COOKIE)?.value ?? "";
  const result = await consumeResetToken(token, parsed.data.password);
  if ("error" in result) return { error: result.error };

  jar.delete({ name: RESET_COOKIE, path: "/reset-password" });
  await closeResetRequests(result.userId, result.userId);
  redirect("/login?reset=1");
}
