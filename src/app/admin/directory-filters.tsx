"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { Input } from "@/core/ui/input";
import { Label } from "@/core/ui/label";
import { FilterBar } from "@/core/ui/filter-bar";
import { FilterSelect, PeriodTabs, filterFieldCls, filterLabelCls } from "@/core/ui/report-filters";

type Opt = { value: string; label: string };

/** "Added" windows: newest-first lists open on everything. */
const ADDED_PRESETS = [
  { value: "all", label: "All", title: "Any time" },
  { value: "today", label: "Today", title: "Added today" },
  { value: "30d", label: "30d", title: "Added in the last 30 days" },
  { value: "quarter", label: "Quarter", title: "Added in the last quarter" },
  { value: "half", label: "6mo", title: "Added in the last 6 months" },
  { value: "year", label: "Year", title: "Added in the last year" },
];

/**
 * The filter bar of the admin Doctors and Patients lists (owner, 2026-12-11): one
 * search, the "Added" period as chips, and a dropdown per filter. Everything lives in
 * the URL, so the page, its pager and its CSV read the same filters. On a phone or
 * tablet the dropdowns go behind the Filters button into a sheet (FilterBar); the
 * period stays on the page, as the screen rules say.
 */
export function DirectoryFilters({
  searchPlaceholder,
  selects,
}: {
  searchPlaceholder: string;
  selects: { key: string; label: string; options: Opt[] }[];
}) {
  const router = useRouter();
  const pathname = usePathname();
  const sp = useSearchParams();
  const [query, setQuery] = useState(sp.get("q") ?? "");

  function push(changes: Record<string, string>) {
    const params = new URLSearchParams(sp.toString());
    for (const [k, v] of Object.entries(changes)) {
      if (v && !(k === "added" && v === "all")) params.set(k, v);
      else params.delete(k);
    }
    params.delete("page"); // a new filter starts from the first page
    const qs = params.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }

  // Debounced search; Enter searches at once.
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    const t = setTimeout(() => push({ q: query.trim() }), 300);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query]);

  const active = selects.filter((s) => sp.get(s.key)).length + (sp.get("q") ? 1 : 0);

  return (
    <FilterBar active={active}>
      <PeriodTabs
        label="Added"
        value={sp.get("added") ?? "all"}
        presets={ADDED_PRESETS}
        onChange={(v) => push({ added: v })}
      />
      <div className={filterFieldCls}>
        <Label htmlFor="directory-search" className={filterLabelCls}>
          Search
        </Label>
        <div className="relative">
          <Search
            className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground"
            aria-hidden="true"
          />
          <Input
            id="directory-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                push({ q: query.trim() });
              }
            }}
            placeholder={searchPlaceholder}
            className="w-full pl-8 desk:w-64"
          />
        </div>
      </div>
      {selects.map((s) => (
        <FilterSelect
          key={s.key}
          label={s.label}
          ariaLabel={`Filter by ${s.label.toLowerCase()}`}
          value={sp.get(s.key) ?? ""}
          options={s.options}
          onChange={(v) => push({ [s.key]: v })}
          className="w-full desk:w-44"
        />
      ))}
    </FilterBar>
  );
}
