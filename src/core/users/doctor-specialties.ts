/**
 * A doctor's specialties — "Orthodontist", "Pediatrician", "Gynecologist" — as the
 * clinic names them (owner, 2026-12-04: "so we know the speciality of the doctor").
 *
 * PURE (no DB, no server-only): the staff forms in the browser and the Server Actions
 * share this one rule, so the form cannot accept what the save refuses.
 *
 * They are LABELS, stored as free text on `users.specialties`. Nothing in the product
 * branches on them, which is why they are not module ids: a dental clinic's doctor can
 * be a Pediatrician without a "pediatrics" module existing. The suggestion lists only
 * save typing; any name is accepted.
 */

/** At most this many per doctor — a label list, not a CV. */
export const MAX_DOCTOR_SPECIALTIES = 6;
/** Shown when a doctor is saved with none. */
export const SPECIALTY_REQUIRED = "Add at least one specialty for the doctor.";
/** Longest single specialty, in characters. */
export const MAX_SPECIALTY_LENGTH = 60;

/**
 * General medical specialties, offered to every clinic. A specialty MODULE adds its
 * own (dental's are in modules/dental/config.ts → `doctorSpecialties`), so core names
 * no specialty the platform builds for (CLAUDE.md §3).
 */
export const GENERAL_DOCTOR_SPECIALTIES: readonly string[] = [
  "General Physician",
  "Family Medicine",
  "Internal Medicine",
  "Pediatrician",
  "Gynecologist",
  "Obstetrician & Gynecologist",
  "Dermatologist",
  "Aesthetic Physician",
  "Cardiologist",
  "ENT Specialist",
  "Eye Specialist",
  "Orthopedic Surgeon",
  "General Surgeon",
  "Plastic Surgeon",
  "Neurologist",
  "Psychiatrist",
  "Psychologist",
  "Gastroenterologist",
  "Pulmonologist",
  "Endocrinologist",
  "Nephrologist",
  "Urologist",
  "Oncologist",
  "Rheumatologist",
  "Radiologist",
  "Anesthetist",
  "Physiotherapist",
  "Nutritionist",
];

/** Trims and squeezes the spaces in one typed specialty. */
export function cleanSpecialty(raw: string): string {
  return raw.replace(/\s+/g, " ").trim();
}

/**
 * Turns what a form posted into the list to store: cleaned, empties dropped, the
 * same name twice (in any case) kept once, in the order given.
 * Returns an error message instead when the list breaks a limit.
 */
export function parseDoctorSpecialties(
  raw: readonly unknown[],
  { required = false }: { required?: boolean } = {},
): { specialties: string[] } | { error: string } {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const value of raw) {
    if (typeof value !== "string") continue;
    const s = cleanSpecialty(value);
    if (!s) continue;
    if (s.length > MAX_SPECIALTY_LENGTH) {
      return { error: `A specialty can be at most ${MAX_SPECIALTY_LENGTH} characters.` };
    }
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  // A doctor must have at least one (owner, 2026-12-04): the desk books by it.
  if (required && out.length === 0) {
    return { error: SPECIALTY_REQUIRED };
  }
  if (out.length > MAX_DOCTOR_SPECIALTIES) {
    return { error: `A doctor can have at most ${MAX_DOCTOR_SPECIALTIES} specialties.` };
  }
  return { specialties: out };
}

/** "Orthodontist, Pediatric Dentist" — or "" when none are set. */
export function formatSpecialties(specialties: readonly string[] | null | undefined): string {
  return (specialties ?? []).join(", ");
}

/**
 * What the Specialties field suggests, best first: the names this clinic already
 * uses (so a team stays consistent), then the clinic's specialty modules' lists, then
 * the general ones. Each name once, whatever its case.
 */
export function specialtySuggestions(
  usedInClinic: readonly string[],
  fromModules: readonly string[],
): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const s of [...usedInClinic, ...fromModules, ...GENERAL_DOCTOR_SPECIALTIES]) {
    const key = s.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    out.push(s);
  }
  return out;
}
