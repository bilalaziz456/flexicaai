"use client";

import Link from "next/link";
import { Phone, Stethoscope } from "lucide-react";
import { DataTable } from "@/core/ui/data-table";
import { spaced } from "../directory-columns";
import { Badge } from "@/core/ui/badge";

export type DoctorListRow = {
  id: string;
  clinicId: string;
  name: string;
  clinicName: string;
  city: string;
  phone: string | null;
  phoneText: string;
  specialties: string;
  degrees: string;
  experience: string;
  registration: string;
  cnic: string;
  fee: number;
  active: boolean;
  complete: boolean;
  inApp: boolean;
  added: string;
  addedAt: number;
};

const rs = (n: number) => (n > 0 ? `Rs ${new Intl.NumberFormat("en-PK").format(n)}` : "—");

/**
 * Every doctor at every clinic the reader can see (owner, 2026-12-11). A table on a
 * computer; on a phone each doctor is a card — name and status on line 1, clinic,
 * specialty and number on line 2 (DataTable's `card` roles, screen rules §6). A row
 * opens the doctor's clinic in the admin panel.
 */
export function DoctorsTable({ rows }: { rows: DoctorListRow[] }) {
  // Grouped two lines a cell (clinic over city, degree over experience, registration
  // over CNIC) so the row reads in eight columns instead of thirteen side by side.
  const columns = spaced<DoctorListRow>([
    {
      id: "name",
      header: "Doctor",
      card: "primary",
      sortValue: (r) => r.name.toLowerCase(),
      cell: (r) => (
        <span className="block min-w-44 font-medium">
          {r.name}
          {r.specialties ? <span className="block text-xs font-normal text-muted-foreground">{r.specialties}</span> : null}
        </span>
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
      id: "qualification",
      header: "Qualification",
      sortValue: (r) => r.degrees,
      cell: (r) => (
        <span className="block min-w-28">
          {r.degrees || <span className="text-muted-foreground">—</span>}
          {r.experience ? <span className="block text-xs text-muted-foreground">{r.experience}</span> : null}
        </span>
      ),
    },
    {
      id: "registration",
      header: "Registration · CNIC",
      card: "hidden",
      cell: (r) => (
        <span className="block whitespace-nowrap">
          {r.registration || <span className="text-muted-foreground">No registration</span>}
          <span className="block text-xs tabular-nums text-muted-foreground">{r.cnic || "No CNIC"}</span>
        </span>
      ),
    },
    {
      id: "fee",
      header: "Fee",
      align: "right",
      card: "hidden",
      sortValue: (r) => r.fee,
      cell: (r) => <span className="whitespace-nowrap tabular-nums">{rs(r.fee)}</span>,
    },
    {
      id: "profile",
      header: "Profile · app",
      card: "status",
      sortValue: (r) => (r.complete ? 0 : 1),
      cell: (r) => (
        <span className="flex flex-col items-start gap-1">
          {r.complete ? (
            <Badge variant="secondary">Complete</Badge>
          ) : (
            <Badge variant="outline" className="border-warning/50 text-warning-text">Incomplete</Badge>
          )}
          <span className="text-xs whitespace-nowrap text-muted-foreground">
            {r.inApp ? "Shown in patient app" : "Not in patient app"}
          </span>
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      sortValue: (r) => (r.active ? 0 : 1),
      cell: (r) => (
        <span className="block whitespace-nowrap">
          {r.active ? "Active" : <span className="text-muted-foreground">Suspended</span>}
          <span className="block text-xs text-muted-foreground">Added {r.added}</span>
        </span>
      ),
    },
  ]);
  return (
    <DataTable
      rows={rows}
      columns={columns}
      getRowKey={(r) => r.id}
      rowHref={(r) => `/admin/clinics/${r.clinicId}`}
      minWidthClassName="min-w-[72rem]"
      emptyIcon={Stethoscope}
      empty="No doctors match these filters."
    />
  );
}
