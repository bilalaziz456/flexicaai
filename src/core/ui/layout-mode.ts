"use client";

import { useSyncExternalStore } from "react";

/**
 * "Is this a computer?" — the JS twin of the `desk` / `touch` CSS variants in
 * globals.css (docs/responsive-ui-rules.md §1). Keep the query identical to the CSS.
 *
 * Only for what CSS cannot do: placing ONE stateful element in one of two places (the
 * connectivity notice polls the server, so it must not be mounted twice). Anything that
 * is only a different LOOK uses the `desk:` / `touch:` classes instead, which need no
 * JavaScript and cannot flash.
 */
export const DESK_QUERY = "(min-width: 1280px) and (pointer: fine)";

function subscribe(onChange: () => void) {
  const mq = window.matchMedia(DESK_QUERY);
  mq.addEventListener("change", onChange);
  return () => mq.removeEventListener("change", onChange);
}

export function useIsDesk(): boolean {
  return useSyncExternalStore(
    subscribe,
    () => window.matchMedia(DESK_QUERY).matches,
    // The server cannot know; this only places elements that render nothing until a
    // client event (going offline), so the guess is never visible.
    () => true,
  );
}
