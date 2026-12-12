import { sql } from "drizzle-orm";
import {
  boolean,
  date,
  index,
  integer,
  jsonb,
  numeric,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import { clinics, patients, users } from "@/core/db/schema/identity";
import { visits } from "@/core/db/schema/clinical";
import {
  CLINIC_PAYMENT_KIND_ROWS,
  PAYMENT_METHOD_ROWS,
  type ClinicPaymentKindCode,
  type PaymentMethodCode,
  IMPORT_BATCH_STATUS_ROWS,
  IMPORT_AI_RUN_STATUS_ROWS,
  ANNOUNCEMENT_LEVEL_ROWS,
  AI_PROVIDER_ROWS,
  TAX_MODE_ROWS,
  RECURRENCE_ROWS,
  type ImportBatchStatusCode,
  type ImportAiRunStatusCode,
  type AnnouncementLevelCode,
  type AiProviderCode,
  type TaxModeCode,
  type RecurrenceCode,
} from "@/core/db/vocabulary-seed";
import {
  clinicPaymentKinds,
  paymentMethods,
  vocabularyRef,
  importBatchStatuses,
  importAiRunStatuses,
  announcementLevels,
  aiProviders,
  taxModes,
  recurrences,
} from "@/core/db/schema/vocabulary";
import { softDeleteColumns } from "@/core/db/schema/_shared";

/**
 * Platform and company tables — the audit trail, data imports, announcements,
 * and FlexicaAI's OWN books (what clinics pay us, what serving them costs).
 *
 * Part of the schema split (delta D-09) — see `./index.ts`.
 */

/**
 * Import batches — one row per data-import run (super-admin clinic onboarding). Rows
 * it created carry `import_batch_id` so a whole import can be undone in one action
 * (soft-delete the batch). Company-side record of a per-clinic action. See
 * docs/import-plan.md.
 */
/** One row an import changed: which, and its values before and after (null = no row). */
export type ImportUndoEntry = {
  kind: "doctor" | "procedure_share";
  doctorId: string;
  procedureId?: string;
  before: Record<string, number> | null;
  after: Record<string, number>;
};

export const importBatches = pgTable(
  "import_batches",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    entity: text("entity").notNull(), // patients | procedures
    filename: text("filename"),
    // {imported, skipped, warnings, ...} snapshot for the summary.
    counts: jsonb("counts").$type<Record<string, number>>().notNull().default({}),
    status: vocabularyRef<ImportBatchStatusCode>(IMPORT_BATCH_STATUS_ROWS, "status")
      .notNull()
      .default("active")
      .references(() => importBatchStatuses.id),
    createdBy: uuid("created_by"),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    // An import that CHANGES existing rows rather than adding them (doctor shares,
    // owner 2026-12-13) keeps what it changed: per row, the values before and after,
    // so Undo can put back the old ones — and leave alone any changed since.
    undoData: jsonb("undo_data").$type<ImportUndoEntry[]>(),
  },
  (t) => [index("import_batches_clinic_idx").on(t.clinicId, t.createdAt)],
);

/**
 * AI-prepared import files (owner, 2026-12-13): the super admin / account manager
 * uploads whatever a new clinic handed over (PDF, CSV, Excel, photos) and Claude turns
 * it into our import templates, one CSV per kind, each row carrying the import
 * page's own warnings. NOTHING here writes clinic data — the files are downloaded,
 * corrected and imported through the normal Import page. Sources are deleted once
 * read; the outputs live under STORAGE_DIR at `outputs[].key`.
 * core/admin/import/ai-prepare.ts, docs/import-plan.md §10.
 */
export const importAiRuns = pgTable(
  "import_ai_runs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    status: vocabularyRef<ImportAiRunStatusCode>(IMPORT_AI_RUN_STATUS_ROWS, "status")
      .notNull()
      .references(() => importAiRunStatuses.id),
    // What was uploaded: name, size, type, and the storage key until it is read.
    files: jsonb("files").$type<{ name: string; size: number; type: string; key: string | null }[]>().notNull().default([]),
    // One CSV per kind of record found, with the import page's counts for it.
    outputs: jsonb("outputs")
      .$type<{ entity: string; key: string; rows: number; errors: number; duplicates: number; warnings: number; needDoctor?: number; rowNumbers?: { check: number[]; skip: number[]; needDoctor: number[]; duplicate: number[] } }[]>()
      .notNull()
      .default([]),
    // The clinic's own details, if the files named them (shown, never applied).
    clinicDetails: jsonb("clinic_details").$type<Record<string, string>>(),
    // What the reader could not use, per file ("page 4 unreadable", "sheet skipped").
    notes: jsonb("notes").$type<string[]>().notNull().default([]),
    error: text("error"),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    createdBy: uuid("created_by"),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    startedAt: timestamp("started_at", { withTimezone: true }),
    finishedAt: timestamp("finished_at", { withTimezone: true }),
    ...softDeleteColumns(),
  },
  (t) => [index("import_ai_runs_clinic_idx").on(t.clinicId, t.createdAt)],
);

/**
 * Imported financial-history archive (Feature: financial-archive-plan.md). A clinic
 * migrating off its old PMS uploads its old bills/receipts/expenses/doctor-payouts as
 * per-transaction rows so the past is searchable inside FlexicaAI forever.
 *
 * READ-ONLY archive — NEVER joined by a live report. FlexicaAI's money (sales/shares/
 * receivables/P&L) is derived from completed appointments through the billing engine;
 * these rows never happened *in FlexicaAI*, so they must not enter those ledgers or they
 * would double-count revenue and distort every metric. The ONLY sanctioned bridge to
 * live data is the collectible remainder → `patients.opening_balance` (opt-in on the
 * payments commit). One generic table (not five per-entity) with a `type` discriminator
 * and a `raw` jsonb keeping the original row verbatim, so nothing is lost.
 *
 * Uploaded admin-side (owner/super-admin/account-manager) via the clinic-detail
 * importer, gated by `import:create`; the clinic gets a read-only viewer. Reuses the
 * import machinery: `import_batch_id` groups a batch, undone by soft-deleting the group.
 */
export const importedTransactions = pgTable(
  "imported_transactions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    // 'invoice' | 'payment' | 'refund' | 'expense' | 'doctor_payout' (+ optional
    // 'doctor_earning'). Free text, not an enum, so a new kind needs no migration.
    type: text("type").notNull(),
    // The historical date, as given (date-only → no timezone drift). Nullable: a row
    // with no parseable date is a data-quality warning, not a silent now().
    txnDate: date("txn_date"),
    // Whole-PKR snapshot, ALWAYS positive; `type` carries the direction (money in =
    // payment; money out to a patient = refund; expense/doctor_payout = money out).
    amount: integer("amount").notNull().default(0),
    // Who it concerns. Snapshot name ALWAYS set; the *_id only when matched to a live
    // record (both nullable — a money sheet may reference people not in FlexicaAI).
    patientId: uuid("patient_id").references(() => patients.id, { onDelete: "set null" }),
    patientName: text("patient_name"),
    externalPatientRef: text("external_patient_ref"), // their old patient no. (match + display)
    doctorId: uuid("doctor_id").references(() => users.id, { onDelete: "set null" }),
    doctorName: text("doctor_name"),
    // Descriptive, all as given.
    description: text("description"), // line summary / category / memo
    reference: text("reference"), // their old invoice / receipt / voucher no.
    // Deliberately NOT bound to core/finance/payment-methods.ts: this archives
    // whatever the clinic’s previous system wrote, verbatim (e.g. 'card', 'JazzCash').
    method: text("method"),
    // The ENTIRE original row, verbatim — so nothing is lost and a future specialised
    // report is recoverable without a re-import.
    raw: jsonb("raw").$type<Record<string, string>>(),
    // The import batch this row came from (undo group). No FK — batches are a
    // company-side record (matches patients.importBatchId).
    importBatchId: uuid("import_batch_id"),
    ...softDeleteColumns(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // The viewer scans "this clinic's rows of this type, by date".
    index("imported_txn_clinic_type_date_idx").on(t.clinicId, t.type, t.txnDate),
    index("imported_txn_patient_idx").on(t.patientId),
    index("imported_txn_doctor_idx").on(t.doctorId),
    index("imported_txn_batch_idx").on(t.importBatchId),
    // Contains-search on the person + their old document number.
    index("imported_txn_patient_trgm_idx").using("gin", t.patientName.op("gin_trgm_ops")),
    index("imported_txn_doctor_trgm_idx").using("gin", t.doctorName.op("gin_trgm_ops")),
    index("imported_txn_reference_idx").on(t.clinicId, t.reference),
    // Trash listing (undo) per clinic: only trashed rows.
    index("imported_txn_deleted_idx")
      .on(t.clinicId, t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
  ],
);

/**
 * `clinic_payments` — the CLINIC → FlexicaAI subscription ledger (manual billing, v1).
 * Mirrors `patient_payments`: each row is a payment RECEIVED from a clinic, covering
 * `months_covered` months, which pushes the clinic's derived `paid_through` forward
 * (unpaid time carries forward as a running balance). Super-admin only. Soft-deletable
 * (a void). See core/admin/billing.ts + docs/super-admin-plan.md §5.1/§11 Feature 6.
 */
/**
 * What a clinic was charged, and from when — the subscription's PRICE HISTORY.
 *
 * WHY IT EXISTS: without it, `clinics.monthly_price` is the only price there is, so
 * every past month is re-evaluated at TODAY's figure. Raising a clinic from 5,000 to
 * 8,000 turned six months of perfect payment into three unpaid months and a 0.67
 * rating on the analytics scorecard — a price rise reading as a payment collapse.
 *
 * One row per change, never edited. `effective_from` is when the new price starts
 * applying, and a month is charged at the price in force ON ITS DUE DATE — so raising
 * the price today does not retroactively re-invoice a month already billed at the old
 * one. That is the whole point.
 *
 * `clinics.monthly_price` remains the CURRENT price and the single value the UI edits;
 * this table is the record of how it got there. The two cannot drift because
 * `setClinicPrice` writes both in the same action.
 */
export const clinicPriceChanges = pgTable(
  "clinic_price_changes",
  {
    id: serial("id").primaryKey(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    price: integer("price").notNull(), // PKR / month
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by"),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("clinic_price_changes_clinic_from_idx").on(t.clinicId, t.effectiveFrom)],
);

export type ClinicPriceChange = typeof clinicPriceChanges.$inferSelect;

export const clinicPayments = pgTable(
  "clinic_payments",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    amount: integer("amount").notNull().default(0), // PKR (always positive; sign from kind)
    // 'payment' = money IN from the clinic (+balance, +cash revenue); 'refund' =
    // money OUT to the clinic (−balance, −cash revenue); 'credit' = non-cash account
    // credit / goodwill (+balance, NOT cash revenue). See core/admin/billing.ts.
    kind: vocabularyRef<ClinicPaymentKindCode>(CLINIC_PAYMENT_KIND_ROWS, "kind_id")
      .notNull()
      .default("payment")
      .references(() => clinicPaymentKinds.id),
    method: vocabularyRef<PaymentMethodCode>(PAYMENT_METHOD_ROWS, "method_id").references(
      () => paymentMethods.id,
    ),
    reference: text("reference"),
    monthsCovered: integer("months_covered").notNull().default(1), // pushes paid_through
    note: text("note"),
    // The subscription invoice this money was for (migration 0142). NULL = not tied to
    // one: the clinic's BALANCE never reads this (computeClinicBalance sums every
    // payment, as before) — it only decides which invoice shows as paid. `set null`, not
    // cascade: an invoice is never hard-deleted except by a legal purge, and a purge
    // must not take the money record with it.
    invoiceId: uuid("invoice_id").references(() => clinicInvoices.id, { onDelete: "set null" }),
    // How much of `amount` was for ONE-TIME FEES (training, implementation… migration
    // 0152, owner 2026-11-17); the rest is subscription. 0 for every older row. The
    // subscription balance reads `amount − fee_amount` (`subscriptionShare`), so fee
    // money can never be counted as months paid; the fees' paid figure reads this.
    // Same sign rule as the amount: a refund's fee share comes back off the fees.
    feeAmount: integer("fee_amount").notNull().default(0),
    // Set on the CREDIT a discounted invoice writes (0154): which invoice's discount
    // it is. Written, changed, voided and restored only with that invoice
    // (`core/admin/clinic-invoices.ts`), never linked to an invoice as a payment.
    discountOfInvoiceId: uuid("discount_of_invoice_id").references(() => clinicInvoices.id, {
      onDelete: "set null",
    }),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    recordedBy: uuid("recorded_by"),
    recordedByName: text("recorded_by_name"),
    ...softDeleteColumns(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    // Drives the sign in computeClinicBalance and whether the amount counts as cash
    // collected in the company P&L. An unrecognised kind is added as a plain payment,
    // overstating what we actually banked.
    index("clinic_payments_clinic_occurred_idx").on(t.clinicId, t.occurredAt),
    // Each invoice's paid figure sums the payments pointing at it.
    index("clinic_payments_invoice_idx")
      .on(t.invoiceId)
      .where(sql`${t.invoiceId} is not null`),
    index("clinic_payments_deleted_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
  ],
);

/**
 * Platform cost rates (Owner Finance — the COMPANY's serving-cost config). NOT a
 * tenant table (no `clinic_id`): these are FlexicaAI's own unit costs for the metered
 * dependencies. Every rate change inserts a NEW row (history) with `effectiveFrom`
 * — the latest row is the current rate; past periods can later be costed at the
 * rate that was live then. Unit costs are stored in `currency` (USD by default) as
 * decimals; `usdToPkr` converts to the PKR the rest of the app shows. v1 is a
 * count×rate estimate (scribe calls from `visits`, WhatsApp from `whatsapp_messages`)
 * — precise token/minute metering is a later add. See core/admin/cost.ts.
 */
export const platformCostRates = pgTable(
  "platform_cost_rates",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // ESTIMATE rates (count × rate) — a flat cost per scribe call (fallback for a
    // visit with no metered usage) and per WhatsApp message, in `currency`.
    scribeCallCost: numeric("scribe_call_cost", { precision: 12, scale: 6 }).notNull().default("0"),
    whatsappMsgCost: numeric("whatsapp_msg_cost", { precision: 12, scale: 6 }).notNull().default("0"),
    // METERED rates (accurate) — Whisper per audio MINUTE, Claude per 1M input /
    // output TOKENS. Used when a scribe call logs real usage (see ai_usage). USD.
    whisperMinuteCost: numeric("whisper_minute_cost", { precision: 12, scale: 6 }).notNull().default("0"),
    claudeInputCost: numeric("claude_input_cost", { precision: 12, scale: 6 }).notNull().default("0"),
    claudeOutputCost: numeric("claude_output_cost", { precision: 12, scale: 6 }).notNull().default("0"),
    currency: text("currency").notNull().default("USD"),
    usdToPkr: numeric("usd_to_pkr", { precision: 12, scale: 4 }).notNull().default("0"),
    // International-transaction TAX/CHARGES a Pakistani bank adds on the USD payment to
    // the AI/WhatsApp providers (foreign-transaction fee + FED on it + advance tax + any
    // extra). Applied as a % MARKUP on the PKR serving cost at report time (ai_usage
    // stays the raw provider cost). Two modes so the owner can either itemise or enter a
    // single figure; all default 0 → no markup until configured. See core/admin/cost.ts.
    taxMode: vocabularyRef<TaxModeCode>(TAX_MODE_ROWS, "tax_mode")
      .notNull()
      .default("itemized")
      .references(() => taxModes.id),
    foreignTxnFeePct: numeric("foreign_txn_fee_pct", { precision: 12, scale: 4 }).notNull().default("0"),
    fedPct: numeric("fed_pct", { precision: 12, scale: 4 }).notNull().default("0"),
    advanceTaxPct: numeric("advance_tax_pct", { precision: 12, scale: 4 }).notNull().default("0"),
    additionalTaxPct: numeric("additional_tax_pct", { precision: 12, scale: 4 }).notNull().default("0"),
    totalTaxPct: numeric("total_tax_pct", { precision: 12, scale: 4 }).notNull().default("0"),
    effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
    createdBy: uuid("created_by"),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("platform_cost_rates_effective_idx").on(t.effectiveFrom)],
);

/**
 * AI usage meter (Owner Finance — precise serving cost). One row per PAID AI call in
 * a scribe run: a `whisper` row (audio seconds) + a `claude` row (input/output
 * tokens). `cost_pkr` is SNAPSHOTTED at the rates live when recorded (so a later rate
 * change never rewrites history), computed by `core/ai/usage.ts` from
 * `platform_cost_rates`. Lets `computeServingCost` use metered cost instead of the
 * flat per-call estimate. Carries `clinic_id` (cross-tenant reads run `unscoped`).
 */
export const aiUsage = pgTable(
  "ai_usage",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    visitId: uuid("visit_id").references(() => visits.id, { onDelete: "set null" }),
    provider: vocabularyRef<AiProviderCode>(AI_PROVIDER_ROWS, "provider")
      .notNull()
      .references(() => aiProviders.id),
    model: text("model"),
    audioSeconds: integer("audio_seconds").notNull().default(0),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    costPkr: integer("cost_pkr").notNull().default(0), // snapshot at record-time rates
    // Set = the call prepared a clinic's import files with AI (ADR-040). That is the
    // COMPANY's onboarding cost, never the clinic's serving cost (owner, 2026-12-13):
    // every serving-cost read filters `import_run_id IS NULL`. No FK on purpose — an
    // ON DELETE SET NULL would quietly move the cost back onto the clinic.
    importRunId: uuid("import_run_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("ai_usage_clinic_occurred_idx").on(t.clinicId, t.occurredAt),
    index("ai_usage_occurred_idx").on(t.occurredAt),
    index("ai_usage_visit_idx").on(t.visitId),
    index("ai_usage_import_run_idx").on(t.importRunId).where(sql`${t.importRunId} is not null`),
  ],
);

/**
 * Company expense categories (Owner Finance — the COMPANY's opex). FlexicaAI's own
 * cost buckets (Payroll, Rent, …). NOT a tenant table (no `clinic_id`). Deactivate
 * with `is_active` (kept for history). See core/admin/company-expenses.ts.
 */
export const companyExpenseCategories = pgTable("company_expense_categories", {
  id: uuid("id").primaryKey().defaultRandom(),
  name: text("name").notNull(),
  isActive: boolean("is_active").notNull().default(true),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Company expenses (Owner Finance — the COMPANY's operating costs: payroll, rent,
 * software, marketing, …). Feeds the company P&L (net profit = collected revenue −
 * serving cost − these). NOT a tenant table (no `clinic_id` — it's FlexicaAI's own
 * cost, so the tenant guard ignores it). Soft-deletable (recoverable); `recurring`
 * tags a repeating cost the cron materialises each period (reusing the clinic
 * recurring date math). ACL + audit live in the action layer.
 */
export const companyExpenses = pgTable(
  "company_expenses",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    categoryId: uuid("category_id").references(() => companyExpenseCategories.id, {
      onDelete: "set null",
    }),
    amount: integer("amount").notNull().default(0), // PKR
    incurredOn: date("incurred_on").notNull(),
    vendor: text("vendor"),
    method: vocabularyRef<PaymentMethodCode>(PAYMENT_METHOD_ROWS, "method_id").references(
      () => paymentMethods.id,
    ),
    reference: text("reference"),
    note: text("note"),
    recurring: boolean("recurring").notNull().default(false),
    recurrence: vocabularyRef<RecurrenceCode>(RECURRENCE_ROWS, "recurrence").references(
      () => recurrences.id,
    ),
    nextRunOn: date("next_run_on"),
    createdBy: uuid("created_by"),
    createdByName: text("created_by_name"),
    ...softDeleteColumns(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("company_expenses_incurred_idx").on(t.incurredOn),
    index("company_expenses_category_idx").on(t.categoryId),
    index("company_expenses_deleted_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
    index("company_expenses_recurring_due_idx")
      .on(t.nextRunOn)
      .where(sql`${t.recurring} = true and ${t.deletedAt} is null`),
  ],
);

/**
 * Company settings (Owner Finance) — a SINGLETON config row for FlexicaAI itself (not
 * a tenant). Holds the company-global subscription-invoice counter + prefix (FlexicaAI
 * issues one numbered sequence across all clinics). Seeded lazily. See
 * core/admin/clinic-invoices.ts.
 */
export const companySettings = pgTable("company_settings", {
  id: uuid("id").primaryKey().defaultRandom(),
  // Subscription invoices are numbered from 1001 (owner, 2026-11-18: FA-INV-1001,
  // …1999, 2000…). Migration 0156 lifted the counter; `issueClinicInvoice` also never
  // allocates below `FIRST_SUBSCRIPTION_INVOICE_NO`, so a fresh database starts there too.
  nextInvoiceNo: integer("next_invoice_no").notNull().default(1001),
  // "FA" for FlexicaAI (owner, 2026-11-11; was "KL-INV-", a placeholder — migration
  // 0144). The label is prefix + number, worked out on every read, so a change of
  // prefix re-labels invoices already issued too.
  invoicePrefix: text("invoice_prefix").notNull().default("FA-INV-"),
  // Company-wide default for the Owner Overview churn threshold: a live clinic quiet
  // for ≥ this many days is "at risk". The Overview dropdown overrides it per-view.
  churnInactiveDays: integer("churn_inactive_days").notNull().default(21),
  // Usage/cost anomaly-flag thresholds (Overview). thin_margin = serving cost ≥ this
  // % of MRR; usage_spike = serving cost ≥ this × the prior period, ignoring costs
  // below the floor. See core/admin/health.ts.
  thinMarginPct: integer("thin_margin_pct").notNull().default(50),
  spikeMultiple: integer("spike_multiple").notNull().default(3),
  spikeFloorPkr: integer("spike_floor_pkr").notNull().default(200),
  // How long `activity_logs` rows are kept. **0 = keep forever, and that is the
  // default deliberately**: this is an audit trail over patient data (CLAUDE.md §10),
  // so how long it must survive is a COMPLIANCE decision for the owner, not a number
  // an engineer should pick. The pruning machinery exists so the table can be bounded
  // when it needs to be; it does nothing until someone sets a window. See
  // core/audit/retention.ts.
  activityLogRetentionDays: integer("activity_log_retention_days").notNull().default(0),
  // Sign a session out after this many minutes with no request. **0 = never, and that
  // is the default deliberately** — the same reasoning as the retention window above.
  // An idle timeout trades security against interruption, and where that line falls
  // depends on the room: a doctor's own laptop is not a reception counter three people
  // share. That is the owner's call to make per deployment, not a constant to pick
  // here. Distinct from the session's 7-day absolute expiry, which always applies.
  // Enforced in core/auth/session.ts; floored at SESSION_IDLE_MIN_MINUTES when set.
  sessionIdleMinutes: integer("session_idle_minutes").notNull().default(0),
  // FlexicaAI's own contact details, shown to a clinic that has no account manager —
  // or whose manager has no number on file. Without it, "who do I call?" has no answer
  // at all for an unassigned clinic, which is the common case early on.
  //
  // Data rather than a constant for the same reason as everything else on this row:
  // the company's number should change with a row update, not a deploy.
  supportPhone: text("support_phone"),
  supportEmail: text("support_email"),
  // Tax on subscription invoices (migration 0145, owner 2026-11-11). Which tax applies,
  // and at what rate, depends on the company's registration and the clinic's province,
  // so nothing here is assumed: these are only the DEFAULTS the "Add tax" tick on an
  // invoice starts from, and each invoice keeps its own copy. NTN / STRN print on the
  // invoice when set — a sales-tax invoice must carry the supplier's registration.
  taxLabel: text("tax_label").notNull().default("Sales tax"),
  taxRate: numeric("tax_rate", { precision: 5, scale: 2 }).notNull().default("16"),
  ntn: text("ntn"),
  strn: text("strn"),
  // The tax for a clinic IN a given province (0146, owner 2026-11-11): keyed by
  // ProvinceCode (core/clinics/provinces.ts), e.g. { punjab: { label: "Sales tax (PRA)",
  // rate: 5 } }. Picking a clinic on an invoice fills "Add tax" from its province's
  // entry; a province with none, or a clinic with no province, falls back to
  // `tax_label` / `tax_rate` above. Read through zod (`getCompanyInvoiceSettings`).
  provinceTax: jsonb("province_tax")
    .$type<Record<string, { label: string; rate: number }>>()
    .notNull()
    .default({}),
  createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * Clinic subscription invoices (Owner Finance, Phase 4) — invoices/receipts FlexicaAI
 * issues TO a clinic for its subscription (distinct from patient `invoices`).
 * `invoice_no` is a company-global sequence (allocated by locking `company_settings`
 * and bumping `next_invoice_no`), shown with its prefix. `amount` is stored (the
 * agreed charge for the period — usually the clinic's monthly_price). Soft-deletable
 * (a void keeps the number). Cross-tenant super-admin reads → `unscoped`.
 */
export const clinicInvoices = pgTable(
  "clinic_invoices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    invoiceNo: integer("invoice_no").notNull(),
    periodStart: date("period_start"),
    periodEnd: date("period_end"),
    amount: integer("amount").notNull().default(0), // PKR, BEFORE tax
    // Tax charged on top (migration 0145; NULL rate = no tax). The label and rate are
    // copied from the form at issue/edit, never read back from company settings, so a
    // later change of default cannot re-price an invoice already sent. What the clinic
    // owes is amount + tax_amount.
    taxLabel: text("tax_label"),
    taxRate: numeric("tax_rate", { precision: 5, scale: 2 }),
    taxAmount: integer("tax_amount").notNull().default(0),
    // One-time fees billed on this invoice (migration 0152): a SNAPSHOT of each fee as
    // invoiced, so the printout never changes if a fee is later corrected. `fee_amount`
    // is their sum and is INCLUDED in `amount` (so every total, tax and status query
    // keeps working unchanged); the subscription line is `amount − fee_amount`. A fee is
    // "invoiced" while a LIVE invoice lists it — voiding the invoice frees it again.
    feeLines: jsonb("fee_lines")
      .$type<{ feeId: string; kind: string; label: string; amount: number }[]>()
      .notNull()
      .default([]),
    feeAmount: integer("fee_amount").notNull().default(0),
    // Discount given on the SUBSCRIPTION part (migration 0154, owner 2026-11-17), in
    // rupees — the invoice prints only this. `amount` is already AFTER it (so every
    // total, tax and status query is unchanged); the subscription line before the
    // discount is `amount − fee_amount + discount_amount`. `discount_percent` is what
    // was typed when it was given as a percentage (NULL = typed in rupees), kept only
    // so the edit form opens as it was entered. Each discount also writes a CREDIT
    // to the clinic (`clinic_payments.discount_of_invoice_id`), or the clinic's
    // balance — which never reads invoices — would still count the rupees forgiven.
    discountAmount: integer("discount_amount").notNull().default(0),
    discountPercent: numeric("discount_percent", { precision: 5, scale: 2 }),
    // What the discount was on (0155): 'all' (subscription and one-time fees),
    // 'subscription' or 'fees' (`core/admin/invoice-status.ts#DISCOUNT_SCOPES`). Decides
    // what a % is of, and how the discount credit splits between the two balances.
    discountOn: text("discount_on").notNull().default("all"),
    note: text("note"),
    // When the invoice must be paid by (migration 0142). Unpaid after this = Overdue.
    // Set at issue: the period start (or the issue day) plus the clinic's grace days,
    // the same allowance its subscription balance gets. Nullable for safety only —
    // the migration back-fills every existing invoice.
    dueOn: date("due_on"),
    issuedAt: timestamp("issued_at", { withTimezone: true }).notNull().defaultNow(),
    issuedBy: uuid("issued_by"),
    issuedByName: text("issued_by_name"),
    // Last edit (migration 0143, owner's call 2026-11-11): an issued invoice can be
    // corrected — amount, period, due date, note; never its clinic or number. NULL =
    // never edited. Each edit is also in the activity log with what changed.
    updatedAt: timestamp("updated_at", { withTimezone: true }),
    updatedBy: uuid("updated_by"),
    updatedByName: text("updated_by_name"),
    ...softDeleteColumns(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("clinic_invoices_no_unique").on(t.invoiceNo),
    index("clinic_invoices_clinic_idx").on(t.clinicId),
    index("clinic_invoices_issued_idx").on(t.issuedAt),
    index("clinic_invoices_deleted_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
  ],
);

/**
 * One-time fees a clinic is charged by FlexicaAI — training, implementation, data
 * migration… (migration 0152, owner 2026-11-17). Owed ON TOP of the subscription and
 * kept apart from it: the subscription balance never counts them, and money paid for
 * them is marked on the payment (`clinic_payments.fee_amount`). Set by a team member
 * holding `fees:create` who manages the clinic (`managesClinic`). Billed by listing
 * them on a subscription invoice (`clinic_invoices.fee_lines`). Soft-deletable.
 */
export const clinicFees = pgTable(
  "clinic_fees",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    // training_implementation | training | implementation | data_migration | other
    // (`core/admin/clinic-fee-rules.ts#FEE_KINDS`).
    // Free text, not an enum, so a new kind needs no migration.
    kind: text("kind").notNull(),
    description: text("description"),
    amount: integer("amount").notNull(), // PKR, before tax
    chargedOn: date("charged_on").notNull(),
    createdBy: uuid("created_by"),
    createdByName: text("created_by_name"),
    ...softDeleteColumns(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("clinic_fees_clinic_idx").on(t.clinicId, t.chargedOn),
    index("clinic_fees_deleted_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
  ],
);

export type ClinicFee = typeof clinicFees.$inferSelect;

/**
 * Activity / audit log — CORE, platform-wide. Records staff actions (create /
 * update / delete / login / view) so a clinic admin can audit their clinic and
 * the super admin has the full platform trail. Actor identity is SNAPSHOTTED
 * (`actorName`/`actorRole`) so the row survives the user being renamed/deleted.
 *
 * Access is PERMISSION-based (not time-based): the super admin grants each
 * clinic a set of visible action categories via `clinics.log_access`; a clinic
 * admin sees only those categories for their own clinic. The super admin always
 * sees everything, across all clinics. See core/audit/access.ts.
 */
export const activityLogs = pgTable(
  "activity_logs",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // Which clinic the action belongs to (NULL for pure super-admin actions).
    clinicId: uuid("clinic_id").references(() => clinics.id, {
      onDelete: "cascade",
    }),
    // Who did it — FK for joins, plus a snapshot that outlives the user.
    actorUserId: uuid("actor_user_id").references(() => users.id, {
      onDelete: "set null",
    }),
    actorName: text("actor_name").notNull(),
    actorRole: text("actor_role"),
    action: text("action").notNull(), // create | update | delete | login | view | status
    entity: text("entity"), // patient | appointment | staff | clinic | settings | session | …
    entityId: uuid("entity_id"),
    summary: text("summary").notNull(), // human-readable line
    metadata: jsonb("metadata").$type<Record<string, unknown>>(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Log views filter by clinic + date window (default today), newest first.
    index("activity_logs_clinic_created_idx").on(t.clinicId, t.createdAt),
    // Global (super-admin) date-window scan across clinics.
    index("activity_logs_created_idx").on(t.createdAt),
    index("activity_logs_actor_idx").on(t.actorUserId),
    // The view-dedupe lookup, which runs on EVERY record view (`logView`). Without
    // it Postgres walks `activity_logs_created_idx` over the whole dedupe window and
    // filters — so the cost of one user opening one patient scaled with PLATFORM-WIDE
    // activity in that window, not with their own. Partial, because `view` is the
    // only action deduped and the index has no reason to carry the rest.
    index("activity_logs_view_dedupe_idx")
      .on(t.actorUserId, t.entity, t.entityId, t.createdAt.desc())
      .where(sql`action = 'view'`),
  ],
);

/**
 * `announcements` — super-admin → clinic notices (Feature 10). `clinic_id` NULL =
 * broadcast to ALL clinics; else targeted to one. Shown in the clinic notice bar
 * while `active` and within the optional starts_at/ends_at window. Platform data
 * (super-admin's own content), not tenant clinical data — hard-deletable.
 */
export const announcements = pgTable(
  "announcements",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id").references(() => clinics.id, { onDelete: "cascade" }), // NULL = all
    level: vocabularyRef<AnnouncementLevelCode>(ANNOUNCEMENT_LEVEL_ROWS, "level")
      .notNull()
      .default("info")
      .references(() => announcementLevels.id),
    title: text("title").notNull(),
    body: text("body").notNull(),
    active: boolean("active").notNull().default(true),
    startsAt: timestamp("starts_at", { withTimezone: true }),
    endsAt: timestamp("ends_at", { withTimezone: true }),
    /**
     * Which clinic ROLES see this notice. NULL = everyone, and that is the default
     * that keeps every notice posted before this column behaving exactly as it did.
     *
     * Text codes rather than FKs into `user_roles`, following `clinics.log_access` and
     * `users.permissions`: an array cannot carry a per-element foreign key anyway, and
     * ADR-027's test does not apply — a bad code here produces no FIGURE at all, just
     * an audience that does not match. It is validated against USER_ROLES at the action.
     *
     * "Everyone" is stored as NULL even when the author ticks every box, so a role added
     * to the product later inherits the broadcast rather than being silently excluded
     * from notices that meant "all staff".
     */
    audience: text("audience").array(),
    /**
     * Groups the rows written by ONE post to several clinics.
     *
     * Targeting stays one row per clinic — `clinic_id` keeps its foreign key, and the
     * clinic-side read needs no change. This column exists purely so the admin screen
     * can show that post as the single thing it was, and so deactivating it is one
     * click rather than one per clinic. NULL for a single-clinic or broadcast post.
     */
    batchId: uuid("batch_id"),
    createdBy: uuid("created_by"),
    createdByName: text("created_by_name"),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    index("announcements_clinic_idx").on(t.clinicId),
    index("announcements_active_idx").on(t.active),
    index("announcements_batch_idx").on(t.batchId),
  ],
);

export type ActivityLog = typeof activityLogs.$inferSelect;

export type ClinicPayment = typeof clinicPayments.$inferSelect;

export type PlatformCostRate = typeof platformCostRates.$inferSelect;

export type AiUsage = typeof aiUsage.$inferSelect;

export type CompanyExpense = typeof companyExpenses.$inferSelect;

export type CompanyExpenseCategory = typeof companyExpenseCategories.$inferSelect;

export type CompanySettings = typeof companySettings.$inferSelect;

export type ClinicInvoice = typeof clinicInvoices.$inferSelect;

export type Announcement = typeof announcements.$inferSelect;

export type ImportedTransaction = typeof importedTransactions.$inferSelect;
