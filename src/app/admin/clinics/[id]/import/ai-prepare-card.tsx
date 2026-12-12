"use client";

import { useEffect, useRef, useState, useTransition } from "react";
import { Download, FileText, Loader2, Sparkles, X } from "lucide-react";
import { Button, buttonVariants } from "@/core/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/core/ui/card";
import { ConfirmDialog } from "@/core/ui/confirm-dialog";
import { EmptyState } from "@/core/ui/empty-state";
import { Badge } from "@/core/ui/badge";
import { cn } from "@/core/lib/utils";
import { aiOutputRowsAction, deleteAiRunAction, listAiRunsAction, type AiRunView } from "./actions";
import type { AiOutputRow } from "@/core/admin/import/ai-prepare";

/**
 * "Prepare files with AI" (owner, 2026-12-13) — upload whatever the clinic handed over;
 * get back our Import templates, one per kind, every row's warnings beside it. The
 * files are then checked and imported with the steps below. core/admin/import/ai-prepare.ts.
 */

const LABELS: Record<string, string> = {
  patients: "Patients",
  doctors: "Doctors",
  procedures: "Procedures",
  doctor_shares: "Doctor shares",
  doctor_procedure_shares: "Doctor procedure shares",
  visits: "Clinical notes",
  fin_invoice: "Old invoices",
  fin_payment: "Old payments",
  fin_expense: "Old expenses",
  fin_payout: "Old doctor payouts",
};
const DETAIL_LABELS: Record<string, string> = {
  clinic_name: "Name",
  owner_name: "Owner",
  phone: "Phone",
  email: "Email",
  address: "Address",
  city: "City",
  website: "Website",
  timings: "Timings",
};
const ACCEPT = ".pdf,.csv,.xlsx,.xls,.jpg,.jpeg,.png,.webp";
const MAX_BYTES = 25 * 1024 * 1024;
const MAX_FILES = 10; // = AI_PREPARE_MAX_FILES on the server

const when = (iso: string) =>
  new Date(iso).toLocaleString("en-PK", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" });
const size = (b: number) => (b >= 1024 * 1024 ? `${(b / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);

function StatusBadge({ status }: { status: string }) {
  if (status === "done") return <Badge variant="success">Ready</Badge>;
  if (status === "failed") return <Badge variant="destructive">Failed</Badge>;
  return (
    <Badge variant="secondary">
      <Loader2 className="animate-spin" aria-hidden="true" />
      {status === "running" ? "Reading the files" : "Waiting"}
    </Badge>
  );
}

export function AiPrepareCard({ clinicId, initialRuns }: { clinicId: string; initialRuns: AiRunView[] }) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [chosen, setChosen] = useState<File[]>([]);
  const [runs, setRuns] = useState(initialRuns);
  const [error, setError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [, startTransition] = useTransition();

  const busy = runs.some((r) => r.status === "queued" || r.status === "running");

  // Poll while a run is reading; stop as soon as none is.
  useEffect(() => {
    if (!busy) return;
    const t = setInterval(async () => {
      const r = await listAiRunsAction(clinicId);
      if (!("error" in r)) setRuns(r);
    }, 5000);
    return () => clearInterval(t);
  }, [busy, clinicId]);

  const total = chosen.reduce((n, f) => n + f.size, 0);

  const upload = async () => {
    if (chosen.length === 0) {
      setError("Choose the clinic's files first.");
      return;
    }
    if (total > MAX_BYTES) {
      setError("Too large: up to 25 MB in one upload. Send the rest in a second upload.");
      return;
    }
    setError(null);
    setUploading(true);
    try {
      const fd = new FormData();
      for (const f of chosen) fd.append("files", f);
      const res = await fetch(`/api/admin/clinics/${clinicId}/import-ai`, { method: "POST", body: fd });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        setError(body.error ?? "Could not upload the files. Try again.");
        return;
      }
      setChosen([]);
      if (fileRef.current) fileRef.current.value = "";
      const r = await listAiRunsAction(clinicId);
      if (!("error" in r)) setRuns(r);
    } catch {
      setError("Could not upload the files. Check the connection and try again.");
    } finally {
      setUploading(false);
    }
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2 text-base">
          <Sparkles className="size-4 text-primary-text" aria-hidden="true" />
          Prepare files with AI
        </CardTitle>
        <CardDescription>
          Upload what the clinic gave you — PDFs, Excel or CSV files, photos of a register. The AI
          sorts it into our import files, one per kind of record, with a warning beside anything
          to check. Nothing is imported until you upload those files in the steps below.
        </CardDescription>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap items-center gap-2">
          <label className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer touch:h-11")}>
            <FileText aria-hidden="true" />
            {chosen.length ? "Add more files" : "Choose files"}
            <input
              ref={fileRef}
              type="file"
              multiple
              accept={ACCEPT}
              className="sr-only"
              onChange={(e) => {
                // ADDS to the list (a file picked twice is kept once), so files from
                // several folders can go in one upload; each can be taken off below.
                const picked = Array.from(e.target.files ?? []);
                e.target.value = "";
                const key = (f: File) => `${f.name}:${f.size}:${f.lastModified}`;
                const have = new Set(chosen.map(key));
                const next = [...chosen, ...picked.filter((f) => !have.has(key(f)))];
                setChosen(next);
                setError(next.length > MAX_FILES ? `Up to ${MAX_FILES} files in one upload — remove some, or send the rest in a second upload.` : null);
              }}
            />
          </label>
          <Button
            type="button"
            onClick={upload}
            disabled={uploading || chosen.length === 0 || chosen.length > MAX_FILES || total > MAX_BYTES}
            className="touch:h-11"
          >
            {uploading ? <Loader2 className="animate-spin" aria-hidden="true" /> : <Sparkles aria-hidden="true" />}
            {uploading ? "Uploading…" : "Prepare files"}
          </Button>
        </div>

        {chosen.length > 0 && (
          <ul className="space-y-1 text-sm touch:space-y-2">
            {chosen.map((f, i) => (
              <li key={`${f.name}:${f.size}:${f.lastModified}`} className="flex min-w-0 items-center gap-2">
                <span className="min-w-0 flex-1 truncate">{f.name}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">{size(f.size)}</span>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="size-7 shrink-0 touch:size-11"
                  aria-label={`Remove ${f.name}`}
                  disabled={uploading}
                  onClick={() => {
                    const next = chosen.filter((_, j) => j !== i);
                    setChosen(next);
                    if (next.length <= MAX_FILES) setError(null);
                  }}
                >
                  <X aria-hidden="true" />
                </Button>
              </li>
            ))}
            <li className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className={cn(total > MAX_BYTES || chosen.length > MAX_FILES ? "text-destructive-text" : "text-muted-foreground")}>
                {chosen.length} of {MAX_FILES} files, {size(total)} of 25 MB
              </span>
              <button
                type="button"
                className="text-muted-foreground underline-offset-2 hover:underline touch:min-h-11 touch:px-2"
                disabled={uploading}
                onClick={() => {
                  setChosen([]);
                  setError(null);
                }}
              >
                Remove all
              </button>
            </li>
          </ul>
        )}
        {error && (
          <p role="alert" className="text-sm text-destructive-text">
            {error}
          </p>
        )}

        <p className="rounded-lg border well p-3 text-xs leading-relaxed text-muted-foreground">
          The files are sent to Anthropic&apos;s Claude to be read, patient details included. They
          are deleted from our server as soon as they are read, and the prepared files after 30
          days (or when you delete them). Values are copied as written, never guessed: a date or
          amount it could not read is left as it was, with a warning. Old systems&apos; passwords
          are never copied.
        </p>

        {runs.length === 0 ? (
          <EmptyState
            compact
            icon={Sparkles}
            title="Nothing prepared yet"
            description="Each upload appears here with its files to download, in the order to import them."
          />
        ) : (
          <ul className="space-y-3">
            {runs.map((run) => (
              <RunItem
                key={run.id}
                clinicId={clinicId}
                run={run}
                onDeleted={() => startTransition(() => setRuns((rs) => rs.filter((r) => r.id !== run.id)))}
              />
            ))}
          </ul>
        )}
      </CardContent>
    </Card>
  );
}

function RunItem({ clinicId, run, onDeleted }: { clinicId: string; run: AiRunView; onDeleted: () => void }) {
  const reading = run.status === "queued" || run.status === "running";
  const details = run.clinicDetails ? Object.entries(run.clinicDetails) : [];
  return (
    <li className="space-y-3 rounded-lg border well p-3">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0 space-y-1">
          <div className="flex flex-wrap items-center gap-2">
            <StatusBadge status={run.status} />
            <span className="text-xs text-muted-foreground">
              {when(run.createdAt)}
              {run.createdByName ? ` · ${run.createdByName}` : ""}
              {/* Our cost, not the clinic's — only for those allowed to see it. */}
              {run.costPkr !== null && run.costPkr > 0 ? ` · cost Rs ${run.costPkr.toLocaleString("en-PK")}` : ""}
            </span>
          </div>
          <p className="text-sm break-words">{run.files.map((f) => f.name).join(", ")}</p>
        </div>
        {!reading && (
          <ConfirmDialog
            triggerLabel="Delete"
            triggerVariant="ghost"
            triggerClassName="h-7 px-2 text-xs text-destructive hover:text-destructive touch:h-10"
            title="Delete these prepared files?"
            description="The prepared files are deleted for good. Anything already imported from them stays."
            confirmLabel="Delete"
            confirmVariant="destructive"
            onConfirm={async () => {
              const r = await deleteAiRunAction(clinicId, run.id);
              if (!r.ok) return { error: "Could not delete them. Try again." };
              onDeleted();
            }}
          />
        )}
      </div>

      {reading && (
        <p className="text-sm text-muted-foreground">
          Reading the files — a long PDF can take a few minutes. You can leave this page; the
          files will be here when you come back.
        </p>
      )}
      {run.error && <p className="text-sm text-destructive-text">{run.error}</p>}

      {run.outputs.length > 0 && (
        <div className="space-y-2">
          <p className="text-xs font-medium text-muted-foreground">
            Download, check the rows with a warning, then import them in this order:
          </p>
          <ol className="divide-y divide-border rounded-lg border raised">
            {run.outputs.map((o, i) => (
              <li key={o.entity} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2">
                <div className="min-w-0">
                  <p className="text-sm font-medium">
                    {i + 1}. {LABELS[o.entity] ?? o.entity}
                  </p>
                  <p className="text-xs text-muted-foreground">
                    Total {o.rows.toLocaleString("en-PK")} row{o.rows === 1 ? "" : "s"}
                  </p>
                  <OutputRows
                    rows={[
                      { tone: "warning", count: o.warnings, label: "to check", nums: o.rowNumbers?.check },
                      { tone: "warning", count: o.needDoctor, label: "need their doctor added first", nums: o.rowNumbers?.needDoctor },
                      { tone: "destructive", count: o.errors - o.needDoctor, label: "would be skipped", nums: o.rowNumbers?.skip },
                      { tone: "muted", count: o.duplicates, label: "already in the clinic (skipped)", nums: o.rowNumbers?.duplicate },
                    ]}
                  />
                  {o.warnings + o.errors + o.duplicates > 0 && (
                    <RowsToCheck clinicId={clinicId} runId={run.id} entity={o.entity} />
                  )}
                </div>
                <a
                  href={`/api/admin/clinics/${clinicId}/import-ai/${run.id}/${o.entity}`}
                  className={cn(buttonVariants({ variant: "outline", size: "sm" }), "touch:h-10")}
                  download
                >
                  <Download aria-hidden="true" />
                  Download
                </a>
              </li>
            ))}
          </ol>
        </div>
      )}

      {details.length > 0 && (
        <div className="space-y-1">
          <p className="text-xs font-medium text-muted-foreground">
            The clinic&apos;s own details, as the files give them — not saved; copy what is right into
            the clinic&apos;s page.
          </p>
          <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-sm">
            {details.map(([k, v]) => (
              <div key={k} className="contents">
                <dt className="text-muted-foreground">{DETAIL_LABELS[k] ?? k}</dt>
                <dd className="min-w-0 break-words">{v}</dd>
              </div>
            ))}
          </dl>
        </div>
      )}

      {run.notes.length > 0 && (
        <details className="text-sm">
          <summary className="cursor-pointer text-xs font-medium text-muted-foreground">
            {run.notes.length} note{run.notes.length === 1 ? "" : "s"} from the reading
          </summary>
          <ul className="mt-1 list-disc space-y-0.5 pl-5 text-xs text-muted-foreground">
            {run.notes.map((n, i) => (
              <li key={i} className="break-words">
                {n}
              </li>
            ))}
          </ul>
        </details>
      )}
    </li>
  );
}

/** How many rows of each kind, and WHICH — the downloaded file's row numbers, as
 *  Excel shows them (the header is row 1). Long lists are cut short. */
function OutputRows({
  rows,
}: {
  rows: { tone: "warning" | "destructive" | "muted"; count: number; label: string; nums?: number[] }[];
}) {
  const shown = rows.filter((r) => r.count > 0);
  if (shown.length === 0) return null;
  const TONE = { warning: "text-warning-text", destructive: "text-destructive-text", muted: "text-muted-foreground" };
  const LIMIT = 12;
  return (
    <ul className="mt-0.5 space-y-0.5 text-xs">
      {shown.map((r) => (
        <li key={r.label} className={TONE[r.tone]}>
          {r.count.toLocaleString("en-PK")} {r.label}
          {r.nums && r.nums.length > 0 && (
            <span className="text-muted-foreground">
              {" "}— row{r.nums.length === 1 ? "" : "s"} {r.nums.slice(0, LIMIT).join(", ")}
              {r.nums.length > LIMIT ? ` and ${(r.nums.length - LIMIT).toLocaleString("en-PK")} more` : ""}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * "Show the rows": each row with a warning — its row number in the downloaded file,
 * what it is, and what to check — read back from the prepared file, so it works for
 * runs made before row numbers were stored too (owner, 2026-12-13).
 */
function RowsToCheck({ clinicId, runId, entity }: { clinicId: string; runId: string; entity: string }) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<AiOutputRow[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  const toggle = () => {
    if (open) return setOpen(false);
    setOpen(true);
    if (rows) return;
    start(async () => {
      const res = await aiOutputRowsAction(clinicId, runId, entity);
      if ("error" in res) setError(res.error);
      else setRows(res.rows);
    });
  };

  return (
    <div className="mt-1">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="text-xs font-medium text-primary underline-offset-2 hover:underline touch:min-h-11"
      >
        {open ? "Hide the rows" : "Show the rows"}
      </button>
      {open && (
        <div className="mt-1 rounded-md border well p-2 text-xs desk:max-h-80 desk:overflow-y-auto">
          {pending && !rows ? (
            <p className="flex items-center gap-1 text-muted-foreground">
              <Loader2 className="size-3 animate-spin" aria-hidden="true" /> Reading the file…
            </p>
          ) : error ? (
            <p className="text-destructive-text">{error}</p>
          ) : rows && rows.length === 0 ? (
            <p className="text-muted-foreground">No row has a warning.</p>
          ) : rows ? (
            <>
              <p className="mb-1 text-muted-foreground">
                Row numbers as in the downloaded file (the heading is row 1). The same notes are in its
                ai_warnings column.
              </p>
              <ul className="divide-y divide-border">
                {rows.map((r) => (
                  <li key={r.row} className="py-1.5">
                    <p className="font-medium">
                      Row {r.row}
                      {r.label ? <span className="font-normal text-muted-foreground"> · {r.label}</span> : null}
                    </p>
                    <ul className={cn("list-disc pl-4", r.skipped ? "text-destructive-text" : "text-warning-text")}>
                      {r.warnings.map((w) => (
                        <li key={w}>{w}</li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ul>
            </>
          ) : null}
        </div>
      )}
    </div>
  );
}
