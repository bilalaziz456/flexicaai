"use client";

import { useState, type KeyboardEvent } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/core/ui/button";
import { Field } from "@/core/ui/field";
import { SuggestInput } from "@/core/ui/suggest-input";
import {
  MAX_DOCTOR_SPECIALTIES,
  MAX_SPECIALTY_LENGTH,
  cleanSpecialty,
} from "@/core/users/doctor-specialties";
import { specialtyForLabel, type DoctorSpecialty } from "@/core/users/specialty-catalog";
import { useSharedSpecialties } from "@/app/clinic/doctor-specialties-context";

/**
 * A doctor's specialties on the add / edit staff forms (owner, 2026-12-04): type or
 * pick one ("Orthodontist", "Pediatrician", "Gynecologist"), and it becomes a chip.
 * Each chip posts one `specialty` field; the server re-checks them through the same
 * rules (core/users/doctor-specialties.ts).
 *
 * Built from the shared primitives so it follows the phone/tablet rules for free: the
 * suggestion list is `SuggestInput` (anchored to its field on touch, never a sheet,
 * so the keyboard and what is typed stay in view), 16 px text on touch, and each
 * chip's remove button and the Add button are 44 px targets under a coarse pointer.
 */
export function DoctorSpecialtiesField({
  defaultValue = [],
  suggestions,
  catalog,
}: {
  defaultValue?: readonly string[];
  suggestions: readonly string[];
  /**
   * The fixed list the patient app searches (PA-CL-5). A chip that is none of its
   * names or synonyms is kept but marked "not searched", so the clinic knows.
   */
  catalog: readonly DoctorSpecialty[];
}) {
  // Inside a DoctorSpecialtiesProvider the chips are shared, so Treatments offered
  // can follow them; on its own the field keeps them itself.
  const shared = useSharedSpecialties();
  const [ownChosen, setOwnChosen] = useState<string[]>([...defaultValue]);
  const chosen = shared ? shared.labels : ownChosen;
  const setChosen = shared ? shared.setLabels : setOwnChosen;
  const [draft, setDraft] = useState("");
  const full = chosen.length >= MAX_DOCTOR_SPECIALTIES;
  const has = (s: string) => chosen.some((c) => c.toLowerCase() === s.toLowerCase());

  const add = (raw: string) => {
    const s = cleanSpecialty(raw).slice(0, MAX_SPECIALTY_LENGTH);
    if (!s || full || has(s)) {
      setDraft("");
      return;
    }
    setChosen((list) => [...list, s]);
    setDraft("");
  };

  // Picking from the list sets the field to that exact name: add it straight away,
  // so a pick is one tap. Typed text waits for Enter or the Add button.
  const onChange = (v: string) => {
    if (suggestions.includes(v)) add(v);
    else setDraft(v);
  };

  // Enter adds the typed name instead of submitting the whole staff form.
  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== "Enter" || !(e.target instanceof HTMLInputElement)) return;
    // Caught even when the box is empty: picking an exact match adds it and clears
    // the box, and the Enter that follows used to submit the whole staff form.
    e.preventDefault();
    if (draft.trim()) add(draft);
  };

  const remaining = suggestions.filter((s) => !has(s)).map((value) => ({ value }));

  return (
    <Field
      label="Specialties"
      htmlFor="specialty-input"
      required
      hint={
        full
          ? `Up to ${MAX_DOCTOR_SPECIALTIES} specialties.`
          : "Required. Pick from the list or type your own, then Add. Shown beside the doctor's name when booking."
      }
    >
      {chosen.length > 0 ? (
        <ul className="mb-3 flex flex-wrap gap-2 pointer-coarse:mb-4" aria-label="Chosen specialties">
          {chosen.map((s) => (
            <li
              key={s}
              className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-1 pl-3 pr-1 text-sm font-medium text-foreground ring-1 ring-primary/25"
            >
              {s}
              {specialtyForLabel(s, catalog) ? null : (
                <span
                  className="text-xs font-normal text-muted-foreground"
                  title="Not on FlexicaAI's specialty list, so patients cannot search by it. Shown on the profile."
                >
                  · not searched
                </span>
              )}
              <input type="hidden" name="specialty" value={s} />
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
          {/* A name typed but never Added still saves: Save is the obvious last step. */}
          <input type="hidden" name="specialty" value={draft} />
          {/* The wrapper takes the width: SuggestInput's className reaches only the
              <input>, so a flex-1 there let the row outgrow the card and push Add off. */}
          <div className="min-w-0 flex-1">
            <SuggestInput
              id="specialty-input"
              value={draft}
              onChange={onChange}
              suggestions={remaining}
              placeholder="e.g. Orthodontist, Pediatrician"
              maxLength={MAX_SPECIALTY_LENGTH}
              // None chosen and nothing typed: the browser stops Save and points here.
              required={chosen.length === 0}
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
