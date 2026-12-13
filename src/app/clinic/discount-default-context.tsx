"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { DiscountDefaultBearer, ShareRatesByDoctor } from "@/core/clinics/discount-default";
import { DEFAULT_ITEM_PICKERS, type ItemPickers } from "@/core/users/item-pickers";

/**
 * The clinic's default discount bearer, given once by the clinic layout so every
 * discount box in the workspace — booking, invoice, consultation, each line, a
 * treatment plan — opens on it without each page passing it down.
 *
 * `shareRates` is every doctor's share, for a split's doctor part (a doctor bears the
 * same % of a discount as they earn). Null where it was not loaded — the default is not
 * a split, or this person books nothing — and then a split's part is left for staff to
 * type, as before.
 */
export type DiscountDefaultValue = {
  borneBy: DiscountDefaultBearer;
  shareRates: ShareRatesByDoctor | null;
  /** A new appointment, and a new invoice, open with the consultation fee ticked —
   *  separate switches in Settings (owner 2026-12-11). Carried here, beside the other
   *  "how a new bill starts" default. */
  consultationTicked: { appointment: boolean; invoice: boolean };
  /** This person's search box / tick boxes for procedures and services (their own
   *  Settings, owner 2026-12-14). */
  itemPickers: ItemPickers;
};

const DiscountDefaultContext = createContext<DiscountDefaultValue>({
  borneBy: "clinic",
  shareRates: null,
  consultationTicked: { appointment: false, invoice: false },
  itemPickers: DEFAULT_ITEM_PICKERS,
});

export function DiscountDefaultProvider({ value, children }: { value: DiscountDefaultValue; children: ReactNode }) {
  return <DiscountDefaultContext.Provider value={value}>{children}</DiscountDefaultContext.Provider>;
}

export function useDiscountDefault(): DiscountDefaultValue {
  return useContext(DiscountDefaultContext);
}
