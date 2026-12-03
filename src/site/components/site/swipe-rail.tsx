"use client";

import { Children, useEffect, useRef, useState, type ReactNode } from "react";
import { cx } from "../ui";

/**
 * A list of cards that is a sideways swipe row on a phone and a plain grid from `sm` up.
 *
 * WHY: a phone stacked every card full-width, so a list of eight short cards cost two
 * screens of scrolling (owner, 2026-12-04). As a row, the next card peeks in at the right
 * edge and "2 of 8" says there is more. Every card stays in the HTML in reading order, so
 * search engines, screen readers and keyboard users get the same list as before.
 *
 * `gridClass` is the layout from `sm` up (e.g. "sm:grid-cols-2 lg:grid-cols-5").
 * `as="ul"` makes the rail a list; its children should then be <li>s.
 */
export function SwipeRail({
  children,
  gridClass,
  label,
  dark = false,
  as: Tag = "div",
  className,
}: {
  children: ReactNode;
  gridClass: string;
  label: string;
  dark?: boolean;
  as?: "div" | "ul";
  className?: string;
}) {
  const rail = useRef<HTMLElement>(null);
  const count = Children.count(children);
  const [index, setIndex] = useState(0);

  useEffect(() => {
    const el = rail.current;
    if (!el) return;
    // The card nearest the rail's left edge is the one being read.
    const onScroll = () => {
      const first = el.firstElementChild as HTMLElement | null;
      if (!first) return;
      const step = first.offsetWidth + parseFloat(getComputedStyle(el).columnGap || "0");
      if (step > 0) setIndex(Math.min(count - 1, Math.max(0, Math.round(el.scrollLeft / step))));
    };
    el.addEventListener("scroll", onScroll, { passive: true });
    return () => el.removeEventListener("scroll", onScroll);
  }, [count]);

  return (
    // min-w-0: inside a grid or flex parent the row would otherwise claim the width of
    // every card laid end to end, and widen everything beside it off the screen.
    <div className={cx("min-w-0", className)}>
      <Tag
        ref={rail as never}
        aria-label={label}
        className={cx(
          "no-scrollbar -mx-4 flex snap-x snap-mandatory scroll-px-4 gap-3 overflow-x-auto px-4 pb-1",
          "sm:mx-0 sm:grid sm:snap-none sm:overflow-visible sm:px-0 sm:pb-0",
          // Phone: each card a fixed share of the width, so the next one peeks in.
          // Written out in full: Tailwind finds classes by reading the source.
          "max-sm:*:w-[80%] max-sm:*:shrink-0 max-sm:*:snap-start",
          gridClass,
        )}
      >
        {children}
      </Tag>
      {count > 1 && (
        <div className="mt-4 flex items-center justify-between sm:hidden" aria-hidden>
          <div className="flex items-center gap-1.5">
            {Array.from({ length: count }, (_, i) => (
              <span
                key={i}
                className={cx(
                  "h-1.5 rounded-full transition-all duration-300",
                  i === index ? "w-5 bg-teal" : cx("w-1.5", dark ? "bg-white/20" : "bg-mist-300"),
                )}
              />
            ))}
          </div>
          <span className={cx("font-mono text-[12px] tabular-nums", dark ? "text-slate-400" : "text-ink-mute")}>
            {index + 1} of {count}
          </span>
        </div>
      )}
    </div>
  );
}
