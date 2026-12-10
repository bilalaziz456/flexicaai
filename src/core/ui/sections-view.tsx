"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useBackCloses } from "@/core/ui/back-closes";
import { useIsDesk } from "@/core/ui/layout-mode";
import { cn } from "@/core/lib/utils";
import { animateScreenChange } from "@/core/ui/page-transition";

export type ViewSection = { id: string; title: string; hint?: string };

/**
 * A settings-style page of separate sections (docs/responsive-ui-rules.md §8):
 *
 *  - Computer: the cards one under another, exactly as the page renders them.
 *  - Tablet: two panes — the sections listed on the left, the chosen one on the right.
 *  - Phone: a list of rows; a row opens its section as a screen of its own, and Back
 *    (the arrow, or the phone's own) returns to the list.
 *
 * The page renders every section as before, each with its `id`; this only hides the
 * ones not chosen (the `hidden` attribute), so the forms are never remounted and
 * nothing typed is lost moving between views.
 */
export function SectionsView({ sections, children }: { sections: readonly ViewSection[]; children: React.ReactNode }) {
  const isDesk = useIsDesk();
  const phone = useSyncExternalStore(subscribePhone, isPhone, () => false);
  const tablet = !isDesk && !phone;
  const [chosen, setChosen] = useState<string | null>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  // What was shown before, so a change (not the first paint) animates, and which way.
  const lastShown = useRef<string | null | undefined>(undefined);
  // A tablet always shows one; a phone shows the list until a row is chosen.
  const shown = isDesk ? null : (chosen ?? (tablet ? (sections[0]?.id ?? null) : null));
  useBackCloses(phone && chosen !== null, () => setChosen(null));

  const key = sections.map((s) => s.id).join("|");
  useEffect(() => {
    const ids = key.split("|");
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) el.hidden = !isDesk && id !== shown;
    }
    // A section opened, or the list come back to: it moves in like a new screen.
    const before = lastShown.current;
    lastShown.current = shown;
    if (!isDesk && before !== undefined && before !== shown) {
      animateScreenChange([shown ? document.getElementById(shown) : rootRef.current], shown === null);
    }
    return () => {
      for (const id of ids) {
        const el = document.getElementById(id);
        if (el) el.hidden = false;
      }
    };
  }, [key, isDesk, shown]);

  const open = (id: string) => {
    setChosen(id);
    if (phone) window.scrollTo({ top: 0 });
  };
  const current = sections.find((s) => s.id === shown);

  return (
    <div ref={rootRef} className={cn(tablet && "grid grid-cols-[15rem_minmax(0,1fr)] items-start gap-6")}>
      {tablet ? (
        <nav aria-label="Sections" className="sticky top-[calc(var(--top-stack-h,0px)+1rem)] flex flex-col gap-1">
          {sections.map((s) => (
            <button
              key={s.id}
              type="button"
              aria-current={s.id === shown ? "true" : undefined}
              onClick={() => open(s.id)}
              className={cn(
                "min-h-12 rounded-xl px-3.5 text-left text-[0.9375rem] font-semibold outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                s.id === shown ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {s.title}
            </button>
          ))}
        </nav>
      ) : null}

      {phone && !current ? (
        <ul className="divide-y divide-border/60 overflow-hidden rounded-2xl border border-border/70 bg-card">
          {sections.map((s) => (
            <li key={s.id}>
              <button
                type="button"
                onClick={() => open(s.id)}
                className="flex min-h-14 w-full items-center gap-3 px-4 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-inset"
              >
                <span className="min-w-0 flex-1">
                  <span className="block text-[0.9375rem] font-semibold">{s.title}</span>
                  {s.hint ? <span className="block truncate text-sm text-muted-foreground">{s.hint}</span> : null}
                </span>
                <ChevronRight className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
              </button>
            </li>
          ))}
        </ul>
      ) : null}

      <div className="min-w-0 space-y-6">
        {phone && current ? (
          <button
            type="button"
            onClick={() => setChosen(null)}
            className="-ml-1 inline-flex min-h-11 items-center gap-1 rounded-lg pr-2 text-[0.9375rem] font-semibold text-primary-text outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
          >
            <ChevronLeft className="size-5" aria-hidden="true" />
            All sections
          </button>
        ) : null}
        {children}
      </div>
    </div>
  );
}

const PHONE = "(max-width: 47.99rem)";
function subscribePhone(cb: () => void) {
  const m = window.matchMedia(PHONE);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
}
const isPhone = () => window.matchMedia(PHONE).matches;
