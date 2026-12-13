"use client";

import { ActionForm } from "@/core/ui/action-form";
import { useActionState } from "react";
import { disableTotp, regenerateBackupCodes, type DisableState, type RegenState } from "./actions";
import { BackupCodes, TwoFactorEnroll } from "@/core/ui/two-factor-enroll";
import { Badge } from "@/core/ui/badge";
import { Button } from "@/core/ui/button";
import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import { Label } from "@/core/ui/label";
import { PasswordInput } from "@/core/ui/password-input";

export function SecurityPanel({
  enabled,
  backupCount,
  required,
}: {
  enabled: boolean;
  backupCount: number;
  /** The owner or a full admin: the authenticator cannot be turned off. */
  required: boolean;
}) {
  if (enabled) return <EnabledView backupCount={backupCount} required={required} />;
  return (
    <Card>
      <CardHeader>
        <CardTitle>Set up two-factor authentication</CardTitle>
        <CardDescription>
          Two-factor authentication is currently <Badge variant="outline">off</Badge>. Use any authenticator app
          (Google Authenticator, Microsoft Authenticator, Authy…). It costs nothing.
        </CardDescription>
      </CardHeader>
      <CardContent>
        <TwoFactorEnroll />
      </CardContent>
    </Card>
  );
}

// ---- Enrolled: regenerate codes / disable --------------------------------

function EnabledView({ backupCount, required }: { backupCount: number; required: boolean }) {
  const [regenState, regenAction, regenning] = useActionState<RegenState, FormData>(
    regenerateBackupCodes,
    {},
  );
  const [disableState, disableAction, disabling] = useActionState<DisableState, FormData>(
    disableTotp,
    {},
  );

  return (
    <div className="space-y-6">
      <Card>
        <CardHeader>
          <CardTitle className="flex items-center gap-2">
            Two-factor authentication <Badge>on</Badge>
          </CardTitle>
          <CardDescription>
            You have {backupCount} unused backup {backupCount === 1 ? "code" : "codes"}.
          </CardDescription>
        </CardHeader>
        {regenState.backupCodes ? (
          <CardContent>
            <BackupCodes codes={regenState.backupCodes} title="New backup codes" />
          </CardContent>
        ) : (
          <ActionForm action={regenAction} state={regenState}>
            <CardContent className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Regenerating replaces all existing backup codes.
              </p>
              <div className="space-y-2">
                <Label htmlFor="regen-password">Confirm your password</Label>
                <PasswordInput
                  id="regen-password"
                  name="password"
                  autoComplete="current-password"
                  required
                />
              </div>
              {regenState.error ? (
                <p className="text-sm text-destructive" role="alert">
                  {regenState.error}
                </p>
              ) : null}
            </CardContent>
            <CardFooter className="border-t-0">
              <Button type="submit" variant="outline" disabled={regenning}>
                {regenning ? "Generating…" : "Regenerate backup codes"}
              </Button>
            </CardFooter>
          </ActionForm>
        )}
      </Card>

      {required ? (
        <Card>
          <CardHeader>
            <CardTitle>Move to a new phone</CardTitle>
            <CardDescription>
              Required for full admins, so it can&apos;t be turned off. Got a new phone? Set it up there: the old phone
              and your old backup codes stop working.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <TwoFactorEnroll askPassword startLabel="Set up on a new phone" />
          </CardContent>
        </Card>
      ) : (
      <Card>
        <CardHeader>
          <CardTitle>Turn off two-factor authentication</CardTitle>
          <CardDescription>
            Your account will be protected by password only. Not recommended.
          </CardDescription>
        </CardHeader>
        <ActionForm action={disableAction} state={disableState}>
          <CardContent className="space-y-3">
            <div className="space-y-2">
              <Label htmlFor="disable-password">Confirm your password</Label>
              <PasswordInput
                id="disable-password"
                name="password"
                autoComplete="current-password"
                required
              />
            </div>
            {disableState.error ? (
              <p className="text-sm text-destructive" role="alert">
                {disableState.error}
              </p>
            ) : null}
            {disableState.message ? (
              <p className="text-sm text-success-text" role="status">
                {disableState.message}
              </p>
            ) : null}
          </CardContent>
          <CardFooter className="border-t-0">
            <Button type="submit" variant="destructive" disabled={disabling}>
              {disabling ? "Disabling…" : "Disable two-factor"}
            </Button>
          </CardFooter>
        </ActionForm>
      </Card>
      )}
    </div>
  );
}
