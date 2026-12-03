"use client";

import { DatePicker, DATE_FIELD_W } from "@/core/ui/date-picker";
import { Label } from "@/core/ui/label";

/**
 * A From + To date-range pair rendered as ONE wrapping unit, so the two pickers
 * always sit next to each other on the same row (they never split across rows when
 * the surrounding filter bar wraps). Shared by every filter bar for a consistent
 * layout. Each picker is a controlled value + onChange; `idPrefix` keeps the input
 * ids unique when a page hosts more than one range.
 *
 * The width comes from `DATE_FIELD_W`, not from a number chosen here. Each of the six
 * places that wrapped a picker used to pick its own, two of them too small to fit the
 * date the picker always renders — see the constant for the measurement and why the
 * weekday stays in the format.
 */
export function DateRangeFields({
  from,
  to,
  onFrom,
  onTo,
  idPrefix = "",
}: {
  from: string;
  to: string;
  onFrom: (v: string) => void;
  onTo: (v: string) => void;
  idPrefix?: string;
}) {
  const fromId = `${idPrefix}from`;
  const toId = `${idPrefix}to`;
  const labelCls = "text-xs font-normal text-muted-foreground";
  return (
    // Phone: From over To, each the full width — side by side they ran off the right
    // edge on 16 screens (audit, 2026-12-03). Tablet: two equal columns.
    <div className="flex items-end gap-3 touch:grid touch:w-full touch:grid-cols-1 touch:sm:grid-cols-2">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={fromId} className={labelCls}>From</Label>
        <div className={DATE_FIELD_W}>
          <DatePicker id={fromId} ariaLabel="From date" value={from} onChange={onFrom} />
        </div>
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor={toId} className={labelCls}>To</Label>
        <div className={DATE_FIELD_W}>
          <DatePicker id={toId} ariaLabel="To date" value={to} onChange={onTo} />
        </div>
      </div>
    </div>
  );
}
