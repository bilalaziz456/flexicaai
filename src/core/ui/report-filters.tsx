"use client";

import { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { SelectField } from "@/core/ui/select-field";
import { Label } from "@/core/ui/label";
import { Input } from "@/core/ui/input";
import { DateRangeFields } from "@/core/ui/date-range-fields";
import { SearchableSelect } from "@/core/ui/searchable-select";
import { cn } from "@/core/lib/utils";
import { FilterBar } from "@/core/ui/filter-bar";

export const filterFieldCls = "flex flex-col gap-1.5";
export const filterLabelCls = "text-xs font-normal text-muted-foreground";
const fieldCls = filterFieldCls;
const labelCls = filterLabelCls;

/** Preset ranges as one-tap pills (short labels). "Custom" is NOT here — editing the
 *  date fields is the custom path (it auto-switches, lighting no pill). */
export const PERIOD_PRESETS: { value: string; label: string; title: string }[] = [
  { value: "today", label: "Today", title: "Today" },
  { value: "30d", label: "30d", title: "Last 30 days" },
  { value: "quarter", label: "Quarter", title: "Last quarter" },
  { value: "half", label: "6mo", title: "Last 6 months" },
  { value: "year", label: "Year", title: "Last year" },
  { value: "all", label: "All", title: "All time" },
];

/**
 * Segmented period picker — one-tap pills instead of a dropdown. The active preset is
 * filled; when the range is "custom" (the user edited a date) NO pill is lit. Wraps on
 * narrow screens. Pairs with the always-visible date fields, which own the custom path.
 */
export function PeriodTabs({
  value,
  onChange,
  label = "Period",
  presets = PERIOD_PRESETS,
}: {
  value: string;
  onChange: (v: string) => void;
  label?: string;
  /** Override the preset pills (e.g. the appointments list uses forward windows). */
  presets?: { value: string; label: string; title: string }[];
}) {
  return (
    <div className={cn(fieldCls, "touch:w-full touch:min-w-0")}>
      <Label className={labelCls}>{label}</Label>
      {/* Touch: ONE row of chips that scrolls sideways, never wrapping "Year" onto a
          line of its own (rules §7). */}
      <div
        role="group"
        aria-label="Filter by period"
        className="inline-flex flex-wrap items-center gap-0.5 rounded-lg border border-input bg-[var(--input-bg)] p-0.5 touch:-mx-4 touch:flex touch:flex-nowrap touch:gap-2 touch:overflow-x-auto touch:rounded-none touch:border-0 touch:bg-transparent touch:px-4 touch:py-0.5 touch:[scrollbar-width:none] touch:sm:mx-0 touch:sm:px-0"
      >
        {presets.map((o) => {
          const active = value === o.value;
          return (
            <button
              key={o.value}
              type="button"
              title={o.title}
              aria-pressed={active}
              onClick={() => onChange(o.value)}
              className={cn(
                "h-7 rounded-md px-2.5 text-sm transition-colors outline-none focus-visible:ring-2 focus-visible:ring-ring/50",
                "touch:h-10 touch:shrink-0 touch:rounded-full touch:border touch:px-4 touch:text-[0.9375rem] touch:font-semibold",
                active
                  ? "bg-primary text-primary-foreground touch:border-primary"
                  : "text-muted-foreground hover:bg-accent hover:text-foreground touch:border-input touch:bg-[var(--input-bg)] touch:text-foreground",
              )}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
/**
 * A labelled dropdown for a filter bar.
 *
 * It used to carry its own copy of the Base UI Select markup — trigger, positioner,
 * popup, item, indicator — which is how six near-identical copies of that markup came
 * to exist. It is a `SelectField` with a label above it now, and that is all it ever
 * was. Delegating also inherits the popup's `z-[110]`, so a filter dropdown opened
 * inside a dialog no longer renders behind it.
 */
export function FilterSelect({
  label,
  ariaLabel,
  value,
  options,
  onChange,
  className,
}: {
  label: string;
  ariaLabel: string;
  value: string;
  /** Accepted and ignored — `SelectField` derives the label map from `options`. */
  items?: Record<string, string>;
  options: { value: string; label: string }[];
  onChange: (v: string) => void;
  className?: string;
}) {
  return (
    <div className={fieldCls}>
      <Label className={labelCls}>{label}</Label>
      <SelectField
        value={value}
        onValueChange={onChange}
        options={options}
        ariaLabel={ariaLabel}
        className={className ?? "w-44"}
      />
    </div>
  );
}

/**
 * Filter bar for the Sales report: a period preset, a doctor filter, and a custom
 * from/to range. Changing a date switches the period to "Custom" automatically;
 * picking a non-custom preset drops the custom dates. Pushes query params the
 * server page reads.
 */
export function SalesFilters({
  period,
  from,
  to,
  doctorId,
  doctors,
  showDoctor = true,
  selects = [],
  prefix,
  showDates = true,
  presets,
  search,
}: {
  /** A search box, its own query param like a select's; applied on Enter or leaving it. */
  search?: { param: string; label: string; value: string; placeholder: string };
  /**
   * For a page with SEVERAL filtered sections (Revenue shares, owner 2026-12-11): each
   * section's params carry this prefix (`vperiod`, `vfrom`, `vto`, `vdoctorId`), and a
   * change rewrites only those — every other param on the page is kept. Its "All
   * doctors" is written `all`, because an absent doctor falls back to the page's own.
   * Without a prefix the bar owns the whole address, as before.
   */
  prefix?: string;
  /** Show the From / To dates (custom range). Default on. */
  showDates?: boolean;
  /** Period chips other than the default set. */
  presets?: { value: string; label: string; title: string }[];
  period: string;
  from: string;
  to: string;
  doctorId: string;
  doctors: { id: string; name: string }[];
  /** Hide the doctor filter (e.g. a doctor's self-scoped shares view). */
  showDoctor?: boolean;
  /**
   * Further dropdowns a report needs (status, type, procedure…), each its own query
   * param. Every change keeps the others, so filters combine rather than reset.
   */
  selects?: { param: string; label: string; value: string; options: { value: string; label: string }[]; searchable?: boolean }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const current = useSearchParams();
  const [periodV, setPeriodV] = useState(period);
  const [fromD, setFromD] = useState(from);
  const [toD, setToD] = useState(to);
  const [doctorV, setDoctorV] = useState(doctorId);
  const [extra, setExtra] = useState<Record<string, string>>(() => ({
    ...Object.fromEntries(selects.map((x) => [x.param, x.value])),
    ...(search ? { [search.param]: search.value } : {}),
  }));
  // The values come from the URL, and a link or Back changes the URL without remounting
  // this bar (owner's report, 2026-12-12: clicking a doctor in By doctor left every
  // section's dropdown on "All doctors" — and the next change wrote that back). So
  // whenever the props change, the shown values follow them (React's "adjust state
  // during render" pattern; no effect, no extra paint).
  const propsKey = JSON.stringify([period, from, to, doctorId, selects.map((x) => x.value), search?.value]);
  const [seenKey, setSeenKey] = useState(propsKey);
  if (seenKey !== propsKey) {
    setSeenKey(propsKey);
    setPeriodV(period);
    setFromD(from);
    setToD(to);
    setDoctorV(doctorId);
    setExtra({
      ...Object.fromEntries(selects.map((x) => [x.param, x.value])),
      ...(search ? { [search.param]: search.value } : {}),
    });
  }

  function push(next: {
    period?: string;
    from?: string;
    to?: string;
    doctorId?: string;
    extra?: Record<string, string>;
  }) {
    const pr = next.period ?? periodV;
    const f = next.from ?? fromD;
    const t = next.to ?? toD;
    const doc = next.doctorId ?? doctorV;
    if (prefix !== undefined) {
      // Only this section's params change; the rest of the page keeps its filters.
      const params = new URLSearchParams(current.toString());
      for (const k of ["period", "from", "to", "doctorId", "page"]) params.delete(prefix + k);
      params.set(prefix + "period", pr);
      if (pr === "custom") {
        if (f) params.set(prefix + "from", f);
        if (t) params.set(prefix + "to", t);
      }
      params.set(prefix + "doctorId", doc || "all");
      for (const [k, v] of Object.entries(next.extra ?? extra)) {
        if (v) params.set(prefix + k, v);
        else params.delete(prefix + k);
      }
      router.replace(`${pathname}?${params.toString()}`, { scroll: false });
      return;
    }
    const params = new URLSearchParams();
    params.set("period", pr);
    if (pr === "custom") {
      if (f) params.set("from", f);
      if (t) params.set("to", t);
    }
    if (doc) params.set("doctorId", doc);
    for (const [k, v] of Object.entries(next.extra ?? extra)) if (v) params.set(k, v);
    router.replace(`${pathname}?${params.toString()}`, { scroll: false });
  }

  const doctorOptions = [
    { value: "", label: "All doctors" },
    ...doctors.map((d) => ({ value: d.id, label: d.name })),
  ];

  const periodTabs = (
    <PeriodTabs
      value={periodV}
      presets={presets}
      onChange={(v) => {
        setPeriodV(v);
        push({ period: v });
      }}
    />
  );
  const commitSearch = () => {
    if (!search) return;
    push({ extra: { ...extra, [search.param]: (extra[search.param] ?? "").trim() } });
  };
  const rest = (
    <>
      {search ? (
        <div className={filterFieldCls}>
          <Label htmlFor={`${prefix ?? ""}${search.param}-search`} className={filterLabelCls}>
            {search.label}
          </Label>
          <Input
            id={`${prefix ?? ""}${search.param}-search`}
            type="search"
            value={extra[search.param] ?? ""}
            placeholder={search.placeholder}
            onChange={(e) => setExtra({ ...extra, [search.param]: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === "Enter") commitSearch();
            }}
            onBlur={() => {
              if ((extra[search.param] ?? "").trim() !== search.value) commitSearch();
            }}
            className="w-56 touch:h-11 touch:w-full touch:text-base"
          />
        </div>
      ) : null}
      {showDoctor ? (
        <SearchableSelect
          label="Doctor"
          ariaLabel="Filter by doctor"
          value={doctorV}
          options={doctorOptions}
          onChange={(v) => {
            setDoctorV(v);
            push({ doctorId: v });
          }}
        />
      ) : null}
      {selects.map((x) => {
        const onChange = (v: string) => {
          const next = { ...extra, [x.param]: v };
          setExtra(next);
          push({ extra: next });
        };
        return x.searchable ? (
          <SearchableSelect
            key={x.param}
            label={x.label}
            ariaLabel={`Filter by ${x.label.toLowerCase()}`}
            value={extra[x.param] ?? ""}
            options={x.options}
            onChange={onChange}
          />
        ) : (
          <FilterSelect
            key={x.param}
            label={x.label}
            ariaLabel={`Filter by ${x.label.toLowerCase()}`}
            value={extra[x.param] ?? ""}
            options={x.options}
            onChange={onChange}
          />
        );
      })}
      {showDates ? <DateRangeFields
        from={fromD}
        to={toD}
        onFrom={(v) => {
          setFromD(v);
          setPeriodV("custom");
          push({ period: "custom", from: v });
        }}
        onTo={(v) => {
          setToD(v);
          setPeriodV("custom");
          push({ period: "custom", to: v });
        }}
      /> : null}
    </>
  );
  // How many filters beyond the period are set — shown on the touch Filters button so
  // a filtered list never looks like the whole list.
  const activeCount =
    (showDoctor && doctorV ? 1 : 0) +
    selects.filter((x) => extra[x.param]).length +
    (search && search.value ? 1 : 0) +
    (periodV === "custom" && (fromD || toD) ? 1 : 0);

  return (
    <FilterBar active={activeCount}>
      {periodTabs}
      {rest}
    </FilterBar>
  );
}

// Stays on the page, outside the touch Filters sheet (core/ui/filter-bar.tsx).
PeriodTabs.filterBarPrimary = true;
