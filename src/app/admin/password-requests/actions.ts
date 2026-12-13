"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireRole } from "@/core/auth/user";
import { canManageTeam, isOwner } from "@/core/auth/admin-permissions";
import { hashPassword } from "@/core/auth/password";
import { closeResetRequests, dismissAdminResetRequest, getAdminResetRequest } from "@/core/auth/reset-requests";
import { resetClinicUserPassword } from "@/core/admin/clinics";
import { getTeamMemberIdentity, resetTeamMemberPassword } from "@/core/admin/team";
import { logActivity } from "@/core/audit/log";
import { zodErrorMessage } from "@/core/lib/zod-error";

/**
 * Answering a forgotten-password request from the company panel (owner, 2026-12-14):
 * a clinic admin's (their account manager, or a full admin) and the company team's
 * (a full admin). Who may see a request is the one rule in `reset-request-rules.ts`;
 * a request this admin cannot see cannot be answered here either.
 */

export type RequestActionState = { error?: string; saved?: boolean };

const schema = z.object({ password: z.string().min(8, "Password must be at least 8 characters.") });

export async function resetFromRequest(
  requestId: string,
  _prev: RequestActionState,
  formData: FormData,
): Promise<RequestActionState> {
  const admin = await requireRole("super_admin");
  const me = { id: admin.id, fullAdmin: canManageTeam(admin) };
  const req = await getAdminResetRequest(me, requestId);
  if (!req) return { error: "This request has already been answered." };
  if (req.userId === admin.id) return { error: "Change your own password in Account settings." };

  const parsed = schema.safeParse({ password: formData.get("password") });
  if (!parsed.success) return { error: zodErrorMessage(parsed.error) };
  const passwordHash = await hashPassword(parsed.data.password);

  if (req.role === "super_admin") {
    // The company team: only a full admin sees these, and only the owner may touch
    // the owner's account (who resets with the authenticator anyway).
    const target = await getTeamMemberIdentity(req.userId);
    if (target && isOwner({ role: target.role, permissions: target.permissions }) && !isOwner(admin)) {
      return { error: "Only the owner can manage the owner account." };
    }
    await resetTeamMemberPassword(req.userId, passwordHash);
  } else {
    await resetClinicUserPassword(req.userId, passwordHash);
  }
  await closeResetRequests(req.userId, admin.id);
  await logActivity({
    clinicId: req.clinicId,
    action: "update",
    entity: "staff",
    entityId: req.userId,
    summary: "Set a temporary password after a password reset request",
  });
  revalidatePath("/admin", "layout");
  return { saved: true };
}

export async function dismissRequest(requestId: string): Promise<void> {
  const admin = await requireRole("super_admin");
  const done = await dismissAdminResetRequest({ id: admin.id, fullAdmin: canManageTeam(admin) }, requestId);
  if (done) {
    await logActivity({ action: "update", entity: "staff", summary: "Dismissed a password reset request" });
  }
  revalidatePath("/admin", "layout");
}
