/**
 * AI file preparation for import (owner, 2026-12-13): the cleaning rules (pure) and a
 * whole run on a throwaway clinic with the AI STUBBED — nothing is sent anywhere or
 * paid for. Run:
 *   tsx --env-file=.env.local --tsconfig scripts/_seed/tsconfig.json scripts/test-import-ai-prepare.ts
 */
import { existsSync } from "node:fs";
import path from "node:path";
import { and, eq } from "drizzle-orm";
import ExcelJS from "exceljs";
import { PDFDocument } from "pdf-lib";
import { db } from "../src/core/db";
import { aiUsage, clinics, importAiRuns } from "../src/core/db/schema";
import {
  cleanMoney,
  cleanRows,
  detectDateOrder,
  outputColumns,
  outputFileName,
  toIsoDate,
} from "../src/core/admin/import/ai-prepare-rules";
import {
  createAiRun,
  deleteAiRun,
  listAiRuns,
  readAiOutput,
  runAiPrepareJob,
  type AiReader,
  type DocRead,
} from "../src/core/admin/import/ai-prepare";
import { parseCsv } from "../src/core/admin/import/parse";
import { aiOutputRowsToCheck } from "../src/core/admin/import/ai-prepare";
import { computeImportAiCost, computeServingCost, importAiRunCosts } from "../src/core/admin/cost";
import { resolveSalesRange } from "../src/core/sales/report";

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
const storagePath = (key: string) => path.resolve(process.env.STORAGE_DIR ?? "./storage", key);
const usage = { model: "claude-sonnet-5-5", inputTokens: 1000, outputTokens: 200 };

async function main() {
  console.log("Dates:");
  check("13/04 settles day-first", detectDateOrder(["03/04/2024", "13/04/2024"]), { order: "DMY", ambiguous: false });
  check("04/13 settles month-first", detectDateOrder(["04/13/2024", "03/04/2024"]), { order: "MDY", ambiguous: false });
  check("never settled = day-first, in doubt", detectDateOrder(["03/04/2024"]), { order: "DMY", ambiguous: true });
  check("03/04/24 in doubt is read day/month and warned", toIsoDate("03/04/24", "DMY", true).warning?.includes("2024-04-03"), true);
  check("04/04/2024 in doubt but the same both ways: no warning", toIsoDate("04/04/2024", "DMY", true), { value: "2024-04-04" });
  check("month-first", toIsoDate("04/13/2024", "MDY", false), { value: "2024-04-13" });
  check("15 Mar 2024", toIsoDate("15 Mar 2024", "DMY", false), { value: "2024-03-15" });
  check("March 15, 2024", toIsoDate("March 15, 2024", "DMY", false), { value: "2024-03-15" });
  check("ISO kept", toIsoDate("2024-03-15", "DMY", false), { value: "2024-03-15" });
  check("31/02 is not a date: kept and warned", toIsoDate("31/02/2024", "DMY", false).value, "31/02/2024");
  check("words kept and warned", !!toIsoDate("last Tuesday", "DMY", false).warning, true);

  console.log("Money:");
  check("Rs 1,500/-", cleanMoney("Rs 1,500/-"), { value: "1500" });
  check("PKR 2,000", cleanMoney("PKR 2,000"), { value: "2000" });
  check("(500) is a refund", cleanMoney("(500)"), { value: "-500" });
  check("paisa rounded and warned", cleanMoney("1500.60").warning?.includes("1501"), true);
  check("unreadable kept", cleanMoney("fifteen hundred").value, "fifteen hundred");

  console.log("Rows:");
  const doc = cleanRows("doctors", [
    { values: { full_name: "Dr Ayesha", password: "old-secret", username: "ayesha" }, source: "x", notes: [] },
  ]);
  check("an old password is never copied", doc[0].values.password, undefined);
  check("…and says so", doc[0].warnings.some((w) => w.includes("password was not copied")), true);
  check("a field of another kind is dropped", cleanRows("procedures", [{ values: { name: "RCT", phone: "0300" }, source: "x", notes: [] }])[0].values, { name: "RCT" });
  check("output columns end with ours", outputColumns("procedures").slice(-2), ["ai_warnings", "ai_source"]);
  check("file names in import order", [outputFileName("patients"), outputFileName("fin_payment")], ["01-patients.csv", "08-old-payment.csv"]);

  // ── A whole run, AI stubbed ──
  const [clinic] = await db.insert(clinics).values({ name: `AI PREPARE TEST ${Date.now()}` }).returning({ id: clinics.id });
  const cid = clinic.id;
  try {
    console.log("A run:");
    const csv =
      "Smile Dental — Patient Register,,,,\r\n" +
      "S.No,Patient Name,Mobile,Reg Date,Balance\r\n" +
      "1,Ayesha Khan,0300-1234567,03/04/2024,\"Rs 1,500/-\"\r\n" +
      "2,Bilal Ahmed,03211234567,15/04/2024,0\r\n" +
      "S.No,Patient Name,Mobile,Reg Date,Balance\r\n" + // header repeated on page 2
      "3,Sana Iqbal,,20/04/2024,\r\n";

    const wb = new ExcelJS.Workbook();
    const ds = wb.addWorksheet("Doctors");
    ds.addRow(["Name", "Mobile", "Speciality", "CNIC", "Password"]);
    ds.addRow(["Dr Faisal Karim", "03451234567", "Orthodontist", "35202-1111111-1", "faisal123"]);
    wb.addWorksheet("Summary").addRow(["Total patients", 3]);
    // A price list with each doctor's share in their own column.
    const pl = wb.addWorksheet("Price list");
    pl.addRow(["Treatment", "Charges", "Dr Faisal Karim", "Dr. Faisal karim (old)"]);
    pl.addRow(["Root canal", "Rs 10,000", "40%", ""]);
    pl.addRow(["Implant", "80,000", "Rs 20,000", ""]);
    const xlsx = Buffer.from(await wb.xlsx.writeBuffer());

    const pdf = await PDFDocument.create();
    for (let i = 0; i < 12; i++) pdf.addPage([200, 200]);
    const pdfBuf = Buffer.from(await pdf.save());

    const docCalls: [number, number][] = [];
    const reader: AiReader = {
      async mapSheet({ sheet, rows }) {
        if (sheet === "Summary") return { data: { headerRow: -1, tables: [], clinicDetails: [], note: "totals only" }, usage };
        if (sheet === "Price list") {
          return {
            data: {
              headerRow: 0,
              tables: [
                { entity: "procedures", columns: [{ field: "name", column: 0 }, { field: "price", column: 1 }], doctorColumns: [] },
                { entity: "doctor_procedure_shares", columns: [{ field: "procedure", column: 0 }, { field: "price", column: 1 }], doctorColumns: [{ column: 2, doctor: "Dr Faisal Karim" }, { column: 3, doctor: "Dr. Faisal karim (old)" }] },
              ],
              clinicDetails: [],
              note: "",
            },
            usage,
          };
        }
        if (sheet === null && rows[0]?.[0] === "Service") {
          // One share column, no doctor: the share is everyone's.
          return {
            data: {
              headerRow: 0,
              tables: [{ entity: "doctor_procedure_shares", columns: [{ field: "procedure", column: 0 }, { field: "share", column: 1 }], doctorColumns: [] }],
              clinicDetails: [],
              note: "",
            },
            usage,
          };
        }
        if (sheet === "Doctors") {
          return {
            data: {
              headerRow: 0,
              tables: [{ entity: "doctors", columns: [{ field: "full_name", column: 0 }, { field: "phone", column: 1 }, { field: "specialty", column: 2 }, { field: "cnic", column: 3 }, { field: "password", column: 4 }], doctorColumns: [] }],
              clinicDetails: [],
              note: "",
            },
            usage,
          };
        }
        check("the AI sees only the first rows", rows.length <= 20, true);
        return {
          data: {
            headerRow: 1,
            tables: [{ entity: "patients", columns: [{ field: "full_name", column: 1 }, { field: "phone", column: 2 }, { field: "registered_on", column: 3 }, { field: "opening_balance", column: 4 }], doctorColumns: [] }],
            clinicDetails: [{ name: "clinic_name", value: "Smile Dental" }],
            note: "",
          },
          usage,
        };
      },
      async readDocument({ firstPage, lastPage }) {
        docCalls.push([firstPage, lastPage]);
        const data: DocRead =
          firstPage === 1
            ? {
                tables: [
                  {
                    entity: "visits",
                    rows: [
                      { page: 2, values: [{ field: "patient_name", value: "Ayesha Khan" }, { field: "visit_date", value: "05/04/2024" }, { field: "diagnosis", value: "Caries 26" }], uncertain: "" },
                      { page: 3, values: [{ field: "patient_name", value: "Unknown Person" }, { field: "visit_date", value: "13/04/2024" }, { field: "diagnosis", value: "Gingivitis" }], uncertain: "the name is smudged" },
                    ],
                  },
                ],
                clinicDetails: [{ name: "phone", value: "042-1234567" }, { name: "clinic_name", value: "Not this one" }],
                notes: ["Page 4 is blank"],
              }
            : {
                tables: [
                  { entity: "fin_payment", rows: [{ page: 11, values: [{ field: "patient_name", value: "Ayesha Khan" }, { field: "amount", value: "2,000" }, { field: "payment_date", value: "13/04/2024" }], uncertain: "" }] },
                  // A doctor who is at neither the clinic nor the doctors file.
                  { entity: "doctor_procedure_shares", rows: [{ page: 12, values: [{ field: "doctor", value: "Dr Silvana Iftekhar" }, { field: "procedure", value: "Root canal" }, { field: "share", value: "70.0percentage" }], uncertain: "" }] },
                ],
                clinicDetails: [],
                notes: [],
              };
        return { data, usage };
      },
    };

    const runId = await createAiRun({
      clinicId: cid,
      actor: { id: cid, name: "AI Prepare Test" },
      files: [
        { name: "register.csv", type: "text/csv", data: Buffer.from(csv, "utf8") },
        { name: "staff.xlsx", type: "", data: xlsx },
        { name: "notes.pdf", type: "application/pdf", data: pdfBuf },
        { name: "old.xls", type: "", data: Buffer.from("x") },
        { name: "shares.csv", type: "text/csv", data: Buffer.from("Service,Doctor share\r\nScaling,30%\r\n", "utf8") },
      ],
    });
    const [before] = await db.select({ files: importAiRuns.files }).from(importAiRuns).where(and(eq(importAiRuns.clinicId, cid), eq(importAiRuns.id, runId)));
    const sourceKeys = before.files.map((f) => f.key!);
    check("sources stored", sourceKeys.every((k) => existsSync(storagePath(k))), true);

    await runAiPrepareJob(cid, runId, reader);
    const [run] = await db.select().from(importAiRuns).where(and(eq(importAiRuns.clinicId, cid), eq(importAiRuns.id, runId)));
    check("done", run.status, "done");
    check("a 12-page PDF is read ten pages at a time", docCalls, [[1, 10], [11, 12]]);
    check("outputs in import order", run.outputs.map((o) => o.entity), ["patients", "procedures", "doctors", "doctor_procedure_shares", "visits", "fin_payment"]);
    check("sources deleted from disk", sourceKeys.some((k) => existsSync(storagePath(k))), false);
    check("…and their keys forgotten", run.files.every((f) => f.key === null), true);
    check("first clinic detail found wins", [run.clinicDetails?.clinic_name, run.clinicDetails?.phone], ["Smile Dental", "042-1234567"]);
    check(".xls explained", run.notes.some((n) => n.includes("save it as .xlsx")), true);
    check("empty sheet explained", run.notes.some((n) => n.includes("Summary") && n.includes("totals only")), true);
    check("PDF notes kept", run.notes.some((n) => n.includes("Page 4 is blank")), true);
    check("tokens added up (3 sheets + 2 csv + 2 pdf parts)", [run.inputTokens, run.outputTokens], [7000, 1400]);
    const metered = await db.select({ id: aiUsage.id, runId: aiUsage.importRunId }).from(aiUsage).where(eq(aiUsage.clinicId, cid));
    check("every call metered", metered.length, 7);
    // Onboarding is OUR cost (owner, 2026-12-13): tied to the run, so serving cost skips it.
    check("…each tied to its run", metered.every((m) => m.runId === runId), true);
    const range = resolveSalesRange("30d", undefined, undefined);
    const serving = await computeServingCost(range);
    check("…not in the clinic's serving cost", serving.perClinic.some((c) => c.clinicId === cid), false);
    const onboarding = await computeImportAiCost(range);
    check("…but in the AI file preparation cost", onboarding.perClinic.find((c) => c.clinicId === cid)?.runs, 1);
    check("…and on the run", (await importAiRunCosts(cid, [runId])).has(runId), true);

    const patients = await readAiOutput(cid, runId, "patients");
    const p = parseCsv(patients!.data.toString("utf8"));
    check("all 3 patients, the repeated header skipped, the title row not a patient", p.rows.map((r) => r.full_name), ["Ayesha Khan", "Bilal Ahmed", "Sana Iqbal"]);
    check("dates as YYYY-MM-DD (13+ settles the column)", p.rows.map((r) => r.registered_on), ["2024-04-03", "2024-04-15", "2024-04-20"]);
    check("money cleaned", p.rows[0].opening_balance, "1500");
    check("where it came from", p.rows[0].ai_source, "register.csv, row 3");
    check("the file name", patients!.filename, "01-patients.csv");

    const doctors = parseCsv((await readAiOutput(cid, runId, "doctors"))!.data.toString("utf8"));
    check("the doctor's old password is not in the file", doctors.rows[0].password, "");
    check("…and the row says so", doctors.rows[0].ai_warnings.includes("password was not copied"), true);
    check("sheet named in the source", doctors.rows[0].ai_source, "staff.xlsx › Doctors, row 2");

    console.log("Doctors' shares from a price list:");
    const shares = parseCsv((await readAiOutput(cid, runId, "doctor_procedure_shares"))!.data.toString("utf8"));
    const line = (r: Record<string, string>) => `${r.doctor}|${r.procedure}|${r.share}|${r.price}`;
    check(
      "one row per doctor column and procedure, empty cells skipped; the share-for-all row given to the known doctor",
      shares.rows.map(line),
      ["Dr Faisal Karim|Root canal|40%|10000", "Dr Faisal Karim|Implant|Rs 20,000|80000", "Dr Silvana Iftekhar|Root canal|70.0percentage|", "Dr Faisal Karim|Scaling|30%|"],
    );
    check("a doctor in the doctors file and a procedure in the procedures file are not 'not found'", shares.rows.slice(0, 2).every((r) => !r.ai_warnings.includes("not found")), true);
    check("a share in rupees is worked out by the import, and said", shares.rows[1].ai_warnings.includes("Rs 20000 of Rs 80000 = 25%"), true);
    check("a share for all doctors says so", shares.rows[3].ai_warnings.includes("for all doctors"), true);
    check("…and a procedure in neither file will be skipped", shares.rows[3].ai_warnings.includes("Will be skipped: Procedure not found (Scaling) — not in the procedures file either"), true);
    check("the file name", (await readAiOutput(cid, runId, "doctor_procedure_shares"))!.filename, "05-doctor-procedure-shares.csv");
    const silvana = shares.rows.find((r) => r.doctor === "Dr Silvana Iftekhar")!;
    check("'70.0percentage' is read (no share warning)", silvana.ai_warnings.includes("Share"), false);
    check("a doctor not added yet says what to do", silvana.ai_warnings.includes("add the doctor first"), true);
    const dps = run.outputs.find((o) => o.entity === "doctor_procedure_shares")!;
    check("…and is counted apart from other skips", [dps.errors, dps.needDoctor], [2, 1]);
    // Which rows, as the downloaded file numbers them (header = row 1).
    const silvanaRow = shares.rows.indexOf(silvana) + 2;
    check("…and its row number is given", dps.rowNumbers?.needDoctor, [silvanaRow]);
    check("…the other skipped row too", dps.rowNumbers?.skip.length, 1);
    const toCheck = (await aiOutputRowsToCheck(cid, runId, "doctor_procedure_shares"))!;
    const sRow = toCheck.find((r) => r.row === silvanaRow);
    check("'Show the rows' reads the row back from the file", [sRow?.label, sRow?.skipped], ["Dr Silvana Iftekhar · Root canal", true]);

    const visits = parseCsv((await readAiOutput(cid, runId, "visits"))!.data.toString("utf8"));
    check("a patient in the patients file is not 'not found'", visits.rows[0].ai_warnings.includes("not found"), false);
    check("one in neither is, and will be skipped", visits.rows[1].ai_warnings.includes("Will be skipped: Patient not found"), true);
    check("…not in the patients file either", visits.rows[1].ai_warnings.includes("not in the patients file either"), true);
    check("a hard-to-read value is flagged", visits.rows[1].ai_warnings.includes("Hard to read: the name is smudged"), true);
    check("page number kept", visits.rows[1].ai_source, "notes.pdf, page 3");
    const vOut = run.outputs.find((o) => o.entity === "visits")!;
    check("visits counts", [vOut.rows, vOut.errors], [2, 1]);

    const pay = parseCsv((await readAiOutput(cid, runId, "fin_payment"))!.data.toString("utf8"));
    check("payment amount cleaned", pay.rows[0].amount, "2000");
    check("its patient is in the patients file: no 'not found'", pay.rows[0].ai_warnings.includes("not found"), false);

    console.log("Housekeeping:");
    const [stuck] = await db
      .insert(importAiRuns)
      .values({ clinicId: cid, status: "running", createdAt: new Date(Date.now() - 40 * 60_000) })
      .returning({ id: importAiRuns.id });
    const listed = await listAiRuns(cid);
    check("a run stuck for 40 minutes is marked failed", listed.find((r) => r.id === stuck.id)?.status, "failed");
    check("unknown kind not served", await readAiOutput(cid, runId, "users"), null);

    const outKeys = run.outputs.map((o) => o.key);
    check("delete", await deleteAiRun(cid, runId, null), true);
    check("outputs deleted from disk", outKeys.some((k) => existsSync(storagePath(k))), false);
    check("gone from the list", (await listAiRuns(cid)).some((r) => r.id === runId), false);
    check("not downloadable after delete", await readAiOutput(cid, runId, "patients"), null);

    // A key that is not set: the run fails clearly, and still deletes its sources.
    const noKey = await createAiRun({ clinicId: cid, actor: { id: cid, name: "t" }, files: [{ name: "a.csv", type: "", data: Buffer.from("a,b\r\n1,2\r\n") }] });
    const { MissingApiKeyError } = await import("../src/core/ai/prompt-runner");
    await runAiPrepareJob(cid, noKey, {
      mapSheet: async () => {
        throw new MissingApiKeyError("no key");
      },
      readDocument: async () => {
        throw new MissingApiKeyError("no key");
      },
    });
    const [nk] = await db.select().from(importAiRuns).where(and(eq(importAiRuns.clinicId, cid), eq(importAiRuns.id, noKey)));
    check("no API key: failed, saying so", [nk.status, nk.error?.includes("API key")], ["failed", true]);
    check("…its source deleted all the same", nk.files.every((f) => f.key === null), true);
  } finally {
    await db.delete(aiUsage).where(eq(aiUsage.clinicId, cid));
    await db.delete(importAiRuns).where(eq(importAiRuns.clinicId, cid));
    await db.delete(clinics).where(eq(clinics.id, cid));
  }
  console.log(failures === 0 ? "\nAll checks passed." : `\n${failures} check(s) FAILED.`);
  process.exit(failures === 0 ? 0 : 1);
}

main().catch((e) => {
  console.error(e);
  process.exit(2);
});
