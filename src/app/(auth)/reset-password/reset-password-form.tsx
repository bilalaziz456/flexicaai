"use client";

import { ActionForm } from "@/core/ui/action-form";
import { useActionState } from "react";
import { submitResetAction } from "../reset-actions";
import type { AuthActionState } from "@/core/auth/actions";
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

export function ResetPasswordForm() {
  const [state, formAction, pending] = useActionState<AuthActionState, FormData>(
    submitResetAction,
    {},
  );

  return (
    <Card className="p-1.5">
      <CardHeader>
        <div className="mb-2 flex gap-1.5" aria-hidden="true">
          <span className="h-1 flex-1 rounded-full bg-primary" />
          <span className="h-1 flex-1 rounded-full bg-primary" />
        </div>
        <CardTitle className="text-xl">Choose a new password</CardTitle>
        <CardDescription>At least 8 characters. Every other device will be signed out.</CardDescription>
      </CardHeader>
      <ActionForm action={formAction} state={state}>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="password">New password</Label>
            <PasswordInput id="password" name="password" autoComplete="new-password" required />
          </div>
          <div className="space-y-2">
            <Label htmlFor="confirmPassword">Confirm password</Label>
            <PasswordInput id="confirmPassword" name="confirmPassword" autoComplete="new-password" required />
          </div>
          {state.error ? (
            <p className="text-sm text-destructive-text" role="alert">
              {state.error}
            </p>
          ) : null}
        </CardContent>
        <CardFooter className="border-t-0 bg-transparent pt-4">
          <Button type="submit" className="w-full" disabled={pending}>
            {pending ? "Saving…" : "Save and sign in"}
          </Button>
        </CardFooter>
      </ActionForm>
    </Card>
  );
}
