import { notFound } from "next/navigation";
import { requireWorkspace } from "@/core/auth/user";
import { can } from "@/core/auth/permissions";
import { getClinic } from "@/core/clinics/get-clinic";
import { getPatientAppListing } from "@/core/clinics/patient-app";
import { PageHeader } from "@/core/ui/page-header";
import { PatientAppManager } from "@/core/ui/patient-app-manager";
import { setClinicPatientApp, setDoctorPatientApp } from "./actions";

/**
 * Patient app (owner, 2026-12-09): whether this clinic and each of its doctors can be
 * found in the FlexicaAI patient app. `patient_app:view` to see it, `:edit` to change
 * it — the clinic admin by default. The company side sets the same switches from the
 * clinic's admin page, where they also decide whether the clinic has it at all (the
 * `patient_app` feature).
 */
export default async function PatientAppPage() {
  const user = await requireWorkspace("patient_app");
  const [clinic, listing] = await Promise.all([getClinic(user.clinicId), getPatientAppListing(user.clinicId)]);
  // Not offered to this clinic (super admin / account manager, Plan & features).
  if (!clinic || !listing || !listing.enabled) notFound();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Patient app"
        description="Choose whether patients can find your clinic and its doctors in the FlexicaAI patient app."
      />
      <PatientAppManager
        clinicName={clinic.name}
        listing={listing}
        canEdit={can(user, "patient_app", "edit")}
        doctorHref={can(user, "staff", "edit") ? "/clinic/staff/" : null}
        setClinic={setClinicPatientApp}
        setDoctor={setDoctorPatientApp}
      />
    </div>
  );
}
