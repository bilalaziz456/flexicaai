import { requireWorkspace } from "@/core/auth/user";
import { AppointmentDetail } from "@/app/clinic/appointments/appointment-detail";
import { FlashToast } from "@/core/ui/toast";
import { PrintOnArrival } from "@/core/ui/print-on-arrival";
import { WhatsAppOnArrival } from "@/core/ui/whatsapp-on-arrival";
import { appointmentWhatsAppLink } from "@/core/appointments/whatsapp-share-link";
import { getClinic } from "@/core/clinics/get-clinic";
import { clinicHasFeature } from "@/core/lib/features";
import { can } from "@/core/auth/permissions";

/** Clinic workspace: open an appointment to manage it (needs `appointments`). */
export default async function ClinicAppointmentDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ created?: string; printPaper?: string; printId?: string; printDoc?: string; wa?: string }>;
}) {
  const user = await requireWorkspace("appointments");
  const { clinicId } = user;
  const { id } = await params;
  const sp = await searchParams;
  return (
    <>
      <AppointmentDetail
        clinicId={clinicId}
        appointmentId={id}
        backHref="/clinic/appointments"
      />
      {/* Just created → confirm the save (redirected here from the create form so
          staff can collect the fee / print straight away). */}
      <FlashToast message={sp.created ? "Appointment scheduled." : null} />
      {/* "Save & print <size>" on the booking form: print its invoice now
          ("Save & print token": the token slip instead). */}
      {/* Then back to the list, as after any print here (owner's call, 2026-11-06). */}
      {/* "Save & send WhatsApp" on the booking form: open the patient's chat now. */}
      <WhatsAppOnArrival
        flag={sp.wa}
        url={
          sp.wa === "1" && can(user, "whatsapp", "create")
            ? await appointmentWhatsAppLink(
                clinicId,
                id,
                clinicHasFeature((await getClinic(clinicId))?.featuresEnabled, "sales") && can(user, "billing", "view"),
              )
            : null
        }
      />
      <PrintOnArrival
        href={`/clinic/appointments/${id}/${sp.printDoc === "token" ? "token" : "invoice"}`}
        paper={sp.printPaper}
        printId={sp.printId}
        afterPrintHref="/clinic/appointments"
      />
    </>
  );
}
