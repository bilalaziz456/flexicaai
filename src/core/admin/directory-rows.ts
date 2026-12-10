import "server-only";

import { formatPhoneForDisplay } from "@/core/lib/phone";
import { displayStaffName } from "@/core/types/auth";
import { formatSpecialties } from "@/core/users/doctor-specialties";
import {
  experienceYears,
  formatDegrees,
  formatExperience,
  storedQualifications,
} from "@/core/users/doctor-profile";
import type { DirectoryDoctor, DirectoryPatient } from "@/core/admin/directory";

/**
 * Directory rows as people read them — ONE shaping for the page and its CSV, so the
 * two cannot word a doctor or a patient differently (owner, 2026-12-11).
 */

const dateText = (d: Date | null) =>
  d ? d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" }) : "";

export function doctorRowText(r: DirectoryDoctor, now: Date) {
  const quals = storedQualifications(r.qualifications);
  return {
    id: r.id,
    clinicId: r.clinicId ?? "",
    name: displayStaffName(r.prefix, r.fullName, r.username),
    username: r.username,
    clinicName: r.clinicName,
    city: r.cityName ?? "",
    phone: r.phone,
    phoneText: formatPhoneForDisplay(r.phone),
    specialties: formatSpecialties(r.specialties),
    degrees: formatDegrees(quals),
    experience:
      r.practisingSinceYear !== null
        ? formatExperience(experienceYears(r.practisingSinceYear, r.practisingSinceMonth, now))
        : "",
    practisingSince: r.practisingSinceYear !== null ? String(r.practisingSinceYear) : "",
    registration: r.registrationNumber ? `${r.registrationBody ?? ""} ${r.registrationNumber}`.trim() : "",
    cnic: r.nationalIdMasked ?? "",
    fee: r.consultationFee,
    active: r.isActive,
    complete: r.profileComplete,
    inApp: r.inPatientApp,
    added: dateText(r.createdAt),
    addedAt: r.createdAt.getTime(),
  };
}

function ageText(dob: string | null, now: Date): string {
  if (!dob) return "";
  const d = new Date(dob);
  if (Number.isNaN(d.getTime())) return "";
  let age = now.getFullYear() - d.getFullYear();
  if (now.getMonth() < d.getMonth() || (now.getMonth() === d.getMonth() && now.getDate() < d.getDate())) age--;
  return age >= 0 ? String(age) : "";
}

const GENDER: Record<string, string> = { male: "Male", female: "Female" };

export function patientRowText(r: DirectoryPatient, now: Date) {
  return {
    id: r.id,
    clinicId: r.clinicId,
    name: r.fullName,
    mrn: r.mrnLabel ?? "",
    clinicName: r.clinicName,
    city: r.cityName ?? "",
    phone: r.phone,
    phoneText: formatPhoneForDisplay(r.phone),
    gender: r.gender ? (GENDER[r.gender] ?? r.gender) : "",
    age: ageText(r.dateOfBirth, now),
    consent: r.dataConsent,
    appointments: r.appointmentCount,
    lastVisit: dateText(r.lastVisitAt),
    lastVisitAt: r.lastVisitAt?.getTime() ?? 0,
    nextVisit: dateText(r.nextVisitAt),
    added: dateText(r.createdAt),
    addedAt: r.createdAt.getTime(),
  };
}
