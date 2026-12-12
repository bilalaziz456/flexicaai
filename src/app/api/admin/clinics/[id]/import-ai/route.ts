import { NextResponse, after } from "next/server";
import { apiRequireAdminCapability } from "@/core/auth/user";
import { managesClinic } from "@/core/auth/admin-permissions";
import { getLiveClinic } from "@/core/admin/clinics";
import { logActivity } from "@/core/audit/log";
import { displayStaffName } from "@/core/types/auth";
import {
  AI_PREPARE_MAX_BYTES,
  AI_PREPARE_MAX_FILES,
  aiFileKind,
  createAiRun,
  runAiPrepareJob,
} from "@/core/admin/import/ai-prepare";
import { report } from "@/core/observability";
import { aiImportByUser, throttle, tooManyRequests } from "@/core/security/rate-limit";

/**
 * POST /api/admin/clinics/[id]/import-ai — upload a clinic's files for the AI to turn
 * into Import templates (core/admin/import/ai-prepare.ts). A Route Handler, not a
 * Server Action, because a clinic's PDFs pass the 6 MB action cap; nginx's 25 MB is
 * the ceiling. Answers 202 at once: the reading runs after the response (ADR-020's
 * pattern), the page polls the run.
 */
export async function POST(request: Request, { params }: { params: Promise<{ id: string }> }) {
  const auth = await apiRequireAdminCapability("import:create");
  if (!auth.ok) return auth.response;
  const { id } = await params;
  const clinic = await getLiveClinic(id);
  if (!clinic || !managesClinic(auth.user, clinic)) {
    return NextResponse.json({ error: "Clinic not found." }, { status: 404 });
  }

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > AI_PREPARE_MAX_BYTES + 512 * 1024) {
    return NextResponse.json({ error: "Too large: up to 25 MB in one upload." }, { status: 413 });
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return NextResponse.json({ error: "Choose the files to upload." }, { status: 400 });
  }
  const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
  if (files.length === 0) return NextResponse.json({ error: "Choose the files to upload." }, { status: 400 });
  if (files.length > AI_PREPARE_MAX_FILES) {
    return NextResponse.json({ error: `Up to ${AI_PREPARE_MAX_FILES} files at a time.` }, { status: 400 });
  }
  const total = files.reduce((n, f) => n + f.size, 0);
  if (total > AI_PREPARE_MAX_BYTES) return NextResponse.json({ error: "Too large: up to 25 MB in one upload." }, { status: 413 });
  const unknown = files.find((f) => !aiFileKind(f.name));
  if (unknown) {
    return NextResponse.json({ error: `"${unknown.name}" is not a PDF, CSV, Excel file or picture.` }, { status: 400 });
  }

  const g = throttle(aiImportByUser, `import-ai:${auth.user.id}`);
  if (!g.ok) return tooManyRequests(g.retryAfterMs);

  try {
    const runId = await createAiRun({
      clinicId: clinic.id,
      actor: { id: auth.user.id, name: displayStaffName(auth.user.prefix, auth.user.fullName, auth.user.username) },
      files: await Promise.all(files.map(async (f) => ({ name: f.name, type: f.type, data: Buffer.from(await f.arrayBuffer()) }))),
    });
    await logActivity({
      clinicId: clinic.id,
      action: "create",
      entity: "import",
      entityId: runId,
      summary: `Sent ${files.length} file${files.length === 1 ? "" : "s"} to the AI to prepare import files`,
      metadata: { files: files.length, bytes: total },
    });
    // The job never throws and writes every outcome to the run.
    after(() => runAiPrepareJob(clinic.id, runId));
    return NextResponse.json({ runId }, { status: 202 });
  } catch (e) {
    report(e, { op: "import.aiPrepare.upload", clinicId: clinic.id });
    return NextResponse.json({ error: "Could not save the files. Try again." }, { status: 500 });
  }
}
