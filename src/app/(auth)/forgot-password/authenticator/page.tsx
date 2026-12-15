import { rememberedAdminUsername } from "@/core/auth/trusted-device";
import { AuthenticatorResetForm } from "./authenticator-reset-form";

/** Forgot password, with an authenticator app (public). Works only for the owner and
 *  full admins, but answers everyone the same way. On a browser remembered for one of
 *  them the username is filled in — it is their own device's cookie. */
export default async function AuthenticatorResetPage() {
  return <AuthenticatorResetForm defaultUsername={(await rememberedAdminUsername()) ?? ""} />;
}
