import { redirect } from "next/navigation";
import { requireUser } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { signOut } from "@/core/auth/actions";
import { TwoFactorEnroll } from "@/core/ui/two-factor-enroll";
import { Button } from "@/core/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/core/ui/card";

/**
 * The required authenticator setup (owner, 2026-12-14): the owner and full admins land
 * here after their password until the authenticator app is on — the shared access
 * check sends them (`must_set_up_authenticator`). It is how they get back in if they
 * forget their password. Free: the codes are worked out on the phone and our server.
 * (Screens artifact, "Forgot password (planned)" 4.)
 */
export default async function SetupAuthenticatorPage() {
  const user = await requireUser();
  if (user.mustChangePassword) redirect("/change-password");
  if (user.role !== "super_admin" || user.impersonation || user.totpEnabled || !canManageTeam(user)) {
    redirect(user.role === "super_admin" ? "/admin" : "/login");
  }

  return (
    <Card className="p-1.5">
      <CardHeader>
        <CardTitle className="text-xl">Protect your account</CardTitle>
        <CardDescription>
          Full admins need an authenticator app (Google Authenticator or any other). It asks for a code when you sign
          in, and it is how you reset your password if you ever forget it. Takes a minute; costs nothing.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <TwoFactorEnroll required continueHref="/admin" startLabel="Start" />
      </CardContent>
      <CardFooter className="border-t-0 bg-transparent pt-2">
        <form action={signOut} className="w-full">
          <Button type="submit" variant="ghost" className="w-full">
            Sign out
          </Button>
        </form>
      </CardFooter>
    </Card>
  );
}
