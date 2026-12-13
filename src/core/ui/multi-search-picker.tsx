"use client";

import { useState } from "react";
import { Combobox } from "@base-ui/react/combobox";
import { Check, Plus, Search } from "lucide-react";
import { useSheetOpen } from "@/core/ui/back-closes";
import { useIsDesk } from "@/core/ui/layout-mode";
import { cn } from "@/core/lib/utils";
import { SheetHeader, sheetBackdropCls, sheetItemCls, sheetPopupCls, sheetPositionerCls } from "@/core/ui/sheet-classes";

/**
 * Pick SEVERAL items out of a long list by searching — a clinic's 200 procedures, its
 * services (owner, 2026-12-14: a wall of 200 chips on New appointment could not be
 * scanned). CORE, generic: it knows items, not procedures.
 *
 *  - Computer: a search box. Type, ↑/↓ to move, Enter to add (or remove) the
 *    highlighted item; the list stays open and the box clears, so the next one can be
 *    typed straight away. Esc closes. The first match is highlighted as you type, so
 *    "rct⏎" adds Root canal.
 *  - Phone / tablet: an "Add …" button opening a full-height search sheet with the
 *    keyboard up, rows of 48 px, a tick on what is picked (Screen Rules §5, "searchable
 *    select"). It closes with Back, a drag down or a tap outside.
 *
 * What is picked is shown by the caller (the bill lines, each with its own remove), so
 * this stays a picker and never a second copy of the selection.
 */
export type PickItem = { value: string; label: string; detail?: string };

export function MultiSearchPicker({
  items,
  selected,
  onToggle,
  ariaLabel,
  placeholder = "Search…",
  addLabel = "Add",
  className,
}: {
  items: PickItem[];
  /** The picked values. */
  selected: ReadonlySet<string>;
  /** Called with the value added or removed. */
  onToggle: (value: string) => void;
  ariaLabel: string;
  placeholder?: string;
  /** The touch button's words ("Add procedures"). */
  addLabel?: string;
  className?: string;
}) {
  const isDesk = useIsDesk();
  const sheet = useSheetOpen();
  const [query, setQuery] = useState("");
  const value = items.filter((i) => selected.has(i.value));

  const onValueChange = (next: PickItem[]) => {
    const now = new Set(next.map((i) => i.value));
    for (const i of items) {
      if (now.has(i.value) !== selected.has(i.value)) onToggle(i.value);
    }
    // On a computer the next one is typed at once; in the sheet the filter stays, so
    // several near-namesakes ("Filling …") can be ticked one after another.
    if (isDesk) setQuery("");
  };

  const input = (
    <Combobox.Input
      placeholder={placeholder}
      aria-label={ariaLabel}
      className={cn(
        "h-9 w-full rounded-lg border border-input bg-[var(--input-bg)] pl-8 pr-2.5 text-sm outline-none transition-colors placeholder:text-muted-foreground focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
        "touch:h-12 touch:rounded-xl touch:text-base",
      )}
    />
  );

  return (
    <Combobox.Root
      multiple
      autoHighlight
      items={items}
      value={value}
      onValueChange={(v) => onValueChange((v as PickItem[] | null) ?? [])}
      inputValue={query}
      onInputValueChange={(v) => setQuery(v)}
      isItemEqualToValue={(a, b) => (a as PickItem).value === (b as PickItem).value}
      open={sheet.open}
      onOpenChange={sheet.onOpenChange}
    >
      {isDesk ? (
        <div className={cn("relative", className ?? "w-full max-w-md")}>
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          {input}
        </div>
      ) : (
        <Combobox.Trigger
          type="button"
          className="inline-flex h-11 items-center gap-2 rounded-lg border border-dashed border-input px-3 text-base font-medium text-primary-text transition-colors hover:bg-accent/40"
        >
          <Plus className="size-4" aria-hidden="true" />
          {addLabel}
        </Combobox.Trigger>
      )}
      <Combobox.Portal>
        <Combobox.Backdrop className={sheetBackdropCls} />
        <Combobox.Positioner side="bottom" align="start" sideOffset={4} className={cn("z-[110]", sheetPositionerCls)}>
          <Combobox.Popup
            className={cn(
              "z-[110] flex max-h-80 w-[var(--anchor-width)] min-w-64 flex-col overflow-hidden rounded-lg border border-border bg-popover text-popover-foreground shadow-lg outline-none [&_[role=status]]:sr-only",
              sheetPopupCls,
              "touch:!h-[80dvh] touch:overflow-hidden",
            )}
          >
            <SheetHeader title={ariaLabel} />
            {!isDesk ? (
              <div className="relative border-b p-1">
                <Search className="pointer-events-none absolute left-4 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                {input}
              </div>
            ) : null}
            <Combobox.Empty className="px-3 py-4 text-sm text-muted-foreground">No matches.</Combobox.Empty>
            <Combobox.List className="min-h-0 flex-1 overflow-y-auto p-1">
              {(item: PickItem) => (
                <Combobox.Item
                  key={item.value}
                  value={item}
                  className={cn(
                    "flex cursor-default select-none items-center gap-2 rounded-md py-1.5 pl-2 pr-2 text-sm outline-none data-[highlighted]:bg-accent data-[highlighted]:text-accent-foreground",
                    sheetItemCls,
                  )}
                >
                  <span className="flex w-4 shrink-0 items-center justify-center">
                    <Combobox.ItemIndicator>
                      <Check className="size-3.5" aria-hidden="true" />
                    </Combobox.ItemIndicator>
                  </span>
                  <span className="min-w-0 flex-1 truncate">{item.label}</span>
                  {item.detail ? <span className="shrink-0 tabular-nums text-muted-foreground">{item.detail}</span> : null}
                </Combobox.Item>
              )}
            </Combobox.List>
            {!isDesk ? (
              <div className="border-t p-2">
                <button
                  type="button"
                  onClick={() => sheet.onOpenChange(false)}
                  className="h-11 w-full rounded-lg bg-primary text-base font-medium text-primary-foreground"
                >
                  Done{selected.size > 0 ? ` · ${selected.size} picked` : ""}
                </button>
              </div>
            ) : null}
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  );
}
