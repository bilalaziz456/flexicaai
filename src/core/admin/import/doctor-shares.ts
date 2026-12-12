import "server-only";

import { and, eq, sql } from "drizzle-orm";
import { db } from "@/core/db";
import { byClinic, notDeleted } from "@/core/db/tenant";
import { doctorProcedureShares, importBatches, procedures, users, type ImportUndoEntry } from "@/core/db/schema";
import { parseNationalId } from "@/core/users/national-id";
import { storeNationalId } from "@/core/users/national-id-hash";
import { parseImportFile } from "./parse";
import { applyMapping, resolveMapping } from "./fields";
import { matchName, parseSharePct } from "./share-rows";
import { normalizePhone, parseAmount, summarize, type ImportPreview, type ImportResult, type PreviewOptions, type RowResult } from "./types";

/**
 * Doctor shares by import (owner, 2026-12-13) — two passes that CHANGE doctors already
 * at the clinic rather than add rows:
 *   doctor_shares            consultation fee, consultation share %, all-procedures share %
 *   doctor_procedure_shares  one doctor's share % on one procedure (the override)
 * Same storage and meaning as the staff record's share editor (core/appointments/
 * share-config.ts, docs/doctor-shares-plan.md). Each batch keeps what it changed
 * (`import_batches.undo_data`), so Undo puts the old values back — only where nobody
 * has changed them since. docs/import-plan.md §11.
 */

type Doctor = {
  id: string;
  name: string;
  phone: string | null;
  hash: string | null;
  consultationFee: number;
  consultationSharePct: number;
  procedureSharePct: number;
};

async function clinicDoctors(clinicId: string): Promise<Doctor[]> {
  const rows = await db
    .select({
      id: users.id,
      prefix: users.prefix,
      fullName: users.fullName,
      phone: users.phone,
      hash: users.nationalIdHash,
      consultationFee: users.consultationFee,
      consultationSharePct: users.consultationSharePct,
      procedureSharePct: users.procedureSharePct,
    })
    .from(users)
    .where(byClinic(users.clinicId, clinicId, notDeleted(users.deletedAt), eq(users.role, "doctor")));
  return rows.map((r) => ({ ...r, name: [r.prefix, r.fullName].filter(Boolean).join(" ") }));
}

/** Find the row's doctor: CNIC, else mobile, else exact name (one only). */
function doctorFinder(doctors: Doctor[]) {
  const byHash = new Map(doctors.filter((d) => d.hash).map((d) => [d.hash!, d]));
  const byPhone = new Map(doctors.filter((d) => d.phone).map((d) => [d.phone!, d]));
  const byName = new Map<string, Doctor[]>();
  for (const d of doctors) {
    const k = matchName(d.name);
    byName.set(k, [...(byName.get(k) ?? []), d]);
  }
  return (row: Record<string, string>): { doctor: Doctor } | { error: string } => {
    const cnic = (row.cnic ?? "").trim();
    const phone = (row.phone ?? "").trim();
    const name = (row.doctor ?? "").trim();
    if (cnic) {
      const id = parseNationalId("PK", cnic);
      if ("error" in id || "empty" in id) return { error: `CNIC for ${name || "this doctor"} is not a valid CNIC` };
      const d = byHash.get(storeNationalId(id.country, id.digits).nationalIdHash);
      // The number itself is never repeated back (it is only ever shown masked).
      return d ? { doctor: d } : { error: `Doctor not found (${name || "no name"}: no doctor with this CNIC at the clinic)` };
    }
    if (phone) {
      const p = normalizePhone(phone);
      const d = p.valid && p.phone ? byPhone.get(p.phone) : undefined;
      if (d) return { doctor: d };
      if (!name) return { error: `Doctor not found (no doctor with mobile ${phone})` };
    }
    if (!name) return { error: "Missing doctor — give the name, CNIC or mobile" };
    const hits = byName.get(matchName(name)) ?? [];
    if (hits.length === 1) return { doctor: hits[0] };
    if (hits.length > 1) return { error: `Two doctors are called "${name}" — add the CNIC` };
    return { error: `Doctor not found (${name})` };
  };
}

// ── doctor_shares ─────────────────────────────────────────────────────────────

type ShareFields = { consultationFee: number; consultationSharePct: number; procedureSharePct: number };
type DoctorChange = { doctorId: string; before: Partial<ShareFields>; after: Partial<ShareFields> };

const LABEL: Record<keyof ShareFields, string> = {
  consultationFee: "Consultation fee",
  consultationSharePct: "Consultation share",
  procedureSharePct: "Procedure share",
};
const show = (k: keyof ShareFields, v: number) => (k === "consultationFee" ? `Rs ${v}` : `${v}%`);

async function analyzeDoctorShares(clinicId: string, filename: string, buf: ArrayBuffer, override?: Record<string, string> | null) {
  const { rows, headers } = await parseImportFile(filename, buf);
  const mapping = resolveMapping("doctor_shares", headers, override);
  const mapped = applyMapping(rows, mapping);
  const find = doctorFinder(await clinicDoctors(clinicId));
  const seen = new Map<string, number>();

  const results: { row: number; res: RowResult<DoctorChange> }[] = mapped.map((row, i) => {
    const found = find(row);
    if ("error" in found) return { row: i + 2, res: { kind: "error", reason: found.error } };
    const d = found.doctor;
    const warnings: string[] = [];
    const after: Partial<ShareFields> = {};

    const rawFee = (row.consultation_fee ?? "").trim();
    if (rawFee) {
      const n = parseAmount(rawFee.replace(/(rs\.?|pkr|\/-)/gi, ""));
      if (n == null || n < 0) return { row: i + 2, res: { kind: "error", reason: `Consultation fee "${rawFee}" could not be read` } };
      after.consultationFee = n;
    }
    for (const [key, field] of [["consultation_share", "consultationSharePct"], ["procedure_share", "procedureSharePct"]] as const) {
      const r = parseSharePct(row[key] ?? "");
      if ("error" in r) return { row: i + 2, res: { kind: "error", reason: `${LABEL[field]}: ${r.error}` } };
      if ("pct" in r) {
        after[field] = r.pct;
        if (r.warning) warnings.push(`${LABEL[field]}: ${r.warning}`);
      }
    }
    if (Object.keys(after).length === 0) {
      return { row: i + 2, res: { kind: "error", reason: `Nothing to change for ${d.name} — give a fee or a share` } };
    }

    const first = seen.get(d.id);
    if (first) return { row: i + 2, res: { kind: "duplicate", reason: `${d.name} is also in row ${first} of the file` } };
    seen.set(d.id, i + 2);

    const before: Partial<ShareFields> = {};
    for (const k of Object.keys(after) as (keyof ShareFields)[]) {
      if (d[k] === after[k]) delete after[k];
      else {
        before[k] = d[k];
        if (d[k] !== 0) warnings.push(`${LABEL[k]} ${show(k, d[k])} → ${show(k, after[k]!)}`);
      }
    }
    if (Object.keys(after).length === 0) return { row: i + 2, res: { kind: "duplicate", reason: `${d.name} already has these values` } };
    return { row: i + 2, res: { kind: "ready", data: { doctorId: d.id, before, after }, warnings } };
  });
  return { headers, mapping, total: mapped.length, results };
}

export async function previewDoctorShares(
  clinicId: string,
  filename: string,
  buf: ArrayBuffer,
  override?: Record<string, string> | null,
  opts?: PreviewOptions,
): Promise<ImportPreview> {
  const { headers, mapping, total, results } = await analyzeDoctorShares(clinicId, filename, buf, override);
  return summarize("doctor_shares", headers, mapping, total, results, opts);
}

export async function commitDoctorShares(
  clinicId: string,
  filename: string,
  buf: ArrayBuffer,
  actor: { id: string; name: string },
  override?: Record<string, string> | null,
): Promise<ImportResult> {
  const { results } = await analyzeDoctorShares(clinicId, filename, buf, override);
  const ready = results.flatMap((r) => (r.res.kind === "ready" ? [r.res.data] : []));
  const skipped = results.filter((r) => r.res.kind === "duplicate").length;
  const errored = results.filter((r) => r.res.kind === "error").length;
  const warnings = results.filter((r) => r.res.kind === "ready" && r.res.warnings.length > 0).length;
  if (ready.length === 0) return { batchId: "", imported: 0, skipped, errored, warnings };

  const undoData: ImportUndoEntry[] = ready.map((c) => ({
    kind: "doctor",
    doctorId: c.doctorId,
    before: c.before as Record<string, number>,
    after: c.after as Record<string, number>,
  }));
  const batchId = await db.transaction(async (tx) => {
    const [batch] = await tx
      .insert(importBatches)
      .values({
        clinicId,
        entity: "doctor_shares",
        filename,
        counts: { imported: ready.length, skipped, errored, warnings },
        undoData,
        createdBy: actor.id,
        createdByName: actor.name,
      })
      .returning({ id: importBatches.id });
    for (const c of ready) {
      await tx.update(users).set({ ...c.after, updatedAt: new Date() }).where(byClinic(users.clinicId, clinicId, eq(users.id, c.doctorId)));
    }
    return batch.id;
  });
  return { batchId, imported: ready.length, skipped, errored, warnings };
}

// ── doctor_procedure_shares ───────────────────────────────────────────────────

type ProcShare = { doctorId: string; procedureId: string; sharePct: number; before: number | null };

async function analyzeProcedureShares(clinicId: string, filename: string, buf: ArrayBuffer, override?: Record<string, string> | null) {
  const { rows, headers } = await parseImportFile(filename, buf);
  const mapping = resolveMapping("doctor_procedure_shares", headers, override);
  const mapped = applyMapping(rows, mapping);
  const find = doctorFinder(await clinicDoctors(clinicId));

  const procs = await db
    .select({ id: procedures.id, name: procedures.name, price: procedures.price })
    .from(procedures)
    .where(byClinic(procedures.clinicId, clinicId, notDeleted(procedures.deletedAt)));
  const procByName = new Map<string, (typeof procs)[number][]>();
  for (const p of procs) {
    const k = matchName(p.name);
    procByName.set(k, [...(procByName.get(k) ?? []), p]);
  }
  const existing = new Map(
    (
      await db
        .select({ doctorId: doctorProcedureShares.doctorId, procedureId: doctorProcedureShares.procedureId, sharePct: doctorProcedureShares.sharePct })
        .from(doctorProcedureShares)
        .where(byClinic(doctorProcedureShares.clinicId, clinicId))
    ).map((r) => [`${r.doctorId}:${r.procedureId}`, r.sharePct]),
  );
  const seen = new Map<string, number>();

  const results: { row: number; res: RowResult<ProcShare> }[] = mapped.map((row, i) => {
    const found = find(row);
    if ("error" in found) return { row: i + 2, res: { kind: "error", reason: found.error } };
    const d = found.doctor;
    const procName = (row.procedure ?? "").trim();
    if (!procName) return { row: i + 2, res: { kind: "error", reason: "Missing procedure" } };
    const hits = procByName.get(matchName(procName)) ?? [];
    if (hits.length === 0) return { row: i + 2, res: { kind: "error", reason: `Procedure not found (${procName}) — import the Procedures file first` } };
    if (hits.length > 1) return { row: i + 2, res: { kind: "error", reason: `Two procedures are called "${procName}"` } };
    const p = hits[0];

    // A share in rupees is a percent of the price: the row's, else the clinic's list price.
    const price = (row.price ?? "").trim() || (p.price > 0 ? String(p.price) : "");
    const r = parseSharePct(row.share ?? "", price);
    if ("blank" in r) return { row: i + 2, res: { kind: "error", reason: "Missing share" } };
    if ("error" in r) return { row: i + 2, res: { kind: "error", reason: r.error } };
    const warnings = r.warning ? [r.warning] : [];

    const key = `${d.id}:${p.id}`;
    const first = seen.get(key);
    if (first) return { row: i + 2, res: { kind: "duplicate", reason: `${d.name} on ${p.name} is also in row ${first} of the file` } };
    seen.set(key, i + 2);

    const before = existing.get(key) ?? null;
    if (before === r.pct) return { row: i + 2, res: { kind: "duplicate", reason: `${d.name} already has ${r.pct}% on ${p.name}` } };
    if (before != null) warnings.push(`Replaces ${d.name}'s ${before}% on ${p.name}`);
    return { row: i + 2, res: { kind: "ready", data: { doctorId: d.id, procedureId: p.id, sharePct: r.pct, before }, warnings } };
  });
  return { headers, mapping, total: mapped.length, results };
}

export async function previewProcedureShares(
  clinicId: string,
  filename: string,
  buf: ArrayBuffer,
  override?: Record<string, string> | null,
  opts?: PreviewOptions,
): Promise<ImportPreview> {
  const { headers, mapping, total, results } = await analyzeProcedureShares(clinicId, filename, buf, override);
  return summarize("doctor_procedure_shares", headers, mapping, total, results, opts);
}

export async function commitProcedureShares(
  clinicId: string,
  filename: string,
  buf: ArrayBuffer,
  actor: { id: string; name: string },
  override?: Record<string, string> | null,
): Promise<ImportResult> {
  const { results } = await analyzeProcedureShares(clinicId, filename, buf, override);
  const ready = results.flatMap((r) => (r.res.kind === "ready" ? [r.res.data] : []));
  const skipped = results.filter((r) => r.res.kind === "duplicate").length;
  const errored = results.filter((r) => r.res.kind === "error").length;
  const warnings = results.filter((r) => r.res.kind === "ready" && r.res.warnings.length > 0).length;
  if (ready.length === 0) return { batchId: "", imported: 0, skipped, errored, warnings };

  const undoData: ImportUndoEntry[] = ready.map((s) => ({
    kind: "procedure_share",
    doctorId: s.doctorId,
    procedureId: s.procedureId,
    before: s.before == null ? null : { sharePct: s.before },
    after: { sharePct: s.sharePct },
  }));
  const batchId = await db.transaction(async (tx) => {
    const [batch] = await tx
      .insert(importBatches)
      .values({
        clinicId,
        entity: "doctor_procedure_shares",
        filename,
        counts: { imported: ready.length, skipped, errored, warnings },
        undoData,
        createdBy: actor.id,
        createdByName: actor.name,
      })
      .returning({ id: importBatches.id });
    await tx
      .insert(doctorProcedureShares)
      .values(ready.map((s) => ({ clinicId, doctorId: s.doctorId, procedureId: s.procedureId, sharePct: s.sharePct })))
      .onConflictDoUpdate({
        target: [doctorProcedureShares.doctorId, doctorProcedureShares.procedureId],
        set: { sharePct: sql`excluded.share_pct`, updatedAt: new Date() },
      });
    return batch.id;
  });
  return { batchId, imported: ready.length, skipped, errored, warnings };
}

/**
 * Undo a shares batch: each value goes back to what it was, but ONLY where it still
 * holds what the import wrote — a share someone has edited since is theirs, not the
 * import's. An override the import created is removed (these are settings rows, which
 * the share editor itself replaces outright — share-config.ts).
 */
export async function undoShareBatch(clinicId: string, entries: ImportUndoEntry[]): Promise<void> {
  await db.transaction(async (tx) => {
    for (const e of entries) {
      if (e.kind === "doctor") {
        const [cur] = await tx
          .select({
            consultationFee: users.consultationFee,
            consultationSharePct: users.consultationSharePct,
            procedureSharePct: users.procedureSharePct,
          })
          .from(users)
          .where(byClinic(users.clinicId, clinicId, eq(users.id, e.doctorId)));
        if (!cur) continue;
        const set: Partial<ShareFields> = {};
        for (const [k, v] of Object.entries(e.after) as [keyof ShareFields, number][]) {
          if (cur[k] === v && e.before && k in e.before) set[k] = e.before[k];
        }
        if (Object.keys(set).length) await tx.update(users).set(set).where(byClinic(users.clinicId, clinicId, eq(users.id, e.doctorId)));
      } else if (e.procedureId) {
        const where = byClinic(
          doctorProcedureShares.clinicId,
          clinicId,
          and(eq(doctorProcedureShares.doctorId, e.doctorId), eq(doctorProcedureShares.procedureId, e.procedureId)),
          eq(doctorProcedureShares.sharePct, e.after.sharePct),
        );
        if (e.before == null) await tx.delete(doctorProcedureShares).where(where);
        else await tx.update(doctorProcedureShares).set({ sharePct: e.before.sharePct, updatedAt: new Date() }).where(where);
      }
    }
  });
}
