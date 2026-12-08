"use client";

import { createContext, useContext, useState, type Dispatch, type ReactNode, type SetStateAction } from "react";
import type { DoctorSpecialty } from "@/core/users/specialty-catalog";

/**
 * The doctor's specialties, shared between the Specialties field and Treatments
 * offered on the same form (owner, 2026-12-09: the treatments suggested follow the
 * specialties chosen). The two fields sit in different parts of the staff form, with
 * the schedule and the identity number between them, so a context carries the
 * chips instead of threading them through every component in between.
 *
 * Where there is no Specialties field (the doctor's own Settings), the provider is
 * given the saved specialties and nothing changes them.
 */
type SharedSpecialties = {
  labels: string[];
  setLabels: Dispatch<SetStateAction<string[]>>;
  /** Turns a label into its catalog id ("Root canal specialist" → "dental:endodontist"). */
  catalog: readonly DoctorSpecialty[];
};

const SpecialtiesContext = createContext<SharedSpecialties | null>(null);

export function DoctorSpecialtiesProvider({
  initial,
  catalog,
  children,
}: {
  initial: readonly string[];
  catalog: readonly DoctorSpecialty[];
  children: ReactNode;
}) {
  const [labels, setLabels] = useState<string[]>([...initial]);
  return <SpecialtiesContext.Provider value={{ labels, setLabels, catalog }}>{children}</SpecialtiesContext.Provider>;
}

/** The shared specialties, or null outside a provider (the field then keeps its own). */
export function useSharedSpecialties(): SharedSpecialties | null {
  return useContext(SpecialtiesContext);
}
