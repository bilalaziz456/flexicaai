"use client";

import { AuthenticatorResetForm } from "./authenticator-reset-form";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import { KeyRound, Send } from "lucide-react";
import { ActionForm } from "@/core/ui/action-form";
import { requestResetAction, type RequestResetState } from "../reset-actions";
import { BackLink } from "@/core/ui/back-link";
import { Button } from "@/core/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/core/ui/card";
import { Input } from "@/core/ui/input";
import { Label } from "@/core/ui/label";

/**
 * Forgot password (owner, 2026-12-14) — nothing is sent. The person types their
 * username and the request waits, in the app, for whoever looks after their account.
 * One form for everyone (owner, 2026-12-16): the owner or a full admin is taken on to
 * their authenticator code once their username is typed; anyone else sees "Request
 * sent" (Screens artifact, "Forgot password (planned)" 1–3).
 */
export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState<RequestResetState, FormData>(requestResetAction, {});
  const [, startTransition] = useTransition();
  // "Not you?" hides the code step for the state that showed it; a new submit shows a new one.
  const [dismissed, setDismissed] = useState<RequestResetState | null>(null);

  if (state.authenticatorFor && dismissed !== state) {
    const username = state.authenticatorFor;
    return (
      <AuthenticatorResetForm
        username={username}
        onNotYou={() => setDismissed(state)}
        onRequestInstead={() => {
          const fd = new FormData();
          fd.set("identifier", username);
          fd.set("force", "1");
          startTransition(() => formAction(fd));
        }}
      />
    );
  }

  if (state.sent) {
    return (
      <Card className="p-1.5">
        <CardHeader>
          <span className="mb-2 grid size-12 place-items-center rounded-2xl bg-success/15 text-success-text">
            <Send className="size-6" aria-hidden="true" />
          </span>
          <CardTitle className="text-xl">Request sent</CardTitle>
        </CardHeader>
        <CardContent>
          <p className="well rounded-xl border p-3 text-sm leading-relaxed" role="status">
            {state.message}
          </p>
        </CardContent>
        <CardFooter className="border-t-0 bg-transparent pt-4">
          <Button render={<Link href="/login" />} nativeButton={false} className="w-full">
            Back to sign in
          </Button>
        </CardFooter>
      </Card>
    );
  }

  return (
    <Card className="p-1.5">
      <CardHeader>
        <CardTitle className="text-xl">Forgot your password?</CardTitle>
        <CardDescription>
          Type your username. Whoever looks after your account will set a temporary password for you.
        </CardDescription>
      </CardHeader>
      <ActionForm action={formAction} state={state}>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="identifier">Username</Label>
            <Input
              id="identifier"
              name="identifier"
              type="text"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              placeholder="e.g. saad.ahmed"
              required
            />
          </div>
          {state.error ? (
            <p className="text-sm text-destructive-text" role="alert">
              {state.error}
            </p>
          ) : null}
        </CardContent>
        <CardFooter className="flex-col gap-1 border-t-0 bg-transparent pt-4">
          <Button type="submit" className="w-full" disabled={pending}>
            <KeyRound className="size-4" aria-hidden="true" />
            {pending ? "Sending…" : "Send request"}
          </Button>
          <BackLink href="/login" className="min-h-11">
            Back to sign in
          </BackLink>
        </CardFooter>
      </ActionForm>
    </Card>
  );
}
