"use client";

import { useActionState, useState, useTransition } from "react";
import { Copy, Download, Printer } from "lucide-react";
import { ActionForm } from "@/core/ui/action-form";
import {
  beginTotpEnrollment,
  confirmTotpEnrollment,
  type ConfirmEnrollState,
} from "@/core/auth/two-factor-actions";
import { Button } from "@/core/ui/button";
import { Checkbox } from "@/core/ui/checkbox";
import { Input } from "@/core/ui/input";
import { Label } from "@/core/ui/label";
import { PasswordInput } from "@/core/ui/password-input";

/**
 * Turning on the authenticator app — one component for the Security page and the
 * required setup screen (Screens artifact, "Forgot password (planned)" 4):
 *   1. scan the QR code (or type the key), type one code to prove it works;
 *   2. the ten backup codes, shown ONCE, with Download, Print and Copy.
 * `required` (the setup screen): Continue stays off until "I've saved them" is ticked,
 * then goes to `continueHref` with a full load, so the panel re-reads the account.
 */

/** The base32 secret in groups of four, easier to type. */
function groupSecret(secret: string): string {
  return secret.replace(/(.{4})/g, "$1 ").trim();
}

export function BackupCodes({ codes, title }: { codes: string[]; title: string }) {
  const [copied, setCopied] = useState(false);
  const text = `FlexicaAI backup codes — each works once\n\n${codes.join("\n")}\n`;
  return (
    <div className="rounded-xl border border-warning/35 bg-warning/[0.06] p-4">
      <p className="text-sm font-medium">{title}</p>
      <p className="mt-1 text-xs text-muted-foreground">
        If you lose your phone, each of these lets you in once — at sign-in, or on Forgot password. They won&apos;t be
        shown again.
      </p>
      <ul className="mt-3 grid grid-cols-2 gap-2 font-mono text-sm">
        {codes.map((c) => (
          <li key={c} className="well rounded-lg border px-2 py-1.5 text-center">
            {c}
          </li>
        ))}
      </ul>
      <div className="no-print mt-3 flex flex-wrap gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          onClick={() => {
            const url = URL.createObjectURL(new Blob([text], { type: "text/plain" }));
            const a = document.createElement("a");
            a.href = url;
            a.download = "flexicaai-backup-codes.txt";
            a.click();
            URL.revokeObjectURL(url);
          }}
        >
          <Download className="size-4" aria-hidden="true" />
          Download
        </Button>
        <Button type="button" variant="outline" size="sm" className="touch:h-11" onClick={() => window.print()}>
          <Printer className="size-4" aria-hidden="true" />
          Print
        </Button>
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="touch:h-11"
          onClick={() => {
            void navigator.clipboard?.writeText(codes.join("\n"));
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
          }}
        >
          <Copy className="size-4" aria-hidden="true" />
          {copied ? "Copied" : "Copy"}
        </Button>
      </div>
    </div>
  );
}

export function TwoFactorEnroll({
  required = false,
  continueHref = "/admin",
  startLabel = "Set up the authenticator",
  askPassword = false,
}: {
  required?: boolean;
  continueHref?: string;
  startLabel?: string;
  /** Replacing an authenticator already on: the password is asked too. */
  askPassword?: boolean;
}) {
  const [enroll, setEnroll] = useState<{ secret: string; otpauth: string; qrSvg: string } | null>(null);
  const [beginError, setBeginError] = useState<string | null>(null);
  const [starting, startTransition] = useTransition();
  const [saved, setSaved] = useState(false);
  const [state, action, confirming] = useActionState<ConfirmEnrollState, FormData>(confirmTotpEnrollment, {});

  if (state.backupCodes) {
    return (
      <div className="space-y-4">
        <Steps at={2} />
        <BackupCodes codes={state.backupCodes} title="Your backup codes" />
        <label className="flex min-h-11 items-center gap-3 text-sm font-medium">
          <Checkbox checked={saved} onCheckedChange={(v) => setSaved(Boolean(v))} />
          I&apos;ve saved them somewhere safe
        </label>
        <Button
          type="button"
          className="w-full desk:w-auto"
          disabled={required && !saved}
          onClick={() => window.location.assign(required ? continueHref : window.location.href)}
        >
          {required ? "Continue" : "Done"}
        </Button>
      </div>
    );
  }

  if (!enroll) {
    return (
      <div className="space-y-3">
        {beginError ? (
          <p className="text-sm text-destructive-text" role="alert">
            {beginError}
          </p>
        ) : null}
        <Button
          type="button"
          className="w-full desk:w-auto"
          disabled={starting}
          onClick={() =>
            startTransition(async () => {
              setBeginError(null);
              const res = await beginTotpEnrollment();
              if (res.error || !res.secret || !res.otpauth || !res.qrSvg) {
                setBeginError(res.error ?? "Could not start. Try again.");
                return;
              }
              setEnroll({ secret: res.secret, otpauth: res.otpauth, qrSvg: res.qrSvg });
            })
          }
        >
          {starting ? "Preparing…" : startLabel}
        </Button>
      </div>
    );
  }

  return (
    <ActionForm action={action} state={state} className="space-y-4">
      <Steps at={1} />
      <div className="space-y-2">
        <p className="text-sm font-medium">1. Scan this with Google Authenticator or any authenticator app</p>
        {/* SVG made on our server by `qrcode` from the otpauth address — markup only. */}
        <div
          className="mx-auto size-44 rounded-2xl border bg-white p-2 [&>svg]:size-full"
          role="img"
          aria-label="QR code to add FlexicaAI to your authenticator app"
          dangerouslySetInnerHTML={{ __html: enroll.qrSvg }}
        />
        <p className="text-center text-xs text-muted-foreground">Camera won&apos;t scan? Type this key in the app:</p>
        <code className="well block break-all rounded-lg border px-3 py-2 text-center font-mono text-sm tracking-wider">
          {groupSecret(enroll.secret)}
        </code>
        <p className="text-center">
          <a href={enroll.otpauth} className="inline-flex min-h-11 items-center text-sm text-primary-text underline underline-offset-2">
            On this phone? Open in the authenticator app
          </a>
        </p>
      </div>
      <input type="hidden" name="secret" value={enroll.secret} />
      {askPassword ? (
        <div className="space-y-2">
          <Label htmlFor="enroll-password">Your password</Label>
          <PasswordInput id="enroll-password" name="password" autoComplete="current-password" required />
        </div>
      ) : null}
      <div className="space-y-2">
        <Label htmlFor="code">2. Type the 6-digit code it shows</Label>
        <Input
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
      </div>
      {state.error ? (
        <p className="text-sm text-destructive-text" role="alert">
          {state.error}
        </p>
      ) : null}
      <div className="flex flex-col gap-2 desk:flex-row">
        <Button type="submit" disabled={confirming} className="w-full desk:w-auto">
          {confirming ? "Checking…" : "Turn on"}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEnroll(null)} className="w-full desk:w-auto">
          Cancel
        </Button>
      </div>
    </ActionForm>
  );
}

function Steps({ at }: { at: 1 | 2 }) {
  return (
    <div className="flex gap-1.5" aria-label={`Step ${at} of 2`}>
      <span className="h-1 flex-1 rounded-full bg-primary" />
      <span className={`h-1 flex-1 rounded-full ${at === 2 ? "bg-primary" : "bg-border"}`} />
    </div>
  );
}
