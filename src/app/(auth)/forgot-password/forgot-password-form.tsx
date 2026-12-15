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
 * The authenticator route is a quiet "Owner or full admin?" line at the bottom, the same for
 * everyone, so the page never reveals who is an admin (Screens artifact, "Forgot
 * password (planned)" 1–2; reworded 2026-12-16).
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
          <BackLink href="/login" className="min-h-11">
            Back to sign in
          </BackLink>
          {/* Only the owner and full admins have an authenticator, so this is a quiet line
              that names them, not a second button everyone has to work out (owner, 2026-12-16).
              Not "Company admin": the sales / billing team are company staff without one. */}
          <p className="mt-2 border-t pt-3 text-center text-xs text-muted-foreground">
            Owner or full admin?{" "}
            <Link
              href="/forgot-password/authenticator"
              className="inline-flex min-h-11 items-center gap-1 font-medium text-primary-text underline-offset-4 hover:underline"
            >
              <Smartphone className="size-3.5" aria-hidden="true" />
              Reset with your authenticator app
            </Link>
          </p>
        </CardFooter>
      </ActionForm>
    </Card>
  );
}
