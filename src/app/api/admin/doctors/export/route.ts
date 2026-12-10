import { apiRequireAdminCapability } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { exportDirectoryDoctors } from "@/core/admin/directory";
import { doctorFiltersFrom } from "@/core/admin/directory-params";
import { doctorRowText } from "@/core/admin/directory-rows";
import { logActivity } from "@/core/audit/log";
import { toCsv } from "@/core/lib/csv";
import { BRAND_POWERED_BY } from "@/core/lib/brand";

/**
 * GET /api/admin/doctors/export?… — the admin Doctors list as a CSV, with the same
 * filters and the same account-manager scope as the page (one parser, one query).
 * The CNIC only ever masked. UTF-8 BOM for Excel. Logged.
 */
export async function GET(request: Request) {
  const auth = await apiRequireAdminCapability("doctors:view");
  if (!auth.ok) return auth.response;
  const sp = Object.fromEntries(new URL(request.url).searchParams);
  const scope = { assignedTo: canManageTeam(auth.user) ? null : auth.user.id };
  const now = new Date();
  const rows = (await exportDirectoryDoctors(scope, doctorFiltersFrom(sp))).map((r) => doctorRowText(r, now));

  const csv = toCsv(
    ["Doctor", "Username", "Clinic", "City", "Mobile", "Specialties", "Degrees", "Practising since", "Experience", "Registration", "CNIC (masked)", "Consultation fee (PKR)", "Status", "Profile", "Patient app", "Added"],
    rows.map((r) => [
      r.name, r.username, r.clinicName, r.city, r.phone ?? "", r.specialties, r.degrees, r.practisingSince,
      r.experience, r.registration, r.cnic, r.fee, r.active ? "Active" : "Suspended",
      r.complete ? "Complete" : "Incomplete", r.inApp ? "Shown" : "Hidden", r.added,
    ]),
  );
  await logActivity({
    action: "view",
    entity: "staff",
    clinicId: null,
    summary: `Downloaded the Doctors list (${rows.length} doctor${rows.length === 1 ? "" : "s"}) as CSV`,
  });
  return new Response("\uFEFF" + csv + `\r\n\r\n${BRAND_POWERED_BY}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="doctors-${now.toISOString().slice(0, 10)}.csv"`,
      "Cache-Control": "no-store",
    },
  });
}
