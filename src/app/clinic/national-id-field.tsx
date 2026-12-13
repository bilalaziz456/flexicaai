"use client";

import { useState, type ReactNode } from "react";
import { Copy } from "lucide-react";
import { ProfileConflictCard } from "@/app/clinic/profile-conflict-card";
import type { ProfileConflict } from "@/core/users/doctor-profile-match";
import { Button } from "@/core/ui/button";
import { Field } from "@/core/ui/field";
import { Input } from "@/core/ui/input";
import { SelectField } from "@/core/ui/select-field";
import {
  DEFAULT_NATIONAL_ID_COUNTRY,
  OFFERED_NATIONAL_ID_COUNTRIES,
  nationalIdCountry,
  parseNationalId,
} from "@/core/users/national-id";
import type { DoctorTreatment } from "@/core/users/doctor-treatments";
import { findProfileToCopy, type ProfileToCopy } from "@/app/clinic/actions";
import {
  DoctorProfileFields,
  EMPTY_DOCTOR_PROFILE,
  type DoctorProfileDefaults,
} from "@/app/clinic/doctor-profile-fields";

/**
 * A doctor's national identity number + profile for patients, on Add / Edit team
 * member (PA-CL-11 with PA-CL-4).
 *
 * The number links one doctor's accounts at several clinics; it is required, never
 * shown again in full (only `saved`, the masked form) and never sent to the patient
 * app. Typing one that an active doctor at another clinic already has offers "Copy
 * profile", which fills the profile below with what patients can already see there —
 * all still editable, and each clinic's copy is its own once saved.
 */
export function DoctorIdentityAndProfile({
  defaultCountry,
  saved,
  profile = EMPTY_DOCTOR_PROFILE,
  degreeSuggestions,
  treatmentOptions,
  between,
  conflict,
}: {
  defaultCountry: string;
  /** "Pakistan CNIC 35202-*****67-1" when a number is saved; null otherwise. */
  saved: string | null;
  profile?: DoctorProfileDefaults;
  degreeSuggestions: readonly string[];
  treatmentOptions: readonly DoctorTreatment[];
  /** Rendered between the number and the profile (the form's Hours & fee). */
  between?: ReactNode;
  /** The last save was held back: the doctor's profile elsewhere differs (PA-CL-11). */
  conflict?: ProfileConflict;
}) {
  // Only an offered country can be picked; a clinic in a country not offered yet
  // starts on Pakistan rather than on a value the list does not have.
  const [country, setCountry] = useState(
    OFFERED_NATIONAL_ID_COUNTRIES.some((c) => c.code === defaultCountry)
      ? defaultCountry
      : DEFAULT_NATIONAL_ID_COUNTRY,
  );
  // One country offered (Pakistan, for now): no dropdown with nothing to choose.
  const singleCountry = OFFERED_NATIONAL_ID_COUNTRIES.length === 1;
  const [number, setNumber] = useState("");
  const [lookedUp, setLookedUp] = useState("");
  const [offer, setOffer] = useState<ProfileToCopy | null>(null);
  const [lookupError, setLookupError] = useState<string | null>(null);
  // Copy profile replaces the profile fields' starting values; a new key remounts
  // them so the copied values show (they keep their own state after that).
  const [profileDefaults, setProfileDefaults] = useState(profile);
  const [profileKey, setProfileKey] = useState(0);
  const [copied, setCopied] = useState(false);
  // The conflict the person has already answered with "use theirs" — hidden until a
  // later save brings a new one (a new state object).
  const [handled, setHandled] = useState<ProfileConflict | null>(null);

  const doc = nationalIdCountry(country);
  const parsed = parseNationalId(country, number);
  const typedError = "error" in parsed ? parsed.error : undefined;
  const typedValid = "digits" in parsed;

  // Ask once per number, when the person leaves the box with a valid one.
  const lookUp = async () => {
    if (!typedValid) return;
    const key = `${parsed.country}:${parsed.digits}`;
    if (key === lookedUp) return;
    setLookedUp(key);
    setOffer(null);
    setCopied(false);
    setLookupError(null);
    const res = await findProfileToCopy(parsed.country, parsed.digits);
    if ("error" in res) setLookupError(res.error);
    else setOffer(res.profile);
  };

  const copy = () => {
    if (!offer) return;
    setProfileDefaults(offer);
    setProfileKey((k) => k + 1);
    setOffer(null);
    setCopied(true);
  };

  return (
    <>
      <div className="flex flex-col gap-3">
        {/* A CNIC is 15 characters with its dashes: the box is sized for that, not
            stretched across the card. */}
        <div
          className={
            singleCountry
              ? "grid gap-3 desk:max-w-xs"
              : "grid gap-3 desk:grid-cols-[minmax(0,14rem)_minmax(0,20rem)] desk:items-start"
          }
        >
          {singleCountry ? (
            <input type="hidden" name="nationalIdCountry" value={country} />
          ) : (
            <Field label="Country">
              <SelectField
                name="nationalIdCountry"
                value={country}
                onValueChange={(v: string) => {
                  setCountry(v);
                  setLookedUp("");
                }}
                ariaLabel="Country that issued the number"
                options={OFFERED_NATIONAL_ID_COUNTRIES.map((c) => ({
                  value: c.code,
                  label: `${c.country} — ${c.document}`,
                }))}
                className="w-full"
              />
            </Field>
          )}
          <Field
            label={singleCountry && doc ? `${doc.document} (${doc.country})` : (doc?.document ?? "Number")}
            htmlFor="nationalIdNumber"
            // Always marked: every doctor must have one. Once saved, the box itself
            // may stay empty (the saved number is kept), so only the input relaxes.
            required
            error={typedError}
            hint={
              saved
                ? `Saved: ${saved}. Type a number only to change it.`
                : "Never shown to patients. Links one doctor across clinics."
            }
          >
            <Input
              id="nationalIdNumber"
              name="nationalIdNumber"
              value={number}
              onChange={(e) => {
                setNumber(e.target.value);
                setOffer(null);
              }}
              onBlur={lookUp}
              placeholder={doc?.placeholder}
              required={!saved}
              inputMode="numeric"
              autoComplete="off"
              maxLength={24}
              aria-invalid={typedError ? true : undefined}
            />
          </Field>
        </div>

        {offer ? (
          <div className="well flex flex-col gap-2 rounded-lg border p-3 desk:flex-row desk:items-center desk:justify-between">
            <p className="text-sm">
              This doctor already has a profile on FlexicaAI. Copy it? You can change anything
              before saving.
            </p>
            <Button type="button" variant="outline" size="sm" onClick={copy}>
              <Copy className="size-4" aria-hidden /> Copy profile
            </Button>
          </div>
        ) : null}
        {copied ? (
          <p className="text-sm text-muted-foreground" role="status">
            Profile copied below. Check it and change anything before saving.
          </p>
        ) : null}
        {lookupError ? <p className="text-sm text-destructive-text">{lookupError}</p> : null}
      </div>

      {between}

      {conflict && conflict !== handled ? (
        <ProfileConflictCard
          conflict={conflict}
          onUseTheirs={() => {
            setProfileDefaults({ ...conflict.posted, ...conflict.useTheirs });
            setProfileKey((k) => k + 1);
            setHandled(conflict);
          }}
        />
      ) : null}

      <DoctorProfileFields
        key={profileKey}
        defaults={profileDefaults}
        degreeSuggestions={degreeSuggestions}
        treatmentOptions={treatmentOptions}
      />
    </>
  );
}
