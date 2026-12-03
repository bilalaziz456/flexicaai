/**
 * The bottom-sheet look for the app's anchored pop-ups — the "⋯" menu, the select,
 * the searchable picker, the calendar, the suggestions — on a phone or tablet
 * (docs/responsive-ui-rules.md §5). On a computer every class here is inert and the
 * pop-up stays a dropdown beside its trigger.
 *
 * These are Base UI Positioner/Popup parts, which place themselves with INLINE styles
 * (floating-ui), so the touch overrides are `!important`: they pin the positioner to the
 * bottom edge, full width (max 720 px, centred), and let the popup rise from below.
 * A Backdrop part dims the page behind it; tapping it closes the sheet, which is the
 * pop-up's ordinary outside-press dismissal.
 *
 * Pure strings and one presentational component, so any primitive can use them.
 */

/** On the Positioner. */
export const sheetPositionerCls =
  "touch:!fixed touch:!inset-x-0 touch:!bottom-0 touch:!top-auto touch:!left-0 touch:!right-0 touch:!h-auto touch:!w-auto touch:!max-w-none touch:![transform:none] touch:flex touch:justify-center";

/** On the Popup (merge with the pop-up's own desktop classes). */
export const sheetPopupCls =
  "touch:!w-full touch:!max-w-[720px] touch:!min-w-0 touch:!max-h-[80dvh] touch:overflow-y-auto touch:overscroll-contain touch:rounded-b-none touch:rounded-t-[20px] touch:border-x-0 touch:border-b-0 touch:px-2 touch:pt-0 touch:pb-[calc(0.75rem+env(safe-area-inset-bottom,0px))] touch:shadow-[0_-12px_40px_hsl(var(--shadow-color)/0.25)] touch:transition-transform touch:duration-300 touch:ease-[cubic-bezier(0.32,0.72,0,1)] touch:data-[starting-style]:translate-y-full touch:data-[ending-style]:translate-y-full";

/** On each row/item inside the popup: a 48 px row in 16 px type on touch. */
export const sheetItemCls = "touch:min-h-12 touch:px-3 touch:text-base touch:rounded-lg";

/** On the Backdrop part (rendered on touch only). */
export const sheetBackdropCls =
  "fixed inset-0 z-[105] bg-[hsl(var(--shadow-color)/0.5)] transition-opacity duration-300 data-[starting-style]:opacity-0 data-[ending-style]:opacity-0 desk:hidden";

/**
 * The grab handle and (optional) heading at the top of a sheet. Touch only — on a
 * computer a dropdown has neither.
 */
export function SheetHeader({ title }: { title?: React.ReactNode }) {
  return (
    <div className="sticky top-0 z-[1] -mx-2 bg-inherit px-4 pt-2 pb-1 desk:hidden" aria-hidden={title ? undefined : true}>
      <div aria-hidden="true" className="mx-auto h-1 w-9 rounded-full bg-border" />
      {title ? <div className="pt-3 pb-1 font-display text-base font-semibold">{title}</div> : null}
    </div>
  );
}
