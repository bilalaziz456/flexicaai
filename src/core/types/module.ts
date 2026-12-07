import type { z } from "zod";
/**
 * The module system contract — CORE (CLAUDE.md §4).
 *
 * This file defines the SHAPE every specialty module must implement. Core code
 * depends only on these interfaces; it never imports a concrete module and never
 * hardcodes a specialty id. Adding derma/hair later means implementing this
 * interface in /modules and registering it — zero core changes.
 */

import type { ComponentType } from "react";
import type { VocabularyRow } from "@/core/db/vocabulary-seed";
import type { DoctorTreatment } from "@/core/users/doctor-treatments";
import type { DoctorSpecialty } from "@/core/users/specialty-catalog";

/** A module/specialty id, e.g. "dental". Kept as a plain string so core stays agnostic. */
export type ModuleId = string;

/** A recall interval the recall engine schedules from (CLAUDE.md §10 recall). */
export interface RecallRule {
  id: string;
  /** Human label shown to staff/patients, e.g. "6-month cleaning". */
  label: string;
  /** Interval from the triggering visit, in days (e.g. 182 ≈ 6 months). */
  intervalDays: number;
  /** Why this recall exists; used in reminder copy. */
  reason: string;
}

/** A medication in a module's formulary (validated before showing — CLAUDE.md §8). */
export interface Drug {
  /** Generic/INN name, e.g. "Amoxicillin". */
  name: string;
  /** Local brand names (Pakistan/GCC), e.g. ["Amoxil", "Moxin"]. */
  brands: string[];
  /** e.g. "tablet", "capsule", "suspension". */
  form: string;
  /** A common starting dosage string, e.g. "500 mg TID x 5 days". */
  defaultDosage?: string;
  notes?: string;
}

/**
 * The full definition a BUILT module provides. `components` (specialty UI like a
 * tooth chart) is intentionally omitted until the doctor panel needs it (Step 7)
 * — we don't abstract UI before a second module exists (CLAUDE.md §12).
 */
export interface ProcedureTemplate {
  /** Procedure name, e.g. "Scaling & polishing". */
  name: string;
  /** Suggested price in whole PKR; the clinic can edit after importing. */
  price: number;
}

/**
 * A multi-visit treatment-plan template a module suggests (e.g. "RCT + crown").
 * `items` are procedure NAMES — the plan builder matches them to the clinic's own
 * priced `procedures` for the snapshot price (unmatched names still add, price 0).
 */
export interface TreatmentTemplate {
  name: string;
  items: string[];
}

/** Props core passes to a module's structured visit editor (e.g. the tooth chart). */
export interface ClinicalVisitEditorProps {
  /** The structured record being edited (module-shaped) — seeded from the scribe draft. */
  value: unknown;
  /** Controlled update as the doctor edits (still a DRAFT until the visit is approved). */
  onChange: (value: unknown) => void;
}

/** Props core passes to a module's read-only patient chart (e.g. the current odontogram). */
export interface PatientChartProps {
  /** The patient's current chart state (module-shaped). */
  chart: unknown;
  /**
   * Make charted items clickable, to open that item's own history. Omitted on the
   * PRINT sheet, which is inert and must stay so — history does not print.
   */
  onSelectItem?: (itemKey: string) => void;
  /** The item whose history is open, so the chart can highlight it. */
  selectedItem?: string | null;
  /**
   * Several items picked at once ("record the same treatment on 48, 31 and 45"), all
   * highlighted. Used instead of `selectedItem` while several are being selected.
   */
  selectedItems?: readonly string[];
}

/**
 * A trashed module row, shaped for the core Trash list.
 *
 * Core never queries a specialty table, so the module produces these and the APP
 * layer hands them to `listClinicTrash`/`listAllTrash`. That keeps `/core` free of
 * any import from `/modules` while still listing module records in one Trash.
 */
export interface ModuleTrashRow {
  id: string;
  /** The delete group, so Restore reverts exactly the batch that was hidden. */
  group: string;
  label: string;
  detail: string | null;
  clinicId: string;
  deletedAt: Date;
  deletedById: string | null;
}

/** A module's Trash provider — listing, restoring and purging its own rows. */
export interface ModuleTrash {
  /** Trashed rows for a clinic within its retention window, or all of them. */
  list: (
    scope: { kind: "clinic"; clinicId: string; cutoff: Date } | { kind: "all"; clinicId?: string },
  ) => Promise<ModuleTrashRow[]>;
  /** Un-delete this module's rows in a delete group. `clinicId` null = any clinic. */
  restore: (group: string, clinicId: string | null) => Promise<void>;
  /** PHYSICALLY delete this module's rows in a group (super-admin legal erasure). */
  purge: (group: string) => Promise<void>;
}

/** Controls for ONE charted item (a tooth), supplied by the module. Controlled. */
export interface ChartItemEditorProps {
  /** The item's current state, module-shaped. Null when nothing is recorded. */
  value: unknown;
  onChange: (next: unknown) => void;
  disabled?: boolean;
}

/**
 * One entry in a charted item's history — a change made at one visit. `label` is
 * rendered by the module ("Filled → Crown, root treated") so core displays the line
 * without knowing what was charted.
 */
export interface ChartItemHistoryEntry {
  /** The record behind this entry — what Edit and Delete act on. */
  recordId: string | null;
  visitId: string | null;
  /** Epoch ms, so it crosses the server/client boundary without a Date. */
  at: number;
  label: string;
  /**
   * Where the entry came from, which decides what may be done to it:
   * - `treatment` — charted straight onto the item. Editable and deletable here.
   * - `baseline` — the intake snapshot. Edited through the intake editor, not here.
   * - `visit` — part of a clinical note a doctor approved. READ-ONLY here: deleting
   *   it from an item's panel would quietly alter a signed record without anyone
   *   going near the visit.
   */
  source: "baseline" | "visit" | "treatment";
  /** The item's state after this entry, for prefilling the edit form. */
  state: unknown;
}

/**
 * Optional periodontal charting a module supplies (dental). Each save is a new
 * dated exam (perio is re-measured wholesale); `loadLatest` returns the current one.
 */
export interface ModulePerio {
  loadLatest: (clinicId: string, patientId: string) => Promise<unknown>;
  saveExam: (
    clinicId: string,
    patientId: string,
    exam: { teeth: unknown; note?: string | null },
    actor: { id: string; name: string },
  ) => Promise<void>;
  /** Per-exam summaries over time (oldest→newest) for the trend. */
  trend: (
    clinicId: string,
    patientId: string,
  ) => Promise<{ examDate: Date; bop: number; maxPocket: number }[]>;
}

/** A lab case (crown/denture/…) — generic shape core renders in the lab tracker. */
export interface LabCaseData {
  id: string;
  labName: string | null;
  /** The lab's point of contact for this case, and their number (E.164). */
  labContactName: string | null;
  labContactPhone: string | null;
  item: string;
  tooth: string | null;
  shade: string | null;
  status: string;
  dueAt: Date | null;
  cost: number | null;
  note: string | null;
  createdAt: Date;
}

/**
 * Optional lab-case tracking a module supplies (dental crowns/dentures). Core
 * renders a generic tracker from `statuses`/`itemTypes` + the cases; a status
 * change can fire the module's own "ready" notification.
 */
/** What the desk enters for a new lab case. `tooth` is free text the module checks. */
export interface LabCaseInput {
  labName?: string | null;
  labContactName?: string | null;
  labContactPhone?: string | null;
  item: string;
  tooth?: string | null;
  shade?: string | null;
  dueAt?: string | null;
  cost?: number | null;
  note?: string | null;
}

export interface ModuleLab {
  statuses: string[];
  itemTypes: string[];
  loadCases: (clinicId: string, patientId: string) => Promise<LabCaseData[]>;
  saveCase: (
    clinicId: string,
    patientId: string,
    input: LabCaseInput,
    actor: { id: string; name: string },
  ) => Promise<void | { error: string }>;
  /** Correct a case's details (lab, contact, item, teeth, shade, due, cost, note). */
  updateCase: (clinicId: string, caseId: string, input: LabCaseInput) => Promise<void | { error: string }>;
  updateStatus: (clinicId: string, caseId: string, status: string) => Promise<void>;
  deleteCase: (clinicId: string, caseId: string, actorId: string) => Promise<void>;
}

/**
 * Optional specialty clinical-record UI a module supplies — the `components` slot
 * that was deliberately deferred until the panel needed it (§0). Core renders these
 * BY THE CONTRACT and never knows it's an odontogram: when the enabled module provides
 * this, the visit/scribe screen uses `VisitEditor` instead of the generic NoteEditor,
 * and the patient clinical tab shows `PatientChart`. The concrete prop/record shapes
 * are module-defined (hence `unknown`), tightened alongside the tooth chart in Phase 1.
 */
export interface ModuleClinicalRecord {
  /** What this specialty calls its chart — the printed heading and the saved PDF's
   *  name ("Odontogram" for dental). Core never names a specialty's chart itself. */
  chartName?: string;
  /**
   * Check and tidy a typed list of charted items — for dental, teeth ("47, 48, 53").
   * Core's treatment plans use it so a plan item can name several teeth, without core
   * knowing what a valid tooth is. Absent → core only splits and de-duplicates.
   */
  parseItemList?: (raw: string | null | undefined) => { items: string[] } | { error: string };
  VisitEditor: ComponentType<ClinicalVisitEditorProps>;
  PatientChart: ComponentType<PatientChartProps>;
  /** Map a scribe draft note into the editor's initial value (a pre-filled chart). */
  seedFromNote: (note: unknown) => unknown;
  /**
   * Load the patient's current chart state (server-side — the module reads its own
   * table). Core calls this and passes the result to `PatientChart`, so core never
   * imports a specialty table. Module-shaped, hence `unknown`.
   */
  loadChart: (clinicId: string, patientId: string) => Promise<unknown>;
  /**
   * Persist the structured record when a visit is APPROVED (writes the module's
   * tables + folds the chart). Core calls this after finalising the visit — it
   * never knows it's writing a tooth chart. `chart` is the doctor's confirmed
   * chart when the in-visit editor was used, else the module derives it from `note`.
   */
  saveRecord: (
    clinicId: string,
    input: { visitId: string; patientId: string; note: unknown; chart?: unknown },
  ) => Promise<void>;
  /**
   * Per-visit change summaries for the clinical timeline, keyed by `visitId` (each a
   * list of human lines, e.g. "16: Caries → Root canal"). Core shows them next to the
   * visit without knowing they describe teeth.
   */
  visitChanges: (clinicId: string, patientId: string) => Promise<Record<string, string[]>>;
  /**
   * The history of ONE charted item (a tooth, for dental), oldest first. Core passes
   * back the key it got from the chart component and displays the rendered `label`,
   * so it never learns what an item is.
   */
  itemHistory: (
    clinicId: string,
    patientId: string,
    itemKey: string,
  ) => Promise<ChartItemHistoryEntry[]>;
  /**
   * Correct one recorded treatment in place, then re-fold. For fixing what was
   * charted — a veneer recorded as a crown — rather than for undoing it.
   */
  editItemRecord: (
    clinicId: string,
    patientId: string,
    itemKey: string,
    recordId: string,
    state: unknown,
  ) => Promise<{ ok: true } | { error: string }>;
  /**
   * Remove one recorded treatment and re-fold, so the item reverts to what the
   * remaining records say. A SOFT delete — the record is hidden and recoverable,
   * never erased (CLAUDE.md). Only a `treatment` entry may be deleted.
   */
  deleteItemRecord: (
    clinicId: string,
    patientId: string,
    itemKey: string,
    recordId: string,
    actorId: string,
  ) => Promise<{ ok: true } | { error: string }>;
  /**
   * Record a treatment on ONE item, outside any visit — its own dated record, so the
   * history accumulates. Distinct from `saveBaseline`, which upserts a single intake
   * snapshot and therefore cannot express a sequence of treatments.
   */
  recordItemTreatment: (
    clinicId: string,
    patientId: string,
    itemKey: string,
    state: unknown,
  ) => Promise<{ ok: true } | { error: string }>;
  /** Controls for one item, so core can offer "record a treatment" without knowing
   *  what an item is. Absent → no inline treatment recording. */
  ItemEditor?: ComponentType<ChartItemEditorProps>;
  /**
   * Set ONE item on the intake baseline — what the patient ARRIVED with, as opposed
   * to something the clinic did. Recorded from the item's own panel; corrects the
   * single intake snapshot in place rather than adding to the history.
   */
  setItemBaseline: (
    clinicId: string,
    patientId: string,
    itemKey: string,
    state: unknown,
  ) => Promise<{ ok: true } | { error: string }>;
  /**
   * Save the patient's intake BASELINE chart (existing conditions, no visit) directly
   * — from the "edit chart" flow on the patient page. Re-folds the living chart.
   */
  saveBaseline: (clinicId: string, patientId: string, chart: unknown) => Promise<void>;
  /** Trash provider for this module's own rows, so a deleted record is listed and
   *  restorable in the one Trash. Absent → this module contributes nothing. */
  trash?: ModuleTrash;
  /** Optional periodontal charting (a separate per-exam record). Absent → no perio card. */
  perio?: ModulePerio;
  /** Optional lab-case tracking (crowns/dentures). Absent → no lab card. */
  lab?: ModuleLab;
}

export interface ModuleDefinition {
  id: ModuleId;
  /** Display name of the specialty, e.g. "Dental". */
  name: string;
  /** Specialty system prompt fed to the AI scribe engine. */
  scribePrompt: string;
  /**
   * Words this specialty's dictations use that speech-to-text tends to mishear —
   * terms, abbreviations, how numbers are spoken. Handed to Whisper as its vocabulary
   * hint, AFTER core's own general clinical words and medicine names
   * (core/ai/scribe-vocabulary.ts), so keep it to the specialty's own: a few dozen
   * at most, because Whisper reads only ~224 tokens of hint in all.
   */
  scribeVocabulary?: readonly string[];
  /**
   * Doctor specialties this specialty's clinics commonly have ("Orthodontist"),
   * suggested on the staff form's Specialties field ahead of core's general list
   * (core/users/doctor-specialties.ts). Suggestions only — any name is accepted.
   */
  doctorSpecialties?: readonly DoctorSpecialty[];
  /**
   * Degrees this specialty's doctors commonly hold ("MDS", "MSc Endodontics"),
   * suggested on the doctor's "Profile for patients" qualifications ahead of core's
   * general list (core/users/doctor-profile.ts). Suggestions only — any text is accepted.
   */
  doctorQualifications?: readonly string[];
  /**
   * Treatments this specialty's doctors offer, each with the other names patients
   * use for it ("RCT" for Root canal) — chips on the doctor's profile and what the
   * patient app searches (core/users/doctor-treatments.ts, PA-CL-9). Ids are unique
   * within the module; the registry prefixes the module id when storing them.
   */
  doctorTreatments?: readonly DoctorTreatment[];
  /**
   * Shape of the clinical note this specialty produces — the counterpart to
   * `scribePrompt`, which ASKS for that shape. Applied to both the AI's output and
   * the clinician's edited version before either reaches `visits.note` (ADR-007).
   * Optional: without it a note still gets core's generic bounds, so nothing is ever
   * stored unchecked (`core/clinical/note-schema.ts`).
   */
  noteSchema?: z.ZodType<Record<string, unknown>>;
  /**
   * The empty note a clinician types into by hand ("Type the note") — the same keys
   * the scribe prompt asks for, with one empty row in each list so the form shows a
   * box to type in. Absent → core's generic note (`core/clinical/note-template.ts`).
   */
  blankNote?: Readonly<Record<string, unknown>>;
  /** Shape of this specialty's living chart (the odontogram, for dental). */
  chartSchema?: z.ZodType;
  recallRules: RecallRule[];
  drugFormulary: Drug[];
  /**
   * Suggested priced procedures a clinic can one-click import into its own
   * catalog (the `sales` feature). Optional — core stays specialty-agnostic and
   * a clinic always edits/adds its own afterwards.
   */
  procedureTemplates?: ProcedureTemplate[];
  /** Suggested multi-visit treatment-plan templates (e.g. "RCT + crown"). */
  treatmentTemplates?: TreatmentTemplate[];
  /**
   * Optional structured clinical-record UI (tooth chart, etc.). When present, core
   * renders it in place of the generic note editor / clinical tab. Absent for a
   * module with no specialty chart — core falls back to the generic NoteEditor.
   */
  clinicalRecord?: ModuleClinicalRecord;

  /**
   * Closed vocabularies this specialty's own tables use — the same shape as core's
   * (`core/db/vocabulary-seed.ts`), keyed by lookup-table name.
   *
   * Core cannot read this. `core/db/vocabulary-cache.ts` walks only what it is GIVEN,
   * because a core module that imported the registry would have to know a specialty
   * exists (ADR-001), and `config/modules → modules → core` would become a cycle. So
   * the registry aggregates these and the app injects them at start-up, exactly as
   * `config/module-trash.ts` bridges a module's Trash provider.
   *
   * The same rules apply as to core's: ids are WRITTEN OUT and never renumbered, and
   * the database owns the label while the code owns what the value MEANS.
   */
  vocabularies?: Record<string, readonly VocabularyRow[]>;
}

/** Whether a specialty is usable now or only planned. */
export type SpecialtyStatus = "available" | "coming_soon";

/**
 * A row in the specialty catalog that powers the Super Admin "create clinic"
 * checkboxes (Step 5). "available" specialties have a real ModuleDefinition;
 * "coming_soon" ones are architected only (derma, hair) — no implementation yet.
 */
export interface SpecialtyCatalogEntry {
  id: ModuleId;
  name: string;
  description: string;
  status: SpecialtyStatus;
}

/**
 * What a specialty contributes to one scribe run: the prompt that shapes the note,
 * and the schema the resulting note is validated against.
 *
 * Core resolves neither. `core/ai/scribe-job.ts` runs Whisper and Claude, writes the
 * draft and handles every failure — all specialty-agnostic — but the prompt is by
 * definition a module's, and asking the registry for it would mean a core module
 * importing `@/config/modules` (ADR-001, architecture §3). It takes a resolver
 * instead, and the app hands one down; `config/module-scribe.ts` is the only place
 * that knows how to answer. Same seam as the Trash provider and the vocabularies,
 * for the same reason.
 */
export interface ScribeModuleConfig {
  scribePrompt: string;
  noteSchema?: ModuleDefinition["noteSchema"];
  /** The module's speech-to-text vocabulary (see ModuleDefinition.scribeVocabulary). */
  vocabulary?: readonly string[];
}

/**
 * Resolves the scribe contribution for a clinic's enabled modules and the module a
 * visit was recorded under. Returns null when nothing answers — a clinic with no
 * module that ships a scribe prompt, which the job reports to the doctor rather than
 * crashing on.
 */
export type ScribeConfigResolver = (
  modulesEnabled: readonly ModuleId[],
  moduleId: string | null,
) => ScribeModuleConfig | null;
