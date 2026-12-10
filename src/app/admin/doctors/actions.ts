"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminCapability } from "@/core/auth/user";
import { canManageTeam } from "@/core/auth/admin-permissions";
import { confirmDoctorDetails } from "@/core/admin/doctor-mismatches";
import { logActivity } from "@/core/audit/log";
import { FACT_FIELDS, FACT_LABELS, type FactField } from "@/core/users/doctor-profile-match";

export type ConfirmDetailsState = { error?: string; saved?: boolean };

const Id = z.string().uuid();

/**
 * Confirm a doctor's details for every clinic they work at (owner, 2026-12-10): one
 * chosen value per differing field, posted as `pick:<field>` = the account it comes
 * from. `doctors:edit`; an account manager only for a doctor at one of their clinics.
 * Logged at EACH clinic, because each clinic's record changed.
 */
export async function confirmDoctorDetailsAction(
  groupId: string,
  _prev: ConfirmDetailsState,
  formData: FormData,
): Promise<ConfirmDetailsState> {
  const admin = await requireAdminCapability("doctors:edit");
  if (!Id.safeParse(groupId).success) return { error: "Invalid request." };
  const picks: Partial<Record<FactField, string>> = {};
  for (const f of FACT_FIELDS) {
    const v = formData.get(`pick:${f}`);
    if (typeof v === "string" && v) {
      if (!Id.safeParse(v).success) return { error: "Invalid request." };
      picks[f] = v;
    }
  }

  const r = await confirmDoctorDetails({ groupId, picks, assignedTo: canManageTeam(admin) ? null : admin.id });
  if ("error" in r) return { error: r.error };

  const what = r.fields.map((f) => FACT_LABELS[f].toLowerCase()).join(", ");
  for (const c of r.clinics) {
    await logActivity({
      action: "update",
      entity: "staff",
      entityId: c.userId,
      clinicId: c.clinicId,
      summary: `FlexicaAI confirmed ${r.doctorName}'s ${what} at every clinic`,
    });
  }
  revalidatePath("/admin/doctors");
  revalidatePath("/admin/doctors/differences");
  return { saved: true };
}
