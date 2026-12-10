import Link from "next/link";
import { cn } from "@/core/lib/utils";

/**
 * The two views of the admin Doctors page (owner, 2026-12-11): every doctor at every
 * clinic, and the doctors whose clinics disagree about their details (PA-CL-11). Links,
 * not in-page tabs: each is its own URL with its own filters and pager.
 */
export function DoctorsTabs({
  active,
  differences,
}: {
  active: "all" | "differences";
  /** Doctors waiting for their details to be confirmed; null when not counted. */
  differences: number | null;
}) {
  const items = [
    { key: "all", href: "/admin/doctors", label: "All doctors", badge: null },
    { key: "differences", href: "/admin/doctors/differences", label: "Details to confirm", badge: differences },
  ] as const;
  return (
    <nav
      aria-label="Doctors"
      className="-mx-1 flex gap-1 overflow-x-auto border-b border-border px-1 [scrollbar-width:none]"
    >
      {items.map((t) => {
        const on = t.key === active;
        return (
          <Link
            key={t.key}
            href={t.href}
            aria-current={on ? "page" : undefined}
            className={cn(
              "relative -mb-px flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 text-sm font-medium whitespace-nowrap transition-colors",
              on
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            {t.label}
            {t.badge ? (
              <span className="rounded-full bg-warning/15 px-1.5 py-0.5 text-2xs font-semibold tabular-nums text-warning-text">
                {t.badge}
              </span>
            ) : null}
          </Link>
        );
      })}
    </nav>
  );
}
