/**
 * The fixed specialty list the patient app searches (PA-CL-5): what a patient's
 * words find, which of a doctor's labels are searchable, and that no name or
 * synonym belongs to two specialties. Pure — no DB.
 *   npx tsx --tsconfig scripts/_seed/tsconfig.json scripts/test-specialty-catalog.ts
 */
import {
  GENERAL_SPECIALTY_CATALOG,
  searchSpecialties,
  specialtyCatalog,
  specialtyIdsFor,
  unsearchedSpecialties,
} from "../src/core/users/specialty-catalog";
import { termClashes } from "../src/core/lib/term-search";
import { DENTAL_DOCTOR_SPECIALTIES } from "../src/modules/dental/doctor-specialties";

let failed = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
}

// What config/modules.ts#specialtyCatalogFor(["dental"]) builds (the registry
// reaches the database, so it is not imported here).
const CATALOG = specialtyCatalog(DENTAL_DOCTOR_SPECIALTIES.map((s) => ({ ...s, id: `dental:${s.id}` })));
const first = (q: string) => searchSpecialties(q, CATALOG)[0]?.id;

console.log("the list");
check("general ids unique", new Set(GENERAL_SPECIALTY_CATALOG.map((s) => s.id)).size, GENERAL_SPECIALTY_CATALOG.length);
check("dental ids unique", new Set(DENTAL_DOCTOR_SPECIALTIES.map((s) => s.id)).size, DENTAL_DOCTOR_SPECIALTIES.length);
check("no name or synonym belongs to two specialties", termClashes(CATALOG), []);
check("the module's come first", CATALOG[0].id, "dental:general_dentist");

console.log("searchSpecialties");
check("heart", first("heart"), "general:cardiologist");
check("dil (Roman Urdu)", first("dil"), "general:cardiologist");
check("دل (Urdu)", first("دل"), "general:cardiologist");
check("a problem: chest pain", first("chest pain"), "general:cardiologist");
check("child specialist", first("child specialist"), "general:pediatrician");
check("skin", first("skin"), "general:dermatologist");
check("sugar", first("sugar"), "general:endocrinologist");
check("braces → orthodontist", first("braces"), "dental:orthodontist");
check("dentist", first("dentist"), "dental:general_dentist");
check("daant dard", first("daant dard"), "dental:general_dentist");
check("a name beats a problem", first("rct specialist"), "dental:endodontist");
check("nothing typed", searchSpecialties(" ", CATALOG), []);
check("unknown", searchSpecialties("astronaut", CATALOG), []);

console.log("a doctor's labels");
check(
  "labels map by name or synonym, each once",
  specialtyIdsFor(["Orthodontist", "braces specialist", "Heart Specialist"], CATALOG),
  ["dental:orthodontist", "general:cardiologist"],
);
check("case and punctuation do not matter", specialtyIdsFor(["ob/gyn"], CATALOG), ["general:gynecologist"]);
check("a problem is not a name", specialtyIdsFor(["Chest Pain"], CATALOG), []);
check(
  "a clinic's own name that matches nothing is not searched",
  unsearchedSpecialties(["Implantologist", "Sleep Medicine"], CATALOG),
  ["Sleep Medicine"],
);
check("every general name is searchable", unsearchedSpecialties(GENERAL_SPECIALTY_CATALOG.map((s) => s.name), CATALOG), []);

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
