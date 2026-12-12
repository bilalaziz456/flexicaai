import type { DayAvailability } from "@/core/lib/availability";
import { STAFF_PREFIXES, USERNAME_REGEX } from "@/core/types/auth";
import { parseDoctorSpecialties } from "@/core/users/doctor-specialties";
import { NATIONAL_ID_REQUIRED, OFFERED_NATIONAL_ID_CODES, parseNationalId } from "@/core/users/national-id";
import { normalizePhone, parseAmount, type RowResult } from "./types";
import { parseSharePct } from "./share-rows";

/**
 * Bulk doctor import (owner, 2026-12-11) — the PURE half: one sheet row → a doctor
 * ready to create, held to the SAME rules as Add team member (name, mobile, at least
 * one specialty and the CNIC are required; a title defaults to Dr). No DB, no
 * `server-only`, so `scripts/test-doctor-import.ts` runs it directly. The CNIC comes
 * back as country + digits; the server hashes it and never stores it as typed.
 */
export type DoctorRow = {
  prefix: (typeof STAFF_PREFIXES)[number];
  fullName: string;
  phone: string;
  specialties: string[];
  nationalId: { country: string; digits: string };
  /** As typed (checked), or null → the server makes one from the name. */
  username: string | null;
  /** As typed (≥ 8), or null → the server makes a temporary one. */
  password: string | null;
  consultationFee: number;
  /** Percents 0–100; blank in the sheet = 0, as on Add team member. */
  consultationSharePct: number;
  procedureSharePct: number;
  dailyAppointmentLimit: number;
  availability: DayAvailability[];
};

const DAY_NAMES: Record<string, number> = {
  sun: 0, sunday: 0, mon: 1, monday: 1, tue: 2, tues: 2, tuesday: 2, wed: 3, wednesday: 3,
  thu: 4, thur: 4, thurs: 4, thursday: 4, fri: 5, friday: 5, sat: 6, saturday: 6,
};
// Monday-first order for ranges like "Mon-Sat" and "Sat-Mon".
const WEEK = [1, 2, 3, 4, 5, 6, 0];

/** "Mon-Sat", "Mon, Wed, Fri", "Mon to Fri", "daily" → weekday numbers (0 = Sunday). */
export function parseWorkingDays(raw: string): number[] | null {
  const t = raw.trim().toLowerCase();
  if (!t) return [];
  if (["daily", "all", "every day", "everyday", "all days"].includes(t)) return [...WEEK];
  const out = new Set<number>();
  for (const part of t.split(/[,;/|&]|\band\b/)) {
    const p = part.trim();
    if (!p) continue;
    const range = /^([a-z]+)\s*(?:-|–|to)\s*([a-z]+)$/.exec(p);
    if (range) {
      const a = DAY_NAMES[range[1]];
      const b = DAY_NAMES[range[2]];
      if (a == null || b == null) return null;
      let i = WEEK.indexOf(a);
      for (let n = 0; n < 7; n++) {
        out.add(WEEK[i]);
        if (WEEK[i] === b) break;
        i = (i + 1) % 7;
      }
      continue;
    }
    const d = DAY_NAMES[p];
    if (d == null) return null;
    out.add(d);
  }
  return WEEK.filter((d) => out.has(d));
}

/** "17:00", "5 pm", "5:30PM", "09:00" → "HH:MM" (24 h), or null. */
export function parseClockTime(raw: string): string | null {
  const t = raw.trim().toLowerCase().replace(/\./g, "");
  const m = /^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/.exec(t);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2] ?? "0");
  if (min > 59) return null;
  if (m[3]) {
    if (h < 1 || h > 12) return null;
    if (m[3] === "pm" && h !== 12) h += 12;
    if (m[3] === "am" && h === 12) h = 0;
  } else if (h > 23) return null;
  return `${String(h).padStart(2, "0")}:${String(min).padStart(2, "0")}`;
}

function cell(row: Record<string, string>, key: string): string {
  return (row[key] ?? "").trim();
}

/** One mapped row → a doctor, or why it cannot be one. */
export function validateDoctorRow(row: Record<string, string>): RowResult<DoctorRow> {
  const warnings: string[] = [];

  // Title: optional, "Dr" when blank; "Dr." / "dr" are read as Dr.
  const rawPrefix = cell(row, "title").replace(/\.$/, "");
  const prefix = rawPrefix
    ? STAFF_PREFIXES.find((p) => p.toLowerCase() === rawPrefix.toLowerCase())
    : "Dr";
  if (!prefix) return { kind: "error", reason: `Unknown title "${rawPrefix}" (use ${STAFF_PREFIXES.join(", ")})` };

  // A name typed with its own "Dr." would print "Dr. Dr. …".
  const fullName = cell(row, "full_name").replace(/^(dr|prof)\.?\s+/i, "").slice(0, 120);
  if (fullName.length < 2) return { kind: "error", reason: "Missing doctor name" };

  const rawPhone = cell(row, "phone");
  if (!rawPhone) return { kind: "error", reason: "Missing mobile number" };
  const phone = normalizePhone(rawPhone);
  if (!phone.valid || !phone.phone) return { kind: "error", reason: `Mobile number "${rawPhone}" is not valid` };

  const named = parseDoctorSpecialties(cell(row, "specialty").split(/[;,|/]/), { required: true });
  if ("error" in named) return { kind: "error", reason: named.error };

  const id = parseNationalId("PK", cell(row, "cnic"));
  if ("empty" in id) return { kind: "error", reason: NATIONAL_ID_REQUIRED };
  if ("error" in id) return { kind: "error", reason: id.error };
  if (!OFFERED_NATIONAL_ID_CODES.includes(id.country)) return { kind: "error", reason: "Enter the doctor's Pakistan CNIC." };

  const username: string | null = cell(row, "username").toLowerCase() || null;
  if (username && (username.length < 3 || username.length > 32 || !USERNAME_REGEX.test(username))) {
    return { kind: "error", reason: `Username "${username}" must be 3–32 lowercase letters, digits, . _ or -` };
  }

  const password = cell(row, "password") || null;
  if (password && password.length < 8) return { kind: "error", reason: "Password must be at least 8 characters" };
  // Both, or neither (owner, 2026-12-12): neither → saved with no login, the clinic
  // admin sets it on Team. A password alone belongs to a username nobody knows.
  if (password && !username) return { kind: "error", reason: "Add a username too, or leave both username and password blank" };

  // Shares: a percent only — a doctor's share has no price to work rupees out of.
  const shares: number[] = [];
  for (const [key, label] of [["consultation_share", "Consultation share"], ["procedure_share", "Procedure share"]] as const) {
    const r = parseSharePct(cell(row, key));
    if ("error" in r) return { kind: "error", reason: `${label}: ${r.error}` };
    if ("blank" in r) shares.push(0);
    else {
      if (r.warning) warnings.push(`${label}: ${r.warning}`);
      shares.push(r.pct);
    }
  }
  const [consultationSharePct, procedureSharePct] = shares;

  let consultationFee = 0;
  const rawFee = cell(row, "consultation_fee");
  if (rawFee) {
    const n = parseAmount(rawFee);
    if (n != null && n >= 0) consultationFee = n;
    else warnings.push(`Unrecognised fee "${rawFee}", treated as 0`);
  }

  let dailyAppointmentLimit = 0;
  const rawLimit = cell(row, "daily_limit");
  if (rawLimit) {
    const n = Number(rawLimit);
    if (Number.isInteger(n) && n >= 0 && n <= 500) dailyAppointmentLimit = n;
    else warnings.push(`Unrecognised daily limit "${rawLimit}", left as no limit`);
  }

  // Visiting hours: days + start + end, all three or none.
  let availability: DayAvailability[] = [];
  const rawDays = cell(row, "days");
  const rawStart = cell(row, "start_time");
  const rawEnd = cell(row, "end_time");
  if (rawDays || rawStart || rawEnd) {
    const days = parseWorkingDays(rawDays);
    const start = parseClockTime(rawStart);
    const end = parseClockTime(rawEnd);
    if (!days || days.length === 0) warnings.push(`Unrecognised days "${rawDays}" — no visiting hours set`);
    else if (!start || !end) warnings.push(`Unrecognised hours "${rawStart}"–"${rawEnd}" — no visiting hours set`);
    else if (start >= end) warnings.push(`Hours ${rawStart}–${rawEnd} end before they start — no visiting hours set`);
    else availability = days.map((weekday) => ({ weekday, start, end }));
  }
  if (availability.length === 0) {
    warnings.push("No visiting hours — set them on the staff record before booking this doctor");
  }

  return {
    kind: "ready",
    warnings,
    data: {
      prefix,
      fullName,
      phone: phone.phone,
      specialties: named.specialties,
      nationalId: id,
      username,
      password,
      consultationFee,
      consultationSharePct,
      procedureSharePct,
      dailyAppointmentLimit,
      availability,
    },
  };
}

/** "Ayesha Khan" → "dr.ayesha.khan" (letters and digits only), for a username to start from. */
export function usernameBase(prefix: string, fullName: string): string {
  const words = fullName
    .normalize("NFKD")
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, " ")
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 3);
  const base = [prefix.toLowerCase(), ...words].join(".").slice(0, 28);
  return base.length >= 3 ? base : `doctor.${base}`.slice(0, 28);
}
