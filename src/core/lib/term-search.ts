/**
 * Search over a fixed list of named things with synonyms — treatments (PA-CL-9) and
 * specialties (PA-CL-5) — the way the patient app will search them: "RCT" finds
 * Root canal, "dil" finds Cardiologist, "chest pain" finds Cardiologist too.
 *
 * PURE, shared by the forms in the browser, the saves and (later) the patient API,
 * so what the clinic sees as "searchable" is exactly what a patient can find.
 */

export type TermEntry = {
  id: string;
  name: string;
  /** Other names for the SAME thing — an exact match maps a typed label onto it. */
  synonyms: readonly string[];
  /** What patients describe instead ("chest pain") — found by search, never mapped. */
  problems?: readonly string[];
};

/** Lowercase, punctuation to spaces, one space — "Root-canal" = "root canal". */
export function normalizeTerm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/**
 * The entry this exact text names — its name or a synonym, never a problem ("chest
 * pain" describes a cardiologist's patient, it is not a name for one).
 */
export function findTermEntry<T extends TermEntry>(text: string, list: readonly T[]): T | undefined {
  const q = normalizeTerm(text);
  if (!q) return undefined;
  return list.find((t) => normalizeTerm(t.name) === q || t.synonyms.some((s) => normalizeTerm(s) === q));
}

/**
 * Entries a search finds: every word typed must START a word of the name, a synonym
 * or a problem — so "root" and "rct" find Root canal, but "a" does not find
 * everything with an "a" in it. Best first: an exact name or synonym, then entries
 * whose name or synonym matched, then those found only through a problem.
 */
export function searchTermEntries<T extends TermEntry>(query: string, list: readonly T[]): T[] {
  const words = normalizeTerm(query).split(" ").filter(Boolean);
  if (words.length === 0) return [];
  const matches = (terms: readonly string[]) =>
    terms.some((term) => {
      const termWords = normalizeTerm(term).split(" ");
      return words.every((w) => termWords.some((tw) => tw.startsWith(w)));
    });
  const exact = findTermEntry(query, list);
  const byName = list.filter((t) => t !== exact && matches([t.name, ...t.synonyms]));
  const byProblem = list.filter((t) => t !== exact && !byName.includes(t) && matches(t.problems ?? []));
  return [...(exact ? [exact] : []), ...byName, ...byProblem];
}

/**
 * Names and synonyms that belong to more than one entry — a list must have none, or
 * "type it, get the entry" would pick one at random. For each list's test.
 */
export function termClashes(list: readonly TermEntry[]): string[] {
  const seen = new Map<string, string>();
  const clashes: string[] = [];
  for (const t of list) {
    for (const term of [t.name, ...t.synonyms]) {
      const k = normalizeTerm(term);
      const owner = seen.get(k);
      if (owner !== undefined && owner !== t.id) clashes.push(`${term} (${owner}, ${t.id})`);
      seen.set(k, t.id);
    }
  }
  return clashes;
}
