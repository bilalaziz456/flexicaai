"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireWorkspace } from "@/core/auth/user";
import { logActivity } from "@/core/audit/log";
import { getClinic } from "@/core/clinics/get-clinic";
import { setClinicInPatientApp, setDoctorInPatientApp } from "@/core/clinics/patient-app";

const Shown = z.boolean();
const DoctorId = z.string().uuid();

/**
 * The clinic's own Patient app switches (owner, 2026-12-09), behind
 * `patient_app:edit` — clinic admin by default, grantable to anyone else.
 */
export async function setClinicPatientApp(shown: boolean): Promise<{ ok: true } | { error: string }> {
  const user = await requireWorkspace("patient_app", "edit");
  if (!Shown.safeParse(shown).success) return { error: "Invalid request." };
  if (!(await setClinicInPatientApp(user.clinicId, shown))) return { error: "Clinic not found." };
  const clinic = await getClinic(user.clinicId);
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: user.clinicId,
    summary: `${shown ? "Showed" : "Hid"} ${clinic?.name ?? "the clinic"} in the patient app`,
  });
  revalidatePath("/clinic/patient-app");
  return { ok: true };
}

export async function setDoctorPatientApp(
  doctorId: string,
  shown: boolean,
): Promise<{ ok: true } | { error: string }> {
  const user = await requireWorkspace("patient_app", "edit");
  if (!DoctorId.safeParse(doctorId).success || !Shown.safeParse(shown).success) return { error: "Invalid request." };
  const r = await setDoctorInPatientApp(user.clinicId, doctorId, shown);
  if ("error" in r) return r;
  await logActivity({
    action: "update",
    entity: "staff",
    entityId: doctorId,
    summary: `${shown ? "Showed" : "Hid"} ${r.name} in the patient app`,
  });
  revalidatePath("/clinic/patient-app");
  revalidatePath("/clinic/staff");
  return { ok: true };
}
