import "server-only";

import { and, inArray, isNotNull, like } from "drizzle-orm";
import { db } from "@/core/db";
import { byClinic, notDeleted } from "@/core/db/tenant";
import { unscoped } from "@/core/db/tenant-guard";
import { importBatches, users } from "@/core/db/schema";
import { hashPassword } from "@/core/auth/password";
import { NO_LOGIN_HASH } from "@/core/auth/no-login";
import { defaultPermissionsForRole } from "@/core/auth/permissions";
import { storeNationalId } from "@/core/users/national-id-hash";
import { parseImportFile } from "./parse";
import { applyMapping, resolveMapping } from "./fields";
import { usernameBase, validateDoctorRow, type DoctorRow } from "./doctor-rows";
import { type PreviewOptions, summarize, type ImportPreview, type ImportResult, type RowResult } from "./types";

/**
 * Bulk doctor import (owner, 2026-12-11): a clinic's doctors from one sheet, each a
 * sign-in account held to Add team member's rules (doctor-rows.ts). Duplicates are a
 * CNIC already at this clinic or twice in the file. A username AND password in the
 * sheet are saved (hashed; never logged) and the doctor sets their own at first
 * sign-in. Without them (owner, 2026-12-12) the doctor is saved with NO login
 * (`NO_LOGIN_HASH`) under a username made from their name, and the clinic admin sets
 * the login on Team. Undo trashes the batch (batches.ts).
 */
type Ready = DoctorRow & { hash: string; masked: string };

async function analyze(
  clinicId: string,
  filename: string,
  buf: ArrayBuffer,
  override?: Record<string, string> | null,
) {
  const { rows, headers } = await parseImportFile(filename, buf);
  const mapping = resolveMapping("doctors", headers, override);
  const mapped = applyMapping(rows, mapping);

  const existing = await db
    .select({ hash: users.nationalIdHash })
    .from(users)
    .where(byClinic(users.clinicId, clinicId, notDeleted(users.deletedAt), isNotNull(users.nationalIdHash)));
  const atClinic = new Set(existing.map((r) => r.hash));
  // CNIC → the file row that first had it, so a repeat says which row (owner, 2026-12-12).
  const inFile = new Map<string, number>();

  // Usernames are unique across the whole product, so a typed one is checked everywhere.
  const typed = [...new Set(mapped.map((r) => (r.username ?? "").trim().toLowerCase()).filter(Boolean))];
  const taken = new Set(
    typed.length
      ? (
          await unscoped("doctor import: usernames are unique across clinics", () =>
            db.select({ u: users.username }).from(users).where(and(inArray(users.username, typed), notDeleted(users.deletedAt))),
          )
        ).map((r) => r.u)
      : [],
  );
  const seenNames = new Set<string>();

  const results: { row: number; res: RowResult<Ready> }[] = mapped.map((row, i) => {
    const v = validateDoctorRow(row);
    if (v.kind !== "ready") return { row: i + 2, res: v };
    const stored = storeNationalId(v.data.nationalId.country, v.data.nationalId.digits);
    if (atClinic.has(stored.nationalIdHash)) {
      return { row: i + 2, res: { kind: "duplicate", reason: `${v.data.fullName}: this CNIC is already a team member at this clinic` } };
    }
    const firstRow = inFile.get(stored.nationalIdHash);
    if (firstRow !== undefined) {
      return { row: i + 2, res: { kind: "duplicate", reason: `${v.data.fullName}: this CNIC is also in row ${firstRow} of the file` } };
    }
    inFile.set(stored.nationalIdHash, i + 2);
    let data: DoctorRow = v.data;
    const warnings = [...v.warnings];
    const u = v.data.username;
    if (u && (taken.has(u) || seenNames.has(u))) {
      // A taken username no longer loses the doctor (owner, 2026-12-12): they are added
      // with NO login and a username made from their name; the clinic admin picks
      // another on Team. The sheet's password goes with the username it belonged to.
      data = { ...v.data, username: null, password: null };
      warnings.push(`Username "${u}" is already in use — added with no login yet; the clinic admin sets one on Team`);
    } else if (u) seenNames.add(u);
    return {
      row: i + 2,
      res: { kind: "ready", warnings, data: { ...data, hash: stored.nationalIdHash, masked: stored.nationalIdMasked } },
    };
  });

  return { headers, mapping, total: mapped.length, results, reserved: seenNames };
}

export async function previewDoctors(
  clinicId: string,
  filename: string,
  buf: ArrayBuffer,
  override?: Record<string, string> | null,
  opts?: PreviewOptions,
): Promise<ImportPreview> {
  const { headers, mapping, total, results } = await analyze(clinicId, filename, buf, override);
  return summarize("doctors", headers, mapping, total, results, opts);
}

/** A free username for each doctor without one: "dr.ayesha.khan", then "…2", "…3". */
async function assignUsernames(rows: Ready[], reserved: Set<string>): Promise<string[]> {
  const bases = rows.map((r) => r.username ?? usernameBase(r.prefix, r.fullName));
  const prefixes = [...new Set(rows.filter((r) => !r.username).map((r) => usernameBase(r.prefix, r.fullName)))];
  const used = new Set(reserved);
  for (const p of prefixes) {
    const hits = await unscoped("doctor import: usernames are unique across clinics", () =>
      db.select({ u: users.username }).from(users).where(like(users.username, `${p}%`)),
    );
    for (const h of hits) used.add(h.u);
  }
  return rows.map((r, i) => {
    if (r.username) return r.username;
    let name = bases[i];
    for (let n = 2; used.has(name); n++) name = `${bases[i]}${n}`;
    used.add(name);
    return name;
  });
}

export async function commitDoctors(
  clinicId: string,
  filename: string,
  buf: ArrayBuffer,
  actor: { id: string; name: string },
  override?: Record<string, string> | null,
): Promise<ImportResult> {
  const { results, reserved } = await analyze(clinicId, filename, buf, override);
  const ready = results.flatMap((r) => (r.res.kind === "ready" ? [r.res.data] : []));
  const skipped = results.filter((r) => r.res.kind === "duplicate").length;
  const errored = results.filter((r) => r.res.kind === "error").length;
  const warnings = results.filter((r) => r.res.kind === "ready" && r.res.warnings.length > 0).length;
  if (ready.length === 0) return { batchId: "", imported: 0, skipped, errored, warnings };

  const usernames = await assignUsernames(ready, reserved);
  // A doctor with no password in the sheet is saved with NO login (owner, 2026-12-12):
  // the clinic admin sets the username and password on Team. Nothing is made up here.
  const hashes = await Promise.all(ready.map((r) => (r.password && r.username ? hashPassword(r.password) : Promise.resolve(NO_LOGIN_HASH))));
  const permissions = defaultPermissionsForRole("doctor");

  const batchId = await db.transaction(async (tx) => {
    const [batch] = await tx
      .insert(importBatches)
      .values({
        clinicId,
        entity: "doctors",
        filename,
        counts: { imported: ready.length, skipped, errored, warnings },
        createdBy: actor.id,
        createdByName: actor.name,
      })
      .returning({ id: importBatches.id });
    await tx.insert(users).values(
      ready.map((d, i) => ({
        clinicId,
        importBatchId: batch.id,
        role: "doctor" as const,
        username: usernames[i],
        passwordHash: hashes[i],
        // Whoever hands the password over has seen it: the doctor sets their own.
        mustChangePassword: true,
        prefix: d.prefix,
        fullName: d.fullName,
        phone: d.phone,
        permissions,
        specialties: d.specialties,
        availability: d.availability,
        flexibleHours: false,
        dailyAppointmentLimit: d.dailyAppointmentLimit,
        consultationFee: d.consultationFee,
        consultationSharePct: d.consultationSharePct,
        procedureSharePct: d.procedureSharePct,
        nationalIdCountry: d.nationalId.country,
        nationalIdHash: d.hash,
        nationalIdMasked: d.masked,
      })),
    );
    return batch.id;
  });

  return {
    batchId,
    imported: ready.length,
    skipped,
    errored,
    warnings,
    // Shown on the import page (with a CSV): who can sign in with the sheet's details,
    // and who waits for the clinic admin to set a login on Team. No password is echoed.
    credentials: ready.map((d, i) => ({
      name: `${d.prefix}. ${d.fullName}`,
      username: usernames[i],
      hasLogin: Boolean(d.password && d.username),
    })),
  };
}
