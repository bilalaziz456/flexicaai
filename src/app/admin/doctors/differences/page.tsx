import { requireAdminCapability } from "@/core/auth/user";
import { canAdmin, canManageTeam } from "@/core/auth/admin-permissions";
import { listDoctorMismatches } from "@/core/admin/doctor-mismatches";
import { PageHeader } from "@/core/ui/page-header";
import { EmptyState } from "@/core/ui/empty-state";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/core/ui/card";
import { formatDateTime12h } from "@/core/lib/date-time";
import { Pagination } from "@/core/ui/pagination";
import { pageOffset, parsePage, parsePageSize } from "@/core/lib/pagination";
import { ConfirmDetailsForm } from "../confirm-details-form";
import { DoctorsTabs } from "../doctors-tabs";

/** Each doctor is a whole card, so fewer per page than a table row list. */
const SIZE_OPTIONS = [10, 20, 50] as const;

/**
 * Doctor details (PA-CL-11, owner 2026-12-10): one doctor — one national identity
 * number — at several clinics whose copies of their own details disagree. Every
 * clinic's value is shown side by side; with `doctors:edit` the super admin or
 * account manager ticks the right one per detail and saves it to every clinic.
 * `doctors:view`; an account manager sees only doctors at their own clinics, and
 * another manager's clinic is not named to them.
 */
export default async function DoctorDifferencesPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string; size?: string }>;
}) {
  const admin = await requireAdminCapability("doctors:view");
  const sp = await searchParams;
  const all = await listDoctorMismatches({ assignedTo: canManageTeam(admin) ? null : admin.id });
  const canEdit = canAdmin(admin, "doctors:edit");
  // Paged after grouping: the groups are built from every linked doctor in memory
  // (a doctor is one card however many clinics), so a SQL page would split them.
  // A page past the end (after a save shortened the list) falls back to the last.
  const size = parsePageSize(sp.size, SIZE_OPTIONS);
  const lastPage = Math.max(1, Math.ceil(all.length / size));
  const page = Math.min(parsePage(sp.page), lastPage);
  const mismatches = all.slice(pageOffset(page, size), pageOffset(page, size) + size);
  const pager =
    all.length > SIZE_OPTIONS[0] ? (
      <Pagination
        page={page}
        pageSize={size}
        total={all.length}
        basePath="/admin/doctors/differences"
        searchParams={sp}
        unit="doctor"
        sizeOptions={[...SIZE_OPTIONS]}
      />
    ) : null;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Doctors"
      />
      <DoctorsTabs active="differences" differences={all.length} />
      <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
        Doctors who work at more than one clinic, where the clinics have saved different
        details about them. Until it is sorted out, patients see the newest. Tick the right
        value of each detail and save it for every clinic. Specialties and treatments may
        differ per clinic and are not listed here.
      </p>
      {mismatches.length === 0 ? (
        <Card>
          <CardContent>
            <EmptyState
              title="No differences"
              description="Every doctor who works at several clinics has the same details at each of them."
            />
          </CardContent>
        </Card>
      ) : (
        <>
        {pager}
        {mismatches.map((m) => (
          <Card key={m.groupId}>
            <CardHeader>
              <CardTitle>{m.doctorName}</CardTitle>
              <CardDescription>
                CNIC {m.maskedId ?? "—"} · at {m.copies.length} clinics
              </CardDescription>
            </CardHeader>
            <CardContent>
              <ConfirmDetailsForm
                groupId={m.groupId}
                fields={m.fields}
                canEdit={canEdit}
                copies={m.copies.map((c) => ({
                  userId: c.userId,
                  clinicId: c.clinicId,
                  clinicName: c.clinicName,
                  managed: c.managed,
                  updatedLabel: formatDateTime12h(c.updatedAt),
                  values: c.values,
                }))}
              />
            </CardContent>
          </Card>
        ))}
        {pager}
        </>
      )}
    </div>
  );
}
