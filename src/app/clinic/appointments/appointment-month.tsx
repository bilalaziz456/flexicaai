import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, MessageCircle, Plus } from "lucide-react";
import type { CalendarDay } from "@/core/appointments/calendar";
import { WEEKDAYS } from "@/core/lib/availability";
import { cn } from "@/core/lib/utils";
import { heatLevel } from "@/core/ui/charts/geometry";
import { buttonVariants } from "@/core/ui/button";

/** Leading blanks so the 1st lands under its weekday (the grid is Mon-first). */
function leadingBlanks(firstDate: string): number {
  const weekday = new Date(`${firstDate}T00:00:00`).getDay();
  return WEEKDAYS.findIndex((w) => w.value === weekday);
}

const longDate = (date: string) =>
  new Date(`${date}T00:00:00`).toLocaleDateString("en-GB", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
  });

/**
 * The month grid above the appointments table. Each cell carries the day's load;
 * hovering (or tab-focusing) a cell opens a card with the visit-type breakdown
 * and which doctors are visiting, with their hours — the answer a receptionist
 * needs while a patient is on the phone. Clicking a day filters the table below
 * to that date; every other filter is left exactly as the user set it.
 *
 * COLLAPSIBLE, because expanded it is ~380px and pushes the table it filters
 * below the fold on a laptop. Folded to one line, the table sits right under the
 * filters as it did before the calendar existed. The state lives in the URL, so
 * it survives every navigation without any client state.
 *
 * Pure CSS hover/focus, so this stays a server component: no client JS, no
 * hydration cost on a page that already ships a filter bar.
 *
 * PHONE AND TABLET (owner, 2026-12-04: "too cluttered, and we cannot hover"): a cell is
 * only its date, its load tint and a dot; no +, no counts, no hover card. Tapping a day
 * picks it and glides the page down to the panel under the grid (owner, 2026-12-04),
 * which says what the hover card says, with "Book on this day" and "See N appointments";
 * the list follows right under it.
 */
/**
 * The five heat steps, as tints of the brand hue. Tailwind cannot build a class name
 * at runtime, so they are written out rather than interpolated from the level.
 *
 * Level 0 is deliberately BLANK, not the faintest tint: an empty day and a quiet day
 * are different facts, and the empty ones are the ones a clinic needs to see.
 *
 * DARK MODE TAKES STRONGER TINTS, and needs to. The same alpha over a near-black card
 * lifts far less than it does over white — at 6% the quietest level was indistinguish-
 * able from an empty day, which collapses the bottom of the scale exactly where a
 * clinic looks for gaps in the diary.
 */
const HEAT: Record<0 | 1 | 2 | 3 | 4, string> = {
  0: "",
  1: "bg-primary/[0.06] dark:bg-primary/[0.14]",
  2: "bg-primary/[0.12] dark:bg-primary/[0.24]",
  3: "bg-primary/20 dark:bg-primary/36",
  4: "bg-primary/30 dark:bg-primary/50",
};

export function AppointmentMonth({
  days,
  today,
  monthLabel,
  collapsed,
  toggleHref,
  prevHref,
  nextHref,
  todayHref,
  dayHref,
  bookHref,
  filterLabel,
  selectedFrom,
  selectedTo,
}: {
  days: CalendarDay[];
  /** Local "YYYY-MM-DD" — outlined in the grid. */
  today: string;
  monthLabel: string;
  collapsed: boolean;
  /** Link that flips the collapsed state. */
  toggleHref: string;
  prevHref: string;
  nextHref: string;
  todayHref: string;
  /** Builds the "filter the table to this date" link. */
  dayHref: (date: string) => string;
  /** Builds "book on this date" for the + on each cell; omitted = the user cannot
   *  create appointments, and no + is drawn. */
  bookHref?: (date: string) => string;
  /** Names the narrowing the month total reflects (e.g. the picked doctor), so
   *  "12 appointments" is never read as the whole clinic's when it is one doctor's. */
  filterLabel?: string;
  /** The table's current range, highlighted in the grid. */
  selectedFrom: string;
  selectedTo: string;
}) {
  if (days.length === 0) return null;
  const monthTotal = days.reduce((n, d) => n + d.total, 0);
  // The month's total, in BOTH states. It sums the same filtered counts the cells
  // show, so with a doctor (or status/type) picked it is that filtered total — and
  // says whose it is, since an unlabelled smaller number reads as a quiet month.
  const totalNote = (
    <span className="text-sm text-muted-foreground">
      <span className="max-md:hidden">· </span>
      <span className="font-medium text-foreground tabular-nums">{monthTotal}</span>{" "}
      appointment{monthTotal === 1 ? "" : "s"}
      {filterLabel ? ` · ${filterLabel}` : ""}
    </span>
  );

  const disclosure = (
    <Link
      href={toggleHref}
      scroll={false}
      aria-expanded={!collapsed}
      className="inline-flex h-8 items-center gap-1.5 rounded-lg px-1.5 text-sm font-semibold whitespace-nowrap outline-none transition-colors hover:bg-accent focus-visible:ring-3 focus-visible:ring-ring/50"
    >
      <ChevronDown
        className={cn("size-4 shrink-0 transition-transform", collapsed && "-rotate-90")}
        aria-hidden="true"
      />
      {monthLabel}
    </Link>
  );

  // Folded: one line that still reports the month's load, so collapsing doesn't
  // cost you the overview — only the day-by-day detail.
  if (collapsed) {
    return (
      <section className="flex items-center gap-2">
        {disclosure}
        {totalNote}
      </section>
    );
  }

  // Bars are relative to the busiest day, so a quiet month still reads as a
  // shape rather than 30 near-identical stubs.
  const busiest = Math.max(...days.map((d) => d.total), 1);
  // The day the touch panel describes: the one picked, else today when it is in view.
  const focusDay =
    days.find((d) => selectedFrom === selectedTo && d.date === selectedFrom) ?? days.find((d) => d.date === today) ?? null;
  const blanks = leadingBlanks(days[0].date);
  const rows = Math.ceil((blanks + days.length) / 7);
  const navCls =
    "inline-flex size-8 items-center justify-center rounded-lg border border-input text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50";

  return (
    <section className="space-y-2">
      <div className="flex flex-wrap items-center gap-1">
        {disclosure}
        <Link href={prevHref} scroll={false} aria-label="Previous month" className={navCls}>
          <ChevronLeft className="size-4" aria-hidden="true" />
        </Link>
        <Link href={nextHref} scroll={false} aria-label="Next month" className={navCls}>
          <ChevronRight className="size-4" aria-hidden="true" />
        </Link>
        <Link
          href={todayHref}
          scroll={false}
          className="inline-flex h-8 items-center rounded-lg border border-input px-2.5 text-sm text-muted-foreground transition-colors outline-none hover:bg-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          Today
        </Link>
        {/* A phone has no room beside the arrows: the total takes its own line. */}
        <span className="ml-1 max-md:ml-1.5 max-md:basis-full">{totalNote}</span>
      </div>

      <div className="grid grid-cols-7 gap-1 sm:gap-1.5 touch:gap-1.5">
        {WEEKDAYS.map((w) => (
          <div key={w.value} className="px-1 text-xs font-medium text-muted-foreground">
            {w.short}
          </div>
        ))}

        {Array.from({ length: blanks }, (_, i) => (
          <div key={`blank-${i}`} aria-hidden="true" />
        ))}

        {days.map((d, i) => {
          const isToday = d.date === today;
          const selected = d.date >= selectedFrom && d.date <= selectedTo;
          // ONE picked day is drawn solid; a range (7d, 30d…) only as a light band,
          // or a month-long period would paint the whole calendar and bury it.
          const picked = selected && selectedFrom === selectedTo;
          const visiting = d.doctors.filter((x) => !x.onLeave);
          // Anchor the card so it stays on screen: right-aligned in the last
          // columns, and opening upward on the bottom rows (otherwise it hangs
          // below the fold and you'd have to scroll to read it). Derived from the
          // grid position, not the DOM index — the grid also holds the weekday
          // headers and the leading blanks.
          const cell = blanks + i;
          const column = cell % 7;
          const bottomRow = Math.floor(cell / 7) >= rows - 2;
          return (
            // Each cell is its OWN stacking context (z-0), and the one being hovered
            // or focused is lifted above its neighbours. Without that, every cell's
            // children shared one context, so the + buttons of the cells AFTER this
            // one painted straight through its open hover card.
            <div key={d.date} className="group relative z-0 hover:z-20 focus-within:z-20">
              <Link
                href={dayHref(d.date)}
                scroll={false}
                // The page may glide to its list on this click (`ScrollToList`).
                data-day-link=""
                className={cn(
                  "flex min-h-14 flex-col gap-1 rounded-lg border p-1.5 outline-none transition-colors",
                  // Touch: just the date, centred, with the load as the cell's tint and a
                  // dot when anything is booked; everything else is in the day panel below.
                  "touch:relative touch:min-h-12 touch:items-center touch:justify-center touch:gap-1 touch:rounded-xl touch:p-1",
                  // A day with no doctor in and nothing booked recedes.
                  visiting.length === 0 && d.total === 0 && !selected && "touch:border-transparent touch:opacity-55",
                  "hover:border-primary/60 focus-visible:ring-3 focus-visible:ring-ring/50",
                  // The day's LOAD, as a tint on the cell itself — a calendar heatmap.
                  // A selected day keeps its own colour: the selection is what you did,
                  // and it has to win over what the data is. It is a SOLID fill of the
                  // logo's blue with white text (owner, 2026-11-12) — a tint of it read
                  // as one more busy day of the teal heatmap, so nobody could tell which
                  // day was picked. Nothing else in the grid is solid.
                  !selected && HEAT[heatLevel(d.total, busiest)],
                  isToday && !picked && "border-primary",
                  picked &&
                    "border-brand-blue bg-brand-blue text-white shadow-md ring-2 ring-brand-blue/30 ring-offset-1 ring-offset-background hover:border-brand-blue",
                  selected && !picked && "border-brand-blue/60 bg-brand-blue/15",
                )}
              >
                {/* The WhatsApp badge sits beside the date rather than in the
                    right-hand corner, which belongs to "Add appointment". */}
                <div className="flex items-center gap-1 leading-none">
                  <span
                    className={cn(
                      "text-sm tabular-nums touch:text-[0.9375rem]",
                      picked
                        ? "font-semibold text-white"
                        : isToday
                          ? "font-semibold text-primary-text"
                          : "text-muted-foreground",
                    )}
                  >
                    {Number(d.date.slice(8))}
                  </span>
                  {d.pendingWhatsapp > 0 ? (
                    <span
                      title={`${d.pendingWhatsapp} WhatsApp request${d.pendingWhatsapp === 1 ? "" : "s"} to confirm`}
                      className={cn(
                        "inline-flex items-center gap-0.5 rounded-md bg-warning/10 px-1 text-[0.65rem] font-medium text-warning-text touch:hidden",
                      )}
                    >
                      <MessageCircle className="size-3" aria-hidden="true" />
                      {d.pendingWhatsapp}
                    </span>
                  ) : null}
                </div>


                {/* Load and cover on ONE line. The doctor figure is a count, not
                    names: names live in the hover card, but a touch device gets no
                    hover, so it must still be able to see whether anyone is in. */}
                {/* Touch: a WhatsApp request waiting is an amber dot in the corner. */}
                {d.pendingWhatsapp > 0 ? (
                  <span aria-hidden="true" className="absolute top-1.5 right-1.5 hidden size-2 rounded-full bg-warning touch:block" />
                ) : null}
                {/* Touch: one dot under the date when the day has appointments. */}
                <span
                  aria-hidden="true"
                  className={cn(
                    "hidden size-1.5 rounded-full touch:block",
                    d.total > 0 ? (picked ? "bg-white" : "bg-primary") : "bg-transparent",
                  )}
                />
                <div
                  className={cn(
                    "truncate text-[0.65rem] leading-none tabular-nums touch:hidden",
                    picked ? "text-white/85" : "text-muted-foreground",
                  )}
                >
                  {d.total > 0 ? (
                    <span className={cn("font-medium", picked ? "text-white" : "text-foreground")}>{d.total} appt{d.total === 1 ? "" : "s"}</span>
                  ) : (
                    "—"
                  )}
                  {" · "}
                  {visiting.length > 0 ? `${visiting.length} dr` : "no dr"}
                </div>
              </Link>

              {/* Book on this day. A SIBLING of the cell link, not inside it — an
                  anchor inside an anchor is invalid HTML and browsers split it — and
                  positioned over the cell's top-right corner.
                  ALWAYS shown (owner's call, 2026-10-10): hover-only hid the action, so
                  nobody knew a day could be booked from here. Kept to a quiet tint that
                  only fills on hover, so thirty-one of them don't out-shout the
                  appointments. Placed at the cell's own padding and the date's line
                  height, so it sits on the date's line. */}
              {bookHref ? (
                <Link
                  href={bookHref(d.date)}
                  aria-label={`New appointment on ${longDate(d.date)}`}
                  className={cn(
                    "absolute right-1 top-0.5 z-10 inline-flex h-[1.375rem] touch:hidden min-w-[1.375rem] items-center justify-center rounded-md px-1 text-[0.7rem] font-medium leading-none outline-none transition",
                    "hover:bg-primary hover:text-primary-foreground focus-visible:ring-3 focus-visible:ring-ring/50",
                    // On the solid blue of a selected day the usual teal tint vanishes.
                    picked ? "bg-white/20 text-white" : "bg-primary/10 text-primary-text",
                  )}
                >
                  {/* Words where the cell can hold them; a phone's cell is ~45px wide,
                      so it keeps the + there (the aria-label carries the meaning). */}
                  <Plus className="size-3.5 xl:hidden" aria-hidden="true" />
                  <span className="hidden xl:inline">Add appointment</span>
                </Link>
              ) : null}

              {/* Hover/focus card. `pointer-events-none` so it never eats the
                  click on the cell underneath. */}
              <div
                role="tooltip"
                className={cn(
                  "pointer-events-none absolute z-30 hidden w-64 rounded-lg border bg-popover p-3 text-left shadow-lg",
                  "desk:group-hover:block desk:group-focus-within:block",
                  column >= 5 ? "right-0" : "left-0",
                  bottomRow ? "bottom-full mb-1" : "top-full mt-1",
                )}
              >
                <DayDetail day={d} />
              </div>
            </div>
          );
        })}
      </div>

      {/* Phone and tablet: there is no hover, so the picked day (else today) is told
          here, under the grid, with its two actions. A computer has the hover card. */}
      {focusDay ? (
        // `day-panel`: a tapped day glides here (scroll-to-list.tsx), below the sticky top.
        <div id="day-panel" className="hidden scroll-mt-[calc(var(--top-stack-h,0px)+0.75rem)] touch:block">
          <div className="well rounded-2xl border p-4">
            <DayDetail day={focusDay} large />
            <div className="mt-4 flex flex-wrap gap-2">
              {bookHref ? (
                <Link href={bookHref(focusDay.date)} className={cn(buttonVariants(), "flex-1")}>
                  <Plus className="size-4" aria-hidden="true" /> Book on this day
                </Link>
              ) : null}
              {focusDay.total > 0 ? (
                <Link
                  href={dayHref(focusDay.date)}
                  scroll={false}
                  data-day-link=""
                  data-scroll-list=""
                  className={cn(buttonVariants({ variant: "outline" }), "flex-1")}
                >
                  See {focusDay.total} appointment{focusDay.total === 1 ? "" : "s"}
                </Link>
              ) : null}
            </div>
          </div>
        </div>
      ) : null}
    </section>
  );
}

/** A day's load and who is in: the computer's hover card, and the touch day panel. */
function DayDetail({ day: d, large }: { day: CalendarDay; large?: boolean }) {
  return (
    <>
                <div className={cn("font-medium", large ? "text-base" : "text-sm")}>{longDate(d.date)}</div>

                <div className="mt-1.5 text-xs text-muted-foreground">
                  {d.total === 0 ? (
                    "No appointments booked."
                  ) : (
                    <>
                      <span className="font-medium text-foreground">{d.total}</span> appointment
                      {d.total === 1 ? "" : "s"} · {d.consultation} consultation · {d.procedure}{" "}
                      procedure · {d.both} both
                    </>
                  )}
                </div>

                <div className="mt-2 border-t pt-2">
                  <div className="text-xs font-medium">Doctors available</div>
                  {d.doctors.length === 0 ? (
                    <p className="mt-1 text-xs text-muted-foreground">
                      None scheduled for this day.
                    </p>
                  ) : (
                    <ul className="mt-1 space-y-1">
                      {d.doctors.map((doc) => (
                        <li key={doc.id} className="text-xs">
                          <span
                            className={cn(
                              "font-medium",
                              doc.onLeave && "text-muted-foreground line-through",
                            )}
                          >
                            {doc.name}
                          </span>
                          {doc.onLeave ? (
                            <span className="text-muted-foreground"> — on leave</span>
                          ) : doc.flexible ? null : ( // No enforced hours: nothing to quote.
                            <span className="text-muted-foreground">
                              {doc.windows.length > 0 ? ` — ${doc.windows.join(", ")}` : null}
                              {/* Procedure slots are named, because "can he do a
                                  filling at 3?" is a different question from
                                  "when does he consult?". */}
                              {doc.procedureWindows.length > 0 ? (
                                <span className="block">
                                  Procedures: {doc.procedureWindows.join(", ")}
                                </span>
                              ) : null}
                            </span>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
      {d.pendingWhatsapp > 0 ? (
        <p className="mt-2 inline-flex items-center gap-1 rounded-md bg-warning/10 px-1.5 py-0.5 text-xs font-medium text-warning-text">
          <MessageCircle className="size-3.5" aria-hidden="true" />
          {d.pendingWhatsapp} WhatsApp request{d.pendingWhatsapp === 1 ? "" : "s"} to confirm
        </p>
      ) : null}
    </>
  );
}
