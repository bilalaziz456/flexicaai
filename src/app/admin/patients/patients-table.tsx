"use client";

import Link from "next/link";
import { Contact, Phone } from "lucide-react";
import { DataTable } from "@/core/ui/data-table";
import { spaced } from "../directory-columns";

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
  nextVisit: string;
  added: string;
  addedAt: number;
};


/**
 * Every patient at every clinic the reader can see (owner, 2026-12-11). A table on a
 * computer; on a phone a card per patient — name and MRN on line 1, clinic, number
 * and last visit under it (screen rules §6). Not a link: the company has no patient
 * page of its own; the clinic name opens the clinic.
 */
export function PatientsTable({ rows }: { rows: PatientListRow[] }) {
  const columns = spaced<PatientListRow>([
    {
      id: "name",
      header: "Patient",
      card: "primary",
      sortValue: (r) => r.name.toLowerCase(),
      cell: (r) => (
        <span className="block min-w-40 font-medium">
          {r.name}
          {r.mrn ? <span className="block text-xs font-normal tabular-nums text-muted-foreground">{r.mrn}</span> : null}
        </span>
      ),
    },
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
        <span className="block min-w-36">
          <Link href={`/admin/clinics/${r.clinicId}`} className="hover:underline">
            {r.clinicName}
          </Link>
          {r.city ? <span className="block text-xs text-muted-foreground">{r.city}</span> : null}
        </span>
      ),
    },
    {
      id: "who",
      header: "Gender · age",
      card: "hidden",
      sortValue: (r) => r.gender,
      cell: (r) => {
        const text = [r.gender, r.age ? `${r.age} y` : ""].filter(Boolean).join(" · ");
        return text ? <span className="whitespace-nowrap">{text}</span> : <span className="text-muted-foreground">Not recorded</span>;
      },
    },
    {
      id: "visits",
      header: "Visits",
      card: "status",
      sortValue: (r) => r.lastVisitAt,
      // The count and the dates in ONE cell, left-aligned: a lone right-aligned number
      // beside a date column read as one value (owner's report, 2026-12-11).
      cell: (r) =>
        r.appointments === 0 ? (
          <span className="text-muted-foreground">Never booked</span>
        ) : (
          <span className="block whitespace-nowrap">
            {r.lastVisit ? `Last seen ${r.lastVisit}` : <span className="text-muted-foreground">Not seen yet</span>}
            <span className="block text-xs text-muted-foreground">
              {r.appointments} appointment{r.appointments === 1 ? "" : "s"}
              {r.nextVisit ? ` · next ${r.nextVisit}` : ""}
            </span>
          </span>
        ),
    },
    {
      id: "added",
      header: "Added",
      card: "hidden",
      sortValue: (r) => r.addedAt,
      cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{r.added}</span>,
    },
  ]);
  return (
    <DataTable
      rows={rows}
      columns={columns}
      getRowKey={(r) => r.id}
      minWidthClassName="min-w-[60rem]"
      emptyIcon={Contact}
      empty="No patients match these filters."
    />
  );
}
