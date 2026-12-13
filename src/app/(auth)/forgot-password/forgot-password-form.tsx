"use client";

import Link from "next/link";
import { useActionState } from "react";
import { KeyRound, Send, Smartphone } from "lucide-react";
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
 * "I have an authenticator app" is offered to EVERYONE, so the page never reveals who
 * is a super admin (Screens artifact, "Forgot password (planned)" 1–2).
 */
export function ForgotPasswordForm() {
  const [state, formAction, pending] = useActionState<RequestResetState, FormData>(requestResetAction, {});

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
          <Link
            href="/forgot-password/authenticator"
            className="inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-primary-text underline-offset-4 hover:underline"
          >
            <Smartphone className="size-4" aria-hidden="true" />I have an authenticator app
          </Link>
          <BackLink href="/login" className="min-h-11">
            Back to sign in
          </BackLink>
        </CardFooter>
      </ActionForm>
    </Card>
  );
}
