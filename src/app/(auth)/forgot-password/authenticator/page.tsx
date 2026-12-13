import { AuthenticatorResetForm } from "./authenticator-reset-form";

/** Forgot password, with an authenticator app (public). Works only for the owner and
 *  full admins, but answers everyone the same way. */
export default function AuthenticatorResetPage() {
  return <AuthenticatorResetForm />;
}
