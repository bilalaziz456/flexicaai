"use client";

import { useEffect, useRef } from "react";

/**
 * The grab handle and (optional) heading at the top of an anchored pop-up shown as a
 * bottom sheet on a phone or tablet — and the SWIPE that closes it (owner, 2026-12-16:
 * "the drawer or pop-up is not closed when I swipe down").
 *
 * The `Dialog` sheet is a Base UI Drawer and swipes by itself. These pop-ups (select,
 * searchable picker, "⋯" menu, calendar, multi-picker) are Base UI Select / Combobox /
 * Menu / Popover parts styled as sheets (`sheet-classes.tsx`), which have no swipe, so
 * it lives here, once, where every one of them already renders its handle:
 *
 *  - Dragging down from the handle always moves the sheet; from its body, only when
 *    what is under the finger is scrolled to the top — so a long list still scrolls.
 *  - The sheet follows the finger; let go past 90 px (or flicked down quickly) and it
 *    slides away and closes, otherwise it springs back.
 *  - It closes with Escape, the way each pop-up already closes from the keyboard, so
 *    no primitive needs a new prop and focus returns to the field as usual.
 *
 * Touch only: on a computer the handle is hidden (`desk:hidden`) and nothing listens.
 */
export function SheetHeader({ title }: { title?: React.ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useSwipeToClose(ref);
  return (
    <div
      ref={ref}
      className="sticky top-0 z-[1] -mx-2 touch-none bg-inherit px-4 pt-2 pb-1 select-none desk:hidden"
      aria-hidden={title ? undefined : true}
    >
      <div aria-hidden="true" className="mx-auto h-1 w-9 rounded-full bg-border" />
      {title ? <div className="pt-3 pb-1 font-display text-base font-semibold">{title}</div> : null}
    </div>
  );
}

const CLOSE_DISTANCE = 90;
const CLOSE_VELOCITY = 0.6; // px per ms

/** True when something between `target` and `popup` (inclusive) is scrolled down. */
function scrolledBelowTop(target: EventTarget | null, popup: HTMLElement): boolean {
  let el = target instanceof HTMLElement ? target : null;
  while (el) {
    if (el.scrollTop > 0) return true;
    if (el === popup) break;
    el = el.parentElement;
  }
  return false;
}

function useSwipeToClose(handleRef: React.RefObject<HTMLDivElement | null>) {
  useEffect(() => {
    const handle = handleRef.current;
    const popup = handle?.parentElement;
    if (!handle || !popup) return;

    let startY = 0;
    let startT = 0;
    let dy = 0;
    let tracking = false;
    let dragging = false;

    const visible = () => handle.offsetParent !== null; // hidden on a computer
    const setY = (y: number, animate: boolean) => {
      popup.style.transition = animate ? "transform 300ms cubic-bezier(0.32,0.72,0,1)" : "none";
      popup.style.transform = y ? `translateY(${y}px)` : "";
    };

    const onStart = (e: TouchEvent) => {
      if (!visible() || e.touches.length !== 1) return;
      const fromHandle = handle.contains(e.target as Node);
      if (!fromHandle && scrolledBelowTop(e.target, popup)) return;
      tracking = true;
      dragging = false;
      dy = 0;
      startY = e.touches[0].clientY;
      startT = performance.now();
    };
    const onMove = (e: TouchEvent) => {
      if (!tracking) return;
      const d = e.touches[0].clientY - startY;
      if (!dragging) {
        // Upward first: it is a scroll (or nothing), not a dismiss.
        if (d < -4) {
          tracking = false;
          return;
        }
        if (d < 6) return;
        dragging = true;
      }
      e.preventDefault(); // the sheet moves, the list underneath does not
      dy = Math.max(0, d);
      setY(dy, false);
    };
    const onEnd = () => {
      if (!tracking) return;
      tracking = false;
      if (!dragging) return;
      dragging = false;
      const velocity = dy / Math.max(1, performance.now() - startT);
      if (dy > CLOSE_DISTANCE || (dy > 30 && velocity > CLOSE_VELOCITY)) {
        setY(popup.offsetHeight, true);
        // Each pop-up closes on Escape already; dispatch it from inside the pop-up.
        window.setTimeout(() => {
          popup.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true }));
          // The pop-up unmounts on close; reset in case it stays mounted (kept alive).
          window.setTimeout(() => setY(0, false), 350);
        }, 180);
      } else {
        setY(0, true);
      }
    };

    popup.addEventListener("touchstart", onStart, { passive: true });
    popup.addEventListener("touchmove", onMove, { passive: false });
    popup.addEventListener("touchend", onEnd);
    popup.addEventListener("touchcancel", onEnd);
    return () => {
      popup.removeEventListener("touchstart", onStart);
      popup.removeEventListener("touchmove", onMove);
      popup.removeEventListener("touchend", onEnd);
      popup.removeEventListener("touchcancel", onEnd);
    };
  }, [handleRef]);
}
