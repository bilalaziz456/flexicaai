"use client";

import Link from "next/link";
import { Contact, Phone } from "lucide-react";
import { DataTable, type Column } from "@/core/ui/data-table";

export type PatientListRow = {
  id: string;
  clinicId: string;
  name: string;
  mrn: string;
  clinicName: string;
  city: string;
  phone: string | null;
  phoneText: string;
  gender: string;
  age: string;
  appointments: number;
  lastVisit: string;
  lastVisitAt: number;
  added: string;
  addedAt: number;
};

const muted = (v: string) => (v ? <span className="whitespace-nowrap">{v}</span> : <span className="text-muted-foreground">—</span>);

/**
 * Every patient at every clinic the reader can see (owner, 2026-12-11). A table on a
 * computer; on a phone a card per patient — name and MRN on line 1, clinic, number
 * and last visit under it (screen rules §6). Not a link: the company has no patient
 * page of its own; the clinic name opens the clinic.
 */
export function PatientsTable({ rows }: { rows: PatientListRow[] }) {
  const columns: Column<PatientListRow>[] = [
    { id: "name", header: "Patient", card: "primary", sortValue: (r) => r.name.toLowerCase(), cell: (r) => <span className="font-medium">{r.name}</span> },
    { id: "mrn", header: "MRN", card: "status", sortValue: (r) => r.mrn, cell: (r) => muted(r.mrn) },
    {
      id: "phone",
      header: "Mobile",
      card: "secondary",
      cell: (r) =>
        r.phone ? (
          <a href={`tel:${r.phone}`} className="inline-flex items-center gap-1 whitespace-nowrap tabular-nums hover:underline">
            <Phone className="size-3.5 text-muted-foreground" aria-hidden="true" />
            {r.phoneText}
          </a>
        ) : (
          <span className="text-muted-foreground">—</span>
        ),
    },
    {
      id: "clinic",
      header: "Clinic",
      card: "secondary",
      sortValue: (r) => r.clinicName.toLowerCase(),
      cell: (r) => (
        <Link href={`/admin/clinics/${r.clinicId}`} className="hover:underline">
          {r.clinicName}
        </Link>
      ),
    },
    { id: "city", header: "City", card: "hidden", sortValue: (r) => r.city, cell: (r) => muted(r.city) },
    { id: "gender", header: "Gender", sortValue: (r) => r.gender, cell: (r) => muted(r.gender) },
    { id: "age", header: "Age", align: "right", sortValue: (r) => Number(r.age || -1), cell: (r) => <span className="tabular-nums">{r.age || "—"}</span> },
    { id: "appts", header: "Appointments", align: "right", sortValue: (r) => r.appointments, cell: (r) => <span className="tabular-nums">{r.appointments}</span> },
    { id: "last", header: "Last visit", card: "secondary", sortValue: (r) => r.lastVisitAt, cell: (r) => muted(r.lastVisit) },
    { id: "added", header: "Added", card: "hidden", sortValue: (r) => r.addedAt, cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{r.added}</span> },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      getRowKey={(r) => r.id}
      minWidthClassName="min-w-[64rem]"
      emptyIcon={Contact}
      empty="No patients match these filters."
    />
  );
}
