"use client";

import { Suspense, useLayoutEffect, useRef } from "react";
import { usePathname, useSearchParams } from "next/navigation";

/**
 * The arriving screen moves in when you go to another page (owner, 2026-12-11; screen
 * rules §2 "It should feel like an app"). One place, the panel shell, so every page of
 * every panel gets it without being edited.
 *
 * - A computer: a short fade as the page rises 6 px — quick enough for a desk that
 *   moves between screens all day.
 * - A phone or tablet: going deeper slides the screen in from the right; going back
 *   (the Back button or gesture, the top bar's ←, or a link to a page above this one)
 *   slides it in from the left.
 * - A change of PAGE animates, and so does a sub-screen the section opens with a query
 *   param (`drillParams` on its nav item — one doctor on Revenue shares, one note on
 *   Clinical notes). A filter, a period or a search does not. Nothing on the first
 *   load. Off under reduced motion.
 *
 * Why the Web Animations API on `left` / `top` and not a CSS transform: a transform
 * makes the page the containing block of everything `position: fixed` inside it, so
 * for the length of the animation the bottom Save bar and the + button would jump to
 * the foot of the page. Relative offsets do not, and they last a fifth of a second.
 * Why not Next's experimental view transitions: they also animate every filter click,
 * and freeze the screen while they take their snapshot.
 */
let wentBack = false;
// True once the app has been on screen: a PageTransition that MOUNTS after that was
// reached by moving there from another frame (a panel to Account settings and back),
// so it animates too; one mounting on the first load does not.
let appShown = false;
if (typeof window !== "undefined") {
  window.addEventListener("popstate", () => {
    wentBack = true;
  });
}

/** `/clinic/patients` is above `/clinic/patients/123`, so arriving at it is going back. */
function isAncestor(path: string, of: string): boolean {
  return path !== of && of.startsWith(path.endsWith("/") ? path : `${path}/`);
}

function play(el: HTMLElement | null, back: boolean) {
  if (!el || typeof el.animate !== "function") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const desk = window.matchMedia("(min-width: 1280px) and (pointer: fine)").matches;
  // A computer: rises going forward, settles down going back.
  const frames = desk
    ? [
        { opacity: 0, top: back ? "-6px" : "6px" },
        { opacity: 1, top: "0px" },
      ]
    : [
        { opacity: 0, left: back ? "-24px" : "24px" },
        { opacity: 1, left: "0px" },
      ];
  el.animate(frames, { duration: desk ? 180 : 220, easing: "cubic-bezier(0.2, 0, 0, 1)" });
}

export function PageTransition({
  children,
  drillParams,
  viewParams,
}: {
  children: React.ReactNode;
  /** Query params that open a sub-screen of the current section (its nav item's). */
  drillParams?: readonly string[];
  /** Query params that switch to another view at the same level (a tab). */
  viewParams?: readonly string[];
}) {
  const pathname = usePathname();
  const ref = useRef<HTMLDivElement>(null);
  const previous = useRef(pathname);
  const mounted = useRef(false);

  // Layout effect: the new page is in the DOM but not yet painted, so it starts from
  // the animation's first frame instead of flashing in place first.
  useLayoutEffect(() => {
    const before = previous.current;
    const firstRun = !mounted.current;
    mounted.current = true;
    previous.current = pathname;
    const back = wentBack || isAncestor(pathname, before);
    wentBack = false;
    const arrivedFromElsewhere = firstRun && appShown;
    appShown = true;
    if (!arrivedFromElsewhere && before === pathname) return;
    play(ref.current, back);
  }, [pathname]);

  return (
    <div ref={ref} className="relative">
      {drillParams?.length || viewParams?.length ? (
        // Suspense: reading the query string must not hold up the page.
        <Suspense fallback={null}>
          <DrillWatcher pathname={pathname} params={drillParams ?? []} views={viewParams ?? []} target={ref} />
        </Suspense>
      ) : null}
      {children}
    </div>
  );
}

/** Animates when a sub-screen param changes on the same page; leaving one is going back. */
function DrillWatcher({
  pathname,
  params,
  views,
  target,
}: {
  pathname: string;
  params: readonly string[];
  views: readonly string[];
  target: React.RefObject<HTMLDivElement | null>;
}) {
  const search = useSearchParams();
  const key = params.map((p) => search.get(p) ?? "").join("|");
  const view = views.map((p) => search.get(p) ?? "").join("|");
  const previous = useRef({ pathname, key, view });
  useLayoutEffect(() => {
    const before = previous.current;
    previous.current = { pathname, key, view };
    // A new page is the page effect's to animate, not this one's.
    if (before.pathname !== pathname || (before.key === key && before.view === view)) return;
    // Leaving a sub-screen is going back; a view switch at the same level goes forward.
    const back = wentBack || (before.key !== key && key.replace(/\|/g, "") === "");
    wentBack = false;
    play(target.current, back);
  }, [pathname, key, view, target]);
  return null;
}

/**
 * The same movement for a screen change INSIDE a page that does not touch the address
 * — a phone's record tabs (SectionRail), a settings section opening as its own screen
 * (SectionsView). The elements are cards, never the page, so a transform is safe here
 * (none holds a fixed bar) and needs no `position` of its own.
 */
export function animateScreenChange(els: readonly (HTMLElement | null)[], back: boolean) {
  if (typeof window === "undefined") return;
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const desk = window.matchMedia("(min-width: 1280px) and (pointer: fine)").matches;
  const from = desk ? `translateY(${back ? -6 : 6}px)` : `translateX(${back ? -24 : 24}px)`;
  for (const el of els) {
    if (!el || el.hidden || typeof el.animate !== "function") continue;
    el.animate(
      [
        { opacity: 0, transform: from },
        { opacity: 1, transform: "none" },
      ],
      { duration: desk ? 180 : 220, easing: "cubic-bezier(0.2, 0, 0, 1)" },
    );
  }
}
