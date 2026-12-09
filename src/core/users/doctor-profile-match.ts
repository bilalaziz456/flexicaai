/**
 * One doctor, several clinics (PA-CL-11, owner 2026-12-10). Each clinic keeps its own
 * copy of a doctor's profile, linked by the national identity number; this module says
 * how the copies are compared and combined. PURE — no DB — so the save-time warning,
 * the super admin's list and (later) the patient app read one rule.
 *
 * The profile splits by what the data is ABOUT:
 *
 *  - PERSON FACTS — name, practising since, qualifications, registration, About,
 *    languages. There is one truth about a person, so two clinics disagreeing is a
 *    mistake somewhere: a clinic saving a different value is warned, the pair goes on
 *    the super admin's list, and the app shows the most recently saved value.
 *  - WHAT HE DOES THERE — specialties and treatments (and the fee and hours, which
 *    were always per clinic). These may honestly differ, so they are never a
 *    mismatch: each clinic shows its own, and the doctor's heading and search use all
 *    of them together.
 *
 * A field differs only when BOTH copies have it: one clinic not having filled in a
 * registration number is missing data, not a disagreement.
 */
import type { DoctorProfileValues, DoctorQualification } from "./doctor-profile";

export type PersonFacts = {
  fullName: string | null;
  qualifications: DoctorQualification[];
  practisingSinceYear: number | null;
  practisingSinceMonth: number | null;
  registrationBody: string | null;
  registrationNumber: string | null;
  about: string | null;
  languages: string[];
};

export type FactField = "name" | "practisingSince" | "qualifications" | "registration" | "about" | "languages";

export type FactDifference = {
  field: FactField;
  label: string;
  /** As a person reads it: "March 2012", "BDS (University of Lahore)". */
  mine: string;
  theirs: string;
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

const squeeze = (s: string | null | undefined) => (s ?? "").replace(/\s+/g, " ").trim();
const fold = (s: string | null | undefined) => squeeze(s).toLowerCase();
/** A registration number typed "12345-D", "12345 d" or "12345D" is one number. */
const regKey = (s: string | null | undefined) => fold(s).replace(/[\s\-/.]/g, "");
/** "Dr. Ali Khan" and "ali  khan" are one name; the title is a separate field anyway. */
const nameKey = (s: string | null | undefined) => fold(s).replace(/^(dr|prof|mr|mrs|ms)\.?\s+/, "");

function sinceText(year: number | null, month: number | null): string {
  if (year === null) return "";
  return month ? `${MONTHS[month - 1]} ${year}` : String(year);
}

function qualificationText(q: DoctorQualification): string {
  const head = q.subject ? `${q.degree} ${q.subject}` : q.degree;
  return `${head} (${q.institution}${q.year ? `, ${q.year}` : ""})`;
}

function qualificationsKey(list: readonly DoctorQualification[]): string {
  return list
    .map((q) => [fold(q.degree), fold(q.subject), fold(q.institution), q.year ?? ""].join("|"))
    .sort()
    .join(";");
}

const languagesKey = (list: readonly string[]) => [...new Set(list.map(fold))].sort().join(";");

/**
 * The person facts on which two copies of one doctor disagree. `name` is compared
 * only when asked — the clinic form does not warn about it (a name is typed many
 * ways), the super admin's list does.
 */
export function personFactDifferences(
  mine: PersonFacts,
  theirs: PersonFacts,
  opts: { includeName?: boolean } = {},
): FactDifference[] {
  const out: FactDifference[] = [];

  if (opts.includeName && squeeze(mine.fullName) && squeeze(theirs.fullName)) {
    if (nameKey(mine.fullName) !== nameKey(theirs.fullName)) {
      out.push({ field: "name", label: "Name", mine: squeeze(mine.fullName), theirs: squeeze(theirs.fullName) });
    }
  }

  if (mine.practisingSinceYear !== null && theirs.practisingSinceYear !== null) {
    // A month on one side only is not a disagreement about the year.
    const monthsClash =
      mine.practisingSinceMonth !== null &&
      theirs.practisingSinceMonth !== null &&
      mine.practisingSinceMonth !== theirs.practisingSinceMonth;
    if (mine.practisingSinceYear !== theirs.practisingSinceYear || monthsClash) {
      out.push({
        field: "practisingSince",
        label: "Practising since",
        mine: sinceText(mine.practisingSinceYear, mine.practisingSinceMonth),
        theirs: sinceText(theirs.practisingSinceYear, theirs.practisingSinceMonth),
      });
    }
  }

  if (mine.qualifications.length > 0 && theirs.qualifications.length > 0) {
    if (qualificationsKey(mine.qualifications) !== qualificationsKey(theirs.qualifications)) {
      out.push({
        field: "qualifications",
        label: "Qualifications",
        mine: mine.qualifications.map(qualificationText).join(", "),
        theirs: theirs.qualifications.map(qualificationText).join(", "),
      });
    }
  }

  if (squeeze(mine.registrationNumber) && squeeze(theirs.registrationNumber)) {
    const bodiesClash =
      squeeze(mine.registrationBody) &&
      squeeze(theirs.registrationBody) &&
      fold(mine.registrationBody) !== fold(theirs.registrationBody);
    if (regKey(mine.registrationNumber) !== regKey(theirs.registrationNumber) || bodiesClash) {
      const text = (p: PersonFacts) => squeeze(`${p.registrationBody ?? ""} ${p.registrationNumber ?? ""}`);
      out.push({ field: "registration", label: "Registration", mine: text(mine), theirs: text(theirs) });
    }
  }

  if (squeeze(mine.about) && squeeze(theirs.about) && squeeze(mine.about) !== squeeze(theirs.about)) {
    out.push({ field: "about", label: "About", mine: squeeze(mine.about), theirs: squeeze(theirs.about) });
  }

  if (mine.languages.length > 0 && theirs.languages.length > 0) {
    if (languagesKey(mine.languages) !== languagesKey(theirs.languages)) {
      out.push({ field: "languages", label: "Languages", mine: mine.languages.join(", "), theirs: theirs.languages.join(", ") });
    }
  }

  return out;
}

export const FACT_FIELDS: readonly FactField[] = [
  "name", "practisingSince", "qualifications", "registration", "about", "languages",
];

export const FACT_LABELS: Record<FactField, string> = {
  name: "Name",
  practisingSince: "Practising since",
  qualifications: "Qualifications",
  registration: "Registration",
  about: "About",
  languages: "Languages",
};

/** One field of one copy as a person reads it; "" when that copy has none. */
export function personFactText(p: PersonFacts, field: FactField): string {
  switch (field) {
    case "name":
      return squeeze(p.fullName);
    case "practisingSince":
      return sinceText(p.practisingSinceYear, p.practisingSinceMonth);
    case "qualifications":
      return p.qualifications.map(qualificationText).join(", ");
    case "registration":
      return squeeze(p.registrationNumber) ? squeeze(`${p.registrationBody ?? ""} ${p.registrationNumber}`) : "";
    case "about":
      return squeeze(p.about);
    case "languages":
      return p.languages.join(", ");
  }
}

/** The columns one field writes — what "confirm this value for every clinic" copies. */
export function personFactPatch(p: PersonFacts, field: FactField): Partial<PersonFacts> {
  switch (field) {
    case "name":
      return { fullName: p.fullName };
    case "practisingSince":
      return { practisingSinceYear: p.practisingSinceYear, practisingSinceMonth: p.practisingSinceMonth };
    case "qualifications":
      return { qualifications: p.qualifications };
    case "registration":
      return { registrationBody: p.registrationBody, registrationNumber: p.registrationNumber };
    case "about":
      return { about: p.about };
    case "languages":
      return { languages: p.languages };
  }
}

/**
 * The other copy's values for the fields that differ, ready to drop into the form —
 * "Use the other clinic's details". Name is never in it (see above).
 */
export function theirValuesFor(
  differences: readonly FactDifference[],
  theirs: PersonFacts,
): Partial<Omit<PersonFacts, "fullName">> {
  const patch: Partial<Omit<PersonFacts, "fullName">> = {};
  for (const d of differences) {
    if (d.field === "practisingSince") {
      patch.practisingSinceYear = theirs.practisingSinceYear;
      patch.practisingSinceMonth = theirs.practisingSinceMonth;
    } else if (d.field === "qualifications") patch.qualifications = theirs.qualifications;
    else if (d.field === "registration") {
      patch.registrationBody = theirs.registrationBody;
      patch.registrationNumber = theirs.registrationNumber;
    } else if (d.field === "about") patch.about = theirs.about;
    else if (d.field === "languages") patch.languages = theirs.languages;
  }
  return patch;
}

/**
 * What a save sends back when the doctor's profile at another clinic says something
 * else (owner, 2026-12-10): the differences, what was posted (so the form can be
 * redrawn with it), and the other copy's values for the differing fields.
 */
export type ProfileConflict = {
  differences: FactDifference[];
  posted: DoctorProfileValues;
  useTheirs: Partial<Omit<PersonFacts, "fullName">>;
};

export const PROFILE_CONFLICT_MESSAGE =
  "This doctor's profile at another clinic says something different. Check below, then save again.";

export type DoctorAccountCopy = PersonFacts & {
  specialties: string[];
  treatments: string[];
  treatmentExtras: string[];
  updatedAt: Date;
};

export type CombinedDoctor = PersonFacts & {
  /** Every clinic's, the most recently saved clinic's first, each once. */
  specialties: string[];
  treatments: string[];
  treatmentExtras: string[];
};

/**
 * One doctor as the patient app shows them, from their clinics' copies: each person
 * fact from the most recently saved copy that HAS it (so a newer copy left blank
 * does not wipe an older one's registration), and specialties and treatments from
 * all of them. Each clinic's own specialties, fee and hours are still shown on that
 * clinic's row — this is the heading and the search.
 */
export function combineDoctorCopies(copies: readonly DoctorAccountCopy[]): CombinedDoctor | null {
  if (copies.length === 0) return null;
  const newest = [...copies].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
  const first = <T>(pick: (c: DoctorAccountCopy) => T, has: (v: T) => boolean, empty: T): T => {
    for (const c of newest) {
      const v = pick(c);
      if (has(v)) return v;
    }
    return empty;
  };
  const union = (pick: (c: DoctorAccountCopy) => readonly string[]) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const c of newest) {
      for (const v of pick(c)) {
        const k = fold(v);
        if (!k || seen.has(k)) continue;
        seen.add(k);
        out.push(v);
      }
    }
    return out;
  };
  const filled = (s: string | null) => Boolean(squeeze(s));
  const since = newest.find((c) => c.practisingSinceYear !== null);
  const reg = newest.find((c) => filled(c.registrationNumber));

  return {
    fullName: first((c) => c.fullName, filled, null),
    qualifications: first((c) => c.qualifications, (v) => v.length > 0, [] as DoctorQualification[]),
    practisingSinceYear: since?.practisingSinceYear ?? null,
    practisingSinceMonth: since?.practisingSinceMonth ?? null,
    // Body and number travel together: one copy's council with another's number
    // would be a registration nobody holds.
    registrationBody: reg?.registrationBody ?? null,
    registrationNumber: reg?.registrationNumber ?? null,
    about: first((c) => c.about, filled, null),
    languages: first((c) => c.languages, (v) => v.length > 0, [] as string[]),
    specialties: union((c) => c.specialties),
    treatments: union((c) => c.treatments),
    treatmentExtras: union((c) => c.treatmentExtras),
  };
}
