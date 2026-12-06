"use client";

import { useState } from "react";
import { Field } from "@/core/ui/field";
import { SelectField } from "@/core/ui/select-field";
import { SuggestInput } from "@/core/ui/suggest-input";
import { CITY_REQUIRED, PROVINCES } from "@/core/clinics/provinces";
import type { CityOption } from "@/core/clinics/cities";

/**
 * The clinic's province + city — REQUIRED (owner, 2026-12-06, PA-CL-8), like the map
 * pin: the patient app searches clinics by the patient's city, so a clinic with no city
 * cannot be found there. Shared by New clinic and the clinic page's Owner & contact card
 * so both ask, check and explain it the same way. Posts `province` and `city` as typed;
 * the Server Action resolves them through `resolveClinicCity`.
 */
export function ClinicCityFields({
  cityOptions,
  defaultProvince = "",
  defaultCity = "",
  flagMissing = false,
}: {
  cityOptions: CityOption[];
  defaultProvince?: string;
  defaultCity?: string;
  /** An existing clinic saved before the rule: say at once that the city is missing. */
  flagMissing?: boolean;
}) {
  const [province, setProvince] = useState(defaultProvince);
  const [city, setCity] = useState(defaultCity);
  // A fresh New clinic form waits for a touch before saying "required"; an existing
  // clinic with no city says it at once, because that is the one time it needs filling.
  const [touched, setTouched] = useState(false);
  const showMissing = (touched || flagMissing) && !city.trim();
  // Suggest only the chosen province's cities: "Mirpur" exists in both AJK and Sindh,
  // and an unfiltered list would let someone pick the wrong one without noticing.
  const suggestions = province ? cityOptions.filter((c) => c.province === province) : [];

  return (
    <>
      <Field label="Province" htmlFor="province" required>
        <SelectField
          id="province"
          name="province"
          value={province}
          onValueChange={(next) => setProvince(next)}
          options={[{ value: "", label: "Choose a province" }, ...PROVINCES.map((p) => ({ value: p.code, label: p.label }))]}
          ariaLabel="province"
          required
          // Nothing chosen reads as a placeholder, like the empty fields beside it.
          className={province ? "w-full" : "w-full text-muted-foreground"}
        />
      </Field>
      <Field
        label="City"
        htmlFor="city"
        required
        error={showMissing ? CITY_REQUIRED : undefined}
        hint={
          province
            ? "Pick from the list, or type a town that isn't there yet. Patients find the clinic by its city in the patient app."
            : "Choose a province first to see its cities."
        }
      >
        {/* A combobox, not a plain select: the seeded list covers towns above roughly
            50k people, and plenty of clinics are in smaller ones. Typing a new name
            creates the city; the suggestions make sure everyone in Lahore picks the
            same row rather than inventing a second spelling. */}
        <SuggestInput
          id="city"
          name="city"
          value={city}
          onChange={(next) => {
            setCity(next);
            setTouched(true);
          }}
          suggestions={suggestions.map((c) => ({ value: c.name }))}
          required
          maxLength={80}
          invalid={showMissing}
        />
      </Field>
    </>
  );
}
