"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { KeyRound, Smartphone } from "lucide-react";
import { ActionForm } from "@/core/ui/action-form";
import { authenticatorResetAction, type AuthenticatorResetState } from "../../reset-actions";
import { BackLink } from "@/core/ui/back-link";
import { Button } from "@/core/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/core/ui/card";
import { Input } from "@/core/ui/input";
import { Label } from "@/core/ui/label";

/**
 * Step 1 of a super admin's reset: username + the 6-digit code from their authenticator
 * app, or one of their backup codes if the phone is lost. Step 2 is /reset-password.
 * (Screens artifact, "Forgot password (planned)" 3 and 3b.)
 */
export function AuthenticatorResetForm() {
  const [state, formAction, pending] = useActionState<AuthenticatorResetState, FormData>(
    authenticatorResetAction,
    {},
  );
  const [backup, setBackup] = useState(false);
  const [username, setUsername] = useState("");

  return (
    <Card className="p-1.5">
      <CardHeader>
        <div className="mb-2 flex gap-1.5" aria-hidden="true">
          <span className="h-1 flex-1 rounded-full bg-primary" />
          <span className="h-1 flex-1 rounded-full bg-border" />
        </div>
        <CardTitle className="text-xl">Reset with your authenticator</CardTitle>
        <CardDescription>
          {backup
            ? "Type one of the backup codes you saved when you turned on the authenticator. Each works once."
            : "For the owner and full admins. Open your authenticator app and type the 6-digit code for FlexicaAI."}
        </CardDescription>
      </CardHeader>
      <ActionForm action={formAction} state={state}>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="username">Username</Label>
            {/* Controlled, so switching to a backup code keeps what was typed. */}
            <Input
              id="username"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              required
            />
          </div>
          <div className="space-y-2">
            <Label htmlFor="code">{backup ? "Backup code" : "Code"}</Label>
            {backup ? (
              <Input
                key="backup"
                id="code"
                name="code"
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                placeholder="a1b2c-3d4e5"
                className="font-mono tracking-wider"
                required
              />
            ) : (
              <Input
                key="totp"
                id="code"
                name="code"
                inputMode="numeric"
                autoComplete="one-time-code"
                pattern="[0-9]{6}"
                maxLength={6}
                placeholder="000000"
                className="text-center font-mono text-xl tracking-[0.5em]"
                required
              />
            )}
            <input type="hidden" name="backup" value={backup ? "1" : "0"} />
          </div>
          {state.error ? (
            <p
              className="rounded-xl border border-destructive/30 bg-destructive/10 p-3 text-sm text-destructive-text"
              role="alert"
            >
              {state.error}
              {/* Same for everyone (it never says whether the account has an authenticator),
                  so someone who came here by mistake finds their way to the right form. */}
              <span className="mt-2 block text-foreground/80">
                No authenticator app? Only the owner and full admins have one.{" "}
                <Link href="/forgot-password" className="font-medium text-primary-text underline underline-offset-2">
                  Send a request instead
                </Link>
                .
              </span>
            </p>
          ) : null}
        </CardContent>
        <CardFooter className="flex-col gap-1 border-t-0 bg-transparent pt-4">
          <Button type="submit" className="w-full" disabled={pending || state.locked}>
            {pending ? "Checking…" : "Continue"}
          </Button>
          <button
            type="button"
            onClick={() => setBackup((b) => !b)}
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary-text underline-offset-4 hover:underline"
          >
            {backup ? (
              <>
                <Smartphone className="size-4" aria-hidden="true" />
                Use the code from my app
              </>
            ) : (
              <>
                <KeyRound className="size-4" aria-hidden="true" />
                Use a backup code instead
              </>
            )}
          </button>
          <Link
            href="/forgot-password"
            className="inline-flex min-h-11 items-center text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            No authenticator app? Send a request instead
          </Link>
          <BackLink href="/login" className="min-h-11">
            Back to sign in
          </BackLink>
        </CardFooter>
      </ActionForm>
    </Card>
  );
}
