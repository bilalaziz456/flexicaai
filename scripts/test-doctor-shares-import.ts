/**
 * Doctor shares by import (owner, 2026-12-13): the share reading (pure) and real
 * preview → commit → undo of the two passes on a throwaway clinic. Run:
 *   tsx --env-file=.env.local --tsconfig scripts/_seed/tsconfig.json scripts/test-doctor-shares-import.ts
 */
import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../src/core/db";
import { clinics, doctorProcedureShares, importBatches, procedures, sessions, users } from "../src/core/db/schema";
import { commitImport, previewImport, undoBatch } from "../src/core/admin/import";
import { parseSharePct } from "../src/core/admin/import/share-rows";

let failures = 0;
function check(name: string, got: unknown, want: unknown) {
  const g = JSON.stringify(got);
  const w = JSON.stringify(want);
  if (g === w) console.log(`  ✓ ${name}`);
  else {
    failures++;
    console.log(`  ✗ ${name}\n      got  ${g}\n      want ${w}`);
  }
}
const toBuf = (s: string): ArrayBuffer => new TextEncoder().encode(s).buffer as ArrayBuffer;
const actor = { id: randomUUID(), name: "Shares Import Test" };
const pct = (r: ReturnType<typeof parseSharePct>) => ("pct" in r ? r.pct : "error" in r ? "error" : "blank");

async function main() {
  console.log("Reading a share:");
  check("40", pct(parseSharePct("40")), 40);
  check("40%", pct(parseSharePct("40 %")), 40);
  check("blank", pct(parseSharePct("")), "blank");
  check("33.3% rounded", pct(parseSharePct("33.3%")), 33);
  check("70.0percentage (a clinic's PDF)", pct(parseSharePct("70.0percentage")), 70);
  check("50 percent", pct(parseSharePct("50 percent")), 50);
  check("40 %age", pct(parseSharePct("40 %age")), 40);
  check("25 pct", pct(parseSharePct("25 pct")), 25);
  check("0.0percentage", pct(parseSharePct("0.0percentage")), 0);
  check("60/40 → the first, warned", [pct(parseSharePct("60/40")), !!(parseSharePct("60/40") as { warning?: string }).warning], [60, true]);
  check("60/50 is not a split", pct(parseSharePct("60/50")), "error");
  check("Rs 1,500 of 5000 = 30%", pct(parseSharePct("Rs 1,500", "5000")), 30);
  check("1500 (over 100) of 5000 = 30%", pct(parseSharePct("1500", "5,000")), 30);
  check("Rs without a price refused", pct(parseSharePct("Rs 1500")), "error");
  check("more than the price refused", pct(parseSharePct("Rs 6000", "5000")), "error");
  check("150% refused", pct(parseSharePct("150%")), "error");
  check("words refused", pct(parseSharePct("half")), "error");

  const [clinic] = await db.insert(clinics).values({ name: `SHARES IMPORT TEST ${Date.now()}` }).returning({ id: clinics.id });
  const cid = clinic.id;
  try {
    console.log("Doctors and procedures first:");
    await commitImport(cid, "procedures", "p.csv", toBuf("name,price\r\nRoot canal,10000\r\nScaling,3000\r\nImplant,80000\r\n"), actor);
    const docs = await commitImport(
      cid,
      "doctors",
      "d.csv",
      toBuf(
        "full_name,phone,specialty,cnic,consultation_fee,consultation_share,procedure_share\r\n" +
          "Faisal Karim,03451234567,Orthodontist,35202-1111111-1,2000,50,30\r\n" +
          "Sana Iqbal,03007654321,General Dentist,35202-2222222-2,1500,,\r\n",
      ),
      actor,
    );
    check("2 doctors imported", docs.imported, 2);
    const doc = async (name: string) => {
      const [d] = await db
        .select({ id: users.id, fee: users.consultationFee, c: users.consultationSharePct, p: users.procedureSharePct })
        .from(users)
        .where(and(eq(users.clinicId, cid), eq(users.fullName, name)));
      return d;
    };
    check("the doctors file sets both shares", [(await doc("Faisal Karim")).c, (await doc("Faisal Karim")).p], [50, 30]);
    check("blank shares are 0", [(await doc("Sana Iqbal")).c, (await doc("Sana Iqbal")).p], [0, 0]);

    console.log("Doctor shares:");
    const sharesCsv =
      "doctor,cnic,phone,consultation_fee,consultation_share,procedure_share\r\n" +
      "Dr. Sana Iqbal,,,,40,25%\r\n" + // by name, fee left alone
      "Someone,35202-1111111-1,,2500,,\r\n" + // by CNIC → Faisal, fee only
      "Nobody Here,,,,10,\r\n" + // unknown
      "Sana Iqbal,,,,40,25\r\n" + // twice in the file
      "Faisal Karim,,,,,\r\n"; // nothing to change
    const sp = await previewImport(cid, "doctor_shares", "s.csv", toBuf(sharesCsv));
    check("ready 2, duplicate 1, error 2", [sp.ready, sp.duplicates, sp.errored], [2, 1, 2]);
    check("unknown doctor says 'Doctor not found'", sp.issues.some((i) => i.message.startsWith("Doctor not found (Nobody Here)")), true);
    check("a change says old → new", sp.issues.some((i) => i.message.includes("Consultation fee Rs 2000 → Rs 2500")), true);
    const sc = await commitImport(cid, "doctor_shares", "s.csv", toBuf(sharesCsv), actor);
    check("2 changed", sc.imported, 2);
    const sana = await doc("Sana Iqbal");
    check("Sana's shares set, fee untouched", [sana.fee, sana.c, sana.p], [1500, 40, 25]);
    check("Faisal's fee set, shares untouched", [(await doc("Faisal Karim")).fee, (await doc("Faisal Karim")).c], [2500, 50]);

    console.log("Doctor procedure shares:");
    const procCsv =
      "doctor,procedure,share,price\r\n" +
      "Faisal Karim,root canal,40,\r\n" +
      "Faisal Karim,Implant,\"Rs 20,000\",\r\n" + // rupees of the list price 80,000 → 25%
      "Sana Iqbal,Scaling,Rs 900,\r\n" + // of 3,000 → 30%
      "Sana Iqbal,Whitening,20,\r\n" + // not on the list
      "Faisal Karim,Root Canal,45,\r\n"; // same pair again
    const pp = await previewImport(cid, "doctor_procedure_shares", "ps.csv", toBuf(procCsv));
    check("ready 3, duplicate 1, error 1", [pp.ready, pp.duplicates, pp.errored], [3, 1, 1]);
    check("unknown procedure says 'Procedure not found'", pp.issues.some((i) => i.message.startsWith("Procedure not found (Whitening)")), true);
    check("rupees worked out and said", pp.issues.some((i) => i.message.includes("Rs 20000 of Rs 80000 = 25%")), true);
    const pc = await commitImport(cid, "doctor_procedure_shares", "ps.csv", toBuf(procCsv), actor);
    check("3 saved", pc.imported, 3);
    const overrides = async () =>
      (
        await db
          .select({ name: procedures.name, pct: doctorProcedureShares.sharePct })
          .from(doctorProcedureShares)
          .innerJoin(procedures, eq(procedures.id, doctorProcedureShares.procedureId))
          .where(eq(doctorProcedureShares.clinicId, cid))
      )
        .map((r) => `${r.name}:${r.pct}`)
        .sort();
    check("overrides", await overrides(), ["Implant:25", "Root canal:40", "Scaling:30"]);

    // A second file replaces one and adds none; Undo of IT restores the first value.
    const again = await commitImport(cid, "doctor_procedure_shares", "ps2.csv", toBuf("doctor,procedure,share\r\nFaisal Karim,Root canal,50\r\n"), actor);
    check("replaced", await overrides(), ["Implant:25", "Root canal:50", "Scaling:30"]);
    await undoBatch(cid, again.batchId, actor);
    check("undo puts 40% back", await overrides(), ["Implant:25", "Root canal:40", "Scaling:30"]);

    // Someone edits Scaling after the import; Undo of the first file leaves their edit.
    const sanaId = (await doc("Sana Iqbal")).id;
    await db.update(doctorProcedureShares).set({ sharePct: 35 }).where(and(eq(doctorProcedureShares.clinicId, cid), eq(doctorProcedureShares.doctorId, sanaId)));
    await undoBatch(cid, pc.batchId, actor);
    check("undo removes what it added, keeps a later edit", await overrides(), ["Scaling:35"]);

    await db.update(users).set({ procedureSharePct: 20 }).where(and(eq(users.clinicId, cid), eq(users.id, sanaId)));
    await undoBatch(cid, sc.batchId, actor);
    const s2 = await doc("Sana Iqbal");
    check("shares undo: restores the untouched share, keeps the edited one", [s2.c, s2.p], [0, 20]);
    check("…and Faisal's fee", (await doc("Faisal Karim")).fee, 2000);
    check("a second undo does nothing", await undoBatch(cid, sc.batchId, actor), false);
  } finally {
    const ids = (await db.select({ id: users.id }).from(users).where(eq(users.clinicId, cid))).map((r) => r.id);
    for (const id of ids) await db.delete(sessions).where(eq(sessions.userId, id));
    await db.delete(doctorProcedureShares).where(eq(doctorProcedureShares.clinicId, cid));
    await db.delete(users).where(eq(users.clinicId, cid));
    await db.delete(procedures).where(eq(procedures.clinicId, cid));
    await db.delete(importBatches).where(eq(importBatches.clinicId, cid));
    await db.delete(clinics).where(eq(clinics.id, cid));
  }
  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
