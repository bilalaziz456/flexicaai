/**
 * Treatments a doctor offers (PA-CL-9): the search patients will use, what the save
 * keeps, and the dental list's own consistency. Pure — no DB.
 *   npx tsx --tsconfig scripts/_seed/tsconfig.json scripts/test-doctor-treatments.ts
 */
import {
  findTreatment,
  normalizeTreatmentText,
  parseDoctorTreatments,
  searchTreatments,
  treatmentsForSpecialties,
  type DoctorTreatment,
} from "../src/core/users/doctor-treatments";
import { GENERAL_DOCTOR_TREATMENTS } from "../src/core/users/treatment-catalog";
import { GENERAL_SPECIALTY_CATALOG, specialtyIdsFor, specialtyCatalog } from "../src/core/users/specialty-catalog";
import { DENTAL_DOCTOR_TREATMENTS } from "../src/modules/dental/doctor-treatments";
import { DENTAL_DOCTOR_SPECIALTIES } from "../src/modules/dental/doctor-specialties";

let failed = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
}

// What config/modules.ts#doctorTreatmentsFor builds (it cannot be imported here: the
// registry reaches the database).
const prefixed = (prefix: string, t: DoctorTreatment): DoctorTreatment => ({
  ...t,
  id: `${prefix}:${t.id}`,
  specialties: t.specialties.map((sp) => `${prefix}:${sp}`),
});
const LIST: DoctorTreatment[] = [
  ...GENERAL_DOCTOR_TREATMENTS.map((t) => prefixed("general", t)),
  ...DENTAL_DOCTOR_TREATMENTS.map((t) => prefixed("dental", t)),
];
// And what config/modules.ts#specialtyCatalogFor builds for a dental clinic.
const SPECIALTIES = specialtyCatalog(DENTAL_DOCTOR_SPECIALTIES.map((sp) => ({ ...sp, id: `dental:${sp.id}` })));
const ids = (r: DoctorTreatment[]) => r.map((t) => t.id);

console.log("the lists (core's general medicine + dental)");
check("ids are unique", new Set(LIST.map((t) => t.id)).size, LIST.length);
check(
  "ids are written bare (the registry adds the prefix)",
  [...GENERAL_DOCTOR_TREATMENTS, ...DENTAL_DOCTOR_TREATMENTS].filter((t) => t.id.includes(":")).map((t) => t.id),
  [],
);
// A name or synonym on two entries would make "type it, get a chip" pick one at
// random — across EVERY list, because typing matches the whole of it.
const seen = new Map<string, string>();
const clashes: string[] = [];
for (const t of LIST) {
  for (const term of [t.name, ...t.synonyms]) {
    const k = normalizeTreatmentText(term);
    const owner = seen.get(k);
    if (owner && owner !== t.id) clashes.push(`${term} (${owner}, ${t.id})`);
    seen.set(k, t.id);
  }
}
check("no name or synonym belongs to two treatments", clashes, []);
const specialtyIds = new Set(SPECIALTIES.map((sp) => sp.id));
check(
  "every treatment names specialties that exist",
  LIST.filter((t) => t.specialties.length === 0 || t.specialties.some((sp) => !specialtyIds.has(sp))).map((t) => t.id),
  [],
);
check(
  "every specialty has treatments to suggest",
  SPECIALTIES.filter((sp) => treatmentsForSpecialties([sp.id], LIST).length === 0).map((sp) => sp.id),
  [],
);
check(
  "core's treatments name only core's specialties",
  GENERAL_DOCTOR_TREATMENTS.flatMap((t) => t.specialties).filter((sp) => !GENERAL_SPECIALTY_CATALOG.some((g) => g.id === sp)),
  [],
);

console.log("treatmentsForSpecialties (what the staff form suggests)");
const forLabels = (labels: string[]) => ids(treatmentsForSpecialties(specialtyIdsFor(labels, SPECIALTIES), LIST));
check("an endodontist gets root canal", forLabels(["Endodontist"]).includes("dental:rct"), true);
check("an endodontist does not get braces", forLabels(["Endodontist"]).includes("dental:braces"), false);
check("an orthodontist gets braces and aligners", forLabels(["Orthodontist"]), ["dental:braces", "dental:aligners"]);
check("a cardiologist gets the ECG", forLabels(["Cardiologist"]).includes("general:ecg"), true);
check("a cardiologist gets no dental treatment", forLabels(["Cardiologist"]).some((id) => id.startsWith("dental:")), false);
check("a synonym label works: Skin Specialist", forLabels(["Skin Specialist"]).includes("general:acne"), true);
check(
  "two specialties: both lists, each once",
  (() => {
    const got = forLabels(["Orthodontist", "Cosmetic Dentist"]);
    return got.includes("dental:braces") && got.includes("dental:veneers") && new Set(got).size === got.length;
  })(),
  true,
);
check("a label not on the list suggests nothing (the form then offers all)", forLabels(["Sleep Medicine"]), []);
check("no specialties, nothing", forLabels([]), []);

console.log("searchTreatments");
check("RCT finds root canal", ids(searchTreatments("RCT", LIST))[0], "dental:rct");
check("rct in lower case", ids(searchTreatments("rct", LIST))[0], "dental:rct");
check("a word's start: 'root'", ids(searchTreatments("root", LIST)), ["dental:rct"]);
check("Roman Urdu: daant nikalna", ids(searchTreatments("daant nikalna", LIST))[0], "dental:extraction");
check("Urdu script", ids(searchTreatments("دانت نکلوانا", LIST))[0], "dental:extraction");
check("everyday English: false teeth", ids(searchTreatments("false teeth", LIST)), ["dental:dentures"]);
check("cleaning", ids(searchTreatments("cleaning", LIST))[0], "dental:scaling");
check("a single letter is not everything", searchTreatments("a", LIST).length < LIST.length / 5, true);
check("nothing typed finds nothing", searchTreatments("  ", LIST), []);
check("unknown finds nothing", searchTreatments("teleportation", LIST), []);
check("core's treatments are searched too: ECG", ids(searchTreatments("ecg", LIST))[0], "general:ecg");
check("Roman Urdu for a general one: bawaseer", ids(searchTreatments("bawaseer", LIST))[0], "general:piles");

console.log("findTreatment");
check("an exact synonym", findTreatment("Cap", LIST)?.id, "dental:crown_bridge");
check("punctuation ignored", findTreatment("root-canal", LIST)?.id, "dental:rct");
check("a partial word is not exact", findTreatment("roo", LIST), undefined);

console.log("parseDoctorTreatments");
check(
  "ids kept in order, once",
  parseDoctorTreatments(["dental:rct", "dental:braces", "dental:rct"], [], LIST),
  { treatments: ["dental:rct", "dental:braces"], treatmentExtras: [] },
);
check(
  "an unknown id is dropped",
  parseDoctorTreatments(["derma:botox", "dental:rct"], [], LIST),
  { treatments: ["dental:rct"], treatmentExtras: [] },
);
check(
  "a typed name on the list becomes its id",
  parseDoctorTreatments([], ["rct", "Laser gum contouring", "  laser  gum contouring "], LIST),
  { treatments: ["dental:rct"], treatmentExtras: ["Laser gum contouring"] },
);
check("empty extras ignored", parseDoctorTreatments([], ["", "  "], LIST), { treatments: [], treatmentExtras: [] });
check("an extra too long", "error" in parseDoctorTreatments([], ["x".repeat(61)], LIST), true);
check(
  "too many extras",
  "error" in parseDoctorTreatments([], Array.from({ length: 11 }, (_, i) => `Thing ${i}`), LIST),
  true,
);
check("no list: everything is an extra", parseDoctorTreatments(["dental:rct"], ["RCT"], []), {
  treatments: [],
  treatmentExtras: ["RCT"],
});

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
