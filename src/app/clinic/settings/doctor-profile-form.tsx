"use client";

import { useActionState, useState } from "react";
import { ProfileConflictCard } from "@/app/clinic/profile-conflict-card";
import type { ProfileConflict } from "@/core/users/doctor-profile-match";
import { ActionForm } from "@/core/ui/action-form";
import { Button } from "@/core/ui/button";
import { useActionToast } from "@/core/ui/toast";
import { updateMyDoctorProfile, type ClinicActionState } from "@/app/clinic/actions";
import type { DoctorTreatment } from "@/core/users/doctor-treatments";
import type { DoctorSpecialty } from "@/core/users/specialty-catalog";
import { DoctorSpecialtiesProvider } from "@/app/clinic/doctor-specialties-context";
import {
  DoctorProfileFields,
  type DoctorProfileDefaults,
} from "@/app/clinic/doctor-profile-fields";

/**
 * A doctor's own "Profile for patients" (owner, 2026-12-08): the same section as on
 * their staff record, saved by `updateMyDoctorProfile`, which writes the profile
 * fields only — fee, hours, specialties and permissions stay with the clinic admin.
 */
export function MyDoctorProfileForm({
  profile,
  degreeSuggestions,
  treatmentOptions,
  specialties,
  specialtyCatalog,
}: {
  profile: DoctorProfileDefaults;
  degreeSuggestions: string[];
  treatmentOptions: DoctorTreatment[];
  /** The doctor's saved specialties: Treatments offered suggests theirs. */
  specialties: string[];
  specialtyCatalog: DoctorSpecialty[];
}) {
  const [state, formAction, pending] = useActionState<ClinicActionState, FormData>(
    updateMyDoctorProfile,
    {},
  );
  useActionToast(state, { saved: "Profile saved.", error: true });
  // "Use the other clinic's details" redraws the fields with them (PA-CL-11).
  const [defaults, setDefaults] = useState(profile);
  const [fieldsKey, setFieldsKey] = useState(0);
  const [handled, setHandled] = useState<ProfileConflict | null>(null);
  const conflict = state.profileConflict;

  return (
    <ActionForm action={formAction} state={state} className="space-y-5">
      {/* No Specialties field here (the clinic admin sets them): the provider hands
          Treatments offered the saved ones. */}
      <DoctorSpecialtiesProvider initial={specialties} catalog={specialtyCatalog}>
        {conflict && conflict !== handled ? (
          <ProfileConflictCard
            conflict={conflict}
            onUseTheirs={() => {
              setDefaults({ ...conflict.posted, ...conflict.useTheirs });
              setFieldsKey((k) => k + 1);
              setHandled(conflict);
            }}
          />
        ) : null}
        <DoctorProfileFields
          key={fieldsKey}
          defaults={defaults}
          degreeSuggestions={degreeSuggestions}
          treatmentOptions={treatmentOptions}
        />
      </DoctorSpecialtiesProvider>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save profile for patients"}
      </Button>
    </ActionForm>
  );
}
