"use client";

import { useState, type KeyboardEvent } from "react";
import { Plus, Trash2, X } from "lucide-react";
import { Button } from "@/core/ui/button";
import { Checkbox } from "@/core/ui/checkbox";
import { Field } from "@/core/ui/field";
import { Input } from "@/core/ui/input";
import { SelectField } from "@/core/ui/select-field";
import { SuggestInput } from "@/core/ui/suggest-input";
import { Textarea } from "@/core/ui/textarea";
import { syncChecked } from "@/core/ui/checkbox-sync";
import {
  findTreatment,
  MAX_TREATMENT_EXTRA_LENGTH,
  MAX_TREATMENT_EXTRAS,
  MAX_TREATMENTS,
  normalizeTreatmentText,
  treatmentsForSpecialties,
  type DoctorTreatment,
} from "@/core/users/doctor-treatments";
import { specialtyIdsFor } from "@/core/users/specialty-catalog";
import { useSharedSpecialties } from "@/app/clinic/doctor-specialties-context";
import {
  EARLIEST_YEAR,
  LANGUAGE_SUGGESTIONS,
  MAX_ABOUT_LENGTH,
  MAX_DEGREE_LENGTH,
  MAX_INSTITUTION_LENGTH,
  MAX_LANGUAGES,
  MAX_LANGUAGE_LENGTH,
  MAX_QUALIFICATIONS,
  MAX_REGISTRATION_BODY_LENGTH,
  MAX_REGISTRATION_NUMBER_LENGTH,
  MAX_SUBJECT_LENGTH,
  REGISTRATION_BODIES,
  experienceYears,
  formatExperience,
  parsePractisingSince,
  type DoctorQualification,
} from "@/core/users/doctor-profile";

/** What the section opens on — a saved profile, or nothing for a new doctor. */
export type DoctorProfileDefaults = {
  qualifications: DoctorQualification[];
  practisingSinceYear: number | null;
  practisingSinceMonth: number | null;
  registrationBody: string | null;
  registrationNumber: string | null;
  about: string | null;
  languages: string[];
  treatments: string[];
  treatmentExtras: string[];
  showInPatientApp: boolean;
};

export const EMPTY_DOCTOR_PROFILE: DoctorProfileDefaults = {
  qualifications: [],
  practisingSinceYear: null,
  practisingSinceMonth: null,
  registrationBody: null,
  registrationNumber: null,
  about: null,
  languages: [],
  treatments: [],
  treatmentExtras: [],
  showInPatientApp: false,
};

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

type Row = { key: number; degree: string; subject: string; institution: string; year: string };

let nextKey = 1;
const toRow = (q?: DoctorQualification): Row => ({
  key: nextKey++,
  degree: q?.degree ?? "",
  subject: q?.subject ?? "",
  institution: q?.institution ?? "",
  year: q?.year ? String(q.year) : "",
});

/**
 * "Profile for patients" (PA-CL-4, owner 2026-12-08) — the part of a doctor's record
 * the patient app will show: qualifications, practising since, registration, About
 * and languages, and whether to list the doctor at all. Lives INSIDE the staff
 * form (Add / Edit team member) and the doctor's own Settings card, so it posts with
 * them; the server re-checks every field (core/users/doctor-profile.ts).
 *
 * The photo is the doctor's account picture, uploaded separately (it cannot ride in
 * this form), so the parent says whether one exists: without it "Show in the patient
 * app" cannot be ticked.
 */
export function DoctorProfileFields({
  defaults = EMPTY_DOCTOR_PROFILE,
  degreeSuggestions,
  hasPhoto,
  noPhotoHint,
  hasNationalId,
  noNationalIdHint,
  treatmentOptions,
}: {
  defaults?: DoctorProfileDefaults;
  degreeSuggestions: readonly string[];
  /** The clinic's modules' treatments (PA-CL-9), ids already module-prefixed. */
  treatmentOptions: readonly DoctorTreatment[];
  hasPhoto: boolean;
  /** Where the photo is added, when there is none yet. */
  noPhotoHint: string;
  /** PA-CL-11: the app groups a doctor's clinics by it, so listing needs it too. */
  hasNationalId: boolean;
  /** Where the number is added, when there is none yet. */
  noNationalIdHint: string;
}) {
  const [rows, setRows] = useState<Row[]>(() =>
    defaults.qualifications.length > 0 ? defaults.qualifications.map(toRow) : [toRow()],
  );
  const [since, setSince] = useState(defaults.practisingSinceYear ? String(defaults.practisingSinceYear) : "");
  const [month, setMonth] = useState(defaults.practisingSinceMonth ? String(defaults.practisingSinceMonth) : "");
  const [regNumber, setRegNumber] = useState(defaults.registrationNumber ?? "");
  const [about, setAbout] = useState(defaults.about ?? "");
  const canShow = hasPhoto && hasNationalId;
  const [show, setShow] = useState(defaults.showInPatientApp && canShow);

  const now = new Date();
  const parsedSince = parsePractisingSince(since, month, now);
  const sinceError = "error" in parsedSince && since.trim() ? parsedSince.error : undefined;
  const sinceHint =
    "error" in parsedSince
      ? undefined
      : parsedSince.year !== null
        ? `Practising since ${parsedSince.month ? `${MONTHS[parsedSince.month - 1]} ` : ""}${parsedSince.year} — shows as ${formatExperience(
            experienceYears(parsedSince.year, parsedSince.month, now),
          ).toLowerCase()}' experience, and grows by itself.`
        : "A year (2016) or years of experience (10 years). Stored as the year, so the experience grows by itself.";

  const update = (key: number, patch: Partial<Row>) =>
    setRows((list) => list.map((r) => (r.key === key ? { ...r, ...patch } : r)));

  return (
    <div className="space-y-5 border-t pt-4">
      <div>
        <p className="text-sm font-medium">Profile for patients</p>
        <p className="text-xs text-muted-foreground">
          What the FlexicaAI patient app will show about this doctor.
        </p>
      </div>

      {/* A fieldset, not a Field: Base UI's Field gives every control inside it ONE
          name (the last registered), so four boxes per row posted as four "qualYear"s
          and the rows came apart. */}
      <fieldset className="flex flex-col gap-1.5">
        <legend className="mb-1.5 text-sm font-medium text-foreground">
          Qualifications
          <span className="ml-0.5 text-destructive-text" aria-hidden="true">*</span>
          <span className="sr-only"> (required)</span>
        </legend>
        <ul className="space-y-3" aria-label="Qualifications">
          {rows.map((r, i) => (
            <li key={r.key} className="well grid gap-2 rounded-lg border p-3 sm:grid-cols-[1fr_1fr_1.5fr_6rem_auto]">
              <SuggestInput
                name="qualDegree"
                value={r.degree}
                onChange={(v) => update(r.key, { degree: v })}
                suggestions={degreeSuggestions.map((value) => ({ value }))}
                placeholder="Degree, e.g. BDS"
                ariaLabel={`Degree ${i + 1}`}
                maxLength={MAX_DEGREE_LENGTH}
                // The first row's degree is the one the save requires.
                required={i === 0}
              />
              <Input
                name="qualSubject"
                value={r.subject}
                onChange={(e) => update(r.key, { subject: e.target.value })}
                placeholder="Subject (optional)"
                aria-label={`Subject ${i + 1}`}
                maxLength={MAX_SUBJECT_LENGTH}
              />
              <Input
                name="qualInstitution"
                value={r.institution}
                onChange={(e) => update(r.key, { institution: e.target.value })}
                placeholder="Institution"
                aria-label={`Institution ${i + 1}`}
                maxLength={MAX_INSTITUTION_LENGTH}
                required={i === 0 || Boolean(r.degree.trim())}
              />
              <Input
                name="qualYear"
                value={r.year}
                onChange={(e) => update(r.key, { year: e.target.value.replace(/[^\d]/g, "").slice(0, 4) })}
                placeholder="Year"
                aria-label={`Year ${i + 1}`}
                inputMode="numeric"
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                aria-label={`Remove qualification ${i + 1}`}
                disabled={rows.length === 1}
                onClick={() => setRows((list) => list.filter((x) => x.key !== r.key))}
              >
                <Trash2 className="size-4" aria-hidden />
              </Button>
            </li>
          ))}
        </ul>
        {rows.length < MAX_QUALIFICATIONS ? (
          <Button type="button" variant="outline" size="sm" className="mt-2" onClick={() => setRows((l) => [...l, toRow()])}>
            <Plus className="size-4" aria-hidden /> Add qualification
          </Button>
        ) : null}
        <p className="text-xs text-muted-foreground">
          At least one degree. Up to {MAX_QUALIFICATIONS}; subject and year are optional.
        </p>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-[1fr_12rem]">
        <Field label="Practising since" htmlFor="practisingSince" required hint={sinceHint} error={sinceError}>
          <Input
            id="practisingSince"
            name="practisingSince"
            value={since}
            onChange={(e) => setSince(e.target.value)}
            placeholder={`e.g. 2016 or 10 years (from ${EARLIEST_YEAR})`}
            required
          />
        </Field>
        <Field label="Month">
          <SelectField
            name="practisingSinceMonth"
            value={month}
            onValueChange={(v: string) => setMonth(v)}
            ariaLabel="Month (optional)"
            options={[{ value: "", label: "Optional" }, ...MONTHS.map((m, i) => ({ value: String(i + 1), label: m }))]}
            className="w-full"
          />
        </Field>
      </div>

      <div className="grid gap-4 sm:grid-cols-[12rem_1fr]">
        <Field label="Council">
          <SuggestInput
            name="registrationBody"
            defaultValue={defaults.registrationBody ?? ""}
            suggestions={REGISTRATION_BODIES.map((value) => ({ value }))}
            placeholder="e.g. PMDC"
            ariaLabel="Council"
            maxLength={MAX_REGISTRATION_BODY_LENGTH}
          />
        </Field>
        <Field
          label="Registration number"
          htmlFor="registrationNumber"
          hint={
            regNumber.trim()
              ? "Shown to patients exactly as typed."
              : "Registration number not added. Add it when the doctor gets it."
          }
        >
          <Input
            id="registrationNumber"
            name="registrationNumber"
            value={regNumber}
            onChange={(e) => setRegNumber(e.target.value)}
            placeholder="e.g. 12345-D"
            maxLength={MAX_REGISTRATION_NUMBER_LENGTH}
          />
        </Field>
      </div>

      <Field
        label="About"
        htmlFor="about"
        hint={`${about.length}/${MAX_ABOUT_LENGTH}. A few lines about the doctor's work — no promises of results.`}
      >
        <Textarea
          id="about"
          name="about"
          value={about}
          onChange={(e) => setAbout(e.target.value.slice(0, MAX_ABOUT_LENGTH))}
          maxLength={MAX_ABOUT_LENGTH}
          rows={3}
        />
      </Field>

      <LanguagesField defaultValue={defaults.languages} />

      <TreatmentsField
        options={treatmentOptions}
        defaultIds={defaults.treatments}
        defaultExtras={defaults.treatmentExtras}
      />

      <Field
        inline
        label="Show in the patient app"
        hint={
          !hasNationalId
            ? `Needs the national identity number first. ${noNationalIdHint}`
            : !hasPhoto
              ? `Needs a photo first. ${noPhotoHint}`
              : "Patients can find and book this doctor in the FlexicaAI patient app."
        }
      >
        <input type="hidden" name="showInPatientApp" value={show && canShow ? "on" : ""} />
        <Checkbox
          checked={show && canShow}
          ref={syncChecked(show && canShow)}
          onCheckedChange={setShow}
          disabled={!canShow}
          aria-label="Show in the patient app"
        />
      </Field>
    </div>
  );
}

/**
 * Treatments the doctor offers (PA-CL-9), as chips. One from the list is stored by
 * id and is what the patient app searches — its synonyms are shown and searched
 * here too, so typing "RCT" offers Root canal treatment. Anything else typed is kept
 * as an extra: shown on the profile, marked here as not searchable.
 */
function TreatmentsField({
  options,
  defaultIds,
  defaultExtras,
}: {
  options: readonly DoctorTreatment[];
  defaultIds: readonly string[];
  defaultExtras: readonly string[];
}) {
  // Suggested: the treatments of the specialties chosen above (owner, 2026-12-09).
  // With none chosen, or only ones not on the list ("Sleep Medicine"), every
  // treatment — the doctor must still be able to pick. Typing matches the WHOLE list,
  // so a treatment outside the doctor's specialties can still be added.
  const shared = useSharedSpecialties();
  const specialtyIds = shared ? specialtyIdsFor(shared.labels, shared.catalog) : [];
  const forSpecialties = treatmentsForSpecialties(specialtyIds, options);
  const suggested = forSpecialties.length > 0 ? forSpecialties : options;
  const following = forSpecialties.length > 0;
  // An id the clinic's list lacks (copied from another specialty's clinic, or a
  // module turned off) cannot be shown by name, so it is left out here and dropped
  // on save.
  const [ids, setIds] = useState<string[]>(() => defaultIds.filter((id) => options.some((o) => o.id === id)));
  const [extras, setExtras] = useState<string[]>([...defaultExtras]);
  const [draft, setDraft] = useState("");
  const byId = new Map(options.map((o) => [o.id, o]));
  const extrasFull = extras.length >= MAX_TREATMENT_EXTRAS;

  const add = (raw: string) => {
    const text = raw.replace(/\s+/g, " ").trim().slice(0, MAX_TREATMENT_EXTRA_LENGTH);
    setDraft("");
    if (!text) return;
    const match = findTreatment(text, options);
    if (match) {
      if (!ids.includes(match.id) && ids.length < MAX_TREATMENTS) setIds((l) => [...l, match.id]);
      return;
    }
    const key = normalizeTreatmentText(text);
    if (extrasFull || extras.some((e) => normalizeTreatmentText(e) === key)) return;
    setExtras((l) => [...l, text]);
  };
  const onChange = (v: string) => (options.some((o) => o.name === v) ? add(v) : setDraft(v));
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
    // Caught even when the box is empty: picking an exact match adds it and clears
    // the box, and the Enter that follows used to submit the whole staff form.
    e.preventDefault();
    if (draft.trim()) add(draft);
  };
  const chip =
    "inline-flex items-center gap-1 rounded-full py-1 pl-3 pr-1 text-sm font-medium text-foreground";
  const removeBtn =
    "grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-primary/15 hover:text-foreground pointer-coarse:-my-2.5 pointer-coarse:size-11";

  return (
    <Field
      label="Treatments offered"
      htmlFor="treatment-input"
      hint={
        options.length === 0
          ? "What the doctor does. Shown on the profile."
          : following
            ? "Suggested for the doctor's specialties — type to find any other. Pick from the list so patients can find the doctor by it; anything else you type shows on the profile but is not searched."
            : "Add a specialty above to see its treatments first. Pick from the list so patients can find the doctor by it; anything else you type shows on the profile but is not searched."
      }
    >
      {ids.length + extras.length > 0 ? (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label="Chosen treatments">
          {ids.map((id) => (
            <li key={id} className={`${chip} bg-primary/10 ring-1 ring-primary/25`}>
              {byId.get(id)?.name ?? id}
              <input type="hidden" name="treatment" value={id} />
              <button
                type="button"
                onClick={() => setIds((l) => l.filter((x) => x !== id))}
                aria-label={`Remove ${byId.get(id)?.name ?? id}`}
                className={removeBtn}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
          {extras.map((t) => (
            <li key={t} className={`${chip} border border-dashed border-border`}>
              {t}
              <span className="text-xs font-normal text-muted-foreground">· not searched</span>
              <input type="hidden" name="treatmentExtra" value={t} />
              <button
                type="button"
                onClick={() => setExtras((l) => l.filter((x) => x !== t))}
                aria-label={`Remove ${t}`}
                className={removeBtn}
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="flex min-w-0 items-stretch gap-2" onKeyDown={onKeyDown}>
        {/* A treatment typed but never Added still saves (the server matches it). */}
        <input type="hidden" name="treatmentExtra" value={draft} />
        <div className="min-w-0 flex-1">
          <SuggestInput
            id="treatment-input"
            value={draft}
            onChange={onChange}
            suggestions={suggested
              .filter((o) => !ids.includes(o.id))
              .map((o) => ({ value: o.name, label: o.synonyms.join(", ") }))}
            placeholder="e.g. Root canal, braces, implants"
            maxLength={MAX_TREATMENT_EXTRA_LENGTH}
            className="w-full"
          />
        </div>
        <Button type="button" variant="outline" className="h-auto shrink-0" onClick={() => add(draft)} disabled={!draft.trim()}>
          <Plus className="size-4" aria-hidden />
          Add
        </Button>
      </div>
    </Field>
  );
}

/** Languages as chips: pick or type, then Add. Each posts one `language` field. */
function LanguagesField({ defaultValue }: { defaultValue: readonly string[] }) {
  const [chosen, setChosen] = useState<string[]>([...defaultValue]);
  const [draft, setDraft] = useState("");
  const full = chosen.length >= MAX_LANGUAGES;
  const has = (s: string) => chosen.some((c) => c.toLowerCase() === s.toLowerCase());

  const add = (raw: string) => {
    const s = raw.replace(/\s+/g, " ").trim().slice(0, MAX_LANGUAGE_LENGTH);
    setDraft("");
    if (!s || full || has(s)) return;
    setChosen((list) => [...list, s]);
  };
  const onChange = (v: string) => (LANGUAGE_SUGGESTIONS.includes(v) ? add(v) : setDraft(v));
  // Enter adds the language instead of submitting the whole form.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
    // Caught even when the box is empty: picking an exact match adds it and clears
    // the box, and the Enter that follows used to submit the whole staff form.
    e.preventDefault();
    if (draft.trim()) add(draft);
  };

  return (
    <Field label="Languages" htmlFor="language-input" hint="The languages the doctor speaks with patients.">
      {chosen.length > 0 ? (
        <ul className="mb-3 flex flex-wrap gap-2" aria-label="Chosen languages">
          {chosen.map((s) => (
            <li
              key={s}
              className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-1 pl-3 pr-1 text-sm font-medium text-foreground ring-1 ring-primary/25"
            >
              {s}
              <input type="hidden" name="language" value={s} />
              <button
                type="button"
                onClick={() => setChosen((list) => list.filter((c) => c !== s))}
                aria-label={`Remove ${s}`}
                className="grid size-6 place-items-center rounded-full text-muted-foreground hover:bg-primary/15 hover:text-foreground pointer-coarse:-my-2.5 pointer-coarse:size-11"
              >
                <X className="size-3.5" aria-hidden />
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {!full ? (
        <div className="flex min-w-0 items-stretch gap-2" onKeyDown={onKeyDown}>
          {/* A language typed but never Added still saves. */}
          <input type="hidden" name="language" value={draft} />
          <div className="min-w-0 flex-1">
            <SuggestInput
              id="language-input"
              value={draft}
              onChange={onChange}
              suggestions={LANGUAGE_SUGGESTIONS.filter((s) => !has(s)).map((value) => ({ value }))}
              placeholder="e.g. Urdu, English"
              maxLength={MAX_LANGUAGE_LENGTH}
              className="w-full"
            />
          </div>
          <Button type="button" variant="outline" className="h-auto shrink-0" onClick={() => add(draft)} disabled={!draft.trim()}>
            <Plus className="size-4" aria-hidden />
            Add
          </Button>
        </div>
      ) : null}
    </Field>
  );
}
