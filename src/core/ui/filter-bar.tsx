"use client";

import { Children, isValidElement, useState, type ReactNode } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/core/ui/button";
import { Dialog } from "@/core/ui/dialog";
import { useIsDesk } from "@/core/ui/layout-mode";
import { cn } from "@/core/lib/utils";

/**
 * The box every list page's filters sit in — ONE component, two layouts
 * (owner, 2026-12-03; docs/responsive-ui-rules.md §5, §7):
 *
 *  - Computer: the wrapping row of fields on the sunken panel, exactly as before.
 *  - Phone / tablet: the period chips stay on the page (they are the filter people
 *    change most), and every other field moves behind one **Filters** button into a
 *    bottom sheet. Six stacked fields above a list pushed the list off the screen.
 *
 * The period is found, not passed: a child whose component is marked
 * `filterBarPrimary` (PeriodTabs is) stays out of the sheet, so a bar converts by
 * swapping its container `<div>` for `<FilterBar>` and nothing else. `active` puts a
 * count on the button so a filtered list never looks like the whole list.
 */
export function FilterBar({
  children,
  active = 0,
  className,
}: {
  children: ReactNode;
  /** How many filters (beyond the period) are set. */
  active?: number;
  className?: string;
}) {
  const isDesk = useIsDesk();
  const [open, setOpen] = useState(false);

  if (isDesk) {
    return (
      <div className={cn("flex flex-wrap items-end gap-3 rounded-xl border border-border/70 bg-surface-sunken p-3.5", className)}>
        {children}
      </div>
    );
  }

  const primary: ReactNode[] = [];
  const rest: ReactNode[] = [];
  Children.forEach(children, (child) => {
    const marked =
      isValidElement(child) &&
      typeof child.type === "function" &&
      (child.type as { filterBarPrimary?: boolean }).filterBarPrimary;
    (marked ? primary : rest).push(child);
  });
  const hasRest = rest.some((c) => c !== null && c !== undefined && c !== false);

  return (
    <div className="flex flex-col gap-3">
      {primary}
      {hasRest ? (
        <>
          <div>
            <Button type="button" variant="outline" onClick={() => setOpen(true)} className="gap-2">
              <SlidersHorizontal className="size-4" aria-hidden="true" />
              Filters
              {active ? (
                <span className="grid h-5 min-w-5 place-items-center rounded-full bg-primary px-1.5 text-xs font-semibold text-primary-foreground">
                  {active}
                </span>
              ) : null}
            </Button>
          </div>
          <Dialog
            open={open}
            onOpenChange={setOpen}
            title="Filters"
            size="md"
            footer={
              <Button type="button" onClick={() => setOpen(false)}>
                Done
              </Button>
            }
          >
            {/* Every field takes the sheet's width. */}
            <div className="flex flex-col gap-4 [&_[aria-haspopup]]:w-full [&_input]:w-full [&>*]:w-full">{rest}</div>
          </Dialog>
        </>
      ) : null}
    </div>
  );
}
