/**
 * A doctor's national identity number (PA-CL-11): the per-country checks, the mask
 * the clinic sees afterwards, and the clinic's starting country. Pure — no DB.
 *   npx tsx --tsconfig scripts/_seed/tsconfig.json scripts/test-national-id.ts
 */
import {
  countryCodeForClinic,
  describeSavedNationalId,
  maskNationalId,
  parseNationalId,
} from "../src/core/users/national-id";

let failed = 0;
function check(label: string, got: unknown, want: unknown) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) failed++;
  console.log(`  ${ok ? "ok  " : "FAIL"} ${label}${ok ? "" : ` — got ${JSON.stringify(got)}, want ${JSON.stringify(want)}`}`);
}
const isError = (r: ReturnType<typeof parseNationalId>) => "error" in r;

console.log("parseNationalId");
check("a CNIC with dashes", parseNationalId("PK", "35202-1234567-1"), { country: "PK", digits: "3520212345671" });
check("a CNIC with spaces", parseNationalId("PK", " 35202 1234567 1 "), { country: "PK", digits: "3520212345671" });
check("empty is empty, not an error", parseNationalId("PK", "  "), { empty: true });
check("a CNIC one digit short", isError(parseNationalId("PK", "352021234567")), true);
check("letters refused", isError(parseNationalId("PK", "35202-12345A7-1")), true);
check("an Emirates ID", parseNationalId("AE", "784-1985-1234567-1"), { country: "AE", digits: "784198512345671" });
check("an Emirates ID must start 784", isError(parseNationalId("AE", "785-1985-1234567-1")), true);
check("a Saudi ID starts 1 or 2", isError(parseNationalId("SA", "3012345678")), true);
check("an Iqama", parseNationalId("SA", "2012345678"), { country: "SA", digits: "2012345678" });
check("a QID", parseNationalId("QA", "28563412345"), { country: "QA", digits: "28563412345" });
check("a Kuwait Civil ID", parseNationalId("KW", "285031234567"), { country: "KW", digits: "285031234567" });
check("an older Oman Civil ID", parseNationalId("OM", "1234567"), { country: "OM", digits: "1234567" });
check("a Bahrain CPR", parseNationalId("BH", "850312345"), { country: "BH", digits: "850312345" });
check("an unknown country", isError(parseNationalId("XX", "123456789")), true);
check(
  "the message names the country and the lengths",
  parseNationalId("PK", "123"),
  { error: "A Pakistan CNIC has 13 digits; this one has 3." },
);
check(
  "Oman takes An, the Emirates keep A",
  [parseNationalId("OM", "123456"), parseNationalId("AE", "785198512345671")],
  [
    { error: "An Oman Civil ID has 7–9 digits; this one has 6." },
    { error: "A United Arab Emirates Emirates ID starts with 784." },
  ],
);

console.log("maskNationalId");
check("a CNIC keeps its area code and last three", maskNationalId("PK", "3520212345671"), "35202-*****67-1");
check("an Emirates ID shows the last four", maskNationalId("AE", "784198512345671"), "***********5671");
check("a short number keeps at least four hidden", maskNationalId("OM", "1234567"), "****567");
check("the mask never holds the middle digits", maskNationalId("PK", "3520212345671").includes("12345"), false);
check("described", describeSavedNationalId("PK", "35202-*****67-1"), "Pakistan CNIC 35202-*****67-1");
check("nothing saved", describeSavedNationalId(null, null), null);

console.log("countryCodeForClinic");
check("no country → Pakistan", countryCodeForClinic(null), "PK");
check("Pakistan", countryCodeForClinic("Pakistan"), "PK");
check("UAE", countryCodeForClinic("UAE"), "AE");
check("United Arab Emirates", countryCodeForClinic("united arab emirates"), "AE");
check("KSA", countryCodeForClinic("KSA"), "SA");
check("unknown → Pakistan", countryCodeForClinic("Narnia"), "PK");

if (failed) {
  console.log(`\n${failed} failed`);
  process.exit(1);
}
console.log("\nall passed");
