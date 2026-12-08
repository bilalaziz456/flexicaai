/**
 * A doctor's NATIONAL IDENTITY NUMBER (PA-CL-11, owner 2026-12-08) — the link that
 * tells FlexicaAI two clinics' accounts are one doctor, so the patient app can show
 * them as one person with each clinic's own fee.
 *
 * PURE (no DB, no secret): the form and the save share these rules. The number is
 * never stored: the server keeps a keyed hash for matching and the masked form made
 * here for display (`national-id-hash.ts`). Required for a doctor on Add AND Edit.
 *
 * Country lengths are the issuing authorities' published formats. A number of the
 * right length is accepted — there is no checksum we can verify for most of them,
 * and a wrong number only fails to link, which the super admin can see.
 */

export type NationalIdCountry = {
  code: string;
  country: string;
  /** What people call the document there. */
  document: string;
  /** Allowed digit counts. */
  lengths: readonly number[];
  /** Digits the number must start with, when the format fixes them. */
  startsWith?: readonly string[];
  placeholder: string;
};

export const NATIONAL_ID_COUNTRIES: readonly NationalIdCountry[] = [
  { code: "PK", country: "Pakistan", document: "CNIC", lengths: [13], placeholder: "35202-1234567-1" },
  {
    code: "AE",
    country: "United Arab Emirates",
    document: "Emirates ID",
    lengths: [15],
    startsWith: ["784"],
    placeholder: "784-1985-1234567-1",
  },
  {
    code: "SA",
    country: "Saudi Arabia",
    document: "National ID / Iqama",
    lengths: [10],
    startsWith: ["1", "2"],
    placeholder: "1012345678",
  },
  { code: "QA", country: "Qatar", document: "QID", lengths: [11], placeholder: "28563412345" },
  { code: "KW", country: "Kuwait", document: "Civil ID", lengths: [12], placeholder: "285031234567" },
  // Oman's Civil ID has grown over the years; older cards are shorter.
  { code: "OM", country: "Oman", document: "Civil ID", lengths: [7, 8, 9], placeholder: "12345678" },
  { code: "BH", country: "Bahrain", document: "CPR", lengths: [9], placeholder: "850312345" },
];

export const DEFAULT_NATIONAL_ID_COUNTRY = "PK";

/**
 * The countries the staff form OFFERS. Only Pakistan's CNIC for now (owner,
 * 2026-12-09): the GCC formats above stay written and tested so a clinic there can
 * be switched on by adding its code here, and a number already saved under one is
 * still described and matched. The save refuses any country not offered.
 */
export const OFFERED_NATIONAL_ID_CODES: readonly string[] = ["PK"];

export const OFFERED_NATIONAL_ID_COUNTRIES: readonly NationalIdCountry[] = NATIONAL_ID_COUNTRIES.filter((c) =>
  OFFERED_NATIONAL_ID_CODES.includes(c.code),
);

export const NATIONAL_ID_REQUIRED = "Enter the doctor's national identity number.";

export function nationalIdCountry(code: string | null | undefined): NationalIdCountry | undefined {
  return NATIONAL_ID_COUNTRIES.find((c) => c.code === code);
}

/**
 * The form's starting country from the clinic's free-text `country` ("Pakistan",
 * "UAE"…). Pakistan when it is empty or not one we know — most clinics.
 */
export function countryCodeForClinic(clinicCountry: string | null | undefined): string {
  const name = (clinicCountry ?? "").trim().toLowerCase();
  if (!name) return DEFAULT_NATIONAL_ID_COUNTRY;
  const aliases: Record<string, string> = {
    uae: "AE",
    "u.a.e.": "AE",
    emirates: "AE",
    ksa: "SA",
    saudi: "SA",
  };
  if (aliases[name]) return aliases[name];
  const hit = NATIONAL_ID_COUNTRIES.find(
    (c) => c.country.toLowerCase() === name || c.code.toLowerCase() === name,
  );
  return hit?.code ?? DEFAULT_NATIONAL_ID_COUNTRY;
}

/** Spaces, dashes and dots are how people write these; only the digits count. */
export function nationalIdDigits(raw: string): string {
  return raw.replace(/[\s\-.]/g, "");
}

/** "An Oman Civil ID", "A Pakistan CNIC". U is left out: "A United Arab Emirates…" is said "a you-". */
function article(country: string): "A" | "An" {
  return /^[AEIO]/i.test(country) ? "An" : "A";
}

/**
 * Country + number as typed → the country code and the bare digits, or the reason
 * it cannot be one. An empty number is `{ empty: true }`, so the caller decides
 * whether that is "keep the saved one" (Edit) or "required" (Add).
 */
export function parseNationalId(
  countryRaw: unknown,
  numberRaw: unknown,
): { country: string; digits: string } | { empty: true } | { error: string } {
  const typed = typeof numberRaw === "string" ? numberRaw.trim() : "";
  if (!typed) return { empty: true };
  const c = nationalIdCountry(typeof countryRaw === "string" ? countryRaw : "");
  if (!c) return { error: "Pick the country that issued the national identity number." };
  const digits = nationalIdDigits(typed);
  if (!/^\d+$/.test(digits)) {
    return { error: `The ${c.document} number can have only digits (and dashes or spaces).` };
  }
  if (!c.lengths.includes(digits.length)) {
    const want = c.lengths.length === 1 ? `${c.lengths[0]}` : `${c.lengths[0]}–${c.lengths[c.lengths.length - 1]}`;
    return { error: `${article(c.country)} ${c.country} ${c.document} has ${want} digits; this one has ${digits.length}.` };
  }
  if (c.startsWith && !c.startsWith.some((p) => digits.startsWith(p))) {
    return {
      error: `${article(c.country)} ${c.country} ${c.document} starts with ${c.startsWith.join(" or ")}.`,
    };
  }
  return { country: c.code, digits };
}

/**
 * What the clinic sees afterwards — never the whole number again. A CNIC keeps its
 * area code and last three digits (`35202-*****67-1`), which is how people tell
 * their own cards apart; every other country only its last four.
 */
export function maskNationalId(country: string, digits: string): string {
  if (country === "PK" && digits.length === 13) {
    return `${digits.slice(0, 5)}-*****${digits.slice(10, 12)}-${digits.slice(12)}`;
  }
  const shown = Math.min(4, Math.max(0, digits.length - 4));
  return `${"*".repeat(digits.length - shown)}${digits.slice(digits.length - shown)}`;
}

/** "Pakistan CNIC 35202-*****67-1" for a saved number. */
export function describeSavedNationalId(country: string | null, masked: string | null): string | null {
  if (!masked) return null;
  const c = nationalIdCountry(country);
  return c ? `${c.country} ${c.document} ${masked}` : masked;
}
