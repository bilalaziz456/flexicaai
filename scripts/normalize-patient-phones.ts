/**
 * ONE-TIME (and safe to re-run): rewrite patients' phone numbers saved before the
 * E.164 rule ("03450186111") into the form every save now writes ("+923450186111"),
 * so the patient app can find a verified number's patients across clinics with one
 * exact match (PA-ID-1, `patients_phone_idx`).
 *
 * Every number goes through `toE164` — the same rule as the forms — with the
 * clinic's country code for a number written with a trunk 0. A number the rule
 * cannot make a valid mobile is LEFT AS IT IS and listed by patient id (never the
 * number, §10): someone has to look at it, and guessing would attach a patient to a
 * stranger's phone. Trashed patients are fixed too, so a restore is findable.
 *
 * Dry run by default — prints what it would change. Add `--apply` to write:
 * `npm run db:normalize-phones -- --apply`. Run after migration 0163, on every
 * environment.
 */
import { sql } from "drizzle-orm";
import { db } from "@/core/db";
import { unscoped } from "@/core/db/tenant-guard";
import { toE164 } from "@/core/lib/phone";
import { countryCodeForClinic } from "@/core/users/national-id";

// Dialling codes for the countries a clinic can be in (core/users/national-id.ts).
const DIAL: Record<string, string> = { PK: "92", AE: "971", SA: "966", QA: "974", KW: "965", OM: "968", BH: "973" };

async function main() {
  const apply = process.argv.includes("--apply");
  await unscoped("one-time: patients' phones to E.164 across every clinic", async () => {
    const rows = (
      await db.execute(sql`
        select p.id::text id, p.clinic_id::text clinic_id, p.phone, c.country
        from patients p join clinics c on c.id = p.clinic_id
        where p.phone is not null and p.phone !~ '^[+][0-9]{8,15}$'`)
    ).rows as { id: string; clinic_id: string; phone: string; country: string | null }[];

    let fixed = 0;
    let emptied = 0;
    const invalid: string[] = [];
    for (const r of rows) {
      const cc = DIAL[countryCodeForClinic(r.country)] ?? "92";
      const { phone, valid } = toE164(r.phone, cc);
      if (phone === null) {
        // Only spaces or punctuation: there was never a number here.
        if (apply) await db.execute(sql`update patients set phone = null where id = ${r.id}::uuid`);
        emptied++;
      } else if (valid) {
        if (apply) await db.execute(sql`update patients set phone = ${phone} where id = ${r.id}::uuid`);
        fixed++;
      } else {
        invalid.push(`${r.clinic_id.slice(0, 8)} / patient ${r.id}`);
      }
    }
    console.log(`${apply ? "Changed" : "Would change"}: ${fixed} number(s) to +country form, ${emptied} blank one(s) to empty.`);
    if (invalid.length) {
      console.log(`Left as they are — not a valid mobile, please check by hand (${invalid.length}):`);
      for (const line of invalid) console.log(`  clinic ${line}`);
    }
    if (!apply && fixed + emptied > 0) console.log("Dry run. Add --apply to write.");
  });
  process.exit(0);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
