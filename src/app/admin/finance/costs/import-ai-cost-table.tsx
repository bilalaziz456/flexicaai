"use client";

import { DataTable } from "@/core/ui/data-table";

const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;

/** AI file preparation by clinic — a card per clinic on a phone (Screen Rules §6). */
export function ImportAiCostTable({ rows }: { rows: { clinicId: string; name: string; runs: number; costPkr: number }[] }) {
  return (
    <DataTable
      rows={rows}
      getRowKey={(r) => r.clinicId}
      initialSort={{ id: "cost", dir: "desc" }}
      empty="No clinic's files were prepared with AI in this period."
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
  );
}
