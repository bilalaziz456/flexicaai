"use server";

import { revalidatePath } from "next/cache";
import { requireWorkspace } from "@/core/auth/user";
import { restoreForClinic, RestoreConflictError } from "@/core/trash";
import { clinicTrashProvider } from "@/config/module-trash";
import { logActivity } from "@/core/audit/log";

/**
 * Restores a trashed item (and everything its deletion cascade-hid) back to the
 * clinic. Gated by `trash:create` (the "Restore" capability). Clinic-scoped — only
 * this clinic's rows in the group are reverted.
 */
export async function restoreTrashItem(
  group: string,
): Promise<{ ok: true } | { error: string }> {
  const user = await requireWorkspace("trash", "create");
  if (!group) return { error: "Nothing to restore." };

  try {
    await restoreForClinic(user.clinicId, group, await clinicTrashProvider(user.clinicId));
  } catch (e) {
    // A clash with a live record (a username or ID number given to someone else
    // since) is the person's to resolve, not a fault: say what it is.
    if (e instanceof RestoreConflictError) return { error: e.message };
    throw e;
  }

  await logActivity({
    action: "update",
    entity: "trash",
    summary: "Restored an item from Trash",
  });
  // A restore can bring back any kind of record — refresh the whole workspace.
  revalidatePath("/clinic", "layout");
  return { ok: true };
}
