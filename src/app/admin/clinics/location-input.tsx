"use client";

import { useState } from "react";
import { ExternalLink, MapPin } from "lucide-react";
import { Field } from "@/core/ui/field";
import { Input } from "@/core/ui/input";
import {
  LOCATION_REQUIRED,
  directionsUrl,
  parseClinicLocation,
  pinUrl,
} from "@/core/clinics/location";

/**
 * The clinic's map location box — REQUIRED (owner, 2026-12-04) — shared by New clinic
 * and the clinic page so both read, check and explain it identically. Posts `location`
 * as typed; the Server Action re-reads it with the same pure parser.
 */
export function ClinicLocationInput({
  defaultValue = "",
  onValidChange,
}: {
  defaultValue?: string;
  /** Told whether what is typed is a usable pin, so the form can hold its Save. */
  onValidChange?: (valid: boolean) => void;
}) {
  const [text, setText] = useState(defaultValue);
  // Say "required" once someone has typed and cleared it, not on a fresh empty form.
  const [touched, setTouched] = useState(false);
  const parsed = parseClinicLocation(text);
  const pin = "location" in parsed ? parsed.location : null;
  const error = "error" in parsed ? parsed.error : touched && !pin ? LOCATION_REQUIRED : undefined;

  return (
    <div className="space-y-3">
      <Field
        label="Map location (latitude, longitude)"
        htmlFor="clinic-location"
        required
        error={error}
        hint={
          "warning" in parsed && parsed.warning
            ? parsed.warning
            : "In Google Maps, press and hold (or right-click) the clinic's pin and copy the two numbers. Latitude comes first. Patients get a Get directions link in their WhatsApp messages."
        }
      >
        <Input
          id="clinic-location"
          name="location"
          value={text}
          onChange={(e) => {
            const next = e.target.value;
            setText(next);
            setTouched(true);
            const r = parseClinicLocation(next);
            onValidChange?.("location" in r && r.location !== null);
          }}
          required
          placeholder="31.520400, 74.358700"
          autoComplete="off"
          spellCheck={false}
        />
      </Field>

      {pin ? (
        <div className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
          <a href={pinUrl(pin)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-primary underline-offset-4 hover:underline desk:min-h-0">
            <MapPin className="size-4" aria-hidden /> Check on Google Maps
          </a>
          <a href={directionsUrl(pin)} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center gap-1.5 text-primary underline-offset-4 hover:underline desk:min-h-0">
            <ExternalLink className="size-4" aria-hidden /> Try the directions link
          </a>
        </div>
      ) : null}
    </div>
  );
}
