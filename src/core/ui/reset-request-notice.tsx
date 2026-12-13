"use client";

import { useActionState, useState } from "react";
import { Copy, KeyRound } from "lucide-react";
import { ActionForm } from "@/core/ui/action-form";
import { Button } from "@/core/ui/button";
import { Dialog } from "@/core/ui/dialog";
import { Label } from "@/core/ui/label";
import { PasswordInput } from "@/core/ui/password-input";
import { useActionToast } from "@/core/ui/toast";
import { suggestTemporaryPassword } from "@/core/auth/reset-request-rules";

type ResetState = { error?: string; saved?: boolean };

/**
 * "Password reset requested" — the notice on a person's record, and the dialog that
 * answers it (owner, 2026-12-14; Screens artifact, "Forgot password (planned)" 5).
 * Shared by the clinic (a staff member's record) and the company panel (Password
 * requests), so both look and behave the same. Nothing is sent: the admin tells the
 * person the temporary password in person or on a call, and they must replace it at
 * sign-in. The dialog is a bottom sheet on a phone or tablet (Dialog does that).
 */
export function ResetRequestNotice({
  name,
  when,
  resetAction,
  dismissAction,
  compact = false,
}: {
  name: string;
  /** "today 10:42 AM" — already formatted on the server. */
  when: string;
  resetAction: (prev: ResetState, formData: FormData) => Promise<ResetState>;
  dismissAction: () => Promise<void>;
  /** A row in a list rather than a banner on a record. */
  compact?: boolean;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div
      role="status"
      className={
        compact
          ? "flex flex-col gap-2 desk:flex-row desk:items-center"
          : "flex flex-col gap-3 rounded-xl border border-info/30 bg-info/10 p-3 text-info-text desk:flex-row desk:items-center desk:justify-between"
      }
    >
      {compact ? null : (
        <p className="flex items-start gap-2 text-sm">
          <KeyRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            <b className="font-semibold">Password reset requested</b> · {when}. Check it&apos;s really {name}, then set a
            temporary password and tell them.
          </span>
        </p>
      )}
      <div className="flex gap-2">
        <Button type="button" className="flex-1 touch:h-11 desk:flex-none" onClick={() => setOpen(true)}>
          Set temporary password
        </Button>
        <form action={dismissAction} className="flex-1 desk:flex-none">
          <Button type="submit" variant="outline" className="w-full touch:h-11">
            Not them, dismiss
          </Button>
        </form>
      </div>
      {open ? <TempPasswordDialog name={name} action={resetAction} onClose={() => setOpen(false)} /> : null}
    </div>
  );
}

function TempPasswordDialog({
  name,
  action,
  onClose,
}: {
  name: string;
  action: (prev: ResetState, formData: FormData) => Promise<ResetState>;
  onClose: () => void;
}) {
  // A suggestion they can read out on a call; any 8+ characters may be typed instead.
  const [password, setPassword] = useState(() => suggestTemporaryPassword(Math.random));
  const [copied, setCopied] = useState(false);
  const [state, formAction, pending] = useActionState<ResetState, FormData>(async (prev, fd) => {
    const next = await action(prev, fd);
    if (next.saved) onClose();
    return next;
  }, {});
  useActionToast(state, { saved: `Temporary password set for ${name}. They'll choose their own when they sign in.` });

  return (
    <Dialog
      open
      onOpenChange={(o) => (o ? null : onClose())}
      title="Set temporary password"
      description={name}
      size="sm"
    >
      <ActionForm action={formAction} state={state} className="space-y-3">
        <div className="space-y-2">
          <Label htmlFor="temp-password">Temporary password</Label>
          <div className="flex gap-2">
            <div className="flex-1">
              <PasswordInput
                id="temp-password"
                name="password"
                autoComplete="off"
                defaultVisible
                minLength={8}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="font-mono"
                required
              />
            </div>
            <Button
              type="button"
              variant="outline"
              className="touch:h-11"
              onClick={() => {
                void navigator.clipboard?.writeText(password);
                setCopied(true);
                setTimeout(() => setCopied(false), 1500);
              }}
            >
              <Copy className="size-4" aria-hidden="true" />
              {copied ? "Copied" : "Copy"}
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Suggested for you — you can type another. Tell them in person or on a call; they must choose their own
            when they sign in, and every device they were signed in on is signed out.
          </p>
        </div>
        {state.error ? (
          <p className="text-sm text-destructive-text" role="alert">
            {state.error}
          </p>
        ) : null}
        <Button type="submit" className="w-full" disabled={pending || password.length < 8}>
          {pending ? "Setting…" : "Set password"}
        </Button>
      </ActionForm>
    </Dialog>
  );
}
