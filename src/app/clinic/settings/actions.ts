"use server";

import { revalidatePath } from "next/cache";
import { setConsultationDefault, setDiscountDefault, setInvoicePapers, setPublicContact } from "@/core/clinics/settings";
import { discountDefaultSchema } from "@/core/clinics/discount-default";
import { zodErrorMessage } from "@/core/lib/zod-error";
import { parsePublicContact } from "@/core/clinics/public-contact";
import { requireWorkspace } from "@/core/auth/user";
import { can } from "@/core/auth/permissions";
import { getItemPickers, setItemPickers } from "@/core/users/profile";
import { itemPickerKeysAllowed } from "@/core/users/item-pickers";
import { logActivity } from "@/core/audit/log";
import { asCode, INVOICE_PAPER_ROWS, type InvoicePaperCode } from "@/core/db/vocabulary-seed";

export type SettingsActionState = { error?: string; saved?: boolean };

/** Valid document paper sizes — must match the print frame's FORMATS. */


/**
 * The clinic's print sizes — which are OFFERED on every print screen, and which opens
 * first. Clinic-admin only, like the rest of this card.
 *
 * TWO THINGS, one form, because they constrain each other: a default that is not
 * offered is a print screen opening on a button that is not there. Rejected here with
 * a message the admin can act on; `setInvoicePapers` re-applies both rules as a
 * backstop.
 */
export async function setClinicPrintPaper(
  _prev: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const user = await requireWorkspace();
  if (user.role !== "clinic_admin" || !user.clinicId) {
    return { error: "Only the clinic admin can change the printing settings." };
  }

  const enabled = formData
    .getAll("papers")
    .map((v) => asCode<InvoicePaperCode>(INVOICE_PAPER_ROWS, String(v)))
    .filter((c): c is InvoicePaperCode => Boolean(c));
  // Never let a clinic switch every size off: the print screens would offer nothing.
  if (enabled.length === 0) return { error: "Keep at least one paper size." };

  const paper = asCode<InvoicePaperCode>(INVOICE_PAPER_ROWS, String(formData.get("paper") ?? ""));
  if (!paper) return { error: "Choose a valid paper size." };
  if (!enabled.includes(paper)) {
    return { error: "The default size must be one of the sizes you use." };
  }

  await setInvoicePapers(user.clinicId, enabled, paper);

  await logActivity({
    action: "update",
    entity: "settings",
    clinicId: user.clinicId,
    summary: `Print sizes set to ${enabled.join(", ").toUpperCase()} (default ${paper.toUpperCase()})`,
  });
  revalidatePath("/clinic/settings");
  return { saved: true };
}

/**
 * The clinic's PUBLIC address and opening hours — what a patient is told over
 * WhatsApp. Clinic-admin only, like the printing default: it is a statement the
 * clinic makes about itself, not a per-user preference.
 *
 * Blank clears the field. An empty value is meaningful — it means "we have not said"
 * — so it is stored as NULL rather than an empty string, and the reply then omits
 * that line entirely instead of printing a heading with nothing under it.
 */
export async function setClinicPublicContact(
  _prev: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const user = await requireWorkspace();
  if (user.role !== "clinic_admin" || !user.clinicId) {
    return { error: "Only the clinic admin can change the clinic's public details." };
  }

  const parsed = parsePublicContact(formData);
  if (!parsed.ok) return { error: parsed.error };
  await setPublicContact(user.clinicId, parsed.values);

  await logActivity({
    action: "update",
    entity: "settings",
    clinicId: user.clinicId,
    // No values in the summary: an address is the clinic's, but the log is read by
    // staff and there is no reason to copy it into a second place.
    summary: "Updated the clinic's public address and opening hours",
  });
  revalidatePath("/clinic/settings");
  return { saved: true };
}

/**
 * Who bears a new patient discount by default — the clinic, the doctor, or a split in
 * which the doctor bears their own share % (owner, 2026-11-11). Clinic-admin only, like the rest of the
 * clinic-wide settings. Discounts already given are not touched.
 */
/** Consultation fee ticked on a new appointment, and on a new invoice — each its own
 *  switch (owner, 2026-12-11). */
export async function setClinicConsultationDefault(
  _prev: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const user = await requireWorkspace();
  if (user.role !== "clinic_admin" || !user.clinicId) {
    return { error: "Only the clinic admin can change this." };
  }
  const ticked = { appointment: formData.get("appointment") === "1", invoice: formData.get("invoice") === "1" };
  await setConsultationDefault(user.clinicId, ticked);
  const word = (on: boolean) => (on ? "ticked" : "unticked");
  await logActivity({
    action: "update",
    entity: "settings",
    clinicId: user.clinicId,
    summary: `Consultation fee on new appointments: ${word(ticked.appointment)}; on new invoices: ${word(ticked.invoice)}`,
  });
  // The layout hands the default to the booking and invoice forms.
  revalidatePath("/clinic", "layout");
  return { saved: true };
}

export async function setClinicDiscountDefault(
  _prev: SettingsActionState,
  formData: FormData,
): Promise<SettingsActionState> {
  const user = await requireWorkspace();
  if (user.role !== "clinic_admin" || !user.clinicId) {
    return { error: "Only the clinic admin can change the discount default." };
  }

  const parsed = discountDefaultSchema.safeParse({ borneBy: formData.get("borneBy") });
  if (!parsed.success) return { error: zodErrorMessage(parsed.error) };
  const { borneBy } = parsed.data;
  await setDiscountDefault(user.clinicId, borneBy);

  await logActivity({
    action: "update",
    entity: "settings",
    clinicId: user.clinicId,
    summary:
      borneBy === "split"
        ? "New discounts are split by default, the doctor bearing their own share %"
        : `New discounts are borne by the ${borneBy} by default`,
  });
  // The layout hands the default to every discount box in the workspace.
  revalidatePath("/clinic", "layout");
  return { saved: true };
}


/**
 * The person's OWN choice of search box or tick boxes for procedures and services on
 * an appointment and an invoice (owner, 2026-12-14). Personal, like Appearance, so
 * anyone who books or bills sets it for themselves; a key they may not use is left
 * as it was.
 */
export async function setMyItemPickers(_prev: SettingsActionState, formData: FormData): Promise<SettingsActionState> {
  const user = await requireWorkspace();
  const allowed = itemPickerKeysAllowed({
    appointments: can(user, "appointments", "create") || can(user, "appointments", "edit"),
    invoices: can(user, "billing", "create") || can(user, "billing", "edit"),
  });
  if (allowed.length === 0) return { error: "You don't book appointments or make invoices." };
  const next = { ...(await getItemPickers(user.id)) };
  for (const k of allowed) {
    const v = formData.get(k);
    if (v === "search" || v === "ticks") next[k] = v;
  }
  await setItemPickers(user.id, next);
  revalidatePath("/clinic", "layout");
  return { saved: true };
}
