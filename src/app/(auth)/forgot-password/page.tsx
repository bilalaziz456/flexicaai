import { ForgotPasswordForm } from "./forgot-password-form";

/**
 * Forgot password (public). Everyone sees one form: username → Send request, with a
 * quiet "Owner or full admin?" line to the authenticator form — only they have one.
 *
 * Two things were tried and dropped (owner, 2026-12-16): asking the username first and
 * then offering the code only to admins (it would let anyone test which usernames are
 * admins), and opening on the authenticator form on a browser remembered for an admin
 * — a computer remembers ONE person, so on a shared one everybody else (a sales team
 * member, a receptionist) landed on a form for a code they do not have.
 */
export default function ForgotPasswordPage() {
  return <ForgotPasswordForm />;
}
