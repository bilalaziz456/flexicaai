/**
 * `core/users/doctor-profile` — the one rule the staff forms, the doctor's own
 * Settings card and the saves share (PA-CL-4). A profile is what patients will read,
 * so it must come out clean and bounded, and "practising since" must stay a YEAR.
 */
import {
  MAX_QUALIFICATIONS,
  experienceYears,
  formatDegrees,
  formatExperience,
  missingForPatientApp,
  parseAbout,
  parseDoctorProfile,
  parseLanguages,
  parsePractisingSince,
  parseQualifications,
  parseRegistration,
  qualificationSuggestions,
  storedQualifications,
} from "@/core/users/doctor-profile";

let failures = 0;
function check(name: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) console.log(`  ok   ${name}`);
  else {
    failures++;
    console.log(`  FAIL ${name}\n       got  ${g}\n       want ${w}`);
  }
}

// 8 Dec 2026 — month index 11.
const NOW = new Date(2026, 11, 8);

const rows = (r: Array<[string, string, string, string]>) => ({
  degree: r.map((x) => x[0]),
  subject: r.map((x) => x[1]),
  institution: r.map((x) => x[2]),
  year: r.map((x) => x[3]),
});

console.log("parseQualifications");
check(
  "cleans; optional subject and year left out",
  parseQualifications(rows([["  BDS ", "", "de'Montmorency College,   Lahore", "2014"]]), NOW),
  { qualifications: [{ degree: "BDS", institution: "de'Montmorency College, Lahore", year: 2014 }] },
);
check(
  "an empty row is dropped",
  parseQualifications(rows([["", "", "", ""], ["FCPS", "Operative Dentistry", "CPSP", ""]]), NOW),
  { qualifications: [{ degree: "FCPS", subject: "Operative Dentistry", institution: "CPSP" }] },
);
check("degree without institution refused", "error" in parseQualifications(rows([["BDS", "", "", ""]]), NOW), true);
check("institution without degree refused", "error" in parseQualifications(rows([["", "", "KEMU", ""]]), NOW), true);
check("future year refused", "error" in parseQualifications(rows([["BDS", "", "KEMU", "2027"]]), NOW), true);
check("year before 1950 refused", "error" in parseQualifications(rows([["BDS", "", "KEMU", "1949"]]), NOW), true);
check(
  "too many refused",
  "error" in
    parseQualifications(
      rows(Array.from({ length: MAX_QUALIFICATIONS + 1 }, (_, i) => [`D${i}`, "", "X", ""] as [string, string, string, string])),
      NOW,
    ),
  true,
);
check("non-strings ignored (a File from FormData)", parseQualifications({ degree: [42], subject: [], institution: [], year: [] }, NOW), {
  qualifications: [],
});

console.log("parsePractisingSince");
check("a year", parsePractisingSince("2016", "", NOW), { year: 2016, month: null });
check("years of experience become the year", parsePractisingSince("10 years", "", NOW), { year: 2016, month: null });
check("'10 yrs' and '10' too", [parsePractisingSince("10 yrs", "", NOW), parsePractisingSince("10", "", NOW)], [
  { year: 2016, month: null },
  { year: 2016, month: null },
]);
check("with a month", parsePractisingSince("2016", "3", NOW), { year: 2016, month: 3 });
check("empty is null", parsePractisingSince("", "", NOW), { year: null, month: null });
check("a month alone is refused", "error" in parsePractisingSince("", "3", NOW), true);
check("future year refused", "error" in parsePractisingSince("2027", "", NOW), true);
check("this month this year is fine", parsePractisingSince("2026", "12", NOW), { year: 2026, month: 12 });
check("a later month this year is refused", "error" in parsePractisingSince("2026", "12", new Date(2026, 10, 8)), true);
check("a month outside 1–12 is refused", "error" in parsePractisingSince("2016", "13", NOW), true);
check("nonsense refused", "error" in parsePractisingSince("ten", "", NOW), true);
check("silly experience refused", "error" in parsePractisingSince("90 years", "", NOW), true);

console.log("experienceYears");
check("year only — turns over on 1 January", experienceYears(2016, null, NOW), 10);
check("month already passed", experienceYears(2016, 3, NOW), 10);
check("month not yet reached", experienceYears(2016, 12, new Date(2026, 10, 30)), 9);
check("never negative", experienceYears(2026, null, NOW), 0);
check("formatExperience", [formatExperience(0), formatExperience(1), formatExperience(11)], [
  "Less than a year",
  "1 year",
  "11 years",
]);

console.log("parseRegistration");
check("neither is fine", parseRegistration("", " "), { body: null, number: null });
check("both", parseRegistration(" PMDC ", "12345-D"), { body: "PMDC", number: "12345-D" });
check("number without council refused", "error" in parseRegistration("", "12345-D"), true);
check("council without number refused", "error" in parseRegistration("PMDC", ""), true);

console.log("parseLanguages / parseAbout");
check("languages cleaned, once each", parseLanguages(["Urdu", " urdu ", "", "English"]), { languages: ["Urdu", "English"] });
check("about trimmed", parseAbout("  Root canals.  "), { about: "Root canals." });
check("about empty is null", parseAbout("   "), { about: null });
check("about over 300 refused", "error" in parseAbout("x".repeat(301)), true);

console.log("parseDoctorProfile");
function form(fields: Record<string, string | string[]>) {
  return {
    get: (k: string) => {
      const v = fields[k];
      return Array.isArray(v) ? v[0] : (v ?? null);
    },
    getAll: (k: string) => {
      const v = fields[k];
      return v === undefined ? [] : Array.isArray(v) ? v : [v];
    },
  };
}
const full = {
  qualDegree: ["BDS"],
  qualSubject: [""],
  qualInstitution: ["KEMU"],
  qualYear: ["2014"],
  practisingSince: "2016",
  practisingSinceMonth: "",
  registrationBody: "",
  registrationNumber: "",
  about: "",
  language: ["Urdu", ""],
};
check("a complete form", parseDoctorProfile(form(full), NOW), {
  values: {
    qualifications: [{ degree: "BDS", institution: "KEMU", year: 2014 }],
    practisingSinceYear: 2016,
    practisingSinceMonth: null,
    registrationBody: null,
    registrationNumber: null,
    about: null,
    languages: ["Urdu"],
    treatments: [],
    treatmentExtras: [],
  },
});
// Optional since 2026-12-11 (owner): saved, and the Team list says "Profile incomplete".
const noDegree = parseDoctorProfile(
  form({ ...full, qualDegree: [""], qualSubject: [""], qualInstitution: [""], qualYear: [""] }),
  NOW,
);
check("no degree is allowed", "values" in noDegree && noDegree.values.qualifications.length, 0);
const noSince = parseDoctorProfile(form({ ...full, practisingSince: "", practisingSinceMonth: "" }), NOW);
check("no practising since is allowed", "values" in noSince && noSince.values.practisingSinceYear, null);
check("a degree typed still needs its institution", "error" in parseDoctorProfile(form({ ...full, qualInstitution: [""] }), NOW), true);

console.log("missingForPatientApp");
check(
  "complete",
  missingForPatientApp({ specialties: ["Endodontist"], qualifications: [{}], practisingSinceYear: 2016, hasPhoto: true, hasNationalId: true }),
  [],
);
check(
  "a doctor added before the profile existed",
  missingForPatientApp({ specialties: ["Endodontist"], qualifications: [], practisingSinceYear: null, hasPhoto: false, hasNationalId: false }),
  ["a degree", "practising since", "a national identity number", "a photo"],
);

console.log("display helpers");
check(
  "formatDegrees, each once",
  formatDegrees([
    { degree: "BDS", institution: "A" },
    { degree: "FCPS", institution: "B" },
    { degree: "BDS", institution: "C" },
  ]),
  "BDS, FCPS",
);
check("module degrees first, general not repeated", qualificationSuggestions(["MDS", "bds"]).slice(0, 3), ["MDS", "bds", "MBBS"]);
check("stored jsonb read defensively", storedQualifications([{ degree: 1 }]), []);
check("stored jsonb kept when valid", storedQualifications([{ degree: "BDS", institution: "KEMU" }]), [
  { degree: "BDS", institution: "KEMU" },
]);

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall passed");
