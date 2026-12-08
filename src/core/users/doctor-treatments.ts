/**
 * Treatments a doctor offers (PA-CL-9, Plan §2.11) — chips on the doctor's profile
 * for patients, and what the patient app searches ("RCT" finds Root canal).
 *
 * PURE and specialty-agnostic: the LIST is core's general medicine
 * (`treatment-catalog.ts`) plus the clinic's modules' (`ModuleDefinition.doctorTreatments`,
 * module-prefixed), put together by `config/modules.ts#doctorTreatmentsFor` and
 * handed in. Each treatment names its specialties, so the form can follow them. A doctor stores list
 * ids, plus free-text extras for what the list lacks — shown on the profile but not
 * searched until someone adds them to the list.
 */

import { findTermEntry, normalizeTerm, searchTermEntries } from "@/core/lib/term-search";

export type DoctorTreatment = {
  /** Unique within its module; the registry prefixes the module id ("dental:rct"). */
  id: string;
  /** What patients read: "Root canal treatment". */
  name: string;
  /** Other ways people ask for it, English and Urdu: "RCT", "nerve treatment". */
  synonyms: readonly string[];
  /**
   * The specialties that offer it — ids from the specialty catalog
   * (`specialty-catalog.ts`; a module's unprefixed, the registry prefixes them like
   * the treatment's own id). The staff form suggests a doctor the treatments of
   * their specialties; any treatment can still be typed.
   */
  specialties: readonly string[];
};

export const MAX_TREATMENTS = 40;
export const MAX_TREATMENT_EXTRAS = 10;
export const MAX_TREATMENT_EXTRA_LENGTH = 60;

/** Lowercase, punctuation to spaces, one space — so "Root-canal" = "root canal". */
export const normalizeTreatmentText = normalizeTerm;

/** The list entry this exact text names (its name or a synonym), if any. */
export function findTreatment(
  text: string,
  list: readonly DoctorTreatment[],
): DoctorTreatment | undefined {
  return findTermEntry(text, list);
}

/**
 * The treatments the doctor's specialties offer, in list order — what the staff form
 * suggests (owner, 2026-12-09). Empty when no specialty id is given or none of them
 * has treatments; the form then offers the whole list instead.
 */
export function treatmentsForSpecialties(
  specialtyIds: readonly string[],
  list: readonly DoctorTreatment[],
): DoctorTreatment[] {
  if (specialtyIds.length === 0) return [];
  const want = new Set(specialtyIds);
  return list.filter((t) => t.specialties.some((s) => want.has(s)));
}

/** What a patient's search finds (core/lib/term-search.ts). */
export function searchTreatments(query: string, list: readonly DoctorTreatment[]): DoctorTreatment[] {
  return searchTermEntries(query, list);
}

export type DoctorTreatmentValues = {
  treatments: string[];
  treatmentExtras: string[];
};

/**
 * The form's `treatment` (list ids) and `treatmentExtra` (typed text) fields →
 * what is stored. An id the list no longer has (a module the clinic turned off, or
 * a profile copied from another specialty's clinic) is dropped quietly: the person
 * cannot see it on the form, so refusing the save over it would be a riddle. An
 * extra that names a list entry becomes that entry, so it is searchable.
 */
export function parseDoctorTreatments(
  idsRaw: readonly unknown[],
  extrasRaw: readonly unknown[],
  list: readonly DoctorTreatment[],
): DoctorTreatmentValues | { error: string } {
  const known = new Set(list.map((t) => t.id));
  const treatments: string[] = [];
  const add = (id: string) => {
    if (!treatments.includes(id)) treatments.push(id);
  };
  for (const raw of idsRaw) {
    if (typeof raw === "string" && known.has(raw)) add(raw);
  }

  const treatmentExtras: string[] = [];
  for (const raw of extrasRaw) {
    if (typeof raw !== "string") continue;
    const text = raw.replace(/\s+/g, " ").trim();
    if (!text) continue;
    if (text.length > MAX_TREATMENT_EXTRA_LENGTH) {
      return { error: `A treatment name can be at most ${MAX_TREATMENT_EXTRA_LENGTH} characters.` };
    }
    const match = findTreatment(text, list);
    if (match) {
      add(match.id);
      continue;
    }
    const key = normalizeTreatmentText(text);
    if (!treatmentExtras.some((e) => normalizeTreatmentText(e) === key)) treatmentExtras.push(text);
  }

  if (treatments.length > MAX_TREATMENTS) {
    return { error: `Choose at most ${MAX_TREATMENTS} treatments.` };
  }
  if (treatmentExtras.length > MAX_TREATMENT_EXTRAS) {
    return { error: `Add at most ${MAX_TREATMENT_EXTRAS} treatments that are not on the list.` };
  }
  return { treatments, treatmentExtras };
}
