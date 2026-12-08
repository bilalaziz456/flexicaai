"use client";

import type { ReactNode } from "react";
import { ChevronRight } from "lucide-react";
import { cn } from "@/core/lib/utils";

/**
 * A section of a long form folded to one line — its title and a summary of what is
 * set ("Mon–Sat 9:00–17:00 · Rs 2,000"), opened with a click (owner, 2026-12-09:
 * the doctor's form ran to six screens).
 *
 * A native <details>, not a Collapsible, ON PURPOSE: the controls inside stay in the
 * DOM while it is closed, so they still post with the form. And a required or
 * invalid control inside a closed section would block the submit with nothing on
 * screen to say why (the browser cannot focus a hidden field), so the section opens
 * itself on the `invalid` event, before the browser looks for the field to show.
 */
export function FoldSection({
  title,
  summary,
  defaultOpen = false,
  children,
  className,
}: {
  title: ReactNode;
  /** One line saying what is set, shown beside the title. */
  summary?: ReactNode;
  defaultOpen?: boolean;
  children: ReactNode;
  className?: string;
}) {
  return (
    <details
      open={defaultOpen || undefined}
      onInvalidCapture={(e) => {
        e.currentTarget.open = true;
      }}
      className={cn("group rounded-lg border", className)}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 rounded-lg px-3 py-2.5 hover:bg-muted/50 [&::-webkit-details-marker]:hidden">
        <ChevronRight
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90"
          aria-hidden
        />
        <span className="text-sm font-medium">{title}</span>
        {summary ? <span className="min-w-0 truncate text-xs text-muted-foreground">{summary}</span> : null}
      </summary>
      <div className="border-t p-3">{children}</div>
    </details>
  );
}
