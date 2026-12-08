"use client";

import { useActionState } from "react";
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
  hasPhoto,
  hasNationalId,
  treatmentOptions,
  specialties,
  specialtyCatalog,
}: {
  profile: DoctorProfileDefaults;
  degreeSuggestions: string[];
  hasPhoto: boolean;
  hasNationalId: boolean;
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

  return (
    <ActionForm action={formAction} state={state} className="space-y-5">
      {/* No Specialties field here (the clinic admin sets them): the provider hands
          Treatments offered the saved ones. */}
      <DoctorSpecialtiesProvider initial={specialties} catalog={specialtyCatalog}>
        <DoctorProfileFields
          defaults={profile}
          degreeSuggestions={degreeSuggestions}
          hasPhoto={hasPhoto}
          noPhotoHint="Add your picture under Profile picture."
          hasNationalId={hasNationalId}
          noNationalIdHint="Your clinic admin adds it on your staff record."
          treatmentOptions={treatmentOptions}
        />
      </DoctorSpecialtiesProvider>
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save profile for patients"}
      </Button>
    </ActionForm>
  );
}
