/**
 * `core/users/doctor-specialties` — the one rule the staff forms and the save share.
 * A doctor's specialties are labels the desk reads when booking, so the list must come
 * out clean (no blanks, no "Pediatrician" twice in two cases) and bounded.
 */
import {
  MAX_DOCTOR_SPECIALTIES,
  formatSpecialties,
  parseDoctorSpecialties,
  specialtySuggestions,
} from "@/core/users/doctor-specialties";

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

console.log("parseDoctorSpecialties");
check("cleans, drops blanks", parseDoctorSpecialties(["  Orthodontist ", "", "Pediatric   Dentist"]), {
  specialties: ["Orthodontist", "Pediatric Dentist"],
});
check("same name twice in two cases kept once", parseDoctorSpecialties(["Pediatrician", "pediatrician"]), {
  specialties: ["Pediatrician"],
});
check("non-strings ignored (a File from FormData)", parseDoctorSpecialties([42, "Gynecologist"]), {
  specialties: ["Gynecologist"],
});
check("none is fine", parseDoctorSpecialties([]), { specialties: [] });
check("none refused when required", "error" in parseDoctorSpecialties(["  "], { required: true }), true);
check("one is enough when required", parseDoctorSpecialties(["Orthodontist"], { required: true }), { specialties: ["Orthodontist"] });
check(
  "too many refused",
  "error" in parseDoctorSpecialties(Array.from({ length: MAX_DOCTOR_SPECIALTIES + 1 }, (_, i) => `S${i}`)),
  true,
);
check("too long refused", "error" in parseDoctorSpecialties(["x".repeat(61)]), true);

console.log("formatSpecialties");
check("joins", formatSpecialties(["Orthodontist", "Implantologist"]), "Orthodontist, Implantologist");
check("empty", formatSpecialties(null), "");

console.log("specialtySuggestions");
const s = specialtySuggestions(["pediatrician", "Sleep Medicine"], ["Orthodontist"]);
check("clinic's own names first", s.slice(0, 3), ["pediatrician", "Sleep Medicine", "Orthodontist"]);
check("general name not repeated in another case", s.filter((x) => x.toLowerCase() === "pediatrician").length, 1);

if (failures) {
  console.log(`\n${failures} failed`);
  process.exit(1);
}
console.log("\nall passed");
