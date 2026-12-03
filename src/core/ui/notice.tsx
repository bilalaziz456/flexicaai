"use client";

import { useEffect, useState, type ReactNode } from "react";
import { X } from "lucide-react";
import { cn } from "@/core/lib/utils";

export type NoticeTone = "warning" | "danger" | "info" | "success";

/**
 * A standing notice — payment due, free trial, offline. ONE component, two looks
 * (owner, 2026-12-03; docs/responsive-ui-rules.md §4):
 *
 *  - On a COMPUTER (`desk:`) it is the floating pill bottom-centre, exactly as before.
 *  - On a PHONE or TABLET (`touch:`) it is a slim full-width bar under the top bar.
 *    A pill floating over the content covered the last row of every list on a phone,
 *    wrapped to three lines, and would sit on top of the bottom tab bar the rules call
 *    for. A bar in the sticky header takes its own space and hides nothing.
 *
 * PanelShell renders the notice in both places and the variants show one; the notices
 * are server-rendered, so CSS (not JS) choosing keeps it from flashing on load.
 *
 * `dismissKey` lets a person close it on a phone or tablet for the rest of the browser
 * session (sessionStorage), because a bar that cannot be closed costs a line of a
 * small screen on every page. Only for a nudge: an overdue payment, a trial in its last
 * week and being offline pass none and stay.
 */
export function Notice({
  tone,
  icon,
  dismissKey,
  children,
}: {
  tone: NoticeTone;
  icon: ReactNode;
  dismissKey?: string;
  children: ReactNode;
}) {
  const storageKey = dismissKey ? `flx-notice:${dismissKey}` : null;
  const [hidden, setHidden] = useState(false);
  useEffect(() => {
    if (!storageKey) return;
    try {
      // Reading storage is only possible after mount; the effect syncs from it once.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      if (sessionStorage.getItem(storageKey) === "1") setHidden(true);
    } catch {
      // Storage blocked (private mode): the notice simply stays.
    }
  }, [storageKey]);

  const dismiss = () => {
    setHidden(true);
    if (!storageKey) return;
    try {
      sessionStorage.setItem(storageKey, "1");
    } catch {
      // Hidden for this page only; nothing else to do.
    }
  };

  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex items-center gap-2 font-medium",
        // Computer: the floating pill (unchanged look).
        "desk:max-w-[92vw] desk:rounded-full desk:px-3.5 desk:py-1.5 desk:text-sm desk:shadow-lg",
        PILL[tone],
        // Phone / tablet: a flat bar across the top, tinted, with room to read it.
        "touch:min-h-11 touch:w-full touch:border-b touch:py-1.5 touch:pr-1.5 touch:pl-4 touch:text-[0.875rem] touch:leading-snug",
        BAR[tone],
        // A dismissed notice is gone on touch only; on a computer it was never closable.
        hidden && "touch:hidden",
      )}
    >
      <span className="flex shrink-0 [&_svg]:size-4" aria-hidden="true">
        {icon}
      </span>
      <span className="min-w-0 flex-1 touch:py-1">{children}</span>
      {dismissKey ? (
        <button
          type="button"
          onClick={dismiss}
          aria-label="Dismiss"
          className="grid size-10 shrink-0 place-items-center rounded-full opacity-70 outline-none hover:opacity-100 focus-visible:ring-2 focus-visible:ring-current desk:hidden"
        >
          <X className="size-[1.125rem]" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}

const PILL: Record<NoticeTone, string> = {
  warning: "desk:bg-warning desk:text-[color-mix(in_oklch,var(--warning)_18%,black)]",
  danger: "desk:bg-destructive desk:text-destructive-foreground",
  info: "desk:bg-[var(--brand-navy)] desk:text-white",
  success: "desk:bg-success desk:text-[color-mix(in_oklch,var(--success)_15%,black)]",
};

// Composited tints (color-mix onto the page ground), not /15 alphas: the bar is sticky,
// and a translucent one lets the page scroll visibly through it.
const BAR: Record<NoticeTone, string> = {
  warning:
    "touch:border-warning/30 touch:bg-[color-mix(in_oklab,var(--warning)_16%,var(--background))] touch:text-warning-text",
  danger:
    "touch:border-destructive/30 touch:bg-[color-mix(in_oklab,var(--destructive)_14%,var(--background))] touch:text-destructive-text",
  info: "touch:border-primary/30 touch:bg-[color-mix(in_oklab,var(--primary)_14%,var(--background))] touch:text-foreground",
  success:
    "touch:border-success/30 touch:bg-[color-mix(in_oklab,var(--success)_14%,var(--background))] touch:text-success-text",
};
