/**
 * Revenue shares "By visit" (owner, 2026-12-11) must add up to the page's own totals:
 * Σ doctor earned = the shares report's earned, Σ received = its net, Σ clinic kept =
 * its clinic cut — for every clinic and period. Run against a real database.
 *   npx tsx --env-file=.env.local --tsconfig scripts/_seed/tsconfig.json scripts/test-share-visits.ts
 */
import { listShareVisits } from "@/core/sales/share-visits";
import { getSharesReport } from "@/core/sales/share-report";
import { resolveSalesRange } from "@/core/sales/report";
import { db } from "@/core/db";
import { sql } from "drizzle-orm";

(async () => {
  const clinics = (await db.execute(sql`select id from clinics`)).rows.map((r) => r.id as string);
  let failures = 0;
  for (const period of ["today", "30d", "year", "all"] as const) {
    for (const c of clinics) {
      const range = resolveSalesRange(period, undefined, undefined);
      const { totals } = await listShareVisits(c, range, null);
      const rep = await getSharesReport(c, range, null);
      const earned = rep.byDoctor.reduce((s, d) => s + d.earned, 0);
      const ok =
        totals.doctorEarned === earned &&
        (rep.netTotal === null || totals.net === rep.netTotal) &&
        (rep.clinicTotal === null || totals.clinicKept === rep.clinicTotal);
      if (!ok) {
        failures++;
        console.error("MISMATCH", period, c, { visits: totals, report: { earned, net: rep.netTotal, clinic: rep.clinicTotal } });
      }
    }
  }
  console.log(failures === 0 ? `ok — ${clinics.length} clinics × 4 periods` : `${failures} mismatches`);
  process.exit(failures === 0 ? 0 : 1);
})();
