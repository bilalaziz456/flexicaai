/**
 * Shared import types + helpers — CORE (client-safe: no server-only, no DB). See
 * docs/import-plan.md.
 */
import { toE164 } from "@/core/lib/phone";

export type ImportEntity =
  | "patients"
  | "procedures"
  | "visits"
  // A clinic's doctors, each a sign-in account (owner, 2026-12-11).
  | "doctors"
  // A doctor's consultation fee + shares, and per-procedure shares (owner, 2026-12-13).
  // They UPDATE doctors already at the clinic (or imported just before); undo puts the
  // old values back (batches.ts).
  | "doctor_shares"
  | "doctor_procedure_shares"
  // Financial-history archive (read-only, per-transaction). See
  // docs/financial-archive-plan.md. One generic `imported_transactions` table; the
  // entity picks the transaction TYPE + column catalog for that upload pass.
  | "fin_invoice"
  | "fin_payment"
  | "fin_expense"
  | "fin_payout";

/** The financial-archive import passes (money history), grouped apart from records. */
export const FINANCIAL_ENTITIES: ImportEntity[] = ["fin_invoice", "fin_payment", "fin_expense", "fin_payout"];
export function isFinancialEntity(e: ImportEntity): boolean {
  return FINANCIAL_ENTITIES.includes(e);
}

export type RowIssue = {
  row: number;
  level: "error" | "warning";
  message: string;
  /** The row is already in the clinic (or earlier in the file) and will be skipped. */
  duplicate?: true;
};

export type ImportPreview = {
  entity: ImportEntity;
  headers: string[];
  /** The resolved column mapping (target field → the file header used). */
  mapping: Record<string, string>;
  totalRows: number;
  ready: number; // will be imported
  duplicates: number; // skipped (already exist / in-file dup)
  errored: number; // excluded (missing required field)
  warnings: number; // imported, but flagged
  issues: RowIssue[]; // capped for display
  // Financial imports only: money totals of the READY rows, so the operator can
  // reconcile against the old system before committing (e.g. "billed Rs 3,120,000").
  totals?: { label: string; amount: number }[];
};

export type ImportResult = {
  batchId: string;
  imported: number;
  skipped: number;
  errored: number;
  warnings: number;
  /**
   * Doctors only: each doctor added, their username, and whether they can sign in
   * (the sheet gave a username and password) or wait for the clinic admin to set a
   * login on Team. No password is ever returned.
   */
  credentials?: { name: string; username: string; hasLogin: boolean }[];
};

/** Per-row validation outcome (internal to the entity modules). */
export type RowResult<T> =
  | { kind: "ready"; data: T; warnings: string[] }
  | { kind: "duplicate"; reason: string }
  | { kind: "error"; reason: string };

export const MAX_ISSUES = 200;

/** `allIssues`: every row's issues, uncapped — for the AI file preparation, which
 *  writes each row's warnings beside it (ai-prepare.ts), never for the browser. */
export type PreviewOptions = { allIssues?: boolean };

/**
 * The importer's name for what is now one shared implementation (core/lib/phone).
 * Two near-identical normalisers with different behaviour is how a patient saved as
 * "03450186120" became invisible to inbound WhatsApp.
 */
export function normalizePhone(
  raw: string,
  defaultCc = "92",
): { phone: string | null; valid: boolean } {
  return toE164(raw, defaultCc);
}

/** Roll per-row results into a preview summary (capped issue list). */
export function summarize<T>(
  entity: ImportEntity,
  headers: string[],
  mapping: Record<string, string>,
  totalRows: number,
  results: { row: number; res: RowResult<T> }[],
  opts?: PreviewOptions,
): ImportPreview {
  let ready = 0;
  let duplicates = 0;
  let errored = 0;
  let warnings = 0;
  const issues: RowIssue[] = [];
  const push = (i: RowIssue) => {
    if (opts?.allIssues || issues.length < MAX_ISSUES) issues.push(i);
  };
  for (const { row, res } of results) {
    if (res.kind === "ready") {
      ready++;
      if (res.warnings.length) {
        warnings++;
        for (const message of res.warnings) push({ row, level: "warning", message });
      }
    } else if (res.kind === "duplicate") {
      duplicates++;
      push({ row, level: "warning", message: res.reason, duplicate: true });
    } else {
      errored++;
      push({ row, level: "error", message: res.reason });
    }
  }
  return { entity, headers, mapping, totalRows, ready, duplicates, errored, warnings, issues };
}

/** A `YYYY-MM-DD` from common date spellings (ISO, DD/MM/YYYY, DD-MM-YYYY). */
export function parseImportDate(s: string): string | null {
  const t = (s ?? "").trim();
  if (!t) return null;
  if (/^\d{4}-\d{2}-\d{2}/.test(t)) return t.slice(0, 10);
  const m = /^(\d{1,2})[/-](\d{1,2})[/-](\d{4})$/.exec(t);
  if (m) return `${m[3]}-${m[2].padStart(2, "0")}-${m[1].padStart(2, "0")}`;
  return null;
}

/** Whole-PKR integer from a possibly comma/space-formatted amount, or null. */
export function parseAmount(s: string): number | null {
  const cleaned = (s ?? "").replace(/[,\s]/g, "");
  if (!cleaned) return null;
  const n = Math.round(Number(cleaned));
  return Number.isFinite(n) ? n : null;
}
