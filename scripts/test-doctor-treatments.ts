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
  type DoctorTreatment,
} from "../src/core/users/doctor-treatments";
import { DENTAL_DOCTOR_TREATMENTS } from "../src/modules/dental/doctor-treatments";

let failed = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
}

// What config/modules.ts#doctorTreatmentsFor builds (it cannot be imported here: the
// registry reaches the database).
const LIST: DoctorTreatment[] = DENTAL_DOCTOR_TREATMENTS.map((t) => ({ ...t, id: `dental:${t.id}` }));
const ids = (r: DoctorTreatment[]) => r.map((t) => t.id);

console.log("the dental list");
check(
  "ids are unique",
  new Set(DENTAL_DOCTOR_TREATMENTS.map((t) => t.id)).size,
  DENTAL_DOCTOR_TREATMENTS.length,
);
// A name or synonym on two entries would make "type it, get a chip" pick one at random.
const seen = new Map<string, string>();
const clashes: string[] = [];
for (const t of DENTAL_DOCTOR_TREATMENTS) {
  for (const term of [t.name, ...t.synonyms]) {
    const k = normalizeTreatmentText(term);
    const owner = seen.get(k);
    if (owner && owner !== t.id) clashes.push(`${term} (${owner}, ${t.id})`);
    seen.set(k, t.id);
  }
}
check("no name or synonym belongs to two treatments", clashes, []);

console.log("searchTreatments");
check("RCT finds root canal", ids(searchTreatments("RCT", LIST))[0], "dental:rct");
check("rct in lower case", ids(searchTreatments("rct", LIST))[0], "dental:rct");
check("a word's start: 'root'", ids(searchTreatments("root", LIST)), ["dental:rct"]);
check("Roman Urdu: daant nikalna", ids(searchTreatments("daant nikalna", LIST))[0], "dental:extraction");
check("Urdu script", ids(searchTreatments("دانت نکلوانا", LIST))[0], "dental:extraction");
check("everyday English: false teeth", ids(searchTreatments("false teeth", LIST)), ["dental:dentures"]);
check("cleaning", ids(searchTreatments("cleaning", LIST))[0], "dental:scaling");
check("a single letter is not everything", searchTreatments("a", LIST).length < 5, true);
check("nothing typed finds nothing", searchTreatments("  ", LIST), []);
check("unknown finds nothing", searchTreatments("hair transplant", LIST), []);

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
