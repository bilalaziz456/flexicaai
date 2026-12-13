"use client";

import { useMemo, useState } from "react";
import { Search } from "lucide-react";
import { DataTable } from "@/core/ui/data-table";
import { FilterBar } from "@/core/ui/filter-bar";
import { Input } from "@/core/ui/input";
import { Label } from "@/core/ui/label";
import { FilterSelect, filterFieldCls, filterLabelCls } from "@/core/ui/report-filters";

/**
 * The two by-clinic lists on Serving cost (owner, 2026-12-14): each with its own
 * search, filters and pager. Every row of the period is already on the page, so they
 * filter and page in the browser — no round trip, and the page's period still sets
 * what is in them. A card per clinic on a phone (Screen Rules §6); the filters go in
 * the Filters sheet on touch (FilterBar).
 */

const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;
const PAGE_SIZES = [20, 50, 100] as const;

function matches(name: string, q: string) {
  return !q || name.toLowerCase().includes(q.trim().toLowerCase());
}

function SearchField({ id, value, onChange }: { id: string; value: string; onChange: (v: string) => void }) {
  return (
    <div className={filterFieldCls}>
      <Label htmlFor={id} className={filterLabelCls}>
        Search
      </Label>
      <div className="relative">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
        <Input
          id={id}
          type="search"
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder="Clinic name"
          className="w-full pl-8 desk:w-64"
        />
      </div>
    </div>
  );
}

// ── Cost by clinic ─────────────────────────────────────────────────────────────

type ClinicCostRow = { clinicId: string; name: string; scribeCalls: number; whatsappMsgs: number; costPkr: number };

const USES = [
  { value: "all", label: "All" },
  { value: "scribe", label: "Used the scribe" },
  { value: "whatsapp", label: "Sent WhatsApp" },
  { value: "both", label: "Both" },
];
const COST = [
  { value: "all", label: "Any cost" },
  { value: "1000", label: "Rs 1,000 or more" },
  { value: "5000", label: "Rs 5,000 or more" },
  { value: "20000", label: "Rs 20,000 or more" },
];

export function CostByClinicTable({ rows }: { rows: ClinicCostRow[] }) {
  const [q, setQ] = useState("");
  const [uses, setUses] = useState("all");
  const [minCost, setMinCost] = useState("all");

  const shown = useMemo(
    () =>
      rows.filter((r) => {
        if (!matches(r.name, q)) return false;
        if (uses === "scribe" && r.scribeCalls === 0) return false;
        if (uses === "whatsapp" && r.whatsappMsgs === 0) return false;
        if (uses === "both" && (r.scribeCalls === 0 || r.whatsappMsgs === 0)) return false;
        if (minCost !== "all" && r.costPkr < Number(minCost)) return false;
        return true;
      }),
    [rows, q, uses, minCost],
  );
  const active = (q.trim() ? 1 : 0) + (uses !== "all" ? 1 : 0) + (minCost !== "all" ? 1 : 0);
  const total = shown.reduce((s, r) => s + r.costPkr, 0);

  return (
    <div className="space-y-3">
      <FilterBar active={active}>
        <SearchField id="cost-clinic-search" value={q} onChange={setQ} />
        <FilterSelect label="Used" ariaLabel="Filter by what the clinic used" value={uses} options={USES} onChange={setUses} className="w-full desk:w-44" />
        <FilterSelect label="Cost" ariaLabel="Filter by cost" value={minCost} options={COST} onChange={setMinCost} className="w-full desk:w-44" />
      </FilterBar>
      {active > 0 && (
        <p className="text-sm text-muted-foreground">
          {shown.length.toLocaleString("en-PK")} of {rows.length.toLocaleString("en-PK")} clinics · {rs(total)}
        </p>
      )}
      <DataTable
        rows={shown}
        getRowKey={(r) => r.clinicId}
        initialSort={{ id: "cost", dir: "desc" }}
        paginate={{ sizes: PAGE_SIZES, always: true }}
        empty={rows.length === 0 ? "No clinic used a paid service in this period." : "No clinic matches these filters."}
        columns={[
          { id: "clinic", header: "Clinic", card: "primary", sortValue: (r) => r.name, cell: (r) => <span className="font-medium">{r.name}</span> },
          {
            id: "scribe",
            header: "Scribe calls",
            align: "right",
            card: "secondary",
            sortValue: (r) => r.scribeCalls,
            cell: (r) => <span className="tabular-nums">{r.scribeCalls.toLocaleString("en-PK")}</span>,
          },
          {
            id: "whatsapp",
            header: "WhatsApp",
            align: "right",
            card: "secondary",
            sortValue: (r) => r.whatsappMsgs,
            cell: (r) => <span className="tabular-nums">{r.whatsappMsgs.toLocaleString("en-PK")}</span>,
          },
          { id: "cost", header: "Est. cost", align: "right", card: "amount", sortValue: (r) => r.costPkr, cell: (r) => <span className="tabular-nums">{rs(r.costPkr)}</span> },
        ]}
      />
    </div>
  );
}

// ── AI file preparation ────────────────────────────────────────────────────────

type ImportCostRow = { clinicId: string; name: string; runs: number; costPkr: number };

const UPLOADS = [
  { value: "all", label: "Any" },
  { value: "1", label: "1 upload" },
  { value: "2", label: "2 or more" },
  { value: "5", label: "5 or more" },
];

export function ImportAiCostTable({ rows }: { rows: ImportCostRow[] }) {
  const [q, setQ] = useState("");
  const [uploads, setUploads] = useState("all");

  const shown = useMemo(
    () =>
      rows.filter((r) => {
        if (!matches(r.name, q)) return false;
        if (uploads === "1" && r.runs !== 1) return false;
        if (uploads !== "all" && uploads !== "1" && r.runs < Number(uploads)) return false;
        return true;
      }),
    [rows, q, uploads],
  );
  const active = (q.trim() ? 1 : 0) + (uploads !== "all" ? 1 : 0);
  const total = shown.reduce((s, r) => s + r.costPkr, 0);

  return (
    <div className="space-y-3">
      <FilterBar active={active}>
        <SearchField id="import-ai-search" value={q} onChange={setQ} />
        <FilterSelect label="Uploads" ariaLabel="Filter by number of uploads" value={uploads} options={UPLOADS} onChange={setUploads} className="w-full desk:w-44" />
      </FilterBar>
      {active > 0 && (
        <p className="text-sm text-muted-foreground">
          {shown.length.toLocaleString("en-PK")} of {rows.length.toLocaleString("en-PK")} clinics · {rs(total)}
        </p>
      )}
      <DataTable
        rows={shown}
        getRowKey={(r) => r.clinicId}
        initialSort={{ id: "cost", dir: "desc" }}
        paginate={{ sizes: PAGE_SIZES, always: true }}
        empty={rows.length === 0 ? "No clinic's files were prepared with AI in this period." : "No clinic matches these filters."}
        columns={[
          { id: "clinic", header: "Clinic", card: "primary", sortValue: (r) => r.name, cell: (r) => <span className="font-medium">{r.name}</span> },
          {
            id: "runs",
            header: "Uploads",
            align: "right",
            card: "secondary",
            sortValue: (r) => r.runs,
            cell: (r) => <span className="tabular-nums">{r.runs === 1 ? "1 upload" : `${r.runs.toLocaleString("en-PK")} uploads`}</span>,
          },
          { id: "cost", header: "Cost", align: "right", card: "amount", sortValue: (r) => r.costPkr, cell: (r) => <span className="tabular-nums">{rs(r.costPkr)}</span> },
        ]}
      />
    </div>
  );
}
