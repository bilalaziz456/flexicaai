/**
 * Treatments a doctor offers (PA-CL-9, Plan §2.11) — chips on the doctor's profile
 * for patients, and what the patient app searches ("RCT" finds Root canal).
 *
 * PURE and specialty-agnostic: the LIST comes from the clinic's modules
 * (`ModuleDefinition.doctorTreatments`, aggregated with module-prefixed ids by
 * `config/modules.ts#doctorTreatmentsFor`) and is handed in. A doctor stores list
 * ids, plus free-text extras for what the list lacks — shown on the profile but not
 * searched until someone adds them to the list.
 */

export type DoctorTreatment = {
  /** Unique within its module; the registry prefixes the module id ("dental:rct"). */
  id: string;
  /** What patients read: "Root canal treatment". */
  name: string;
  /** Other ways people ask for it, English and Urdu: "RCT", "nerve treatment". */
  synonyms: readonly string[];
};

export const MAX_TREATMENTS = 40;
export const MAX_TREATMENT_EXTRAS = 10;
export const MAX_TREATMENT_EXTRA_LENGTH = 60;

/** Lowercase, punctuation to spaces, one space — so "Root-canal" = "root canal". */
export function normalizeTreatmentText(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** The list entry this exact text names (its name or a synonym), if any. */
export function findTreatment(
  text: string,
  list: readonly DoctorTreatment[],
): DoctorTreatment | undefined {
  const q = normalizeTreatmentText(text);
  if (!q) return undefined;
  return list.find(
    (t) => normalizeTreatmentText(t.name) === q || t.synonyms.some((s) => normalizeTreatmentText(s) === q),
  );
}

/**
 * Entries a search finds — a word of the name or a synonym STARTING with each word
 * typed, so "root" and "rct" both find Root canal treatment but "a" does not find
 * everything with an "a" in it. Best first: an exact name or synonym, then the rest
 * in list order.
 */
export function searchTreatments(query: string, list: readonly DoctorTreatment[]): DoctorTreatment[] {
  const words = normalizeTreatmentText(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const exact = findTreatment(query, list);
  const hits = list.filter((t) => {
    const terms = [t.name, ...t.synonyms].map(normalizeTreatmentText);
    return terms.some((term) => {
      const termWords = term.split(" ");
      return words.every((w) => termWords.some((tw) => tw.startsWith(w)));
    });
  });
  return exact ? [exact, ...hits.filter((t) => t !== exact)] : hits;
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
