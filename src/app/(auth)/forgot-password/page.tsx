import { redirect } from "next/navigation";
import { rememberedAdminUsername } from "@/core/auth/trusted-device";
import { ForgotPasswordForm } from "./forgot-password-form";

/**
 * Forgot password (public). Everyone sees one form: username → Send request. Only the
 * owner and full admins can reset with an authenticator, so that option is a small
 * "Company admin?" line — and on a browser remembered for one of them, the page opens
 * on the authenticator form instead (owner, 2026-12-16). `?request=1` keeps the request
 * form for them too. Asking for the username first and THEN offering the code to
 * admins was rejected: it would let anyone test which usernames are company admins.
 */
export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ request?: string }>;
}) {
  const { request } = await searchParams;
  if (request !== "1" && (await rememberedAdminUsername())) redirect("/forgot-password/authenticator");
  return <ForgotPasswordForm />;
}
