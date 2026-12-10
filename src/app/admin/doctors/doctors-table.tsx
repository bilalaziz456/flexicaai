"use client";

import Link from "next/link";
import { Phone, Stethoscope } from "lucide-react";
import { DataTable, type Column } from "@/core/ui/data-table";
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
const muted = (v: string) => (v ? <span>{v}</span> : <span className="text-muted-foreground">—</span>);

/**
 * Every doctor at every clinic the reader can see (owner, 2026-12-11). A table on a
 * computer; on a phone each doctor is a card — name and status on line 1, clinic,
 * specialty and number on line 2 (DataTable's `card` roles, screen rules §6). A row
 * opens the doctor's clinic in the admin panel.
 */
export function DoctorsTable({ rows }: { rows: DoctorListRow[] }) {
  const columns: Column<DoctorListRow>[] = [
    {
      id: "name",
      header: "Doctor",
      card: "primary",
      sortValue: (r) => r.name.toLowerCase(),
      cell: (r) => (
        <span className="font-medium">
          {r.name}
          {r.specialties ? <span className="block text-xs font-normal text-muted-foreground">{r.specialties}</span> : null}
        </span>
      ),
    },
    {
      id: "status",
      header: "Status",
      card: "status",
      sortValue: (r) => (r.active ? 0 : 1),
      cell: (r) =>
        r.active ? <Badge variant="secondary">Active</Badge> : <Badge variant="outline">Suspended</Badge>,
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
    { id: "city", header: "City", card: "secondary", sortValue: (r) => r.city, cell: (r) => muted(r.city) },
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
    { id: "degrees", header: "Degrees", sortValue: (r) => r.degrees, cell: (r) => muted(r.degrees) },
    { id: "experience", header: "Experience", cell: (r) => <span className="whitespace-nowrap">{r.experience || "—"}</span> },
    { id: "registration", header: "Registration", cell: (r) => muted(r.registration) },
    { id: "cnic", header: "CNIC", card: "hidden", cell: (r) => <span className="whitespace-nowrap tabular-nums">{r.cnic || "—"}</span> },
    { id: "fee", header: "Fee", align: "right", card: "hidden", sortValue: (r) => r.fee, cell: (r) => <span className="tabular-nums">{rs(r.fee)}</span> },
    {
      id: "profile",
      header: "Profile",
      sortValue: (r) => (r.complete ? 0 : 1),
      cell: (r) => (r.complete ? "Complete" : <Badge variant="outline">Incomplete</Badge>),
    },
    { id: "app", header: "Patient app", sortValue: (r) => (r.inApp ? 0 : 1), cell: (r) => (r.inApp ? "Shown" : <span className="text-muted-foreground">Hidden</span>) },
    { id: "added", header: "Added", card: "hidden", sortValue: (r) => r.addedAt, cell: (r) => <span className="whitespace-nowrap text-muted-foreground">{r.added}</span> },
  ];
  return (
    <DataTable
      rows={rows}
      columns={columns}
      getRowKey={(r) => r.id}
      rowHref={(r) => `/admin/clinics/${r.clinicId}`}
      minWidthClassName="min-w-[84rem]"
      emptyIcon={Stethoscope}
      empty="No doctors match these filters."
    />
  );
}
