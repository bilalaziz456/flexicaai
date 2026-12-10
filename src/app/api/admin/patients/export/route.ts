import { apiRequireAdminCapability } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { exportDirectoryPatients } from "@/core/admin/directory";
import { patientFiltersFrom } from "@/core/admin/directory-params";
import { patientRowText } from "@/core/admin/directory-rows";
import { logActivity } from "@/core/audit/log";
import { toCsv } from "@/core/lib/csv";
import { BRAND_POWERED_BY } from "@/core/lib/brand";

/**
 * GET /api/admin/patients/export?… — the admin Patients list as a CSV, with the same
 * filters and account-manager scope as the page. Patient data leaving the system, so
 * every download is in the activity log with how many patients it held (§10, counts
 * not names). UTF-8 BOM for Excel's Urdu names.
 */
export async function GET(request: Request) {
  const auth = await apiRequireAdminCapability("patients:view");
  if (!auth.ok) return auth.response;
  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const scope = { assignedTo: canManageTeam(auth.user) ? null : auth.user.id };
  const now = new Date();
  const rows = (await exportDirectoryPatients(scope, patientFiltersFrom(sp))).map((r) => patientRowText(r, now));

  const csv = toCsv(
    ["Patient", "MRN", "Mobile", "Clinic", "City", "Gender", "Age", "Data consent", "Appointments", "Last visit", "Next appointment", "Added"],
    rows.map((r) => [
      r.name, r.mrn, r.phone ?? "", r.clinicName, r.city, r.gender, r.age,
      r.consent ? "Yes" : "No", r.appointments, r.lastVisit, r.nextVisit, r.added,
    ]),
  );
  await logActivity({
    action: "view",
    entity: "patient",
    clinicId: null,
    summary: `Downloaded the Patients list (${rows.length} patient${rows.length === 1 ? "" : "s"}) as CSV`,
  });
  return new Response("\uFEFF" + csv + `\r\n\r\n${BRAND_POWERED_BY}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="patients-${now.toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
