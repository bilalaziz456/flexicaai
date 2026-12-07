import { apiRequireWorkspace } from "@/core/auth/user";
import { getClinicStaffAvatarKey } from "@/core/users/clinic-staff";
import { readFileByKey } from "@/core/integrations/storage";
import { report } from "@/core/observability";

/**
 * GET /api/staff/:id/avatar — a team member's picture, for the clinic's own staff
 * record (a doctor's photo is also their photo for patients, PA-CL-4). `staff:view`,
 * clinic-scoped: an id from another clinic reads as "none", the same 404 as a member
 * with no picture, so the route cannot be used to probe who exists elsewhere.
 * `/api/me/avatar` stays the self-only route the shell uses.
 */
const CONTENT_TYPE: Record<string, string> = {
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
};

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiRequireWorkspace("staff", "view");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  // A malformed id would fail the uuid cast in Postgres; it is simply not found.
  if (!/^[0-9a-f-]{36}$/i.test(id)) return new Response("Not found", { status: 404 });

  const avatarKey = await getClinicStaffAvatarKey(auth.clinicId, id);
  if (!avatarKey) return new Response("Not found", { status: 404 });

  try {
    const data = await readFileByKey(avatarKey);
    const ext = avatarKey.split(".").pop()?.toLowerCase() ?? "";
    return new Response(new Uint8Array(data), {
      status: 200,
      headers: {
        "Content-Type": CONTENT_TYPE[ext] ?? "application/octet-stream",
        "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch (e) {
    // The row names a file the store cannot read — the DB and the disk disagree.
    report(e, { op: "storage.serveStaffAvatar", severity: "warn", ids: { userId: id } });
    return new Response("Not found", { status: 404 });
  }
}
