/**
 * A doctor's profile for patients (PA-CL-4, owner 2026-12-08): qualifications,
 * practising since, registration, About and languages — entered in the clinic app,
 * shown later in the patient app.
 *
 * PURE (no DB, no server-only): the staff forms, the doctor's own Settings card and
 * the Server Actions share these rules, so a form cannot accept what the save refuses.
 *
 * Experience is NEVER stored. "Practising since 2016" is stored and the years are
 * worked out on the day they are shown, so "10 years" becomes "11 years" by itself.
 *
 * Specialty-agnostic: degree suggestions here are general; a specialty module adds
 * its own (`ModuleDefinition.doctorQualifications`), so core names no specialty.
 */
import { z } from "zod";
import { parseDoctorTreatments, type DoctorTreatment } from "@/core/users/doctor-treatments";

export const MAX_QUALIFICATIONS = 8;
export const MAX_DEGREE_LENGTH = 40;
export const MAX_SUBJECT_LENGTH = 80;
export const MAX_INSTITUTION_LENGTH = 120;
export const MAX_ABOUT_LENGTH = 300;
export const MAX_LANGUAGES = 8;
export const MAX_LANGUAGE_LENGTH = 30;
export const MAX_REGISTRATION_BODY_LENGTH = 20;
export const MAX_REGISTRATION_NUMBER_LENGTH = 30;
/** Earliest year accepted for a degree or for "practising since". */
export const EARLIEST_YEAR = 1950;
/** "10 years" in the practising-since box is read as years, up to this many. */
const MAX_YEARS_OF_EXPERIENCE = 70;

export const QUALIFICATION_REQUIRED = "Add at least one degree for the doctor.";
export const PRACTISING_SINCE_REQUIRED = "Enter the year the doctor started practising.";

/** One degree as stored in `users.qualifications` (jsonb). */
export type DoctorQualification = {
  degree: string;
  subject?: string;
  institution: string;
  year?: number;
};

/** The jsonb shape, bounded — every write goes through it (conventions §4). */
export const doctorQualificationsSchema = z
  .array(
    z.object({
      degree: z.string().min(1).max(MAX_DEGREE_LENGTH),
      subject: z.string().max(MAX_SUBJECT_LENGTH).optional(),
      institution: z.string().min(1).max(MAX_INSTITUTION_LENGTH),
      year: z.number().int().min(EARLIEST_YEAR).max(2200).optional(),
    }),
  )
  .max(MAX_QUALIFICATIONS);

/** General degrees offered to every clinic; a module adds its own first. */
export const GENERAL_DOCTOR_QUALIFICATIONS: readonly string[] = [
  "MBBS",
  "BDS",
  "FCPS",
  "MCPS",
  "MD",
  "MS",
  "MRCP",
  "MRCS",
  "FRCS",
  "MPhil",
  "PhD",
  "Diploma",
];

/** Councils a doctor registers with — Pakistan, then the Gulf. Any text accepted. */
export const REGISTRATION_BODIES: readonly string[] = ["PMDC", "DHA", "DoH", "MOH"];

export const LANGUAGE_SUGGESTIONS: readonly string[] = [
  "English",
  "Urdu",
  "Punjabi",
  "Sindhi",
  "Pashto",
  "Saraiki",
  "Balochi",
  "Arabic",
];

/** The profile fields as stored on `users` (null = not given). */
export type DoctorProfileValues = {
  qualifications: DoctorQualification[];
  practisingSinceYear: number | null;
  practisingSinceMonth: number | null;
  registrationBody: string | null;
  registrationNumber: string | null;
  about: string | null;
  languages: string[];
  /** PA-CL-9: list ids ("dental:rct") and typed extras (doctor-treatments.ts). */
  treatments: string[];
  treatmentExtras: string[];
};

/** Trims and squeezes spaces. */
function clean(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
}

/** A 4-digit year in [EARLIEST_YEAR, this year], or null. */
function yearIn(raw: string, now: Date): number | null {
  if (!/^\d{4}$/.test(raw)) return null;
  const y = Number(raw);
  return y >= EARLIEST_YEAR && y <= now.getFullYear() ? y : null;
}

/**
 * The qualification rows a form posted, as parallel `qualDegree` / `qualSubject` /
 * `qualInstitution` / `qualYear` lists. A row left wholly empty is dropped; a row
 * with anything in it needs a degree and an institution.
 */
export function parseQualifications(
  rows: {
    degree: readonly unknown[];
    subject: readonly unknown[];
    institution: readonly unknown[];
    year: readonly unknown[];
  },
  now: Date,
): { qualifications: DoctorQualification[] } | { error: string } {
  const out: DoctorQualification[] = [];
  const n = Math.max(rows.degree.length, rows.subject.length, rows.institution.length, rows.year.length);
  for (let i = 0; i < n; i++) {
    const degree = clean(rows.degree[i]);
    const subject = clean(rows.subject[i]);
    const institution = clean(rows.institution[i]);
    const yearText = clean(rows.year[i]);
    if (!degree && !subject && !institution && !yearText) continue;
    if (!degree) return { error: "Each qualification needs a degree (e.g. BDS)." };
    if (!institution) return { error: `Add the institution for ${degree}.` };
    if (degree.length > MAX_DEGREE_LENGTH) {
      return { error: `A degree can be at most ${MAX_DEGREE_LENGTH} characters.` };
    }
    if (subject.length > MAX_SUBJECT_LENGTH) {
      return { error: `A subject can be at most ${MAX_SUBJECT_LENGTH} characters.` };
    }
    if (institution.length > MAX_INSTITUTION_LENGTH) {
      return { error: `An institution can be at most ${MAX_INSTITUTION_LENGTH} characters.` };
    }
    let year: number | undefined;
    if (yearText) {
      const y = yearIn(yearText, now);
      if (y === null) {
        return { error: `The year for ${degree} must be between ${EARLIEST_YEAR} and ${now.getFullYear()}.` };
      }
      year = y;
    }
    out.push({ degree, ...(subject ? { subject } : {}), institution, ...(year ? { year } : {}) });
  }
  if (out.length > MAX_QUALIFICATIONS) {
    return { error: `A doctor can have at most ${MAX_QUALIFICATIONS} qualifications.` };
  }
  return { qualifications: out };
}

/**
 * "Practising since": a year (2016), or years of experience ("10 years", "10 yrs",
 * "10"), which becomes this year minus that many. The month is optional (1–12) and
 * may not be in the future. Empty → null.
 */
export function parsePractisingSince(
  yearRaw: unknown,
  monthRaw: unknown,
  now: Date,
): { year: number | null; month: number | null } | { error: string } {
  const text = clean(yearRaw).toLowerCase();
  const monthText = clean(monthRaw);
  if (!text) {
    return monthText ? { error: PRACTISING_SINCE_REQUIRED } : { year: null, month: null };
  }
  let year: number | null = null;
  if (/^\d{4}$/.test(text)) {
    year = yearIn(text, now);
    if (year === null) {
      return { error: `Practising since must be between ${EARLIEST_YEAR} and ${now.getFullYear()}.` };
    }
  } else {
    const m = /^(\d{1,2})\s*(years?|yrs?|y)?$/.exec(text);
    if (!m) return { error: "Enter a year (2016) or years of experience (10 years)." };
    const years = Number(m[1]);
    if (years > MAX_YEARS_OF_EXPERIENCE) {
      return { error: "Enter a year (2016) or years of experience (10 years)." };
    }
    year = now.getFullYear() - years;
  }
  let month: number | null = null;
  if (monthText) {
    const mm = Number(monthText);
    if (!Number.isInteger(mm) || mm < 1 || mm > 12) return { error: "Choose a month from the list." };
    if (year === now.getFullYear() && mm > now.getMonth() + 1) {
      return { error: "Practising since cannot be in the future." };
    }
    month = mm;
  }
  return { year, month };
}

/**
 * Whole years of practice on `now` — never negative. With a month, the year turns
 * over in that month; without one, on 1 January.
 */
export function experienceYears(year: number, month: number | null, now: Date): number {
  let years = now.getFullYear() - year;
  if (month !== null && now.getMonth() + 1 < month) years -= 1;
  return Math.max(0, years);
}

/** "Less than a year" · "1 year" · "11 years" of experience. */
export function formatExperience(years: number): string {
  if (years < 1) return "Less than a year";
  return years === 1 ? "1 year" : `${years} years`;
}

/** Council + number: both or neither. */
export function parseRegistration(
  bodyRaw: unknown,
  numberRaw: unknown,
): { body: string | null; number: string | null } | { error: string } {
  const body = clean(bodyRaw);
  const number = clean(numberRaw);
  if (!body && !number) return { body: null, number: null };
  if (!body) return { error: "Choose the council the registration number is with (e.g. PMDC)." };
  if (!number) return { error: `Enter the ${body} registration number, or clear the council.` };
  if (body.length > MAX_REGISTRATION_BODY_LENGTH) {
    return { error: `The council can be at most ${MAX_REGISTRATION_BODY_LENGTH} characters.` };
  }
  if (number.length > MAX_REGISTRATION_NUMBER_LENGTH) {
    return { error: `The registration number can be at most ${MAX_REGISTRATION_NUMBER_LENGTH} characters.` };
  }
  return { body, number };
}

/** Cleaned languages, each once (any case), bounded. */
export function parseLanguages(raw: readonly unknown[]): { languages: string[] } | { error: string } {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const v of raw) {
    const s = clean(v);
    if (!s) continue;
    if (s.length > MAX_LANGUAGE_LENGTH) {
      return { error: `A language can be at most ${MAX_LANGUAGE_LENGTH} characters.` };
    }
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  if (out.length > MAX_LANGUAGES) return { error: `Up to ${MAX_LANGUAGES} languages.` };
  return { languages: out };
}

/** About: trimmed, at most MAX_ABOUT_LENGTH characters, null when empty. */
export function parseAbout(raw: unknown): { about: string | null } | { error: string } {
  const s = typeof raw === "string" ? raw.replace(/\r\n/g, "\n").trim() : "";
  if (!s) return { about: null };
  if (s.length > MAX_ABOUT_LENGTH) {
    return { error: `About can be at most ${MAX_ABOUT_LENGTH} characters.` };
  }
  return { about: s };
}

/** What a form posts — FormData satisfies it. */
export type ProfileFormSource = {
  get(name: string): unknown;
  getAll(name: string): unknown[];
};

/**
 * The whole profile from one form post. Every part is OPTIONAL (owner, 2026-12-11 —
 * degree and practising since were required from 2026-12-08): a doctor without them
 * is saved, and the Team list says "Profile incomplete" (and the Patient app page
 * names what is missing) until they are filled in. A part that IS typed is still
 * checked — a degree needs its institution, a year must be a real one.
 */
export function parseDoctorProfile(
  form: ProfileFormSource,
  now: Date,
  /** The clinic's modules' treatments (config/modules.ts#doctorTreatmentsFor). */
  treatmentList: readonly DoctorTreatment[] = [],
): { values: DoctorProfileValues } | { error: string } {
  const quals = parseQualifications(
    {
      degree: form.getAll("qualDegree"),
      subject: form.getAll("qualSubject"),
      institution: form.getAll("qualInstitution"),
      year: form.getAll("qualYear"),
    },
    now,
  );
  if ("error" in quals) return quals;

  const since = parsePractisingSince(form.get("practisingSince"), form.get("practisingSinceMonth"), now);
  if ("error" in since) return since;

  const reg = parseRegistration(form.get("registrationBody"), form.get("registrationNumber"));
  if ("error" in reg) return reg;
  const about = parseAbout(form.get("about"));
  if ("error" in about) return about;
  const langs = parseLanguages(form.getAll("language"));
  if ("error" in langs) return langs;
  const treat = parseDoctorTreatments(form.getAll("treatment"), form.getAll("treatmentExtra"), treatmentList);
  if ("error" in treat) return treat;

  return {
    values: {
      qualifications: quals.qualifications,
      practisingSinceYear: since.year,
      practisingSinceMonth: since.month,
      registrationBody: reg.body,
      registrationNumber: reg.number,
      about: about.about,
      languages: langs.languages,
      treatments: treat.treatments,
      treatmentExtras: treat.treatmentExtras,
    },
  };
}

/** What a doctor's saved profile still lacks before patients may see it. */
export function missingForPatientApp(p: {
  specialties: readonly string[];
  qualifications: readonly unknown[];
  practisingSinceYear: number | null;
  hasPhoto: boolean;
  /** PA-CL-11: the app groups a doctor's clinics by it, so it is needed to be listed. */
  hasNationalId: boolean;
}): string[] {
  const missing: string[] = [];
  if (p.specialties.length === 0) missing.push("a specialty");
  if (p.qualifications.length === 0) missing.push("a degree");
  if (p.practisingSinceYear === null) missing.push("practising since");
  if (!p.hasNationalId) missing.push("a national identity number");
  if (!p.hasPhoto) missing.push("a photo");
  return missing;
}

/** "BDS, FCPS" — the degrees in the order entered, each once. */
export function formatDegrees(qualifications: readonly DoctorQualification[]): string {
  return [...new Set(qualifications.map((q) => q.degree))].join(", ");
}

/**
 * Degree suggestions, best first: the clinic's modules' degrees, then the general
 * list, each once whatever its case.
 */
export function qualificationSuggestions(fromModules: readonly string[]): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of [...fromModules, ...GENERAL_DOCTOR_QUALIFICATIONS]) {
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}

/** Reads a stored `users.qualifications` value defensively — never trusts jsonb. */
export function storedQualifications(raw: unknown): DoctorQualification[] {
  const parsed = doctorQualificationsSchema.safeParse(raw);
  return parsed.success ? parsed.data : [];
}
