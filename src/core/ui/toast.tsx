"use client";

import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { CheckCircle2, AlertCircle, X } from "lucide-react";
import {
  dismissToast,
  getToasts,
  pushToast,
  subscribeToasts,
  type ToastItem,
} from "./toast-store";
import { cn } from "@/core/lib/utils";

export { toast } from "./toast-store";

const EMPTY: ToastItem[] = [];

/**
 * The single global toast host — mount ONCE (root layout). Renders a bottom-centre
 * STACK of toasts (newest lowest), each of which auto-dismisses, can be dismissed by
 * hand (×), and PAUSES its timer on hover so a slow reader doesn't lose it. Correct
 * live-region semantics per variant. Fed by the `toast()` API + the compat wrappers.
 *
 * TWO LOOKS (owner, 2026-12-03; docs/responsive-ui-rules.md §4). On a computer
 * (`desk:`) the small card it always was. On a phone or tablet (`touch:`) a full-width
 * card a thumb can deal with: bigger text, the icon in a coloured disc, a 40 px close
 * target, and swipe to dismiss — the 14 px one-liner with a 16 px × was hard to read
 * and harder to hit. It sits above the safe area and above `--bottom-bar-h`, which the
 * bottom tab bar will set when it lands, so the two never overlap.
 */
export function Toaster() {
  const items = useSyncExternalStore(subscribeToasts, getToasts, () => EMPTY);
  if (items.length === 0) return null;
  return (
    <div
      className={cn(
        "pointer-events-none fixed inset-x-0 z-[100] flex flex-col gap-2",
        "desk:bottom-6 desk:items-center desk:px-4",
        "touch:mx-auto touch:max-w-[560px] touch:items-stretch touch:px-3",
        "touch:bottom-[calc(env(safe-area-inset-bottom,0px)+var(--bottom-bar-h,0px)+var(--action-bar-h,0px)+0.75rem)]",
      )}
    >
      {items.map((item) => (
        <ToastCard key={item.id} item={item} />
      ))}
    </div>
  );
}

/** How far a toast must be dragged sideways before letting go dismisses it. */
const SWIPE_DISMISS_PX = 72;

function ToastCard({ item }: { item: ToastItem }) {
  const [paused, setPaused] = useState(false);
  const remainingRef = useRef(item.duration);
  const startRef = useRef(0); // set in the effect (Date.now() is impure at render)
  // Swipe: where the finger went down, and how far it has moved since.
  const dragFrom = useRef<{ x: number; y: number } | null>(null);
  const [drag, setDrag] = useState({ x: 0, y: 0 });

  // Auto-dismiss timer that respects hover-pause: on pause we bank the elapsed time,
  // on resume we continue from the remaining time (Sonner-style). A finger resting on
  // the toast pauses it the same way.
  useEffect(() => {
    if (paused) return;
    startRef.current = Date.now();
    const t = setTimeout(() => dismissToast(item.id), remainingRef.current);
    return () => {
      clearTimeout(t);
      remainingRef.current = Math.max(0, remainingRef.current - (Date.now() - startRef.current));
    };
  }, [paused, item.id]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Mouse users have the × and hover-pause; swipe is for fingers and pens.
    if (e.pointerType === "mouse" || (e.target as HTMLElement).closest("button")) return;
    dragFrom.current = { x: e.clientX, y: e.clientY };
    setPaused(true);
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragFrom.current) return;
    // Sideways either way, or down towards the edge it came from — never up.
    setDrag({ x: e.clientX - dragFrom.current.x, y: Math.max(0, e.clientY - dragFrom.current.y) });
  };
  const onPointerEnd = () => {
    if (!dragFrom.current) return;
    dragFrom.current = null;
    if (Math.abs(drag.x) > SWIPE_DISMISS_PX || drag.y > SWIPE_DISMISS_PX / 2) {
      dismissToast(item.id);
      return;
    }
    setDrag({ x: 0, y: 0 });
    setPaused(false);
  };

  const isError = item.variant === "error";
  const styles = isError
    // Tokens, not raw emerald/red. The badges and the status tones use --success /
    // --destructive, so a toast saying "saved" in a different green from the badge two
    // inches above it was the same state rendered as two different colours.
    // THE FILL IS COMPOSITED, NOT TRANSLUCENT. `bg-destructive/8` is a 92%
    // see-through tint with no blur behind it, and a toast lands bottom-centre —
    // which on nearly every screen here is directly over a table. The page read
    // straight through it: "Taken by owner · − Rs 500 · Demo Admin" ran across the
    // words "Enter an amount greater than zero." `color-mix` produces the SAME colour
    // that 8% over the popover surface was meant to look like, as an opaque one, so
    // nothing bleeds through and both themes still resolve from their own tokens.
    ? "border-destructive/25 desk:bg-[color-mix(in_oklab,var(--destructive)_8%,var(--popover))] desk:text-destructive-text"
    : "border-success/25 desk:bg-[color-mix(in_oklab,var(--success)_8%,var(--popover))] desk:text-success-text";
  // On touch the card is the plain popover surface and the colour moves to the icon's
  // disc: a whole tinted card across the width of a phone shouted. (A coloured left
  // edge was tried; on a rounded card it bends into a crescent.)
  const touchStyles = isError
    ? "touch:border-destructive/30 touch:bg-popover"
    : "touch:border-border touch:bg-popover";
  const disc = isError
    ? "text-destructive-text touch:bg-[color-mix(in_oklab,var(--destructive)_14%,var(--popover))]"
    : "text-success-text touch:bg-[color-mix(in_oklab,var(--success)_14%,var(--popover))]";
  const Icon = isError ? AlertCircle : CheckCircle2;
  const dragging = drag.x !== 0 || drag.y !== 0;

  return (
    <div
      role={isError ? "alert" : "status"}
      aria-live={isError ? "assertive" : "polite"}
      onMouseEnter={() => setPaused(true)}
      onMouseLeave={() => setPaused(false)}
      onPointerDown={onPointerDown}
      onPointerMove={onPointerMove}
      onPointerUp={onPointerEnd}
      onPointerCancel={onPointerEnd}
      style={
        dragging
          ? {
              transform: `translate(${drag.x}px, ${drag.y}px)`,
              opacity: Math.max(0.2, 1 - Math.max(Math.abs(drag.x), drag.y * 2) / 200),
            }
          : undefined
      }
      className={cn(
        "pointer-events-auto flex items-center border shadow-lg duration-200 animate-in fade-in",
        !dragging && "transition-[transform,opacity]",
        styles,
        "desk:w-full desk:max-w-sm desk:gap-2 desk:rounded-lg desk:px-4 desk:py-2.5 desk:text-sm desk:font-medium desk:slide-in-from-bottom-2",
        // `touch-pan-y` keeps the page scrollable under a vertical flick while still
        // handing the sideways drag to us.
        "touch:min-h-14 touch:touch-pan-y touch:gap-3 touch:rounded-2xl touch:py-2 touch:pr-1.5 touch:pl-3 touch:text-[0.9375rem] touch:font-semibold touch:leading-snug touch:text-foreground touch:select-none touch:slide-in-from-bottom-4",
        touchStyles,
      )}
    >
      <span
        className={cn("flex shrink-0 items-center justify-center touch:size-9 touch:rounded-full", disc)}
        aria-hidden="true"
      >
        <Icon className="size-4 touch:size-5" />
      </span>
      <span className="min-w-0 flex-1 break-words">{item.message}</span>
      <button
        type="button"
        onClick={() => dismissToast(item.id)}
        aria-label="Dismiss notification"
        className="-mr-1 grid shrink-0 place-items-center rounded p-0.5 opacity-70 outline-none transition-opacity hover:opacity-100 focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-current touch:mr-0 touch:size-10 touch:rounded-full touch:p-0 touch:text-muted-foreground"
      >
        <X className="size-4 touch:size-5" aria-hidden="true" />
      </button>
    </div>
  );
}

/**
 * Compat wrapper — renders nothing; pushes `message` into the global queue whenever it
 * (or `token`) changes. Existing `<Toast message={…}/>` call-sites keep working but now
 * stack + dismiss via the `Toaster`. New code should prefer the imperative `toast()`.
 */
export function Toast({
  message,
  variant = "success",
  token,
}: {
  message: string | null;
  variant?: "success" | "error";
  /** Change this to re-fire the SAME message text (e.g. a repeated successful save —
   *  `useActionState` returns the same state, so pass a nonce/timestamp here). */
  token?: number | string;
}) {
  // Push at most once per (message, token, variant). Guards against React StrictMode /
  // any re-render double-invoking the effect and enqueueing the toast twice.
  const lastKey = useRef<string | null>(null);
  useEffect(() => {
    if (!message) return;
    const key = `${variant}:${token ?? ""}:${message}`;
    if (lastKey.current === key) return;
    lastKey.current = key;
    pushToast(message, { variant });
  }, [message, token, variant]);
  return null;
}

/** What `useActionState` gives a form back. Both fields optional: a form may report
 *  only failure (the success is the page changing) or only success. */
export type ActionResult = { saved?: boolean; error?: string } | null | undefined;

/**
 * Announce a Server Action's result, once per submission.
 *
 * THE PROBLEM IT SOLVES: `useActionState` returns a NEW state object per submission
 * but the SAME message text, so `{state.saved ? <Toast message="Saved." /> : null}`
 * fires on the first save and is silent on every save after it — the user presses the
 * button, nothing visibly happens, and they cannot tell whether it worked. The object's
 * IDENTITY is the only thing that distinguishes one submission from the next.
 *
 * WHY A HOOK RATHER THAN THE NONCE IT REPLACES: twenty-odd forms had each grown
 * `const [nonce, setNonce] = useState(0); useEffect(() => { if (state.saved ||
 * state.error) setNonce((n) => n + 1); }, [state])` — calling setState from an effect
 * purely to make a prop change, which cascades a second render on every submit and is
 * what `react-hooks/set-state-in-effect` is warning about. There is no React state
 * here to update: the toast queue is an external store, and pushing to an external
 * store on a change is precisely what an effect is for. So the nonce is not replaced
 * with a cleverer nonce — the render it existed to trigger is deleted.
 *
 * The ref is what makes it fire ONCE per submission: an effect re-runs for reasons
 * that have nothing to do with a new result (a parent re-render, StrictMode's double
 * invoke in development), and comparing identity means only a genuinely new state
 * object speaks. The initial state seeds it, so a form cannot announce itself on
 * mount — a bug the `<Toast>` call sites had to guard by hand with
 * `state.saved ? message : null`.
 *
 * EACH OUTCOME IS OPTED INTO, and that is not ceremony. Some of these forms print
 * their error beside the field instead, and one prints it nowhere; announcing errors
 * by default would have quietly added a toast to five screens while this change was
 * supposed to be about how the existing ones fire. `saved` gives the success text;
 * `error` turns the failure toast on, carrying whatever the action put in
 * `state.error`. Omit either and it stays silent for that outcome.
 */
export function useActionToast(
  state: ActionResult,
  { saved, error }: { saved?: string | null; error?: boolean } = {},
) {
  const seen = useRef<ActionResult>(state);
  useEffect(() => {
    if (seen.current === state) return;
    seen.current = state;
    // Error wins: an action reports ONE outcome, and a form announcing both would be
    // saying two contradictory things in the same corner of the screen.
    if (error && state?.error) pushToast(state.error, { variant: "error" });
    else if (saved && state?.saved) pushToast(saved, { variant: "success" });
  }, [state, saved, error]);
}

/**
 * The same thing as an element, for a form that would rather say it in its JSX.
 * Renders nothing; `useActionToast` is the implementation.
 */
export function ActionToast({
  state,
  saved,
  error,
}: {
  state: ActionResult;
  saved?: string | null;
  error?: boolean;
}) {
  useActionToast(state, { saved, error });
  return null;
}

/**
 * Compat flash — captures a server-passed success message (from a `?created=1` style
 * redirect), strips the query param via the History API (NOT `router.replace`, which
 * would remount and cut the toast short), and enqueues it once.
 *
 * `params` strips only those keys, for a page whose other params still mean
 * something — `?patientId=` on New appointment must survive a refresh. Omitted =
 * the whole query string goes, as before.
 */
export function FlashToast({
  message,
  params,
}: {
  message: string | null;
  params?: string[];
}) {
  const done = useRef(false); // one-shot: guards the StrictMode double-invoke
  useEffect(() => {
    if (!message || done.current) return;
    done.current = true;
    pushToast(message, { variant: "success" });
    const url = new URL(window.location.href);
    if (!url.search) return;
    if (params) for (const p of params) url.searchParams.delete(p);
    else url.search = "";
    window.history.replaceState(window.history.state, "", url.pathname + url.search);
  }, [message, params]);
  return null;
}
