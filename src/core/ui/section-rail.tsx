"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { cn } from "@/core/lib/utils";
import { animateScreenChange } from "@/core/ui/page-transition";

export type RailSection = {
  /** Must match the `id` on the section element it points at. */
  id: string;
  label: string;
  /** Sections sharing a group are listed under one heading. */
  group?: string;
  /** The phone / portrait-tablet tab this section belongs to (default: its group). */
  tab?: string;
};

/**
 * A sticky index for a long page, with the current section marked.
 *
 * The patient record is twelve stacked cards and about 6,200px tall, so reaching the
 * odontogram means scrolling past the entire account, the details, the medical history
 * and every visit. The obvious fix is tabs — but this is a clinical record, and tabs
 * would hide four fifths of it behind a click, take it out of Ctrl+F, and take it off
 * the printed page. A rail makes the page navigable while leaving it whole.
 *
 * Below `lg` (a phone, a tablet held upright) there is no width for an index, so the
 * same sections become **sticky tabs** (`SectionTabs`, owner 2026-12-03, rules §8):
 * one tab's cards at a time, each tab keeping its own scroll position. That is the
 * trade the paragraph above refused on a computer, and it is right on a phone: nobody
 * presses Ctrl+F or prints from one, and 6,200px of scrolling is the whole problem.
 */
export function SectionRail({
  sections,
  tabOrder,
  className,
}: {
  sections: readonly RailSection[];
  /** The phone tabs' order; tabs not named follow in the order they appear. */
  tabOrder?: readonly string[];
  className?: string;
}) {
  const [active, setActive] = useState<string | null>(sections[0]?.id ?? null);
  // A STABLE dependency for the effect. `sections` is a fresh array every render, so
  // depending on it would re-subscribe the scroll listener on each one; a ref written
  // during render (the other obvious fix) is what React forbids.
  const idKey = sections.map((s) => s.id).join("|");

  useEffect(() => {
    const ids = idKey.split("|");
    let frame = 0;

    /**
     * The section you are IN is the last one whose heading has passed the top of the
     * viewport — not the one most visible. With cards of wildly different heights (a
     * two-line "Account" above a full odontogram) "most visible" makes the rail skip
     * the short ones entirely, which is exactly when you most want it to be right.
     */
    const measure = () => {
      frame = 0;
      // Must stay larger than the sections' `scroll-mt-32` (128px — the tab bar plus
      // the top bar, ~107px, with a little air), or a clicked section would land just
      // short of the line and the rail would highlight the one above it.
      const threshold = 140;
      let current: string | null = ids[0] ?? null;
      for (const id of ids) {
        const el = document.getElementById(id);
        if (!el) continue;
        if (el.getBoundingClientRect().top - threshold <= 0) current = id;
      }
      // The final section can be too short to ever reach the threshold; at the bottom
      // of the page it is unambiguously the one you are looking at.
      const atBottom =
        window.innerHeight + window.scrollY >= document.body.scrollHeight - 8;
      if (atBottom) current = ids.at(-1) ?? current;
      setActive(current);
    };

    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(measure);
    };

    // Scheduled rather than called directly: setState in an effect BODY causes a
    // cascading render (and the lint rule that forbids it is right).
    frame = requestAnimationFrame(measure);
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll, { passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, [idKey]);

  // Group headings, in the order the sections were given.
  const groups: { name: string | null; items: RailSection[] }[] = [];
  for (const s of sections) {
    const name = s.group ?? null;
    const last = groups.at(-1);
    if (last && last.name === name) last.items.push(s);
    else groups.push({ name, items: [s] });
  }

  return (
    <>
    <SectionTabs sections={sections} tabOrder={tabOrder} />
    <nav
      aria-label="Sections"
      // `print:hidden` — an index of anchors is meaningless on paper.
      className={cn("sticky top-24 hidden max-h-[calc(100vh-8rem)] overflow-y-auto lg:block print:hidden", className)}
    >
      {groups.map((g) => (
        <div key={g.name ?? "_"} className="mb-4 last:mb-0">
          {g.name ? (
            <p className="mb-1.5 px-3 text-2xs font-semibold tracking-[0.07em] text-muted-foreground/70 uppercase">
              {g.name}
            </p>
          ) : null}
          <ul className="space-y-0.5">
            {g.items.map((s) => {
              const on = active === s.id;
              return (
                <li key={s.id}>
                  <a
                    href={`#${s.id}`}
                    aria-current={on ? "true" : undefined}
                    className={cn(
                      "relative block rounded-lg py-1.5 pr-2 pl-3.5 text-sm transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-ring/60",
                      on
                        ? "font-semibold text-foreground"
                        : "text-muted-foreground hover:bg-foreground/[0.04] hover:text-foreground",
                    )}
                  >
                    {on ? (
                      <span
                        className="absolute inset-y-1.5 left-0 w-[3px] rounded-full bg-primary"
                        aria-hidden="true"
                      />
                    ) : null}
                    {s.label}
                  </a>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
    </>
  );
}

const NARROW = "(max-width: 1023.98px)";
const subscribeNarrow = (cb: () => void) => {
  const m = window.matchMedia(NARROW);
  m.addEventListener("change", cb);
  return () => m.removeEventListener("change", cb);
};

/**
 * The tabs (below `lg`). The cards stay where the page rendered them; the ones not in
 * the chosen tab get the `hidden` attribute — the page's own markup does not change,
 * so the computer, printing and the rail never see any of this.
 */
function SectionTabs({ sections, tabOrder = [] }: { sections: readonly RailSection[]; tabOrder?: readonly string[] }) {
  const narrow = useSyncExternalStore(subscribeNarrow, () => window.matchMedia(NARROW).matches, () => false);
  const tabOf = (s: RailSection) => s.tab ?? s.group ?? s.label;
  const tabs: string[] = [];
  for (const s of sections) if (!tabs.includes(tabOf(s))) tabs.push(tabOf(s));
  const rank = (t: string) => (tabOrder.includes(t) ? tabOrder.indexOf(t) : tabOrder.length + tabs.indexOf(t));
  tabs.sort((a, b) => rank(a) - rank(b));
  // Read in the effect below; kept current without making the effect depend on it.
  const rankRef = useRef(rank);
  useEffect(() => {
    rankRef.current = rank;
  });
  const [tab, setTab] = useState(tabs[0] ?? "");
  // The tab being left, so the change animates once its cards are shown (and which way).
  const leaving = useRef<string | null>(null);
  const scrolls = useRef<Record<string, number>>({});
  const stripRef = useRef<HTMLDivElement>(null);
  const key = sections.map((s) => `${s.id}:${tabOf(s)}`).join("|");

  // A link to a section (#odontogram) opens its tab. Read once, after mount.
  useEffect(() => {
    const id = window.location.hash.slice(1);
    const hit = id ? key.split("|").find((x) => x.startsWith(`${id}:`)) : undefined;
    if (!hit) return;
    const frame = requestAnimationFrame(() => setTab(hit.slice(id.length + 1)));
    return () => cancelAnimationFrame(frame);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, on arrival
  }, []);

  // Show the chosen tab's cards, hide the rest; undo it all when the screen widens.
  useEffect(() => {
    const pairs = key.split("|").map((x) => {
      const i = x.indexOf(":");
      return [x.slice(0, i), x.slice(i + 1)] as const;
    });
    for (const [id, t] of pairs) {
      const el = document.getElementById(id);
      if (el) el.hidden = narrow && t !== tab;
    }
    // A tab chosen (not the first paint): its cards move in like a new screen —
    // from the right for a tab further along, from the left for one before.
    const from = leaving.current;
    leaving.current = null;
    if (narrow && from !== null && from !== tab) {
      const back = rankRef.current(tab) < rankRef.current(from);
      animateScreenChange(pairs.filter(([, t]) => t === tab).map(([id]) => document.getElementById(id)), back);
    }
    return () => {
      for (const [id] of pairs) {
        const el = document.getElementById(id);
        if (el) el.hidden = false;
      }
    };
  }, [key, tab, narrow]);

  if (tabs.length < 2) return null;

  const choose = (next: string) => {
    if (next === tab) return;
    leaving.current = tab;
    scrolls.current[tab] = window.scrollY;
    setTab(next);
    // After the new cards are shown: back where this tab was left, else the top of
    // its first card (never further down than the person already was).
    requestAnimationFrame(() => {
      const saved = scrolls.current[next];
      if (saved !== undefined) {
        window.scrollTo({ top: saved });
        return;
      }
      const first = sections.find((s) => tabOf(s) === next);
      const el = first ? document.getElementById(first.id) : null;
      if (!el) return;
      const stackH = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--top-stack-h")) || 0;
      const stripH = stripRef.current?.parentElement?.offsetHeight ?? 0;
      const target = el.getBoundingClientRect().top + window.scrollY - stackH - stripH - 12;
      window.scrollTo({ top: Math.max(0, Math.min(window.scrollY, target)) });
    });
  };

  return (
    <div className="sticky top-[var(--top-stack-h,0px)] z-30 -mx-4 bg-background/90 px-4 py-2 backdrop-blur-xl sm:-mx-6 sm:px-6 lg:hidden print:hidden">
      <div
        ref={stripRef}
        role="tablist"
        aria-label="Sections"
        className="flex gap-1 overflow-x-auto rounded-xl border border-border/70 bg-surface-sunken p-1 [scrollbar-width:none]"
      >
        {tabs.map((t) => {
          const on = t === tab;
          return (
            <button
              key={t}
              type="button"
              role="tab"
              aria-selected={on}
              onClick={() => choose(t)}
              className={cn(
                "h-10 shrink-0 grow rounded-lg px-3.5 text-[0.9375rem] font-semibold whitespace-nowrap outline-none transition-colors focus-visible:ring-2 focus-visible:ring-ring/60",
                on ? "bg-card text-foreground shadow-sm" : "text-muted-foreground",
              )}
            >
              {t}
            </button>
          );
        })}
      </div>
    </div>
  );
}
