"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useLayoutEffect, useRef, useState } from "react";
import { cn } from "@/core/lib/utils";

const TABS = [
  {
    key: "all",
    href: "/admin/doctors",
    label: "All doctors",
    description: "Every doctor at every clinic. Filter, open a clinic or download the list as a CSV.",
  },
  {
    key: "differences",
    href: "/admin/doctors/differences",
    label: "Details to confirm",
    description: "Doctors at several clinics whose details differ. Tick the right value and save it for every clinic.",
  },
] as const;

/**
 * The Doctors heading, its one-line description and the two tabs (owner, 2026-12-11).
 * Rendered by the section's LAYOUT, so it stays mounted while the page under it
 * changes: the underline slides from one tab to the other instead of the whole header
 * redrawing. The description follows the tab and sits under the heading, one line on a
 * computer. Links, not in-page tabs — each view has its own URL, filters and pager.
 */
export function DoctorsHeader({ differences }: { differences: number }) {
  const pathname = usePathname();
  const active = pathname.startsWith("/admin/doctors/differences") ? "differences" : "all";
  const current = TABS.find((t) => t.key === active)!;

  const navRef = useRef<HTMLElement>(null);
  const [bar, setBar] = useState<{ left: number; width: number } | null>(null);
  // Measure the active tab and move the underline there; CSS animates the move.
  useLayoutEffect(() => {
    const el = navRef.current?.querySelector<HTMLElement>(`[data-tab="${active}"]`);
    if (el) setBar({ left: el.offsetLeft, width: el.offsetWidth });
  }, [active, differences]);

  return (
    <div className="space-y-3">
      <div className="min-w-0">
        <h1 className="text-2xl font-semibold tracking-[-0.02em]">Doctors</h1>
        <p
          key={current.key}
          className="mt-1 text-sm text-muted-foreground motion-safe:animate-in motion-safe:fade-in motion-safe:duration-300 desk:truncate"
        >
          {current.description}
        </p>
      </div>
      <nav
        ref={navRef}
        aria-label="Doctors"
        className="relative -mx-1 flex gap-1 overflow-x-auto border-b border-border px-1 [scrollbar-width:none]"
      >
        {TABS.map((t) => {
          const on = t.key === active;
          const badge = t.key === "differences" && differences > 0 ? differences : null;
          return (
            <Link
              key={t.key}
              href={t.href}
              data-tab={t.key}
              aria-current={on ? "page" : undefined}
              className={cn(
                "flex min-h-11 shrink-0 items-center gap-1.5 px-3 text-sm font-medium whitespace-nowrap transition-colors duration-200",
                on ? "text-foreground" : "text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
              {badge ? (
                <span className="rounded-full bg-warning/15 px-1.5 py-0.5 text-2xs font-semibold tabular-nums text-warning-text">
                  {badge}
                </span>
              ) : null}
            </Link>
          );
        })}
        {bar ? (
          <span
            aria-hidden="true"
            className="absolute bottom-0 h-0.5 rounded-full bg-primary motion-safe:transition-[left,width] motion-safe:duration-300 motion-safe:ease-out"
            style={{ left: bar.left, width: bar.width }}
          />
        ) : null}
      </nav>
    </div>
  );
}
