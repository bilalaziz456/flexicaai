import { z } from "zod";

/**
 * How a person picks procedures and services on a bill (owner, 2026-12-14): the search
 * box (`MultiSearchPicker` — type, ↑/↓, Enter) or a tick box per item, as before. Four
 * separate switches — procedures and services, on an appointment and on an invoice —
 * each person's own, in their Settings. A clinic with 200 procedures wants the search;
 * one with six services may prefer to tick.
 *
 * Pure, no DB: the form and the settings page read the same defaults.
 */
export const ITEM_PICKER_KEYS = ["appointmentProcedures", "appointmentServices", "invoiceProcedures", "invoiceServices"] as const;
export type ItemPickerKey = (typeof ITEM_PICKER_KEYS)[number];
export type ItemPickerStyle = "search" | "ticks";
export type ItemPickers = Record<ItemPickerKey, ItemPickerStyle>;

/** Search everywhere until the person turns it off. */
export const DEFAULT_ITEM_PICKERS: ItemPickers = {
  appointmentProcedures: "search",
  appointmentServices: "search",
  invoiceProcedures: "search",
  invoiceServices: "search",
};

const styleSchema = z.enum(["search", "ticks"]);
export const itemPickersSchema = z
  .object({
    appointmentProcedures: styleSchema,
    appointmentServices: styleSchema,
    invoiceProcedures: styleSchema,
    invoiceServices: styleSchema,
  })
  .partial()
  .strict();

/** The stored value (NULL, partial or stale) read as a full set, defaults filled in. */
export function itemPickersOf(stored: unknown): ItemPickers {
  const parsed = itemPickersSchema.safeParse(stored ?? {});
  return { ...DEFAULT_ITEM_PICKERS, ...(parsed.success ? parsed.data : {}) };
}

/** Which switches a person gets: the appointment ones if they book or edit
 *  appointments, the invoice ones if they make or edit invoices. */
export function itemPickerKeysAllowed(may: { appointments: boolean; invoices: boolean }): ItemPickerKey[] {
  return ITEM_PICKER_KEYS.filter((k) => (k.startsWith("appointment") ? may.appointments : may.invoices));
}
