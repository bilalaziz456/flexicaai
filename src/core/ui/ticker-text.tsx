"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/core/lib/utils";

/** Reading speed of the moving line, in px per second. */
const SPEED = 45;

/**
 * One line of text that moves sideways when it is too long for the screen — phone and
 * tablet only (owner, 2026-12-16: a long announcement took several lines at the top of
 * every page). A computer has the width, so there it wraps as before.
 *
 * - Text that fits stays still.
 * - A tap opens the whole text and a second tap closes it: moving text must be
 *   stoppable (WCAG 2.2.2), and nobody should wait for a sentence to come round again.
 * - Under reduced motion it does not move: one line cut with "…", and the same tap.
 *
 * The parent must be `relative`: the tap target covers the whole bar.
 */
export function TickerText({ label, children }: { label: string; children: ReactNode }) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  // Width of the text when it overflows, else 0 (nothing moves).
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const box = boxRef.current;
    if (!box || open) return; // opened, the text wraps: its width says nothing
    const still = window.matchMedia("(prefers-reduced-motion: reduce)");
    const measure = () => {
      const w = textRef.current?.getBoundingClientRect().width ?? 0;
      setWidth(!still.matches && w > box.clientWidth + 1 ? Math.ceil(w) : 0);
    };
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    still.addEventListener("change", measure);
    // The brand font arrives late and is wider than the fallback.
    void document.fonts?.ready.then(measure);
    return () => {
      ro.disconnect();
      still.removeEventListener("change", measure);
    };
  }, [open, children]);

  const moving = width > 0 && !open;
  return (
    <>
      <span
        ref={boxRef}
        // Opened, it sits above the tap target so a very long text can be scrolled; a
        // tap on it closes it, as the button (the keyboard's way) does.
        onClick={open ? () => setOpen(false) : undefined}
        className={cn(
          "block min-w-0 flex-1",
          open
            ? "touch:relative touch:z-[1] touch:max-h-[40dvh] touch:overflow-y-auto"
            : moving
              ? "touch:overflow-hidden touch:whitespace-nowrap"
              : "touch:truncate",
        )}
      >
        <span
          className={cn(moving && "touch:flex touch:w-max touch:animate-[ticker_var(--ticker-time)_linear_infinite]")}
          style={moving ? ({ "--ticker-time": `${Math.max(8, Math.round(width / SPEED))}s` } as React.CSSProperties) : undefined}
        >
          <span className={cn(moving && "touch:pr-12")}>
            <span ref={textRef}>{children}</span>
          </span>
          {/* The second copy follows the first, so the loop has no gap or jump. */}
          {moving ? (
            <span aria-hidden="true" className="pr-12 desk:hidden">
              {children}
            </span>
          ) : null}
        </span>
      </span>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-expanded={open}
        aria-label={label}
        className="absolute inset-0 outline-none focus-visible:ring-2 focus-visible:ring-current focus-visible:ring-inset desk:hidden"
      />
    </>
  );
}
