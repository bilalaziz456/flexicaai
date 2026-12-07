"use client";

import { useEffect, useRef } from "react";
import { useRouter } from "next/navigation";

/**
 * Re-renders the page from the server every `everyMs` while it is in view, so a list
 * someone is watching keeps up without them reloading — reception's appointments,
 * where a booking made by a colleague, over WhatsApp or (later) from the patient app
 * must show up on its own (PA-CL-7).
 *
 * `router.refresh()` keeps client state (filters, scroll, a half-typed search) and
 * only swaps in fresh server output. It still waits while someone is in the middle of
 * something — typing in a field, or a menu, dialog or list open — because a row
 * moving under the pointer turns a click into the wrong click. A hidden tab does not
 * poll at all, and catches up the moment it is shown again.
 */
export function AutoRefresh({ everyMs = 30_000 }: { everyMs?: number }) {
  const router = useRouter();
  const last = useRef(0);

  useEffect(() => {
    last.current = Date.now();

    const busy = () => {
      const el = document.activeElement;
      if (
        el instanceof HTMLElement &&
        (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))
      ) {
        return true;
      }
      return Boolean(document.querySelector('[role="menu"], [role="dialog"], [role="listbox"]'));
    };

    const tick = () => {
      if (document.visibilityState !== "visible") return;
      if (Date.now() - last.current < everyMs) return;
      if (busy()) return;
      last.current = Date.now();
      router.refresh();
    };

    // Check often, refresh at most every `everyMs`: a busy moment then delays the
    // refresh by seconds, not by a whole interval.
    const id = setInterval(tick, Math.min(5_000, everyMs));
    document.addEventListener("visibilitychange", tick);
    window.addEventListener("focus", tick);
    return () => {
      clearInterval(id);
      document.removeEventListener("visibilitychange", tick);
      window.removeEventListener("focus", tick);
    };
  }, [everyMs, router]);

  return null;
}
