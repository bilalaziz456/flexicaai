import { cn } from "@/core/lib/utils";

/**
 * A record's main actions — Print / Download / Share, Send on WhatsApp, Record payment —
 * as an ordinary row on a computer, and on a phone or tablet a bar fixed to the bottom
 * of the screen, above the tab bar, so they are under the thumb however far the page
 * has scrolled (docs/responsive-ui-rules.md §8).
 *
 * The bar publishes itself (`data-action-bar`); globals.css turns that into
 * `--action-bar-h`, which the page's bottom padding, the toast and the + button add, so
 * nothing ends up underneath it. One bar per page.
 */
export function StickyActionBar({ children, className }: { children: React.ReactNode; className?: string }) {
  return (
    <div
      data-action-bar=""
      className={cn(
        "flex flex-wrap items-center gap-2",
        "touch:fixed touch:inset-x-0 touch:bottom-[var(--bottom-bar-h,0px)] touch:z-30 touch:flex-nowrap touch:gap-2 touch:overflow-x-auto touch:border-t touch:border-border/70 touch:bg-card/95 touch:px-4 touch:py-3 touch:backdrop-blur-xl touch:[scrollbar-width:none] touch:md:left-[5.5rem] touch:[&>*]:shrink-0 print:hidden",
        className,
      )}
    >
      {children}
    </div>
  );
}
