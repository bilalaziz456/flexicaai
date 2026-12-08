import "server-only";

import { and, asc, eq } from "drizzle-orm";
import { db } from "@/core/db";
import { clinics, users } from "@/core/db/schema";
import { byClinic, notDeleted } from "@/core/db/tenant";
import { missingForPatientApp, storedQualifications } from "@/core/users/doctor-profile";

/**
 * Who is listed in the FlexicaAI patient app (owner, 2026-12-09) — the clinic, and
 * each of its doctors. Two switches, both needed for a doctor to appear: the clinic's
 * (`clinics.show_in_patient_app`) and the doctor's own (`users.show_in_patient_app`).
 *
 * Set from ONE place per side: /clinic/patient-app (`patient_app:edit`, clinic admin
 * by default) and the clinic's admin page (super admin / its account manager). The
 * doctor's tick that used to sit on the staff form is gone — the form no longer
 * writes it, so editing a doctor's profile never lists or unlists them.
 *
 * A doctor is switched on only with a complete profile (`missingForPatientApp`:
 * specialty, degree, practising since, national identity number, photo); removing the
 * photo switches them off (`setStaffAvatarKey`). Callers authorise; this module only
 * scopes by clinic.
 */

export type PatientAppDoctor = {
  id: string;
  prefix: string | null;
  fullName: string | null;
  username: string;
  specialties: string[];
  shown: boolean;
  /** What stops them being switched on ("a photo", "a national identity number"…). */
  missing: string[];
};

export type PatientAppListing = {
  clinicShown: boolean;
  doctors: PatientAppDoctor[];
};

/** The clinic's switch and its active doctors, each with what they still need. */
export async function getPatientAppListing(clinicId: string): Promise<PatientAppListing | null> {
  const [clinic] = await db
    .select({ shown: clinics.showInPatientApp })
    .from(clinics)
    .where(and(eq(clinics.id, clinicId), notDeleted(clinics.deletedAt)))
    .limit(1);
  if (!clinic) return null;

  const rows = await db
    .select({
      id: users.id,
      prefix: users.prefix,
      fullName: users.fullName,
      username: users.username,
      specialties: users.specialties,
      shown: users.showInPatientApp,
      qualifications: users.qualifications,
      practisingSinceYear: users.practisingSinceYear,
      avatarKey: users.avatarKey,
      nationalIdHash: users.nationalIdHash,
    })
    .from(users)
    .where(byClinic(users.clinicId, clinicId, notDeleted(users.deletedAt), eq(users.role, "doctor"), eq(users.isActive, true)))
    .orderBy(asc(users.fullName));

  return {
    clinicShown: clinic.shown,
    doctors: rows.map((r) => {
      const specialties = r.specialties ?? [];
      const missing = missingForPatientApp({
        specialties,
        qualifications: storedQualifications(r.qualifications),
        practisingSinceYear: r.practisingSinceYear,
        hasPhoto: Boolean(r.avatarKey),
        hasNationalId: Boolean(r.nationalIdHash),
      });
      return {
        id: r.id,
        prefix: r.prefix,
        fullName: r.fullName,
        username: r.username,
        specialties,
        // A doctor whose profile has since become incomplete is not listed, whatever
        // the stored flag says.
        shown: r.shown && missing.length === 0,
        missing,
      };
    }),
  };
}

/** Turn the clinic on or off in the patient app. False when there is no such clinic. */
export async function setClinicInPatientApp(clinicId: string, shown: boolean): Promise<boolean> {
  const rows = await db
    .update(clinics)
    .set({ showInPatientApp: shown, updatedAt: new Date() })
    .where(and(eq(clinics.id, clinicId), notDeleted(clinics.deletedAt)))
    .returning({ id: clinics.id });
  return rows.length > 0;
}

/**
 * Turn one of the clinic's doctors on or off. Turning ON is refused while the profile
 * lacks anything the app shows, and says what — the page disables the switch, but a
 * stale page must not list an incomplete doctor.
 */
export async function setDoctorInPatientApp(
  clinicId: string,
  doctorId: string,
  shown: boolean,
): Promise<{ ok: true; name: string } | { error: string }> {
  const listing = await getPatientAppListing(clinicId);
  const doctor = listing?.doctors.find((d) => d.id === doctorId);
  if (!doctor) return { error: "Doctor not found." };
  if (shown && doctor.missing.length > 0) {
    return { error: `Add ${doctor.missing.join(", ")} on the doctor's page first.` };
  }
  await db
    .update(users)
    .set({ showInPatientApp: shown, updatedAt: new Date() })
    .where(byClinic(users.clinicId, clinicId, notDeleted(users.deletedAt), eq(users.id, doctorId), eq(users.role, "doctor")));
  return { ok: true, name: doctor.fullName ?? doctor.username };
}
