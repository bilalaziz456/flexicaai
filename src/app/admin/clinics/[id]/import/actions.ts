"use server";

import { revalidatePath } from "next/cache";
import { requireAdminCapability } from "@/core/auth/user";
import { managesClinic } from "@/core/auth/admin-permissions";
import { getLiveClinic } from "@/core/admin/clinics";
import { displayStaffName } from "@/core/types/auth";
import { commitImport, previewImport, undoBatch } from "@/core/admin/import";
import type { ImportEntity, ImportPreview, ImportResult } from "@/core/admin/import";

const MAX_BYTES = 15 * 1024 * 1024; // 15 MB

const ENTITIES: ImportEntity[] = [
  "patients", "procedures", "visits", "doctors",
  "fin_invoice", "fin_payment", "fin_expense", "fin_payout",
];
function entityOf(v: FormDataEntryValue | null): ImportEntity {
  return typeof v === "string" && (ENTITIES as string[]).includes(v) ? (v as ImportEntity) : "patients";
}

function mappingOf(v: FormDataEntryValue | null): Record<string, string> | null {
  if (typeof v !== "string" || !v) return null;
  try {
    const o = JSON.parse(v);
    return o && typeof o === "object" && !Array.isArray(o) ? (o as Record<string, string>) : null;
  } catch {
    return null;
  }
}

async function fileFrom(
  formData: FormData,
): Promise<{ name: string; buf: ArrayBuffer } | { error: string }> {
  const f = formData.get("file");
  if (!(f instanceof File) || f.size === 0) return { error: "Choose a CSV or Excel file." };
  if (f.size > MAX_BYTES) return { error: "File too large (max 15 MB)." };
  return { name: f.name, buf: await f.arrayBuffer() };
}

/** Only a clinic this admin manages (core/auth/admin-permissions#managesClinic). */
async function refuseUnmanaged(admin: Awaited<ReturnType<typeof requireAdminCapability>>, clinicId: string): Promise<string | null> {
  const clinic = await getLiveClinic(clinicId);
  if (!clinic) return "Clinic not found.";
  return managesClinic(admin, clinic) ? null : "You can only change clinics you manage.";
}

/** Dry-run: validate the file and return the preview. Never writes. */
export async function previewImportAction(
  clinicId: string,
  formData: FormData,
): Promise<ImportPreview | { error: string }> {
  const admin = await requireAdminCapability("import:create");
  const refused = await refuseUnmanaged(admin, clinicId);
  if (refused) return { error: refused };
  const entity = entityOf(formData.get("entity"));
  const file = await fileFrom(formData);
  if ("error" in file) return file;
  try {
    return await previewImport(clinicId, entity, file.name, file.buf, mappingOf(formData.get("mapping")));
  } catch (e) {
    return { error: e instanceof Error ? `Couldn't read the file: ${e.message}` : "Couldn't read the file." };
  }
}

/** Commit the valid rows (one transaction, tagged with an undoable batch). */
export async function commitImportAction(
  clinicId: string,
  formData: FormData,
): Promise<ImportResult | { error: string }> {
  const admin = await requireAdminCapability("import:create");
  const refused = await refuseUnmanaged(admin, clinicId);
  if (refused) return { error: refused };
  const entity = entityOf(formData.get("entity"));
  const file = await fileFrom(formData);
  if ("error" in file) return file;
  try {
    const name = displayStaffName(admin.prefix, admin.fullName, admin.username);
    const deriveOpeningBalance = formData.get("deriveOpeningBalance") === "1";
    const result = await commitImport(clinicId, entity, file.name, file.buf, { id: admin.id, name }, mappingOf(formData.get("mapping")), { deriveOpeningBalance });
    revalidatePath(`/admin/clinics/${clinicId}/import`);
    return result;
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Import failed." };
  }
}

/** Undo an import (soft-delete the whole batch). */
export async function undoImportAction(clinicId: string, batchId: string): Promise<{ ok: boolean }> {
  const admin = await requireAdminCapability("import:create");
  if (await refuseUnmanaged(admin, clinicId)) return { ok: false };
  const ok = await undoBatch(clinicId, batchId, { id: admin.id });
  revalidatePath(`/admin/clinics/${clinicId}/import`);
  return { ok };
}
