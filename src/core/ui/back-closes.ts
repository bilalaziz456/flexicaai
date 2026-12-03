"use client";

import { useEffect, useId, useRef, useState } from "react";
import { useIsDesk } from "@/core/ui/layout-mode";

/**
 * The phone's Back button (Android back, iOS swipe-back, the browser's ←) closes the
 * open sheet instead of leaving the page (docs/responsive-ui-rules.md §2.7).
 *
 * How: opening a sheet adds ONE history entry for the same URL, marked with the sheet's
 * id (`__flxSheets`, a list, so a sheet over a sheet works). Back pops it, and the sheet
 * whose id is no longer in the entry closes. Closing the sheet any other way — ×, swipe,
 * Done, a save — takes the entry back off, so the next Back leaves the page as expected.
 *
 * The care is all about the Next.js router, which owns history:
 *  - We push WITHOUT its `__NA` key; Next's patched `pushState` copies its own state in,
 *    so its popstate handler restores the same page rather than reloading (a state
 *    without `__NA` makes it call `location.reload()`).
 *  - We never take the entry off while a page change may be in flight: not when a link
 *    was tapped while the sheet was open, not when the URL has changed. A
 *    `history.back()` racing a navigation would send the person back to the page they
 *    were leaving.
 *  - The entry left behind in those cases is a "ghost": when Back lands on one whose
 *    sheet is not open, it steps back again, so no Back press ever appears to do nothing.
 */

const openSheets = new Set<string>();
let ghostSkipper = false;

function sheetIds(state: unknown): string[] {
  const v = (state as { __flxSheets?: unknown } | null)?.__flxSheets;
  return Array.isArray(v) ? (v as string[]) : [];
}

function installGhostSkipper() {
  if (ghostSkipper) return;
  ghostSkipper = true;
  window.addEventListener("popstate", () => {
    // After the open sheets have handled this popstate.
    setTimeout(() => {
      const ids = sheetIds(window.history.state);
      if (ids.length && !ids.some((id) => openSheets.has(id))) window.history.back();
    }, 0);
  });
}

export function useBackCloses(open: boolean, onClose: () => void) {
  const id = useId();
  const closeRef = useRef(onClose);
  const navigating = useRef(false);

  useEffect(() => {
    closeRef.current = onClose;
  });

  useEffect(() => {
    if (!open) return;
    navigating.current = false;
    installGhostSkipper();
    const href = window.location.href;
    let popped = false;
    openSheets.add(id);
    window.history.pushState({ __flxSheets: [...sheetIds(window.history.state), id] }, "");

    const onPop = () => {
      if (sheetIds(window.history.state).includes(id)) return;
      popped = true;
      openSheets.delete(id);
      closeRef.current();
    };
    // Any link followed while the sheet is open is a page change in flight.
    const onClick = (e: MouseEvent) => {
      const a = (e.target as Element | null)?.closest?.("a[href]");
      if (a && a.getAttribute("target") !== "_blank" && !a.hasAttribute("download")) navigating.current = true;
    };
    window.addEventListener("popstate", onPop);
    document.addEventListener("click", onClick, true);

    return () => {
      window.removeEventListener("popstate", onPop);
      document.removeEventListener("click", onClick, true);
      openSheets.delete(id);
      if (popped || navigating.current) return;
      // A moment later, so that what the close led to has happened: a page change has
      // changed the URL (Next writes it at commit), and a sheet opened from this one
      // (a menu's "Edit" opening a dialog) has pushed its own entry — over ours, which
      // then stays as a ghost and is skipped. Only when neither happened is ours taken off.
      setTimeout(() => {
        if (window.location.href !== href) return;
        if (sheetIds(window.history.state).at(-1) === id) window.history.back();
      }, 50);
    };
  }, [open, id]);

  /** Call when a page change starts from the sheet: its entry stays (as a ghost). */
  return {
    markNavigating: () => {
      navigating.current = true;
    },
  };
}

/**
 * Open state for an anchored pop-up (menu, select, picker, calendar) that is a bottom
 * sheet on touch: controlled, so the phone's Back can close it. On a computer it is a
 * dropdown and leaves history alone.
 */
export function useSheetOpen() {
  const isDesk = useIsDesk();
  const [open, setOpen] = useState(false);
  useBackCloses(open && !isDesk, () => setOpen(false));
  return { open, onOpenChange: (next: boolean) => setOpen(next) };
}
