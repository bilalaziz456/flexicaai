import type { ReactNode } from "react";
import { requireAdminCapability } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { listDoctorMismatches } from "@/core/admin/doctor-mismatches";
import { DoctorsHeader } from "./doctors-tabs";

/**
 * The Doctors section's frame: heading, description and tabs stay put while "All
 * doctors" and "Details to confirm" swap beneath them (owner, 2026-12-11). Each page
 * still checks `doctors:view` itself; this check only guards the count.
 */
export default async function DoctorsLayout({ children }: { children: ReactNode }) {
  const admin = await requireAdminCapability("doctors:view");
  const mismatches = await listDoctorMismatches({ assignedTo: canManageTeam(admin) ? null : admin.id });
  return (
    <div className="space-y-5">
      <DoctorsHeader differences={mismatches.length} />
      {children}
    </div>
  );
}
