import { NextResponse } from "next/server";
import { apiRequireAdminCapability } from "@/core/auth/user";
import { managesClinic } from "@/core/auth/admin-permissions";
import { getLiveClinic } from "@/core/admin/clinics";
import { logActivity } from "@/core/audit/log";
import { readAiOutput } from "@/core/admin/import/ai-prepare";

/** GET — one AI-prepared file (a CSV in the Import template). Logged: it is patient data. */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ id: string; runId: string; entity: string }> },
) {
  const auth = await apiRequireAdminCapability("import:create");
  if (!auth.ok) return auth.response;
  const { id, runId, entity } = await params;
  const clinic = await getLiveClinic(id);
  if (!clinic || !managesClinic(auth.user, clinic)) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (!/^[0-9a-f-]{36}$/i.test(runId)) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const out = await readAiOutput(clinic.id, runId, entity).catch(() => null);
  if (!out) return NextResponse.json({ error: "Not found" }, { status: 404 });
  await logActivity({
    clinicId: clinic.id,
    action: "export",
    entity: "import",
    entityId: runId,
    summary: `Downloaded the AI-prepared ${entity.replace("fin_", "old ")} file (${out.rows} rows)`,
    metadata: { entity, rows: out.rows },
  });
  return new NextResponse(new Uint8Array(out.data), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${out.filename}"`,
      "Cache-Control": "no-store",
    },
  });
}
