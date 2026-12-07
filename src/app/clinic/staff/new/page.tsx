import { BackLink } from "@/core/ui/back-link";
import { getClinic } from "@/core/clinics/get-clinic";
import { countryCodeForClinic } from "@/core/users/national-id";

import { requireClinicAdmin } from "@/core/auth/user";
import { grantableResourcesForClinic } from "@/core/auth/permissions";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import { AddStaffForm } from "../add-staff-form";
import { listClinicSpecialties } from "@/core/users/clinic-staff";
import { specialtySuggestions } from "@/core/users/doctor-specialties";
import {
  doctorQualificationsFor,
  doctorSpecialtiesFor,
  doctorTreatmentsFor,
  specialtyCatalogFor,
} from "@/config/modules";
import { qualificationSuggestions } from "@/core/users/doctor-profile";
import type { ModuleId } from "@/core/types/module";

/** Clinic Admin: add any clinic role — including a peer admin (with permissions). */
export default async function NewStaffPage() {
  const { clinicId } = await requireClinicAdmin();
  const clinic = await getClinic(clinicId);
  const permResources = grantableResourcesForClinic(clinic?.featuresEnabled, clinic?.capabilities);
  const specialtyOptions = specialtySuggestions(
    await listClinicSpecialties(clinicId),
    doctorSpecialtiesFor((clinic?.modulesEnabled ?? []) as ModuleId[]),
  );
  const degreeSuggestions = qualificationSuggestions(
    doctorQualificationsFor((clinic?.modulesEnabled ?? []) as ModuleId[]),
  );
  const treatmentOptions = doctorTreatmentsFor((clinic?.modulesEnabled ?? []) as ModuleId[]);
  return (
    <div className="space-y-6">
      <div>
        <BackLink href="/clinic/staff">
          Back to team
        </BackLink>
        <h1 className="mt-2 text-2xl font-semibold tracking-[-0.02em]">Add team member</h1>
      </div>

      <Card>
        <CardHeader>
          <CardTitle>New team member</CardTitle>
          <CardDescription>
            Create a doctor, receptionist, manager, or another clinic admin with the
            same access as you. They log in with the username and temporary password
            you set, then choose their own.
          </CardDescription>
        </CardHeader>
        <CardContent>
          <AddStaffForm
            resources={permResources}
            specialtyOptions={specialtyOptions}
            degreeSuggestions={degreeSuggestions}
            nationalIdCountry={countryCodeForClinic(clinic?.country)}
            treatmentOptions={treatmentOptions}
            specialtyCatalog={specialtyCatalogFor((clinic?.modulesEnabled ?? []) as ModuleId[])}
          />
        </CardContent>
      </Card>
    </div>
  );
}
