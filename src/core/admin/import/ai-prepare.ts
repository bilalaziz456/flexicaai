import "server-only";

import { desc, eq, inArray, lt } from "drizzle-orm";
import { PDFDocument } from "pdf-lib";
import { db } from "@/core/db";
import { importAiRuns, procedures, users } from "@/core/db/schema";
import { matchName } from "./share-rows";
import { byClinic, notDeleted } from "@/core/db/tenant";
import { newDeleteGroup, softDeleteValues } from "@/core/db/soft-delete";
import { deleteFileByKey, readFileByKey, saveClinicFile } from "@/core/integrations/storage";
import {
  MissingApiKeyError,
  runStructuredPrompt,
  type ClaudeUsage,
  type PromptPart,
} from "@/core/ai/prompt-runner";
import { recordClaudeUsage } from "@/core/ai/usage";
import { report } from "@/core/observability";
import { FIELDS } from "./fields";
import { csvMatrix, parseCsv, xlsxSheets } from "./parse";
import { IMPORT_TEMPLATES } from "./templates";
import { previewImport } from "./index";
import {
  AI_ENTITIES,
  ALL_FIELD_KEYS,
  CLINIC_DETAIL_KEYS,
  IMPORT_ORDER,
  cleanRows,
  expandAllDoctors,
  isDoctorNotFound,
  isPatientNotFound,
  isProcedureNotFound,
  shareChecks,
  outputCsv,
  outputFileName,
  referenceIndex,
  validationCsv,
  type AiEntity,
  type CleanRow,
  type FoundRow,
} from "./ai-prepare-rules";

/**
 * AI file preparation (owner, 2026-12-13) — the super admin or the clinic's account
 * manager uploads whatever a new clinic handed over (PDF, CSV, Excel, photos of a
 * register) and gets back one CSV per kind of record, in the Import page's own
 * template, each row carrying the Import page's own warnings. NOTHING here writes
 * clinic data: the files are checked, corrected and imported by a person through the
 * normal Import page, so the AI can never put a wrong row straight into a record.
 *
 * WHY the AI does so little on spreadsheets: a sheet of 20,000 patients would cost a
 * fortune to send row by row and the model would eventually drop or alter one. It
 * sees the first rows only, says which row is the header and which column is which
 * field, and code copies EVERY row. A PDF or a photo has no columns to point at, so
 * there it copies the rows itself — verbatim, ten pages at a time, page-numbered.
 *
 * Patient data leaves the server here (to Anthropic); ADR-040 records the decision.
 * Sources are deleted as soon as they are read, outputs after 30 days or on Delete.
 * docs/import-plan.md §10.
 */

export const AI_PREPARE_MAX_BYTES = 25 * 1024 * 1024; // = nginx client_max_body_size
export const AI_PREPARE_MAX_FILES = 10;
const PDF_PAGES_PER_CALL = 10;
const MAX_PDF_PAGES = 200; // per run — bounds what one upload can spend
const SAMPLE_ROWS = 20;
const STALL_MINUTES = 30;
export const AI_OUTPUT_DAYS = 30;

type Kind = "sheet" | "pdf" | "image";
const IMAGE_TYPES = { jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", webp: "image/webp" } as const;

export function aiFileKind(name: string): Kind | null {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "csv" || ext === "xlsx" || ext === "xls") return "sheet";
  if (ext === "pdf") return "pdf";
  if (ext in IMAGE_TYPES) return "image";
  return null;
}

// ── What the AI is asked, and the shape it must answer in ──────────────────────

const ENTITY_HELP: Record<AiEntity, string> = {
  patients: "patients — one row per patient (the patient list / register)",
  doctors: "doctors — one row per doctor working at the clinic",
  procedures: "procedures — the clinic's price list of treatments and services",
  doctor_shares:
    "doctor_shares — a doctor's consultation fee, their share of the consultation fee, and their share of ALL procedures (\"Dr X gets 30% of treatments\")",
  doctor_procedure_shares:
    "doctor_procedure_shares — a doctor's share of ONE procedure (\"Dr X: RCT 40%\"); one row per doctor and procedure. A share given for a procedure without naming a doctor is a row with no doctor fields",
  visits: "visits — what was found and done at a patient's visit (clinical notes)",
  fin_invoice: "fin_invoice — old bills / invoices issued to patients",
  fin_payment: "fin_payment — money received from patients (receipts); a refund is a negative amount",
  fin_expense: "fin_expense — the clinic's own expenses (rent, salaries, supplies)",
  fin_payout: "fin_payout — money the clinic paid to its doctors (their share)",
};

const SYSTEM = `You help move a medical clinic's old records into new clinic software. You are shown one file, or part of one, that the clinic handed over.

The kinds of record, and the fields each one has (field key: meaning):
${AI_ENTITIES.map((e) => `\n${ENTITY_HELP[e]}\n${FIELDS[e].map((f) => `  ${f.key}: ${f.label}`).join("\n")}`).join("\n")}

Rules — these matter more than anything else:
- Never invent, correct, complete, translate or reformat a value. Copy it exactly as it is written, dates and amounts included ("03/04/24", "Rs 1,500/-"). The software cleans them up itself and shows a person what it changed.
- A field that is not in the file is left out, never guessed. A patient's age is not a date of birth; a bill's total is not a payment unless the file says it was paid.
- Skip headings, totals, subtotals, page footers and blank lines; they are not records.
- Where a value is hard to read (handwriting, a smudge, a cut-off cell), copy your best reading and say so in "uncertain".
- Use each field only for its own kind of record.
- A doctor's share is copied as written — "40%", "Rs 1,500", "60/40" — never worked out. A price list that also shows doctors' shares holds procedures AND doctor_procedure_shares.`;

const fieldEnum = { type: "string", enum: ALL_FIELD_KEYS };
const entityEnum = { type: "string", enum: [...AI_ENTITIES] };
const clinicDetailsSchema = {
  type: "array",
  items: {
    type: "object",
    additionalProperties: false,
    required: ["name", "value"],
    properties: { name: { type: "string", enum: [...CLINIC_DETAIL_KEYS] }, value: { type: "string" } },
  },
};

const SHEET_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["headerRow", "tables", "clinicDetails", "note"],
  properties: {
    headerRow: { type: "integer" },
    tables: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["entity", "columns", "doctorColumns"],
        properties: {
          entity: entityEnum,
          // A price list with one share column PER DOCTOR (headed with the doctor's
          // name): each such column, and the doctor as its heading writes them.
          doctorColumns: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["column", "doctor"],
              properties: { column: { type: "integer" }, doctor: { type: "string" } },
            },
          },
          columns: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["field", "column"],
              properties: { field: fieldEnum, column: { type: "integer" } },
            },
          },
        },
      },
    },
    clinicDetails: clinicDetailsSchema,
    note: { type: "string" },
  },
};

const DOC_SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["tables", "clinicDetails", "notes"],
  properties: {
    tables: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["entity", "rows"],
        properties: {
          entity: entityEnum,
          rows: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["page", "values", "uncertain"],
              properties: {
                page: { type: "integer" },
                values: {
                  type: "array",
                  items: {
                    type: "object",
                    additionalProperties: false,
                    required: ["field", "value"],
                    properties: { field: fieldEnum, value: { type: "string" } },
                  },
                },
                uncertain: { type: "string" },
              },
            },
          },
        },
      },
    },
    clinicDetails: clinicDetailsSchema,
    notes: { type: "array", items: { type: "string" } },
  },
};

export type SheetMap = {
  headerRow: number;
  tables: { entity: AiEntity; columns: { field: string; column: number }[]; doctorColumns: { column: number; doctor: string }[] }[];
  clinicDetails: { name: string; value: string }[];
  note: string;
};
export type DocRead = {
  tables: { entity: AiEntity; rows: { page: number; values: { field: string; value: string }[]; uncertain: string }[] }[];
  clinicDetails: { name: string; value: string }[];
  notes: string[];
};

/** The AI calls, injectable so the job is tested without spending anything. */
export type AiReader = {
  mapSheet(input: { file: string; sheet: string | null; rows: string[][] }): Promise<{ data: SheetMap; usage: ClaudeUsage }>;
  readDocument(input: { file: string; part: PromptPart; firstPage: number; lastPage: number }): Promise<{ data: DocRead; usage: ClaudeUsage }>;
};

const clip = (s: string) => (s.length > 80 ? `${s.slice(0, 80)}…` : s);

export const claudeReader: AiReader = {
  mapSheet: ({ file, sheet, rows }) =>
    runStructuredPrompt<SheetMap>({
      system: SYSTEM,
      schema: SHEET_SCHEMA,
      parts: [
        {
          kind: "text",
          text: `File "${file}"${sheet ? `, sheet "${sheet}"` : ""}. Its first ${rows.length} rows, each as its row number and its cells by column number (0 = first column):

${rows.map((r, i) => `row ${i}: ${JSON.stringify(Object.fromEntries(r.map((c, j) => [j, clip(c)]).filter(([, c]) => c !== "")))}`).join("\n")}

Say which row is the header row (-1 if there is none), and for each kind of record this sheet holds, which column number holds each of its fields. A sheet can hold more than one kind — a bill register that also shows the amount received holds bills AND payments; a price list that shows doctors' shares holds procedures AND doctor_procedure_shares; give each. For doctor_procedure_shares: map "procedure" (and "price" if there is one); if each doctor has their own share column, list those columns in doctorColumns with the doctor's name as the heading writes it; if there is a doctor column, map "doctor" and "share"; if there is one share column and no doctor, map "share" only. Every other table gets an empty doctorColumns. A sheet that holds no records (a summary, a chart, notes) gets no tables, and "note" says why in a few words. If the sheet names the clinic itself (its name, phone, address…), put that in clinicDetails.`,
        },
      ],
    }),
  readDocument: ({ file, part, firstPage, lastPage }) =>
    runStructuredPrompt<DocRead>({
      system: SYSTEM,
      schema: DOC_SCHEMA,
      parts: [
        part,
        {
          kind: "text",
          text: `This is "${file}"${part.kind === "pdf" ? `, pages ${firstPage} to ${lastPage} of the file` : ""}. Copy every record in it into the kinds above, one row per record. Give each row the page number it is on (counted in the whole file, so the first page shown is page ${firstPage}). In "notes", list any page or part you could not read, and anything a person should know (a scanned page, a column cut off). If the clinic's own details are printed (a letterhead: its name, phone, address…), put them in clinicDetails.`,
        },
      ],
    }),
};

// ── Starting a run (the upload route) ─────────────────────────────────────────

export async function createAiRun(args: {
  clinicId: string;
  actor: { id: string; name: string };
  files: { name: string; type: string; data: Buffer }[];
}): Promise<string> {
  const files = [];
  for (const f of args.files) {
    const ext = f.name.toLowerCase().split(".").pop() ?? "bin";
    const key = await saveClinicFile(args.clinicId, "import-ai", f.data, ext);
    files.push({ name: f.name.slice(0, 200), size: f.data.length, type: f.type.slice(0, 100), key });
  }
  const [row] = await db
    .insert(importAiRuns)
    .values({ clinicId: args.clinicId, status: "queued", files, createdBy: args.actor.id, createdByName: args.actor.name })
    .returning({ id: importAiRuns.id });
  return row.id;
}

// ── The job ───────────────────────────────────────────────────────────────────

type Found = Map<AiEntity, FoundRow[]>;

function addFound(found: Found, entity: AiEntity, row: FoundRow) {
  if (!AI_ENTITIES.includes(entity)) return;
  const list = found.get(entity) ?? [];
  list.push(row);
  found.set(entity, list);
}

function keepDetails(into: Record<string, string>, details: { name: string; value: string }[]) {
  for (const d of details) {
    const v = d.value.trim().slice(0, 300);
    if (v && !into[d.name] && (CLINIC_DETAIL_KEYS as readonly string[]).includes(d.name)) into[d.name] = v;
  }
}

/** A spreadsheet: the AI maps the first rows; code copies every row. */
async function readSheet(
  reader: AiReader,
  file: string,
  sheet: string | null,
  matrix: string[][],
  found: Found,
  notes: string[],
  details: Record<string, string>,
  spend: (u: ClaudeUsage) => Promise<void>,
) {
  const label = sheet ? `${file} › ${sheet}` : file;
  if (matrix.length === 0) return;
  const { data, usage } = await reader.mapSheet({ file, sheet, rows: matrix.slice(0, SAMPLE_ROWS) });
  await spend(usage);
  keepDetails(details, data.clinicDetails);
  if (data.tables.length === 0) {
    notes.push(`${label}: no records found${data.note ? ` — ${data.note}` : ""}`);
    return;
  }
  const header = data.headerRow >= 0 && data.headerRow < matrix.length ? data.headerRow : -1;
  const headerCells = header >= 0 ? matrix[header].map((c) => c.trim().toLowerCase()) : [];
  for (const t of data.tables) {
    const own = new Set(FIELDS[t.entity]?.map((f) => f.key) ?? []);
    const cols = t.columns.filter((c) => own.has(c.field) && c.column >= 0);
    // One share column per doctor: each cell becomes that doctor's row for the procedure.
    const perDoctor = t.entity === "doctor_procedure_shares" ? (t.doctorColumns ?? []).filter((d) => d.column >= 0 && d.doctor.trim()) : [];
    const namesDoctor = cols.some((c) => c.field === "doctor" || c.field === "cnic" || c.field === "phone");
    if (cols.length === 0 && perDoctor.length === 0) continue;
    let count = 0;
    for (let r = header + 1; r < matrix.length; r++) {
      const cells = matrix[r];
      // A header repeated down the sheet (printed page by page) is not a record.
      if (headerCells.length && cols.every((c) => (cells[c.column] ?? "").trim().toLowerCase() === headerCells[c.column])) continue;
      const values: Record<string, string> = {};
      for (const c of cols) {
        const v = (cells[c.column] ?? "").trim();
        // Two columns for one field (first + last name) are joined, in sheet order.
        if (v) values[c.field] = values[c.field] ? `${values[c.field]} ${v}` : v;
      }
      if (perDoctor.length) {
        if (!values.procedure) continue;
        for (const d of perDoctor) {
          const share = (cells[d.column] ?? "").trim();
          if (!share) continue;
          addFound(found, t.entity, { values: { ...values, doctor: d.doctor.trim(), share }, source: `${label}, row ${r + 1}`, notes: [] });
          count++;
        }
        continue;
      }
      if (Object.keys(values).length === 0) continue;
      const allDoctors = t.entity === "doctor_procedure_shares" && !namesDoctor;
      addFound(found, t.entity, { values, source: `${label}, row ${r + 1}`, notes: [], allDoctors });
      count++;
    }
    if (count === 0) notes.push(`${label}: looked like ${t.entity} but had no rows`);
  }
}

/** A PDF: the AI copies the rows itself, ten pages at a time. */
async function readPdf(
  reader: AiReader,
  file: string,
  buf: Buffer,
  pageBudget: { left: number },
  found: Found,
  notes: string[],
  details: Record<string, string>,
  spend: (u: ClaudeUsage) => Promise<void>,
) {
  let pdf: PDFDocument;
  try {
    pdf = await PDFDocument.load(buf);
  } catch {
    notes.push(`${file}: could not be opened — it may be password-protected or damaged`);
    return;
  }
  const total = pdf.getPageCount();
  const pages = Math.min(total, pageBudget.left);
  if (pages < total) notes.push(`${file}: only the first ${pages} of ${total} pages were read (${MAX_PDF_PAGES} pages per upload) — upload the rest separately`);
  pageBudget.left -= pages;
  for (let start = 0; start < pages; start += PDF_PAGES_PER_CALL) {
    const end = Math.min(pages, start + PDF_PAGES_PER_CALL);
    const part = await PDFDocument.create();
    const copied = await part.copyPages(pdf, Array.from({ length: end - start }, (_, i) => start + i));
    copied.forEach((p) => part.addPage(p));
    const base64 = Buffer.from(await part.save()).toString("base64");
    try {
      const { data, usage } = await reader.readDocument({ file, part: { kind: "pdf", base64, title: file }, firstPage: start + 1, lastPage: end });
      await spend(usage);
      takeDocument(data, file, found, notes, details);
    } catch (e) {
      if (e instanceof MissingApiKeyError) throw e;
      report(e, { op: "import.aiPrepare.pdfPart", ids: { start } });
      notes.push(`${file}: pages ${start + 1}–${end} could not be read — upload them again`);
    }
  }
}

function takeDocument(data: DocRead, file: string, found: Found, notes: string[], details: Record<string, string>) {
  keepDetails(details, data.clinicDetails);
  for (const n of data.notes) if (n.trim()) notes.push(`${file}: ${n.trim().slice(0, 300)}`);
  for (const t of data.tables) {
    const own = new Set(FIELDS[t.entity]?.map((f) => f.key) ?? []);
    for (const r of t.rows) {
      const values: Record<string, string> = {};
      for (const v of r.values) if (own.has(v.field) && v.value.trim()) values[v.field] = v.value.trim();
      if (Object.keys(values).length === 0) continue;
      const uncertain = r.uncertain.trim();
      addFound(found, t.entity, {
        values,
        source: `${file}${r.page > 0 ? `, page ${r.page}` : ""}`,
        notes: uncertain ? [`Hard to read: ${uncertain.slice(0, 200)}`] : [],
        allDoctors: t.entity === "doctor_procedure_shares" && !values.doctor && !values.cnic && !values.phone,
      });
    }
  }
}

type Output = {
  entity: string;
  key: string;
  rows: number;
  errors: number;
  duplicates: number;
  warnings: number;
  /** Of `errors`: rows refused ONLY because their doctor is not at the clinic yet —
   *  fixed by adding the doctor, not by editing the row. Absent on older runs. */
  needDoctor?: number;
  /** WHICH rows, as the downloaded file's row numbers (the header is row 1, so the
   *  first record is row 2 — what Excel shows). Absent on older runs (owner,
   *  2026-12-13: "it does not say which row to check"). */
  rowNumbers?: { check: number[]; skip: number[]; needDoctor: number[]; duplicate: number[] };
};

/** Clean, check with the Import page's own validators, and write one CSV per kind. */
async function writeOutputs(clinicId: string, found: Found): Promise<Output[]> {
  const shared = found.get("doctor_procedure_shares");
  if (shared?.some((r) => r.allDoctors)) {
    const atClinic = await db
      .select({ prefix: users.prefix, fullName: users.fullName })
      .from(users)
      .where(byClinic(users.clinicId, clinicId, notDeleted(users.deletedAt), eq(users.role, "doctor")));
    const names = [
      ...(found.get("doctors") ?? []).map((d) => d.values.full_name ?? ""),
      ...atClinic.map((d) => [d.prefix, d.fullName].filter(Boolean).join(" ")),
    ];
    found.set("doctor_procedure_shares", expandAllDoctors(shared, names));
  }
  const cleaned = new Map<AiEntity, CleanRow[]>();
  for (const e of IMPORT_ORDER) {
    const rows = found.get(e);
    if (rows?.length) cleaned.set(e, cleanRows(e, rows));
  }
  const refs = referenceIndex(cleaned.get("patients") ?? [], cleaned.get("doctors") ?? [], cleaned.get("procedures") ?? []);

  // Procedure prices and names, from the prepared file then the clinic's list — for a
  // share in rupees, and for a share whose procedure is in neither.
  const priceByName = new Map<string, string>();
  for (const p of cleaned.get("procedures") ?? []) {
    const k = matchName(p.values.name ?? "");
    if (k && p.values.price && !priceByName.has(k)) priceByName.set(k, p.values.price);
  }
  const clinicProcs = new Set<string>();
  if (cleaned.has("doctor_procedure_shares")) {
    const rows = await db
      .select({ name: procedures.name, price: procedures.price })
      .from(procedures)
      .where(byClinic(procedures.clinicId, clinicId, notDeleted(procedures.deletedAt)));
    for (const r of rows) {
      const k = matchName(r.name);
      clinicProcs.add(k);
      if (!priceByName.has(k) && r.price > 0) priceByName.set(k, String(r.price));
    }
  }
  const priceOf = (name: string) => priceByName.get(matchName(name)) ?? "";

  const outputs: Output[] = [];
  for (const [entity, rows] of cleaned) {
    const buf = new TextEncoder().encode(validationCsv(entity, rows)).buffer as ArrayBuffer;
    const preview = await previewImport(clinicId, entity, "prepared.csv", buf, null, { allIssues: true });
    const extra = new Map<number, string[]>();
    const errorRows = new Set<number>();
    const doctorMissing = new Set<number>();
    const otherError = new Set<number>();
    const duplicateRows = new Set<number>();
    const add = (i: number, level: "error" | "warning", message: string, missingDoctor = false) => {
      const msg = level === "error" ? `Will be skipped: ${message}` : message;
      const list = extra.get(i) ?? [];
      if (!list.includes(msg)) extra.set(i, [...list, msg]);
      if (level === "error") {
        errorRows.add(i);
        (missingDoctor ? doctorMissing : otherError).add(i);
      }
    };
    // The share and procedure checks the validator does not reach before the doctor exists.
    rows.forEach((r, i) => {
      for (const c of shareChecks(entity, r.values, priceOf)) add(i, c.level, c.message);
      if (entity === "doctor_procedure_shares") {
        const name = (r.values.procedure ?? "").trim();
        if (name && !refs.hasProcedure(name) && !clinicProcs.has(matchName(name))) {
          add(i, "error", `Procedure not found (${name}) — not in the procedures file either`);
        }
      }
    });
    for (const issue of preview.issues) {
      const i = issue.row - 2; // +2 in the validators: 1-based rows + the header line
      if (i < 0 || i >= rows.length) continue;
      if (issue.duplicate) duplicateRows.add(i);
      let msg = issue.message;
      let missingDoctor = false;
      // Not in the clinic YET is not a problem when it is in the files being prepared —
      // it will be, once those are imported first.
      if (isPatientNotFound(msg)) {
        if (refs.hasPatient(rows[i].values)) continue;
        msg = `${msg} — not in the patients file either`;
      } else if (isDoctorNotFound(msg)) {
        if (refs.hasDoctor(rows[i].values)) continue;
        missingDoctor = true;
        msg = `${msg} — not at the clinic and not in a doctors file: add the doctor first (Team or a Doctors file), then import this row`;
      } else if (isProcedureNotFound(msg)) {
        if (refs.hasProcedure(rows[i].values.procedure ?? "")) continue;
        msg = msg.replace(" — import the Procedures file first", "") + " — not in the procedures file either";
      }
      add(i, issue.level, msg, missingDoctor);
    }
    const csv = outputCsv(entity, rows, extra);
    const key = await saveClinicFile(clinicId, "import-ai", Buffer.from(csv, "utf8"), "csv");
    // A row already in the clinic is counted once, as that — not also "to check".
    const checkIdx = rows
      .map((r, i) => i)
      .filter((i) => !errorRows.has(i) && !duplicateRows.has(i) && (rows[i].warnings.length > 0 || (extra.get(i)?.length ?? 0) > 0));
    const needDoctorIdx = [...doctorMissing].filter((i) => !otherError.has(i));
    const fileRow = (list: Iterable<number>) => [...list].sort((a, b) => a - b).map((i) => i + 2);
    outputs.push({
      entity,
      key,
      rows: rows.length,
      errors: errorRows.size,
      duplicates: preview.duplicates,
      warnings: checkIdx.length,
      needDoctor: needDoctorIdx.length,
      rowNumbers: {
        check: fileRow(checkIdx),
        skip: fileRow(otherError),
        needDoctor: fileRow(needDoctorIdx),
        duplicate: fileRow([...duplicateRows].filter((i) => !errorRows.has(i))),
      },
    });
  }
  return outputs;
}

/**
 * Run one upload. Never throws: every outcome lands on the row, and the sources are
 * deleted whatever happens — patient files are not kept "in case".
 */
export async function runAiPrepareJob(clinicId: string, runId: string, reader: AiReader = claudeReader): Promise<void> {
  const claimed = await db
    .update(importAiRuns)
    .set({ status: "running", startedAt: new Date() })
    .where(byClinic(importAiRuns.clinicId, clinicId, eq(importAiRuns.id, runId), eq(importAiRuns.status, "queued")))
    .returning({ files: importAiRuns.files });
  if (claimed.length === 0) return; // already taken, or deleted
  const files = claimed[0].files;

  const found: Found = new Map();
  const notes: string[] = [];
  const details: Record<string, string> = {};
  let inputTokens = 0;
  let outputTokens = 0;
  const spend = async (u: ClaudeUsage) => {
    inputTokens += u.inputTokens;
    outputTokens += u.outputTokens;
    await recordClaudeUsage({ clinicId, importRunId: runId, usage: u, op: "import.aiPrepare.usage" });
  };
  const pageBudget = { left: MAX_PDF_PAGES };

  try {
    for (const f of files) {
      if (!f.key) continue;
      const kind = aiFileKind(f.name);
      try {
        const buf = await readFileByKey(f.key);
        const ext = f.name.toLowerCase().split(".").pop();
        if (kind === "sheet" && ext === "xls") {
          notes.push(`${f.name}: the old .xls format cannot be read — open it in Excel and save it as .xlsx`);
        } else if (kind === "sheet" && ext === "xlsx") {
          const ab = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer;
          for (const s of await xlsxSheets(ab)) await readSheet(reader, f.name, s.sheet, s.matrix, found, notes, details, spend);
        } else if (kind === "sheet") {
          await readSheet(reader, f.name, null, csvMatrix(buf.toString("utf8")), found, notes, details, spend);
        } else if (kind === "pdf") {
          await readPdf(reader, f.name, buf, pageBudget, found, notes, details, spend);
        } else if (kind === "image") {
          const mediaType = IMAGE_TYPES[ext as keyof typeof IMAGE_TYPES];
          const { data, usage } = await reader.readDocument({
            file: f.name,
            part: { kind: "image", base64: buf.toString("base64"), mediaType },
            firstPage: 1,
            lastPage: 1,
          });
          await spend(usage);
          takeDocument(data, f.name, found, notes, details);
        } else {
          notes.push(`${f.name}: not a PDF, CSV, Excel or picture — skipped`);
        }
      } catch (e) {
        if (e instanceof MissingApiKeyError) throw e;
        report(e, { op: "import.aiPrepare.file", clinicId, ids: { runId } });
        notes.push(`${f.name}: could not be read — try uploading it again`);
      }
    }

    const outputs = await writeOutputs(clinicId, found);
    await db
      .update(importAiRuns)
      .set({
        status: outputs.length ? "done" : "failed",
        outputs,
        notes: notes.slice(0, 200),
        clinicDetails: Object.keys(details).length ? details : null,
        error: outputs.length ? null : "No records were found in these files.",
        inputTokens,
        outputTokens,
        finishedAt: new Date(),
      })
      .where(byClinic(importAiRuns.clinicId, clinicId, eq(importAiRuns.id, runId)));
  } catch (e) {
    const missingKey = e instanceof MissingApiKeyError;
    if (!missingKey) report(e, { op: "import.aiPrepare", clinicId, ids: { runId } });
    await db
      .update(importAiRuns)
      .set({
        status: "failed",
        notes: notes.slice(0, 200),
        error: missingKey ? "The AI is not set up on this server yet (no Anthropic API key)." : "Something went wrong while reading the files. Try again.",
        inputTokens,
        outputTokens,
        finishedAt: new Date(),
      })
      .where(byClinic(importAiRuns.clinicId, clinicId, eq(importAiRuns.id, runId)))
      .catch((err) => report(err, { op: "import.aiPrepare.fail", clinicId, ids: { runId } }));
  } finally {
    await forgetSources(clinicId, runId, files);
  }
}

/** Delete the uploaded files and drop their keys — the run keeps only names and sizes. */
async function forgetSources(clinicId: string, runId: string, files: { name: string; size: number; type: string; key: string | null }[]) {
  for (const f of files) if (f.key) await deleteFileByKey(f.key);
  await db
    .update(importAiRuns)
    .set({ files: files.map((f) => ({ ...f, key: null })) })
    .where(byClinic(importAiRuns.clinicId, clinicId, eq(importAiRuns.id, runId)))
    .catch((e) => report(e, { op: "import.aiPrepare.forgetSources", clinicId, ids: { runId } }));
}

// ── Listing, downloading, deleting ────────────────────────────────────────────

export type AiRunRow = {
  id: string;
  status: string;
  files: { name: string; size: number }[];
  outputs: Output[];
  clinicDetails: Record<string, string> | null;
  notes: string[];
  error: string | null;
  createdByName: string | null;
  createdAt: Date;
  finishedAt: Date | null;
};

/**
 * The clinic's runs, newest first. Housekeeping happens here, lazily, rather than in a
 * cron: a run whose process died is marked failed after 30 minutes (its sources
 * deleted), and a finished run's files are deleted after 30 days.
 */
export async function listAiRuns(clinicId: string): Promise<AiRunRow[]> {
  const stallCutoff = new Date(Date.now() - STALL_MINUTES * 60_000);
  const stalled = await db
    .update(importAiRuns)
    .set({ status: "failed", error: "Stopped before it finished. Try again.", finishedAt: new Date() })
    .where(
      byClinic(
        importAiRuns.clinicId,
        clinicId,
        notDeleted(importAiRuns.deletedAt),
        inArray(importAiRuns.status, ["queued", "running"]),
        lt(importAiRuns.createdAt, stallCutoff),
      ),
    )
    .returning({ id: importAiRuns.id, files: importAiRuns.files });
  for (const s of stalled) await forgetSources(clinicId, s.id, s.files);

  const expiry = new Date(Date.now() - AI_OUTPUT_DAYS * 86_400_000);
  const expired = await db
    .select({ id: importAiRuns.id })
    .from(importAiRuns)
    .where(
      byClinic(
        importAiRuns.clinicId,
        clinicId,
        notDeleted(importAiRuns.deletedAt),
        lt(importAiRuns.createdAt, expiry),
      ),
    );
  for (const e of expired) await deleteAiRun(clinicId, e.id, null);

  const rows = await db
    .select()
    .from(importAiRuns)
    .where(byClinic(importAiRuns.clinicId, clinicId, notDeleted(importAiRuns.deletedAt)))
    .orderBy(desc(importAiRuns.createdAt))
    .limit(20);
  return rows.map((r) => ({
    id: r.id,
    status: r.status,
    files: r.files.map((f) => ({ name: f.name, size: f.size })),
    outputs: r.outputs,
    clinicDetails: r.clinicDetails ?? null,
    notes: r.notes,
    error: r.error,
    createdByName: r.createdByName,
    createdAt: r.createdAt,
    finishedAt: r.finishedAt,
  }));
}

/** One prepared file, for the download route. */
export async function readAiOutput(
  clinicId: string,
  runId: string,
  entity: string,
): Promise<{ data: Buffer; filename: string; rows: number } | null> {
  const [run] = await db
    .select({ outputs: importAiRuns.outputs, status: importAiRuns.status })
    .from(importAiRuns)
    .where(byClinic(importAiRuns.clinicId, clinicId, eq(importAiRuns.id, runId), notDeleted(importAiRuns.deletedAt)));
  const out = run?.outputs.find((o) => o.entity === entity);
  if (!out || !(AI_ENTITIES as readonly string[]).includes(entity)) return null;
  return { data: await readFileByKey(out.key), filename: outputFileName(entity as AiEntity), rows: out.rows };
}

export type AiOutputRow = { row: number; label: string; warnings: string[]; skipped: boolean };

/**
 * The rows of a prepared file that carry a warning — read back from the file itself,
 * so a run prepared before row numbers were stored shows them too (owner, 2026-12-13:
 * "where should I check?"). `row` is the file's row number as Excel shows it (header =
 * row 1). Nothing is stored: the file is the only copy, and it goes after 30 days.
 */
export async function aiOutputRowsToCheck(clinicId: string, runId: string, entity: string): Promise<AiOutputRow[] | null> {
  const out = await readAiOutput(clinicId, runId, entity);
  if (!out) return null;
  const { rows } = parseCsv(out.data.toString("utf8").replace(/^\uFEFF/, ""));
  const cols = IMPORT_TEMPLATES[entity as AiEntity].columns;
  // What names the row: the first two filled template columns ("Dr Erum Shah · ECHO").
  const labelOf = (r: Record<string, string>) =>
    cols
      .map((c) => (r[c] ?? "").trim())
      .filter(Boolean)
      .slice(0, 2)
      .join(" · ");
  const found: AiOutputRow[] = [];
  rows.forEach((r, i) => {
    const w = (r.ai_warnings ?? "").trim();
    if (!w) return;
    const warnings = w.split(" | ").map((x) => x.trim()).filter(Boolean);
    found.push({ row: i + 2, label: labelOf(r), warnings, skipped: warnings.some((x) => x.startsWith("Will be skipped")) });
  });
  return found;
}

/**
 * Delete a run: its files go for good (they hold patient data and are only a working
 * copy — the clinic's real records are whatever gets imported), the row is soft-deleted
 * so the history of who prepared what stays.
 */
export async function deleteAiRun(clinicId: string, runId: string, actorId: string | null): Promise<boolean> {
  const [run] = await db
    .select({ outputs: importAiRuns.outputs, files: importAiRuns.files, status: importAiRuns.status })
    .from(importAiRuns)
    .where(byClinic(importAiRuns.clinicId, clinicId, eq(importAiRuns.id, runId), notDeleted(importAiRuns.deletedAt)));
  if (!run) return false;
  // A run still reading is left alone: its job would write outputs to a deleted row.
  if (run.status === "queued" || run.status === "running") return false;
  for (const o of run.outputs) await deleteFileByKey(o.key);
  for (const f of run.files) if (f.key) await deleteFileByKey(f.key);
  await db
    .update(importAiRuns)
    .set({ ...softDeleteValues(actorId, newDeleteGroup()), clinicDetails: null })
    .where(byClinic(importAiRuns.clinicId, clinicId, eq(importAiRuns.id, runId)));
  return true;
}
