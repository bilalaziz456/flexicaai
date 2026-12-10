import Link from "next/link";
import { Download } from "lucide-react";
import { requireAdminCapability } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import {
  directoryCityOptions,
  directoryClinicOptions,
  directorySpecialtyOptions,
  listDirectoryDoctors,
} from "@/core/admin/directory";
import { DOCTOR_FILTER_KEYS, directoryQueryString, doctorFiltersFrom } from "@/core/admin/directory-params";
import { doctorRowText } from "@/core/admin/directory-rows";
import { listDoctorMismatches } from "@/core/admin/doctor-mismatches";
import { PageHeader } from "@/core/ui/page-header";
import { TableCard } from "@/core/ui/table-card";
import { Pagination } from "@/core/ui/pagination";
import { buttonVariants } from "@/core/ui/button";
import { pageOffset, parsePage, parsePageSize } from "@/core/lib/pagination";
import { cn } from "@/core/lib/utils";
import { DirectoryFilters } from "../directory-filters";
import { DirectorySummary } from "../directory-summary";
import { DoctorsTabs } from "./doctors-tabs";
import { DoctorsTable } from "./doctors-table";

/**
 * Doctors (owner, 2026-12-11): every doctor at every clinic the reader can see, with
 * filters and a CSV of exactly what is listed. `doctors:view` — every team role; an
 * account manager sees their own clinics only. "Details to confirm" is the second tab.
 */
export default async function AdminDoctorsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | undefined>>;
}) {
  const admin = await requireAdminCapability("doctors:view");
  const sp = await searchParams;
  const scope = { assignedTo: canManageTeam(admin) ? null : admin.id };
  const filters = doctorFiltersFrom(sp);
  const page = parsePage(sp.page);
  const size = parsePageSize(sp.size);

  const [{ rows, summary }, clinics, cities, specialties, mismatches] = await Promise.all([
    listDirectoryDoctors(scope, filters, { offset: pageOffset(page, size), limit: size }),
    directoryClinicOptions(scope),
    directoryCityOptions(scope),
    directorySpecialtyOptions(scope),
    listDoctorMismatches(scope),
  ]);
  const now = new Date();
  const csvHref = `/api/admin/doctors/export${directoryQueryString(sp, DOCTOR_FILTER_KEYS)}`;

  return (
    <div className="space-y-5">
      <PageHeader
        title="Doctors"
        description="Every doctor at every clinic. Filter, open a doctor's clinic, or download the list as a CSV."
        actions={
          summary.total > 0 ? (
            <Link href={csvHref} prefetch={false} className={cn(buttonVariants({ variant: "outline" }))}>
              <Download className="size-4" aria-hidden="true" /> CSV
            </Link>
          ) : null
        }
      />
      <DoctorsTabs active="all" differences={mismatches.length} />
      <DirectorySummary
        items={[
          { label: "Doctors", value: summary.total },
          { label: "Active", value: summary.active },
          { label: "Profile incomplete", value: summary.incomplete, tone: summary.incomplete > 0 ? "warn" : undefined },
          { label: "In patient app", value: summary.inApp },
          { label: "Clinics", value: summary.clinics },
        ]}
      />
      <DirectoryFilters
        searchPlaceholder="Name, username, mobile or registration"
        selects={[
          { key: "clinic", label: "Clinic", options: [{ value: "", label: "All clinics" }, ...clinics.map((c) => ({ value: c.id, label: c.name }))] },
          { key: "city", label: "City", options: [{ value: "", label: "All cities" }, ...cities.map((c) => ({ value: String(c.id), label: c.name }))] },
          { key: "specialty", label: "Specialty", options: [{ value: "", label: "All specialties" }, ...specialties.map((s) => ({ value: s, label: s }))] },
          { key: "status", label: "Status", options: [{ value: "", label: "Any status" }, { value: "active", label: "Active" }, { value: "suspended", label: "Suspended" }] },
          { key: "profile", label: "Profile", options: [{ value: "", label: "Any profile" }, { value: "complete", label: "Complete" }, { value: "incomplete", label: "Incomplete" }] },
          { key: "app", label: "Patient app", options: [{ value: "", label: "Shown or hidden" }, { value: "shown", label: "Shown" }, { value: "hidden", label: "Hidden" }] },
        ]}
      />
      <Pagination page={page} pageSize={size} total={summary.total} basePath="/admin/doctors" searchParams={sp} unit="doctor" />
      <TableCard>
        <DoctorsTable rows={rows.map((r) => doctorRowText(r, now))} />
      </TableCard>
    </div>
  );
}
