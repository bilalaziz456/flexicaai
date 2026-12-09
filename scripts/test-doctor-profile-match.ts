/**
 * One doctor at several clinics (PA-CL-11, owner 2026-12-10): which person facts two
 * clinics' copies disagree on, the other copy's values to use, and how the copies
 * combine for the patient app. Pure — no DB.
 *   npx tsx --tsconfig scripts/_seed/tsconfig.json scripts/test-doctor-profile-match.ts
 */
import {
  combineDoctorCopies,
  personFactDifferences,
  theirValuesFor,
  type DoctorAccountCopy,
  type PersonFacts,
} from "../src/core/users/doctor-profile-match";

let failed = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
}

const base: PersonFacts = {
  fullName: "Ali Khan",
  qualifications: [{ degree: "BDS", institution: "University of Lahore", year: 2010 }],
  practisingSinceYear: 2012,
  practisingSinceMonth: null,
  registrationBody: "PMDC",
  registrationNumber: "12345-D",
  about: "Orthodontics and implants.",
  languages: ["Urdu", "English"],
};
const fields = (a: PersonFacts, b: PersonFacts, includeName = false) =>
  personFactDifferences(a, b, { includeName }).map((d) => d.field);

console.log("personFactDifferences");
check("identical copies agree", fields(base, { ...base }), []);
check("spacing, case and dashes are not differences", fields(base, {
  ...base,
  fullName: "dr. ali  KHAN",
  registrationNumber: "12345 d",
  languages: ["english", "urdu"],
  qualifications: [{ degree: "bds", institution: "university of lahore", year: 2010 }],
}, true), []);
check("a different year", fields(base, { ...base, practisingSinceYear: 2016 }), ["practisingSince"]);
check("a month on one side only is fine", fields(base, { ...base, practisingSinceMonth: 3 }), []);
check("two different months", fields({ ...base, practisingSinceMonth: 1 }, { ...base, practisingSinceMonth: 3 }), ["practisingSince"]);
check("blank on one side is not a disagreement", fields(base, {
  ...base, practisingSinceYear: null, registrationNumber: null, about: null, languages: [], qualifications: [],
}), []);
check("another degree", fields(base, { ...base, qualifications: [...base.qualifications, { degree: "MDS", institution: "KEMU" }] }), ["qualifications"]);
check("another registration number", fields(base, { ...base, registrationNumber: "99999-D" }), ["registration"]);
check("another council, same number", fields(base, { ...base, registrationBody: "DHA" }), ["registration"]);
check("name only when asked", fields(base, { ...base, fullName: "Ahmed Raza" }), []);
check("name when asked", fields(base, { ...base, fullName: "Ahmed Raza" }, true), ["name"]);
const d = personFactDifferences(base, { ...base, practisingSinceYear: 2016, practisingSinceMonth: 3 });
check("read as a person reads it", [d[0].mine, d[0].theirs], ["2012", "March 2016"]);

console.log("theirValuesFor");
const theirs = { ...base, practisingSinceYear: 2016, practisingSinceMonth: 3, about: "Kids." };
check("only the differing fields", theirValuesFor(personFactDifferences(base, theirs), theirs), {
  practisingSinceYear: 2016, practisingSinceMonth: 3, about: "Kids.",
});

console.log("combineDoctorCopies");
const copy = (over: Partial<DoctorAccountCopy>): DoctorAccountCopy => ({
  ...base, specialties: [], treatments: [], treatmentExtras: [], updatedAt: new Date("2026-01-01"), ...over,
});
const older = copy({ specialties: ["Orthodontist", "Dentist"], treatments: ["dental:braces"], practisingSinceYear: 2012 });
const newer = copy({
  specialties: ["orthodontist"], treatments: ["dental:braces", "dental:implant"], practisingSinceYear: 2016,
  registrationNumber: null, registrationBody: null, updatedAt: new Date("2026-06-01"),
});
const c = combineDoctorCopies([older, newer])!;
check("the newest copy's fact wins", c.practisingSinceYear, 2016);
check("a blank newer field keeps the older value", [c.registrationBody, c.registrationNumber], ["PMDC", "12345-D"]);
check("specialties from all, newest first, once", c.specialties, ["orthodontist", "Dentist"]);
check("treatments from all", c.treatments, ["dental:braces", "dental:implant"]);
check("no copies, no doctor", combineDoctorCopies([]), null);

console.log(failed === 0 ? "\nall passed" : `\n${failed} FAILED`);
process.exit(failed === 0 ? 0 : 1);
