"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { RefreshCw } from "lucide-react";
import { useIsDesk } from "@/core/ui/layout-mode";
import { cn } from "@/core/lib/utils";

/**
 * Pull down to refresh — phone and tablet, every panel page (owner, 2026-12-16).
 *
 * Installed from Chrome ("Install app" / "Add to Home screen") or from Safari's "Add to
 * Home Screen", FlexicaAI runs full screen (`display: standalone`), and there neither
 * Android nor iOS offers pull-to-refresh of its own. So the app has its own, and the
 * browser's is switched off on touch (`overscroll-behavior-y: none` in globals.css), so
 * a Chrome tab, the installed app, an iPhone and an Android phone all behave the same
 * and a pull never refreshes twice.
 *
 * - Starts only when the page is at the very top and the finger moves DOWN; a pull from
 *   inside an open sheet, a menu, or a box that is itself scrolled down is left alone.
 * - The page follows the finger with resistance; past the line the arrow turns and the
 *   label says "Release to refresh". Let go there: the page's data is fetched again in
 *   place (`router.refresh()` — no full reload, so what is typed and the filters stay)
 *   and a spinner shows until it lands.
 * - Off on a computer, which has a mouse and the browser's own reload.
 */

const TRIGGER = 72; // px of (resisted) pull that refreshes
const MAX = 110;
const resist = (d: number) => Math.min(MAX, d * 0.5);

/** Something on screen that owns touches: a sheet, dialog, menu or list pop-up. */
function overlayOpen(): boolean {
  return Boolean(
    document.querySelector('[data-slot="dialog-popup"], [role="dialog"], [role="menu"], [role="listbox"]'),
  );
}

/** A scroll box between the finger and the page that is not at its own top. */
function insideScrolledBox(target: EventTarget | null): boolean {
  let el = target instanceof Element ? target : null;
  while (el && el !== document.body) {
    if (el instanceof HTMLElement && el.scrollTop > 0) return true;
    if (el.closest("[data-no-pull-refresh]") === el) return true;
    el = el.parentElement;
  }
  return false;
}

export function PullToRefresh() {
  const isDesk = useIsDesk();
  const router = useRouter();
  const [refreshing, startRefresh] = useTransition();
  const [pull, setPull] = useState(0);
  const [dragging, setDragging] = useState(false);
  const pullRef = useRef(0);

  useEffect(() => {
    if (isDesk) return;
    let startX = 0;
    let startY = 0;
    let tracking = false;
    let active = false;

    const main = () => document.getElementById("main-content");
    const move = (y: number, animate: boolean) => {
      pullRef.current = y;
      setPull(y);
      const m = main();
      if (m) {
        m.style.transition = animate ? "transform 260ms cubic-bezier(0.32,0.72,0,1)" : "none";
        m.style.transform = y ? `translateY(${y}px)` : "";
      }
    };

    const onStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || window.scrollY > 0 || overlayOpen() || insideScrolledBox(e.target)) return;
      tracking = true;
      active = false;
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const dx = e.touches[0].clientX - startX;
      const dy = e.touches[0].clientY - startY;
      if (!active) {
        // Up, or more sideways than down (a swiping row, a chip strip): not a pull.
        if (dy < 0 || Math.abs(dx) > Math.abs(dy)) {
          if (Math.abs(dx) > 6 || dy < -6) tracking = false;
          return;
        }
        if (dy < 8 || window.scrollY > 0) return;
        active = true;
        setDragging(true);
      }
      e.preventDefault(); // the page is pulled, not scrolled
      move(resist(Math.max(0, dy)), false);
    };
    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (!active) return;
      active = false;
      setDragging(false);
      if (pullRef.current >= TRIGGER) {
        move(56, true); // hold the page down under the spinner while it loads
        startRefresh(() => router.refresh());
      } else {
        move(0, true);
      }
    };

    document.addEventListener("touchstart", onStart, { passive: true });
    document.addEventListener("touchmove", onMove, { passive: false });
    document.addEventListener("touchend", onEnd);
    document.addEventListener("touchcancel", onEnd);
    return () => {
      document.removeEventListener("touchstart", onStart);
      document.removeEventListener("touchmove", onMove);
      document.removeEventListener("touchend", onEnd);
      document.removeEventListener("touchcancel", onEnd);
    };
  }, [isDesk, router]);

  // The refresh has landed: let the page go back up.
  useEffect(() => {
    if (refreshing || dragging || pullRef.current === 0) return;
    const m = document.getElementById("main-content");
    pullRef.current = 0;
    if (m) {
      m.style.transition = "transform 260ms cubic-bezier(0.32,0.72,0,1)";
      m.style.transform = "";
    }
    const id = window.setTimeout(() => setPull(0), 0);
    return () => window.clearTimeout(id);
  }, [refreshing, dragging]);

  if (isDesk || (pull === 0 && !refreshing)) return null;
  const ready = pull >= TRIGGER;
  return (
    <div
      role="status"
      aria-live="polite"
      className="pointer-events-none fixed inset-x-0 z-[80] flex justify-center print:hidden"
      style={{ top: `calc(env(safe-area-inset-top, 0px) + ${Math.max(8, Math.min(pull, 64) - 40)}px)` }}
    >
      <span className="flex items-center gap-2 rounded-full border border-border/70 bg-elevated px-3 py-1.5 text-xs font-semibold text-muted-foreground shadow-md">
        <RefreshCw
          aria-hidden="true"
          className={cn("size-4 text-primary-text", refreshing && "animate-spin")}
          style={refreshing ? undefined : { transform: `rotate(${(Math.min(pull, TRIGGER) / TRIGGER) * 270}deg)` }}
        />
        {refreshing ? "Refreshing…" : ready ? "Release to refresh" : "Pull to refresh"}
      </span>
    </div>
  );
}
