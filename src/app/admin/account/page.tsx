import { requireAdminCapability } from "@/core/auth/user";
import { getMyProfile } from "@/core/users/profile";
import { staffInitials } from "@/core/types/auth";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import { AvatarForm, ProfileForm, PasswordForm } from "@/core/ui/account-forms";
import { getThemeCookie } from "@/core/theme/server";
import { ThemeToggle } from "@/core/ui/theme-toggle";

/** In-panel account settings for the admin panel — renders inside the admin shell
 *  (sidebar + top bar), reusing the shared account forms. Gated on account:view. */
export default async function AdminAccountPage() {
  const current = await requireAdminCapability("account:view");

  const [u, theme] = await Promise.all([getMyProfile(current.id), getThemeCookie()]);
  if (!u) return null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">Account settings</h1>
        <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">Manage your name, picture, password and appearance.</p>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Profile picture</CardTitle>
          <CardDescription>Shown next to your name in the app.</CardDescription>
        </CardHeader>
        <CardContent>
          <AvatarForm
            initials={staffInitials(u.fullName, u.username)}
            hasAvatar={Boolean(u.avatarKey)}
            version={u.avatarKey ?? "none"}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Profile</CardTitle>
          <CardDescription>Your name, title, contact number and email.</CardDescription>
        </CardHeader>
        <CardContent>
          <ProfileForm
            prefix={u.prefix}
            fullName={u.fullName}
            email={u.email}
            phone={u.phone}
            phoneRequired
            username={u.username}
          />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Appearance</CardTitle>
          <CardDescription>
            Light, dark, or follow this device&apos;s setting. Saved to your account.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <ThemeToggle initial={theme} labelled />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Password</CardTitle>
          <CardDescription>Change your login password.</CardDescription>
        </CardHeader>
        <CardContent>
          <PasswordForm />
        </CardContent>
      </Card>
    </div>
  );
}
