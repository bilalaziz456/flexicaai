import "server-only";

import { and, asc, count, desc, eq, gte, ilike, isNotNull, isNull, lt, or, sql, type SQL } from "drizzle-orm";
import { db } from "@/core/db";
import { appointments, cities, clinics, patients, users } from "@/core/db/schema";
import { notDeleted } from "@/core/db/tenant";
import { unscoped } from "@/core/db/tenant-guard";
import { phoneMatchSql } from "@/core/patients/search-sql";
import { APPOINTMENT_STATUS_ROWS } from "@/core/db/vocabulary-seed";

/**
 * The company's directory of every DOCTOR and every PATIENT across clinics (owner,
 * 2026-12-11) — `/admin/doctors` and `/admin/patients`, with their CSV. Admin ACL
 * `doctors:view` / `patients:view`. A team member who is not a full admin sees only
 * the clinics they look after (`clinics.assigned_to`), the same rule as everywhere
 * in the admin panel; that scope is applied HERE, in the WHERE clause, so the page and
 * the CSV can never disagree about who is in it.
 *
 * Cross-tenant by nature, so `unscoped`. Live clinics only (a deleted clinic's people
 * are in Trash, not here). The national identity number is only ever the masked form.
 */

export type DirectoryScope = {
  /** null = every clinic (a full admin); else only clinics assigned to this id. */
  assignedTo: string | null;
};

export type DateWindow = { start: Date; end: Date } | null;

/** The clinics a reader may filter by — exactly the ones they can see. */
export async function directoryClinicOptions(scope: DirectoryScope) {
  return unscoped("admin: clinic options for the directory", () =>
    db
      .select({ id: clinics.id, name: clinics.name })
      .from(clinics)
      .where(and(notDeleted(clinics.deletedAt), scopeWhere(scope)))
      .orderBy(asc(clinics.name)),
  );
}

/** Cities that HAVE a visible clinic — a filter that can only return nothing is noise. */
export async function directoryCityOptions(scope: DirectoryScope) {
  return unscoped("admin: city options for the directory", () =>
    db
      .selectDistinct({ id: cities.id, name: cities.name })
      .from(clinics)
      .innerJoin(cities, eq(cities.id, clinics.cityId))
      .where(and(notDeleted(clinics.deletedAt), scopeWhere(scope)))
      .orderBy(asc(cities.name)),
  );
}

function scopeWhere(scope: DirectoryScope): SQL | undefined {
  return scope.assignedTo === null ? undefined : eq(clinics.assignedTo, scope.assignedTo);
}

function windowWhere(col: typeof users.createdAt | typeof patients.createdAt, w: DateWindow): SQL | undefined {
  return w ? and(gte(col, w.start), lt(col, w.end)) : undefined;
}

// ── Doctors ────────────────────────────────────────────────────────────────────────

export type DoctorFilters = {
  q?: string;
  clinicId?: string;
  cityId?: number;
  specialty?: string;
  status?: "active" | "suspended";
  profile?: "complete" | "incomplete";
  app?: "shown" | "hidden";
  added?: DateWindow;
};

/** The same "complete" the clinic's Team list marks (PA-CL-4): specialty, degree,
 *  practising since, national ID and photo. */
const profileComplete = sql<boolean>`(
  cardinality(${users.specialties}) > 0
  and jsonb_array_length(${users.qualifications}) > 0
  and ${users.practisingSinceYear} is not null
  and ${users.nationalIdHash} is not null
  and ${users.avatarKey} is not null
)`;

function doctorWhere(scope: DirectoryScope, f: DoctorFilters): SQL | undefined {
  const q = f.q?.trim();
  return and(
    eq(users.role, "doctor"),
    notDeleted(users.deletedAt),
    notDeleted(clinics.deletedAt),
    scopeWhere(scope),
    q
      ? or(
          ilike(users.fullName, `%${q}%`),
          ilike(users.username, `%${q}%`),
          phoneMatchSql(users.phone, q),
          ilike(users.registrationNumber, `%${q}%`),
        )
      : undefined,
    f.clinicId ? eq(users.clinicId, f.clinicId) : undefined,
    f.cityId ? eq(clinics.cityId, f.cityId) : undefined,
    // Case-insensitive: "orthodontist" and "Orthodontist" are one specialty.
    f.specialty
      ? sql`exists (select 1 from unnest(${users.specialties}) s where lower(s) = lower(${f.specialty}))`
      : undefined,
    f.status === "active" ? eq(users.isActive, true) : f.status === "suspended" ? eq(users.isActive, false) : undefined,
    f.profile === "complete" ? profileComplete : f.profile === "incomplete" ? sql`not ${profileComplete}` : undefined,
    // Listed = the doctor's switch AND the clinic's (core/clinics/patient-app.ts).
    f.app === "shown"
      ? and(eq(users.showInPatientApp, true), eq(clinics.showInPatientApp, true))
      : f.app === "hidden"
        ? or(eq(users.showInPatientApp, false), eq(clinics.showInPatientApp, false))
        : undefined,
    windowWhere(users.createdAt, f.added ?? null),
  );
}

const doctorColumns = {
  id: users.id,
  clinicId: users.clinicId,
  clinicName: clinics.name,
  cityName: cities.name,
  prefix: users.prefix,
  fullName: users.fullName,
  username: users.username,
  phone: users.phone,
  specialties: users.specialties,
  qualifications: users.qualifications,
  practisingSinceYear: users.practisingSinceYear,
  practisingSinceMonth: users.practisingSinceMonth,
  registrationBody: users.registrationBody,
  registrationNumber: users.registrationNumber,
  nationalIdMasked: users.nationalIdMasked,
  consultationFee: users.consultationFee,
  isActive: users.isActive,
  inPatientApp: sql<boolean>`(${users.showInPatientApp} and ${clinics.showInPatientApp})`,
  profileComplete,
  createdAt: users.createdAt,
};

export type DirectoryDoctor = Awaited<ReturnType<typeof exportDirectoryDoctors>>[number];

function doctorQuery(scope: DirectoryScope, f: DoctorFilters) {
  return db
    .select(doctorColumns)
    .from(users)
    .innerJoin(clinics, eq(clinics.id, users.clinicId))
    .leftJoin(cities, eq(cities.id, clinics.cityId))
    .where(doctorWhere(scope, f))
    .orderBy(desc(users.createdAt))
    .$dynamic();
}

/** One page of doctors plus the counts the summary shows — over the WHOLE filtered
 *  set, never folded from the page (ADR-024). */
export async function listDirectoryDoctors(
  scope: DirectoryScope,
  f: DoctorFilters,
  paging: { offset: number; limit: number },
) {
  return unscoped("admin: doctor directory", async () => {
    const [rows, [summary]] = await Promise.all([
      doctorQuery(scope, f).limit(paging.limit).offset(paging.offset),
      db
        .select({
          total: count(),
          active: sql<number>`count(*) filter (where ${users.isActive})::int`,
          incomplete: sql<number>`count(*) filter (where not ${profileComplete})::int`,
          inApp: sql<number>`count(*) filter (where ${users.showInPatientApp} and ${clinics.showInPatientApp})::int`,
          clinics: sql<number>`count(distinct ${users.clinicId})::int`,
        })
        .from(users)
        .innerJoin(clinics, eq(clinics.id, users.clinicId))
        .where(doctorWhere(scope, f)),
    ]);
    return { rows, summary: summary ?? { total: 0, active: 0, incomplete: 0, inApp: 0, clinics: 0 } };
  });
}

/** Every matching doctor, for the CSV — the same WHERE as the page. */
export async function exportDirectoryDoctors(scope: DirectoryScope, f: DoctorFilters) {
  return unscoped("admin: doctor directory export", () => doctorQuery(scope, f));
}

/** Specialty names in use at the visible clinics, A–Z, each once (any case). */
export async function directorySpecialtyOptions(scope: DirectoryScope): Promise<string[]> {
  const rows = await unscoped("admin: specialty options for the directory", () =>
    db
      .select({ s: sql<string>`min(s)` })
      .from(users)
      .innerJoin(clinics, eq(clinics.id, users.clinicId))
      .crossJoin(sql`unnest(${users.specialties}) as s`)
      .where(and(eq(users.role, "doctor"), notDeleted(users.deletedAt), notDeleted(clinics.deletedAt), scopeWhere(scope)))
      .groupBy(sql`lower(s)`)
      .orderBy(sql`lower(s)`),
  );
  return rows.map((r) => r.s);
}

// ── Patients ───────────────────────────────────────────────────────────────────────

export type PatientFilters = {
  q?: string;
  clinicId?: string;
  cityId?: number;
  gender?: "male" | "female" | "unknown";
  /** "yes" = has had an appointment; "no" = never booked. */
  visited?: "yes" | "no";
  added?: DateWindow;
};

const liveAppointment = and(eq(appointments.patientId, patients.id), isNull(appointments.deletedAt));

// `appointments.status` stores the vocabulary row id; named here once from the seed.
const statusId = (code: string) => APPOINTMENT_STATUS_ROWS.find((r) => r.code === code)!.id;
const CANCELLED = statusId("cancelled");
const NO_SHOW = statusId("no_show");
const COMPLETED = statusId("completed");

function patientWhere(scope: DirectoryScope, f: PatientFilters): SQL | undefined {
  const q = f.q?.trim();
  return and(
    notDeleted(patients.deletedAt),
    notDeleted(clinics.deletedAt),
    scopeWhere(scope),
    q
      ? or(
          ilike(patients.fullName, `%${q}%`),
          phoneMatchSql(patients.phone, q),
          ilike(patients.mrnLabel, `%${q}%`),
          ilike(patients.externalRef, `%${q}%`),
        )
      : undefined,
    f.clinicId ? eq(patients.clinicId, f.clinicId) : undefined,
    f.cityId ? eq(clinics.cityId, f.cityId) : undefined,
    f.gender === "male" || f.gender === "female"
      ? eq(patients.gender, f.gender)
      : f.gender === "unknown"
        ? or(isNull(patients.gender), eq(patients.gender, ""))
        : undefined,
    f.visited === "yes"
      ? sql`exists (select 1 from ${appointments} where ${liveAppointment})`
      : f.visited === "no"
        ? sql`not exists (select 1 from ${appointments} where ${liveAppointment})`
        : undefined,
    windowWhere(patients.createdAt, f.added ?? null),
  );
}

const patientColumns = {
  id: patients.id,
  clinicId: patients.clinicId,
  clinicName: clinics.name,
  cityName: cities.name,
  fullName: patients.fullName,
  mrnLabel: patients.mrnLabel,
  phone: patients.phone,
  gender: patients.gender,
  dateOfBirth: patients.dateOfBirth,
  dataConsent: patients.dataConsent,
  createdAt: patients.createdAt,
  // The last time the patient was actually seen: a past appointment that was neither
  // cancelled nor missed (owner's report, 2026-12-11 — a booking still to come showed
  // as a count with no "last visit", which read as broken).
  lastVisitAt: sql<Date | null>`(select max(${appointments.scheduledAt}) from ${appointments}
    where ${liveAppointment} and ${appointments.scheduledAt} <= now()
      and ${appointments.status} not in (${CANCELLED}, ${NO_SHOW}))`.mapWith((v) => (v ? new Date(v) : null)),
  // The next booking still to come, so a patient booked but not yet seen says so.
  nextVisitAt: sql<Date | null>`(select min(${appointments.scheduledAt}) from ${appointments}
    where ${liveAppointment} and ${appointments.scheduledAt} > now()
      and ${appointments.status} not in (${CANCELLED}, ${NO_SHOW}, ${COMPLETED}))`.mapWith((v) => (v ? new Date(v) : null)),
  // Appointments that were not cancelled — what "how often do they come" means.
  appointmentCount: sql<number>`(select count(*)::int from ${appointments}
    where ${liveAppointment} and ${appointments.status} <> ${CANCELLED})`,
};

export type DirectoryPatient = Awaited<ReturnType<typeof exportDirectoryPatients>>[number];

function patientQuery(scope: DirectoryScope, f: PatientFilters) {
  return db
    .select(patientColumns)
    .from(patients)
    .innerJoin(clinics, eq(clinics.id, patients.clinicId))
    .leftJoin(cities, eq(cities.id, clinics.cityId))
    .where(patientWhere(scope, f))
    .orderBy(desc(patients.createdAt))
    .$dynamic();
}

export async function listDirectoryPatients(
  scope: DirectoryScope,
  f: PatientFilters,
  paging: { offset: number; limit: number },
) {
  return unscoped("admin: patient directory", async () => {
    const [rows, [summary]] = await Promise.all([
      patientQuery(scope, f).limit(paging.limit).offset(paging.offset),
      db
        .select({
          total: count(),
          clinics: sql<number>`count(distinct ${patients.clinicId})::int`,
          withPhone: sql<number>`count(*) filter (where ${isNotNull(patients.phone)})::int`,
          neverBooked: sql<number>`count(*) filter (where not exists (select 1 from ${appointments} where ${liveAppointment}))::int`,
        })
        .from(patients)
        .innerJoin(clinics, eq(clinics.id, patients.clinicId))
        .where(patientWhere(scope, f)),
    ]);
    return { rows, summary: summary ?? { total: 0, clinics: 0, withPhone: 0, neverBooked: 0 } };
  });
}

export async function exportDirectoryPatients(scope: DirectoryScope, f: PatientFilters) {
  return unscoped("admin: patient directory export", () => patientQuery(scope, f));
}
