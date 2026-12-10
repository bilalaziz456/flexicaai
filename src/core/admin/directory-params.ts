import "server-only";

import { z } from "zod";
import { resolveSalesRange } from "@/core/sales/report";
import type { DateWindow, DoctorFilters, PatientFilters } from "@/core/admin/directory";

/**
 * The URL → filters step of the admin Doctors and Patients lists, in ONE place: the
 * page and its CSV route both call it, so a download is always exactly the list on
 * screen (owner, 2026-12-11). Anything unrecognised is dropped, never trusted.
 */

type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v)?.trim() || undefined;

const uuid = z.string().uuid();
const pick = <T extends string>(v: string | undefined, allowed: readonly T[]): T | undefined =>
  v && (allowed as readonly string[]).includes(v) ? (v as T) : undefined;

function addedWindow(v: string | undefined): DateWindow {
  const p = pick(v, ["today", "30d", "quarter", "half", "year"] as const);
  if (!p) return null;
  const r = resolveSalesRange(p, undefined, undefined);
  return { start: r.start, end: r.end };
}

function common(sp: Params) {
  const clinic = one(sp.clinic);
  const city = Number(one(sp.city));
  return {
    q: one(sp.q)?.slice(0, 100),
    clinicId: clinic && uuid.safeParse(clinic).success ? clinic : undefined,
    cityId: Number.isInteger(city) && city > 0 ? city : undefined,
    added: addedWindow(one(sp.added)),
  };
}

export function doctorFiltersFrom(sp: Params): DoctorFilters {
  return {
    ...common(sp),
    specialty: one(sp.specialty)?.slice(0, 80),
    status: pick(one(sp.status), ["active", "suspended"] as const),
    profile: pick(one(sp.profile), ["complete", "incomplete"] as const),
    app: pick(one(sp.app), ["shown", "hidden"] as const),
  };
}

export function patientFiltersFrom(sp: Params): PatientFilters {
  return {
    ...common(sp),
    gender: pick(one(sp.gender), ["male", "female", "unknown"] as const),
    visited: pick(one(sp.visited), ["yes", "no"] as const),
  };
}

/** The same params as a query string, for the CSV link beside the list. */
export function directoryQueryString(sp: Params, keys: readonly string[]): string {
  const out = new URLSearchParams();
  for (const k of keys) {
    const v = one(sp[k]);
    if (v) out.set(k, v);
  }
  const s = out.toString();
  return s ? `?${s}` : "";
}

export const DOCTOR_FILTER_KEYS = ["q", "clinic", "city", "added", "specialty", "status", "profile", "app"] as const;
export const PATIENT_FILTER_KEYS = ["q", "clinic", "city", "added", "gender", "visited"] as const;
