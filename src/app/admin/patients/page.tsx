import Link from "next/link";
import { Download } from "lucide-react";
import { requireAdminCapability } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { directoryCityOptions, directoryClinicOptions, listDirectoryPatients } from "@/core/admin/directory";
import { PATIENT_FILTER_KEYS, directoryQueryString, patientFiltersFrom } from "@/core/admin/directory-params";
import { patientRowText } from "@/core/admin/directory-rows";
import { PageHeader } from "@/core/ui/page-header";
import { TableCard } from "@/core/ui/table-card";
import { Pagination } from "@/core/ui/pagination";
import { buttonVariants } from "@/core/ui/button";
import { pageOffset, parsePage, parsePageSize } from "@/core/lib/pagination";
import { cn } from "@/core/lib/utils";
import { DirectoryFilters } from "../directory-filters";
import { DirectorySummary } from "../directory-summary";
import { PatientsTable } from "./patients-table";

/**
 * Patients (owner, 2026-12-11): every patient at every clinic the reader can see, with
 * filters and a CSV of exactly what is listed. `patients:view` — every team role; an
 * account manager sees their own clinics only. Clinical notes are not here: this is who
 * the patients are and where, not what was done for them. Each CSV is logged.
 */
export default async function AdminPatientsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const admin = await requireAdminCapability("patients:view");
  const sp = await searchParams;
  const scope = { assignedTo: canManageTeam(admin) ? null : admin.id };
  const filters = patientFiltersFrom(sp);
  const page = parsePage(sp.page);
  const size = parsePageSize(sp.size);

  const [{ rows, summary }, clinics, cities] = await Promise.all([
    listDirectoryPatients(scope, filters, { offset: pageOffset(page, size), limit: size }),
    directoryClinicOptions(scope),
    directoryCityOptions(scope),
  ]);
  const now = new Date();
  const csvHref = `/api/admin/patients/export${directoryQueryString(sp, PATIENT_FILTER_KEYS)}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Patients"
        description="Every patient at every clinic. Filter by clinic, city or when they were added, or download the list as a CSV."
        actions={
          summary.total > 0 ? (
            <Link href={csvHref} prefetch={false} className={cn(buttonVariants({ variant: "outline" }))}>
              <Download className="size-4" aria-hidden="true" /> CSV
            </Link>
          ) : null
        }
      />
      <DirectorySummary
        items={[
          { label: "Patients", value: summary.total },
          { label: "With a mobile", value: summary.withPhone },
          { label: "Never booked", value: summary.neverBooked },
          { label: "Clinics", value: summary.clinics },
        ]}
      />
      <DirectoryFilters
        searchPlaceholder="Name, mobile or MRN"
        selects={[
          { key: "clinic", label: "Clinic", options: [{ value: "", label: "All clinics" }, ...clinics.map((c) => ({ value: c.id, label: c.name }))] },
          { key: "city", label: "City", options: [{ value: "", label: "All cities" }, ...cities.map((c) => ({ value: String(c.id), label: c.name }))] },
          { key: "gender", label: "Gender", options: [{ value: "", label: "Any gender" }, { value: "female", label: "Female" }, { value: "male", label: "Male" }, { value: "unknown", label: "Not recorded" }] },
          { key: "visited", label: "Appointments", options: [{ value: "", label: "Booked or not" }, { value: "yes", label: "Has booked" }, { value: "no", label: "Never booked" }] },
        ]}
      />
      <Pagination page={page} pageSize={size} total={summary.total} basePath="/admin/patients" searchParams={sp} unit="patient" />
      <TableCard>
        <PatientsTable rows={rows.map((r) => patientRowText(r, now))} />
      </TableCard>
    </div>
  );
}
