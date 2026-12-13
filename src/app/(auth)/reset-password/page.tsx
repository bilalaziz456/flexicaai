import Link from "next/link";
import { cookies } from "next/headers";
import { validateResetToken } from "@/core/auth/password-reset";
import { ResetPasswordForm } from "./reset-password-form";
import { RESET_COOKIE } from "../reset-cookie";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/core/ui/card";

/**
 * Step 2 of a super admin's authenticator reset (public): the token waits in an
 * HTTP-only cookie for ten minutes. A missing or used one says to start again. Setting
 * the password signs out every device and returns to Sign in.
 */
export default async function ResetPasswordPage() {
  const token = (await cookies()).get(RESET_COOKIE)?.value ?? "";
  const valid = token ? await validateResetToken(token) : null;

  if (!valid) {
    return (
      <Card className="p-1.5">
        <CardHeader>
          <CardTitle className="text-xl">Start again</CardTitle>
          <CardDescription>This reset has expired or was already used.</CardDescription>
        </CardHeader>
        <CardContent>
          <Link href="/forgot-password" className="inline-flex min-h-11 items-center text-sm underline underline-offset-4">
            Back to Forgot password
          </Link>
        </CardContent>
      </Card>
    );
  }

  return <ResetPasswordForm />;
}
