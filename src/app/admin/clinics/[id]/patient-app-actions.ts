"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminCapability } from "@/core/auth/user";
import { managesClinic } from "@/core/auth/admin-permissions";
import { getLiveClinic } from "@/core/admin/clinics";
import { logActivity } from "@/core/audit/log";
import { setClinicInPatientApp, setDoctorInPatientApp } from "@/core/clinics/patient-app";

const Shown = z.boolean();
const Id = z.string().uuid();

/**
 * The company side of a clinic's Patient app switches (owner, 2026-12-09): the super
 * admin, or the clinic's account manager — `clinics:edit` and `managesClinic`, the
 * same audience as the clinic's map pin. The clinic admin sets the same switches on
 * /clinic/patient-app.
 */
async function clinicYouManage(clinicId: string): Promise<{ name: string } | { error: string }> {
  const admin = await requireAdminCapability("clinics:edit");
  const clinic = await getLiveClinic(clinicId);
  if (!clinic) return { error: "Clinic not found." };
  if (!managesClinic(admin, clinic)) return { error: "You can only change clinics you manage." };
  return { name: clinic.name };
}

export async function setClinicPatientAppAdmin(
  clinicId: string,
  shown: boolean,
): Promise<{ ok: true } | { error: string }> {
  if (!Id.safeParse(clinicId).success || !Shown.safeParse(shown).success) return { error: "Invalid request." };
  const scoped = await clinicYouManage(clinicId);
  if ("error" in scoped) return scoped;
  const r = await setClinicInPatientApp(clinicId, shown);
  if ("error" in r) return r;
  await logActivity({
    action: "update",
    entity: "clinic",
    entityId: clinicId,
    clinicId,
    summary: `${shown ? "Showed" : "Hid"} ${scoped.name} in the patient app`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/clinic/patient-app");
  return { ok: true };
}

export async function setDoctorPatientAppAdmin(
  clinicId: string,
  doctorId: string,
  shown: boolean,
): Promise<{ ok: true } | { error: string }> {
  if (!Id.safeParse(clinicId).success || !Id.safeParse(doctorId).success || !Shown.safeParse(shown).success) {
    return { error: "Invalid request." };
  }
  const scoped = await clinicYouManage(clinicId);
  if ("error" in scoped) return scoped;
  const r = await setDoctorInPatientApp(clinicId, doctorId, shown);
  if ("error" in r) return r;
  await logActivity({
    action: "update",
    entity: "staff",
    entityId: doctorId,
    clinicId,
    summary: `${shown ? "Showed" : "Hid"} ${r.name} (${scoped.name}) in the patient app`,
  });
  revalidatePath(`/admin/clinics/${clinicId}`);
  revalidatePath("/clinic/patient-app");
  return { ok: true };
}
