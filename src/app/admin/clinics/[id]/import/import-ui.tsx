"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Download, FileUp, Upload } from "lucide-react";
import { SelectField } from "@/core/ui/select-field";
import { Checkbox } from "@/core/ui/checkbox";
import { Button, buttonVariants } from "@/core/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/core/ui/card";
import { TableCard } from "@/core/ui/table-card";
import { StickyActionBar } from "@/core/ui/action-bar";
import { ConfirmDialog } from "@/core/ui/confirm-dialog";
import { DataTable } from "@/core/ui/data-table";
import { Badge } from "@/core/ui/badge";
import { cn } from "@/core/lib/utils";
import { IMPORT_TEMPLATES, templateCsv } from "@/core/admin/import/templates";
import { csvLine } from "@/core/lib/csv";
import { FIELDS } from "@/core/admin/import/fields";
import type { ImportEntity, ImportPreview, ImportResult } from "@/core/admin/import/types";
import { commitImportAction, previewImportAction, undoImportAction } from "./actions";

const money = new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR", maximumFractionDigits: 0 });

type BatchView = {
  id: string;
  entity: string;
  filename: string | null;
  counts: Record<string, number>;
  status: string;
  createdByName: string | null;
  createdAt: string;
};

const LABELS: Record<ImportEntity, string> = {
  patients: "Patients",
  doctors: "Doctors",
  doctor_shares: "Doctor shares",
  doctor_procedure_shares: "Doctor procedure shares",
  procedures: "Procedures",
  visits: "Clinical notes",
  fin_invoice: "Invoices",
  fin_payment: "Payments",
  fin_expense: "Expenses",
  fin_payout: "Doctor payouts",
};
const RECORD_ENTITIES: ImportEntity[] = ["patients", "procedures", "visits"];
const DOCTOR_ENTITIES: ImportEntity[] = ["doctors", "doctor_shares", "doctor_procedure_shares"];
const FINANCE_ENTITIES: ImportEntity[] = ["fin_invoice", "fin_payment", "fin_expense", "fin_payout"];

/** The step's number, sized to sit on the title's baseline rather than above it. */
function StepNumber({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="mr-2 inline-flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/12 text-xs font-semibold tabular-nums text-primary-text"
    >
      {n}
    </span>
  );
}

export function ImportUI({ clinicId, batches }: { clinicId: string; batches: BatchView[] }) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const [entity, setEntity] = useState<ImportEntity>("patients");
  const [fileName, setFileName] = useState<string>("");
  const [preview, setPreview] = useState<ImportPreview | null>(null);
  const [mapping, setMapping] = useState<Record<string, string> | null>(null);
  const [result, setResult] = useState<ImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [deriveBalance, setDeriveBalance] = useState(false);
  const [pending, startTransition] = useTransition();

  const reset = () => {
    setPreview(null);
    setMapping(null);
    setResult(null);
    setError(null);
  };

  const saveCsv = (text: string, name: string) => {
    const blob = new Blob([text], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    a.click();
    URL.revokeObjectURL(url);
  };
  const downloadTemplate = () => saveCsv(templateCsv(entity), `${entity}-template.csv`);
  // Imported doctors and whether each can sign in yet — made here from the result.
  const downloadCredentials = () => {
    const rows = result?.credentials ?? [];
    const lines = [csvLine(["Doctor", "Username", "Login"]), ...rows.map((c) => csvLine([c.name, c.username, c.hasLogin ? "Password as in your sheet" : "No login yet - the clinic admin sets it on Team"]))];
    const text = `\ufeff${lines.join("\r\n")}\r\n`;
    saveCsv(text, "doctor-sign-in-details.csv");
  };

  const formData = () => {
    const file = fileRef.current?.files?.[0];
    if (!file) return null;
    const fd = new FormData();
    fd.append("entity", entity);
    fd.append("file", file);
    if (mapping) fd.append("mapping", JSON.stringify(mapping));
    if (entity === "fin_payment" && deriveBalance) fd.append("deriveOpeningBalance", "1");
    return fd;
  };

  const runPreview = () => {
    const fd = formData();
    if (!fd) {
      setError("Choose a file first.");
      return;
    }
    setError(null);
    setResult(null);
    startTransition(async () => {
      const r = await previewImportAction(clinicId, fd);
      if ("error" in r) setError(r.error);
      else {
        setPreview(r);
        setMapping(r.mapping); // reflect what the server auto-detected / resolved
      }
    });
  };

  const setField = (key: string, header: string) =>
    setMapping((m) => ({ ...(m ?? {}), [key]: header }));

  const runImport = () => {
    const fd = formData();
    if (!fd) return;
    startTransition(async () => {
      const r = await commitImportAction(clinicId, fd);
      if ("error" in r) setError(r.error);
      else {
        setResult(r);
        setPreview(null);
        router.refresh();
      }
    });
  };

  return (
    <div className="space-y-6">
      {/* Entity + template */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            <StepNumber n={1} /> What are you importing?
          </CardTitle>
          <CardDescription>
            Pick the record type, then download its template so the columns match.
          </CardDescription>
        </CardHeader>
        <CardContent>
        <div className="space-y-3">
          <EntityGroup title="Records" ids={RECORD_ENTITIES} entity={entity} onPick={(id) => { setEntity(id); reset(); }} />
          <EntityGroup title="Doctors and their shares" ids={DOCTOR_ENTITIES} entity={entity} onPick={(id) => { setEntity(id); reset(); }} />
          <EntityGroup title="Financial history (read-only archive)" ids={FINANCE_ENTITIES} entity={entity} onPick={(id) => { setEntity(id); reset(); }} />
        </div>
        <div className="mt-4 flex flex-wrap items-start justify-between gap-3 rounded-lg border well p-3">
          {/* `basis-64` rather than `flex-1`: flex-1 lets the note shrink without
              limit, so at phone width it became a six-word-wide column beside the
              button instead of wrapping the button onto its own line. */}
          <p className="min-w-0 flex-1 basis-64 text-xs leading-relaxed text-muted-foreground">
            {IMPORT_TEMPLATES[entity].note}
          </p>
          <Button
            type="button"
            size="sm"
            variant="outline"
            className="shrink-0"
            onClick={downloadTemplate}
          >
            <Download aria-hidden="true" />
            Download template
          </Button>
        </div>
        </CardContent>
      </Card>

      {/* Upload */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">
            <StepNumber n={2} /> Upload the filled file
          </CardTitle>
          <CardDescription>
            CSV or Excel. Nothing is written yet — the next step shows what would happen.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <div className="flex flex-wrap items-center gap-2">
            {/* The LABEL is the control: a file input's own button cannot be made to
                match a real one's height or hover, so it sat 30px tall beside 36px
                buttons here and on every other picker in the app. */}
            <label className={cn(buttonVariants({ variant: "outline" }), "cursor-pointer")}>
              {fileName ? "Choose another" : "Choose file"}
              <input
                ref={fileRef}
                type="file"
                accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                onChange={(e) => {
                  setFileName(e.target.files?.[0]?.name ?? "");
                  reset();
                }}
                className="sr-only"
              />
            </label>
            {/* `sr-only` takes away the browser's own "No file chosen", and a picker
                that says nothing after a pick looks like it did not work. */}
            <span className="min-w-0 flex-1 truncate text-sm text-muted-foreground">
              {fileName || "No file chosen"}
            </span>
            <Button onClick={runPreview} disabled={pending || !fileName}>
              {pending ? "Checking…" : "Preview"}
            </Button>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <div className="rounded-lg border border-destructive/50 bg-destructive/5 p-3 text-sm text-destructive">
          {error}
        </div>
      ) : null}

      {/* Column mapping — match the file's columns to FlexicaAI fields, then re-check. */}
      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              <StepNumber n={3} /> Check the column mapping
            </CardTitle>
            <CardDescription>
              We matched your columns to FlexicaAI fields. Fix any wrong match, then
              re-check. Required fields are marked.
            </CardDescription>
          </CardHeader>
          <CardContent>
          <div className="grid gap-2 sm:grid-cols-2">
            {FIELDS[entity].map((f) => {
              const val = mapping?.[f.key] ?? "";
              const missingReq = f.required && !val;
              return (
                <label key={f.key} className="flex items-center justify-between gap-2 text-sm touch:flex-col touch:items-stretch touch:gap-1.5">
                  <span className={missingReq ? "font-medium text-destructive" : "text-muted-foreground"}>
                    {f.label}
                    {f.required ? " *" : ""}
                  </span>
                  <SelectField
                    value={val}
                    onValueChange={(next) => setField(f.key, next)}
                    options={[{ value: "", label: "— none —" }, ...preview.headers.map((h) => ({ value: h, label: h }))]}
                    ariaLabel={`Column for ${f.label}`}
                    className="h-8 min-w-[9rem] max-w-[12rem] touch:h-11 touch:max-w-none"
                  />
                </label>
              );
            })}
          </div>
          <div className="mt-4">
            <Button size="sm" variant="outline" onClick={runPreview} disabled={pending}>
              {pending ? "Checking…" : "Re-check with this mapping"}
            </Button>
          </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Preview (dry run) */}
      {preview ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">
              <StepNumber n={4} /> Review, then import
            </CardTitle>
            <CardDescription>
              This is a dry run — nothing has been written. Rows with errors are left
              out, and the whole import can be undone afterwards.
            </CardDescription>
          </CardHeader>
          <CardContent>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            <Stat label="Ready to import" value={preview.ready} tone="text-success-text" />
            <Stat label="Duplicates (skip)" value={preview.duplicates} />
            <Stat label="Warnings" value={preview.warnings} tone={preview.warnings ? "text-warning-text" : ""} />
            <Stat label="Errors (excluded)" value={preview.errored} tone={preview.errored ? "text-destructive" : ""} />
          </div>

          {preview.issues.length > 0 ? (
            <div className="mt-4 max-h-64 overflow-y-auto rounded-md border well">
              {/* A list, not a table: it reads the same on a phone (screen rules §6). */}
              <ul className="divide-y text-sm">
                {preview.issues.map((iss, i) => (
                  <li key={i} className="flex gap-3 px-3 py-2">
                    <span className="w-14 shrink-0 tabular-nums text-muted-foreground">Row {iss.row}</span>
                    <span className={cn("min-w-0", iss.level === "error" ? "text-destructive" : "text-warning-text")}>
                      {iss.message}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {/* Reconciliation footer — the operator matches these against the old system. */}
          {preview.totals && preview.totals.length > 0 ? (
            <div className="mt-4 flex flex-wrap gap-4 rounded-md border well p-3 text-sm">
              {preview.totals.map((t) => (
                <div key={t.label}>
                  <span className="text-muted-foreground">{t.label}: </span>
                  <span className="font-semibold tabular-nums">{money.format(t.amount)}</span>
                </div>
              ))}
              <span className="text-xs text-muted-foreground">Totals of the rows that will import. Check them against your old system.</span>
            </div>
          ) : null}

          {/* The one bridge to live data — opt-in, payments pass only. */}
          {entity === "fin_payment" ? (
            <label className="mt-3 flex items-start gap-2 rounded-md border well p-3 text-sm">
              <Checkbox className="mt-0.5" checked={deriveBalance} onCheckedChange={setDeriveBalance} />
              <span>
                <span className="font-medium">Set each patient&apos;s outstanding balance from this history</span>
                <span className="block text-xs text-muted-foreground">
                  After importing, each patient&apos;s dues become their imported invoices minus payments. Import invoices first. Replaces any balance from the patient sheet. Leave off to keep that.
                </span>
              </span>
            </label>
          ) : null}

          {/* On a phone or tablet the Import button is a bar fixed to the bottom, in
              thumb reach (screen rules §7). */}
          <StickyActionBar className="mt-4 gap-3">
            <Button onClick={runImport} disabled={pending || preview.ready === 0}>
              <Upload className="size-4" aria-hidden="true" />
              {pending ? "Importing…" : `Import ${preview.ready} ${LABELS[entity]}`}
            </Button>
            <span className="text-xs text-muted-foreground">
              {preview.totalRows} row{preview.totalRows === 1 ? "" : "s"} in the file.
            </span>
          </StickyActionBar>
          </CardContent>
        </Card>
      ) : null}

      {/* Result */}
      {result ? (
        <div className="rounded-lg border border-success/35 bg-success/[0.06] p-4 text-sm">
          <p className="font-medium text-success-text">
            Imported {result.imported} {LABELS[entity]}.
          </p>
          <p className="mt-1 text-muted-foreground">
            {result.skipped} skipped (duplicates) · {result.errored} excluded (errors) · {result.warnings} imported with warnings.
          </p>
          {result.credentials?.length ? (
            <div className="mt-3 space-y-2">
              <p className="font-medium text-foreground">
                Doctors added. Those with a username and password in the sheet can sign in now and
                are asked to set their own password; the rest have no login yet — the clinic admin
                sets it under Team.
              </p>
              <Button type="button" variant="outline" size="sm" onClick={downloadCredentials}>
                <Download aria-hidden="true" /> Download the list (CSV)
              </Button>
              {/* A DataTable, so on a phone each doctor is a card (screen rules §6). */}
              <DataTable
                rows={result.credentials}
                getRowKey={(c) => c.username}
                empty="No doctors"
                minWidthClassName="min-w-[28rem]"
                columns={[
                  { id: "name", header: "Doctor", card: "primary", cell: (c) => c.name },
                  {
                    id: "username",
                    header: "Username",
                    card: "secondary",
                    cell: (c) => <span className="font-mono">{c.username}</span>,
                  },
                  {
                    id: "login",
                    header: "Login",
                    card: "status",
                    cell: (c) =>
                      c.hasLogin ? (
                        <Badge variant="success">Password as in your sheet</Badge>
                      ) : (
                        <Badge variant="warning">No login yet — set on Team</Badge>
                      ),
                  },
                ]}
              />
            </div>
          ) : null}
        </div>
      ) : null}

      {/* History */}
      <TableCard title="Import history">
        <DataTable
          rows={batches}
          getRowKey={(b) => b.id}
          empty="No imports yet"
          emptyIcon={FileUp}
          minWidthClassName="min-w-[36rem]"
          initialSort={{ id: "when", dir: "desc" }}
          columns={[
            {
              id: "when",
              header: "When",
              label: "When",
              cardTitle: true,
              sortValue: (b) => b.createdAt,
              cell: (b) => (
                <span className={b.status !== "active" ? "text-muted-foreground" : ""}>
                  {new Date(b.createdAt).toLocaleString("en-GB", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" })}
                </span>
              ),
            },
            {
              id: "what",
              header: "What",
              sortValue: (b) => b.entity,
              cell: (b) => (
                <span>
                  {entityLabel(b.entity)}
                  {b.filename ? <span className="block text-xs text-muted-foreground">{b.filename}</span> : null}
                </span>
              ),
            },
            {
              id: "result",
              header: "Result",
              cell: (b) =>
                b.status !== "active" ? (
                  <span className="text-muted-foreground">Undone</span>
                ) : (
                  <span>
                    {b.counts.imported ?? 0} {isShareEntity(b.entity) ? "changed" : "imported"}{b.counts.skipped ? `, ${b.counts.skipped} skipped` : ""}
                  </span>
                ),
            },
            { id: "by", header: "By", sortValue: (b) => b.createdByName ?? "", cell: (b) => <span className="text-muted-foreground">{b.createdByName ?? "—"}</span> },
            {
              id: "actions",
              header: "",
              align: "right",
              hideOnCard: false,
              cell: (b) => (b.status === "active" ? <UndoBatchButton clinicId={clinicId} batchId={b.id} entity={b.entity} /> : null),
            },
          ]}
        />
      </TableCard>
    </div>
  );
}

/** A labelled group of entity-picker buttons (Records / Financial history). */
function EntityGroup({
  title,
  ids,
  entity,
  onPick,
}: {
  title: string;
  ids: ImportEntity[];
  entity: ImportEntity;
  onPick: (id: ImportEntity) => void;
}) {
  return (
    <div>
      <div className="mb-1.5 text-xs font-medium text-muted-foreground">{title}</div>
      <div className="flex flex-wrap items-center gap-2">
        {ids.map((id) => (
          <button
            key={id}
            type="button"
            onClick={() => onPick(id)}
            aria-pressed={entity === id}
            className={cn(
              "rounded-lg border px-3 py-1.5 text-sm transition-colors touch:min-h-11 touch:px-4",
              entity === id ? "border-primary bg-primary/10" : "hover:bg-accent",
            )}
          >
            {LABELS[id]}
          </button>
        ))}
      </div>
    </div>
  );
}

/** Friendly label for a stored batch entity (falls back to the raw string). */
function entityLabel(e: string): string {
  return (LABELS as Record<string, string>)[e] ?? e;
}

function Stat({ label, value, tone = "" }: { label: string; value: number; tone?: string }) {
  return (
    <div className="rounded-md border well p-3">
      <div className="text-xs text-muted-foreground">{label}</div>
      <div className={cn("text-2xl font-semibold tabular-nums", tone)}>{value}</div>
    </div>
  );
}

/** The per-row "Undo import" action (styled confirm + refresh). */
/** These imports CHANGE doctors already at the clinic rather than add records. */
const isShareEntity = (e: string) => e === "doctor_shares" || e === "doctor_procedure_shares";

function UndoBatchButton({ clinicId, batchId, entity }: { clinicId: string; batchId: string; entity: string }) {
  const router = useRouter();
  return (
    <ConfirmDialog
      triggerLabel="Undo"
      triggerVariant="ghost"
      triggerClassName="h-6 px-2 text-xs text-destructive hover:text-destructive"
      title="Undo this import?"
      description={
        isShareEntity(entity)
          ? "Each fee and share it changed goes back to what it was before — except any changed by hand since. You can fix the file and re-import afterwards."
          : "It soft-deletes every record this batch created. You can fix the file and re-import afterwards."
      }
      confirmLabel="Undo import"
      confirmVariant="destructive"
      onConfirm={async () => {
        await undoImportAction(clinicId, batchId);
        router.refresh();
      }}
    />
  );
}
