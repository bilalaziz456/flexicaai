import { dentalScribeVocabulary } from "@/modules/dental/prompts/vocabulary";
import type { ModuleDefinition } from "@/core/types/module";
import { dentalScribePrompt } from "@/modules/dental/prompts/scribe";
import { dentalChartSchema, dentalNoteSchema, dentalBlankNote } from "@/modules/dental/note-schema";
import { dentalRecallRules } from "@/modules/dental/recall-rules";
import { dentalDrugFormulary } from "@/modules/dental/drug-formulary";
import { dentalProcedureTemplates } from "@/modules/dental/procedure-templates";
import { dentalTreatmentTemplates } from "@/modules/dental/treatment-templates";
import { DentalPatientChart, DentalVisitEditor } from "@/modules/dental/components/tooth-chart";
import { DentalToothEditor } from "@/modules/dental/components/tooth-editor";
import { seedFromNote } from "@/modules/dental/seed-from-note";
import { parseToothList } from "@/modules/dental/tooth-status";
import {
  getPatientChart,
  saveBaseline,
  saveRecordOnApprove,
  visitChanges,
  toothHistoryFor,
  editToothRecord,
  deleteToothRecord,
  recordToothTreatment,
  setToothBaseline,
  dentalTrash,
} from "@/modules/dental/db/records";
import { dentalPerio } from "@/modules/dental/db/perio";
import { dentalLab } from "@/modules/dental/db/lab";
import { DENTAL_VOCABULARIES } from "@/modules/dental/vocabulary";
import { DENTAL_DOCTOR_TREATMENTS } from "./doctor-treatments";

/**
 * The Dental module — the first (and, for now, only) built specialty.
 *
 * This is the whole contract a module fulfils (CLAUDE.md §4/§13). To add derma
 * later you create /modules/derma/config.ts exporting the same shape and
 * register it in /config/modules.ts — with ZERO changes to core.
 *
 * A module MAY import from /core. Core must NEVER import from here.
 */
export const dentalModule: ModuleDefinition = {
  id: "dental",
  name: "Dental",
  scribePrompt: dentalScribePrompt,
  scribeVocabulary: dentalScribeVocabulary,
  // Suggested on the staff form's Specialties field (any name is still accepted).
  doctorSpecialties: [
    "General Dentist",
    "Orthodontist",
    "Endodontist",
    "Periodontist",
    "Prosthodontist",
    "Oral & Maxillofacial Surgeon",
    "Pediatric Dentist",
    "Cosmetic Dentist",
    "Implantologist",
    "Oral Medicine Specialist",
  ],
  // Suggested on the doctor's qualifications, ahead of core's general degrees.
  doctorQualifications: [
    "BDS",
    "MDS",
    "FCPS",
    "MCPS",
    "MSc Endodontics",
    "MSc Orthodontics",
    "MSc Prosthodontics",
    "MSc Periodontology",
    "MFDS",
    "MOrth",
  ],
  // Treatments a dentist lists on their profile for patients (PA-CL-9).
  doctorTreatments: DENTAL_DOCTOR_TREATMENTS,
  // What the prompt above asks for, as a check on what actually came back — and on
  // what the dentist edits it into before it becomes the record.
  noteSchema: dentalNoteSchema,
  chartSchema: dentalChartSchema,
  // What "Type the note" opens on (2026-11-18): the same fields, empty.
  blankNote: dentalBlankNote,
  recallRules: dentalRecallRules,
  drugFormulary: dentalDrugFormulary,
  procedureTemplates: dentalProcedureTemplates,
  treatmentTemplates: dentalTreatmentTemplates,
  // The module's own closed vocabularies. Core never imports these — the registry
  // aggregates them and the app injects them (ADR-001).
  vocabularies: DENTAL_VOCABULARIES,

  // The structured clinical record: the FDI odontogram. Core renders these by the
  // contract (never knowing it's a tooth chart) — the deferred `components` slot.
  clinicalRecord: {
    chartName: "Odontogram",
    parseItemList: (raw) => {
      const r = parseToothList(raw);
      return "error" in r ? r : { items: r.teeth };
    },
    VisitEditor: DentalVisitEditor,
    PatientChart: DentalPatientChart,
    seedFromNote,
    loadChart: getPatientChart,
    saveRecord: saveRecordOnApprove,
    visitChanges,
    saveBaseline,
    // A tooth is this module's charted item; core only ever passes the key back.
    itemHistory: toothHistoryFor,
    editItemRecord: editToothRecord,
    deleteItemRecord: deleteToothRecord,
    recordItemTreatment: recordToothTreatment,
    setItemBaseline: setToothBaseline,
    ItemEditor: DentalToothEditor,
    trash: dentalTrash,
    perio: dentalPerio,
    lab: dentalLab,
  },
};
