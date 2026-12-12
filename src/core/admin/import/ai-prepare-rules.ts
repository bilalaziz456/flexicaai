import { csvLine } from "@/core/lib/csv";
import { toE164 } from "@/core/lib/phone";
import { FIELDS } from "./fields";
import { matchName, parseSharePct } from "./share-rows";
import { IMPORT_TEMPLATES } from "./templates";
import type { ImportEntity } from "./types";

/**
 * AI file preparation — the PURE half (no DB, no AI, no server-only), so it is tested
 * on its own (scripts/test-import-ai-prepare.ts). The AI only says WHERE things are —
 * which sheet is patients, which column is the phone — or copies rows out of a PDF
 * verbatim. Everything that changes a value happens here, in code: dates written as
 * YYYY-MM-DD, money as plain rupees, passwords dropped. Every change it could not make
 * safely becomes a warning on the row instead of a guess. docs/import-plan.md §10.
 */

/** What the AI may put a file's rows into — every kind the Import page takes. */
export const AI_ENTITIES = [
  "patients",
  "procedures",
  "doctors",
  "doctor_shares",
  "doctor_procedure_shares",
  "visits",
  "fin_invoice",
  "fin_payment",
  "fin_expense",
  "fin_payout",
] as const satisfies readonly ImportEntity[];
export type AiEntity = (typeof AI_ENTITIES)[number];

/** The order to import the files in: a visit or payment needs its patient first, a
 *  doctor's share on a procedure needs the doctor and the procedure. */
export const IMPORT_ORDER: AiEntity[] = [...AI_ENTITIES];

/** Every field key any kind has — the AI names fields from this one list. */
export const ALL_FIELD_KEYS: string[] = [...new Set(AI_ENTITIES.flatMap((e) => FIELDS[e].map((f) => f.key)))];

export const CLINIC_DETAIL_KEYS = ["clinic_name", "owner_name", "phone", "email", "address", "city", "website", "timings"] as const;

const DATE_FIELDS = new Set(["registered_on", "date_of_birth", "visit_date", "invoice_date", "payment_date", "expense_date", "payout_date"]);
const MONEY_FIELDS = new Set(["opening_balance", "price", "amount", "gross", "discount", "consultation_fee"]);

/** One row the AI found, before cleaning: field → value as it was written. */
export type FoundRow = {
  values: Record<string, string>;
  source: string;
  notes: string[];
  /** A procedure share the file gives without naming a doctor: it is everyone's. */
  allDoctors?: boolean;
};
/** After cleaning: the values to write, plus what the cleaning wants a person to check. */
export type CleanRow = { values: Record<string, string>; source: string; warnings: string[] };

export type DateOrder = "DMY" | "MDY" | "YMD";

const MONTHS: Record<string, number> = {
  jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, sept: 9, oct: 10, nov: 11, dec: 12,
};
const pad2 = (n: number) => String(n).padStart(2, "0");
const fullYear = (y: number) => (y < 100 ? (y < 50 ? 2000 + y : 1900 + y) : y);

function validYmd(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  if (dt.getUTCMonth() !== m - 1) return null; // 31 Feb
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/**
 * Which way round a column's all-numeric dates are written. A value with a first part
 * over 12 settles it as day-first, a second part over 12 as month-first. A column that
 * never settles is `ambiguous` — read day-first (how Pakistan and the Gulf write it),
 * and every such row says so.
 */
export function detectDateOrder(values: string[]): { order: DateOrder; ambiguous: boolean } {
  let dayFirst = false;
  let monthFirst = false;
  for (const v of values) {
    const t = v.trim();
    if (/^\d{4}[/.-]\d{1,2}[/.-]\d{1,2}/.test(t)) return { order: "YMD", ambiguous: false };
    const m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t);
    if (!m) continue;
    if (Number(m[1]) > 12) dayFirst = true;
    if (Number(m[2]) > 12) monthFirst = true;
  }
  if (dayFirst && !monthFirst) return { order: "DMY", ambiguous: false };
  if (monthFirst && !dayFirst) return { order: "MDY", ambiguous: false };
  return { order: "DMY", ambiguous: !dayFirst && !monthFirst };
}

/** A date as YYYY-MM-DD, or the original text with a warning. Never invents a date. */
export function toIsoDate(raw: string, order: DateOrder, ambiguous: boolean): { value: string; warning?: string } {
  const t = raw.trim();
  if (!t) return { value: "" };
  let m = /^(\d{4})[/.-](\d{1,2})[/.-](\d{1,2})(?:[T\s].*)?$/.exec(t);
  if (m) {
    const iso = validYmd(Number(m[1]), Number(m[2]), Number(m[3]));
    return iso ? { value: iso } : { value: t, warning: `Date "${t}" is not a real date` };
  }
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/.exec(t);
  if (m) {
    const a = Number(m[1]);
    const b = Number(m[2]);
    const y = fullYear(Number(m[3]));
    const iso = order === "MDY" ? validYmd(y, a, b) : validYmd(y, b, a);
    if (!iso) return { value: t, warning: `Date "${t}" is not a real date` };
    // Only a date that could be read both ways is in doubt: 03/04 yes, 13/04 or 04/04 no.
    if (ambiguous && a <= 12 && b <= 12 && a !== b) {
      return { value: iso, warning: `Date "${t}" read as day/month (${iso}) — check it` };
    }
    return { value: iso };
  }
  // 15 Mar 2024, 15-March-24, Mar 15, 2024
  m = /^(\d{1,2})(?:st|nd|rd|th)?[\s/.-]+([a-z]{3,9})[\s/.,-]+(\d{2,4})$/i.exec(t);
  const m2 = m ? null : /^([a-z]{3,9})[\s/.-]+(\d{1,2})(?:st|nd|rd|th)?,?[\s/.-]+(\d{2,4})$/i.exec(t);
  if (m || m2) {
    const day = Number(m ? m[1] : m2![2]);
    const mon = MONTHS[(m ? m[2] : m2![1]).toLowerCase().slice(0, 4)] ?? MONTHS[(m ? m[2] : m2![1]).toLowerCase().slice(0, 3)];
    const y = fullYear(Number(m ? m[3] : m2![3]));
    const iso = mon ? validYmd(y, mon, day) : null;
    if (iso) return { value: iso };
  }
  return { value: t, warning: `Date "${t}" could not be read — type it as YYYY-MM-DD` };
}

/** Rupees as a plain number: "Rs. 1,500/-" → 1500, "(500)" → -500. Never rounds a figure it cannot read. */
export function cleanMoney(raw: string): { value: string; warning?: string } {
  const t = raw.trim();
  if (!t) return { value: "" };
  let s = t.replace(/(rs\.?|pkr|aed|sar|\/-|=\/?-?)/gi, "").replace(/[,\s]/g, "");
  let negative = false;
  if (/^\(.*\)$/.test(s)) {
    negative = true;
    s = s.slice(1, -1);
  }
  if (s.startsWith("-")) {
    negative = !negative;
    s = s.slice(1);
  }
  if (!/^\d+(\.\d+)?$/.test(s)) return { value: t, warning: `Amount "${t}" could not be read` };
  const n = Number(s);
  const whole = Math.round(n);
  const out = String(negative ? -whole : whole);
  return whole !== n ? { value: out, warning: `Amount "${t}" rounded to ${out}` } : { value: out };
}

/**
 * Clean every row of one kind: dates (one reading order per column, worked out from
 * all its values), money, and passwords — an old system's password is never copied,
 * because it was chosen for that system and travelled through a file and an AI to get
 * here; the doctor gets a new one (Import keeps a blank password as "no login yet").
 */
export function cleanRows(entity: AiEntity, rows: FoundRow[]): CleanRow[] {
  const keys = new Set(FIELDS[entity].map((f) => f.key));
  const orders = new Map<string, { order: DateOrder; ambiguous: boolean }>();
  for (const k of keys) {
    if (DATE_FIELDS.has(k)) orders.set(k, detectDateOrder(rows.map((r) => r.values[k] ?? "")));
  }
  return rows.map((r) => {
    const warnings = [...r.notes];
    const values: Record<string, string> = {};
    for (const [k, raw] of Object.entries(r.values)) {
      if (!keys.has(k)) continue;
      const v = (raw ?? "").trim();
      if (k === "password") {
        if (v) warnings.push("The old system's password was not copied — type a new one, or leave it blank and set it on Team");
        continue;
      }
      if (DATE_FIELDS.has(k)) {
        const o = orders.get(k)!;
        const d = toIsoDate(v, o.order, o.ambiguous);
        values[k] = d.value;
        if (d.warning) warnings.push(d.warning);
      } else if (MONEY_FIELDS.has(k)) {
        const c = cleanMoney(v);
        values[k] = c.value;
        if (c.warning) warnings.push(c.warning);
      } else values[k] = v;
    }
    return { values, source: r.source, warnings };
  });
}

/** The columns an output file has: the Import template's, then ours. Named so no
 *  Import column alias can pick them up (fields.ts). */
export const WARNINGS_COLUMN = "ai_warnings";
export const SOURCE_COLUMN = "ai_source";

export function outputColumns(entity: AiEntity): string[] {
  return [...IMPORT_TEMPLATES[entity].columns, WARNINGS_COLUMN, SOURCE_COLUMN];
}

/** The file to download: template columns + every row's warnings + where it came from. */
export function outputCsv(entity: AiEntity, rows: CleanRow[], extra?: Map<number, string[]>): string {
  const cols = IMPORT_TEMPLATES[entity].columns;
  const lines = [csvLine(outputColumns(entity))];
  rows.forEach((r, i) => {
    const warn = [...r.warnings, ...(extra?.get(i) ?? [])];
    lines.push(csvLine([...cols.map((c) => r.values[c] ?? ""), warn.join(" | "), r.source]));
  });
  return `﻿${lines.join("\r\n")}\r\n`;
}

/** The same rows without our two columns — what the validators are run on. */
export function validationCsv(entity: AiEntity, rows: CleanRow[]): string {
  const cols = IMPORT_TEMPLATES[entity].columns;
  return [csvLine(cols), ...rows.map((r) => csvLine(cols.map((c) => r.values[c] ?? "")))].join("\r\n") + "\r\n";
}

const normName = matchName;
const cnicDigits = (s: string) => (s ?? "").replace(/\D/g, "");

/**
 * A procedure share with no doctor named ("RCT — doctor's share 40%") is, in our terms,
 * the same share for every doctor: one row per doctor known — in the prepared doctors
 * file or already at the clinic — each saying so. With no doctor known it stays one row
 * without a doctor, which the Import page refuses until one is typed in.
 */
export function expandAllDoctors(rows: FoundRow[], doctorNames: string[]): FoundRow[] {
  const names = [...new Map(doctorNames.filter((n) => n.trim()).map((n) => [normName(n), n.trim()])).values()];
  return rows.flatMap((r) => {
    if (!r.allDoctors) return [r];
    const note = "The file gives this share for all doctors — check it is right for this one";
    if (names.length === 0) return [{ ...r, allDoctors: false, notes: [...r.notes, "The file names no doctor for this share — type one in"] }];
    return names.map((n) => ({ ...r, allDoctors: false, values: { ...r.values, doctor: n }, notes: [...r.notes, note] }));
  });
}

/**
 * The patients and doctors in the prepared files, so a visit or payment whose patient
 * is IN the patients file is not reported as "not found" — it will be, once that file
 * is imported first. Matched as the Import page matches: old number, phone, name.
 */
export function referenceIndex(patients: CleanRow[], doctors: CleanRow[], procs: CleanRow[] = []) {
  const refs = new Set<string>();
  const phones = new Set<string>();
  const names = new Set<string>();
  for (const p of patients) {
    const ref = (p.values.external_ref ?? "").trim().toLowerCase();
    if (ref) refs.add(ref);
    const ph = toE164(p.values.phone ?? "");
    if (ph.valid && ph.phone) phones.add(ph.phone);
    const n = normName(p.values.full_name ?? "");
    if (n) names.add(n);
  }
  const doctorNames = new Set(doctors.map((d) => normName(d.values.full_name ?? "")).filter(Boolean));
  const doctorCnics = new Set(doctors.map((d) => cnicDigits(d.values.cnic ?? "")).filter(Boolean));
  const doctorPhones = new Set(
    doctors.map((d) => toE164(d.values.phone ?? "")).flatMap((p) => (p.valid && p.phone ? [p.phone] : [])),
  );
  const procNames = new Set(procs.map((p) => normName(p.values.name ?? "")).filter(Boolean));
  return {
    hasPatient(v: Record<string, string>): boolean {
      const ref = (v.external_ref ?? "").trim().toLowerCase();
      if (ref) return refs.has(ref);
      const ph = toE164(v.phone ?? "");
      if (ph.valid && ph.phone) return phones.has(ph.phone);
      const n = normName(v.patient_name ?? "");
      return !!n && names.has(n);
    },
    /** By CNIC, mobile or name — as the shares import finds a doctor. */
    hasDoctor(v: Record<string, string>): boolean {
      const c = cnicDigits(v.cnic ?? "");
      if (c && doctorCnics.has(c)) return true;
      const ph = toE164(v.phone ?? "");
      if (ph.valid && ph.phone && doctorPhones.has(ph.phone)) return true;
      const n = normName(v.doctor ?? "");
      return !!n && doctorNames.has(n);
    },
    hasProcedure(name: string): boolean {
      return procNames.has(normName(name));
    },
  };
}

/** Does this validator message only say the patient / doctor is not in the clinic YET? */
export const isPatientNotFound = (m: string) => /^patient not found/i.test(m);
export const isDoctorNotFound = (m: string) => /^doctor not found/i.test(m);
export const isProcedureNotFound = (m: string) => /^procedure not found/i.test(m);

/** "patients" → "patients.csv" in a download, in the import order (01-patients.csv …). */
export function outputFileName(entity: AiEntity): string {
  const n = IMPORT_ORDER.indexOf(entity) + 1;
  return `${pad2(n)}-${entity.replace("fin_", "old-").replaceAll("_", "-")}.csv`;
}

export type Check = { level: "error" | "warning"; message: string };

/**
 * The share checks, for the AI preparation. The Import page's validator finds the
 * doctor BEFORE it reads the share — and at preparation time the doctor is usually not
 * at the clinic yet, so it stops at "Doctor not found" (which is then not shown: the
 * doctor is in the doctors file) and never reads the share. These are the same
 * readings, worded the same, so where both run the row says it once.
 */
export function shareChecks(entity: AiEntity, values: Record<string, string>, priceOf: (procedure: string) => string): Check[] {
  const out: Check[] = [];
  const read = (raw: string, price: string | undefined, label: string | null) => {
    const r = parseSharePct(raw, price);
    const pre = label ? `${label}: ` : "";
    if ("error" in r) out.push({ level: "error", message: pre + r.error });
    else if ("pct" in r && r.warning) out.push({ level: "warning", message: pre + r.warning });
    return r;
  };
  if (entity === "doctor_procedure_shares") {
    const price = (values.price ?? "").trim() || priceOf(values.procedure ?? "");
    if ("blank" in read(values.share ?? "", price, null)) out.push({ level: "error", message: "Missing share" });
  } else if (entity === "doctor_shares") {
    read(values.consultation_share ?? "", undefined, "Consultation share");
    read(values.procedure_share ?? "", undefined, "Procedure share");
  }
  return out;
}
