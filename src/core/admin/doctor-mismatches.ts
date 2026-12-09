import "server-only";

import { and, eq, isNotNull } from "drizzle-orm";
import { db } from "@/core/db";
import { clinics, users } from "@/core/db/schema";
import { notDeleted } from "@/core/db/tenant";
import { unscoped } from "@/core/db/tenant-guard";
import { storedQualifications } from "@/core/users/doctor-profile";
import {
  personFactDifferences,
  type FactDifference,
  type PersonFacts,
} from "@/core/users/doctor-profile-match";

/**
 * Doctors whose clinics' copies of their profile disagree (PA-CL-11, owner
 * 2026-12-10) — the super admin's list, and an account manager's for the clinics
 * they look after. The same national identity number at two or more ACTIVE accounts
 * at live clinics is one doctor; each copy is compared with the most recently saved
 * one on the PERSON facts and the name (`personFactDifferences`). Specialties and
 * treatments may honestly differ per clinic and never put a doctor here.
 *
 * Cross-tenant by nature (the whole point is to compare clinics), so `unscoped`. The
 * national ID is shown only masked, as everywhere.
 */

export type MismatchCopy = {
  userId: string;
  clinicId: string;
  clinicName: string;
  /** False when the reader is an account manager and this clinic is not theirs. */
  managed: boolean;
  doctorName: string;
  updatedAt: Date;
  /** How this copy differs from the newest one; empty for the newest itself. */
  differences: FactDifference[];
};

export type DoctorMismatch = {
  maskedId: string | null;
  copies: MismatchCopy[];
};

export async function listDoctorMismatches(reader: {
  /** null = sees every clinic (a full admin); else only groups touching clinics
   *  this account manager looks after (`clinics.assigned_to`). */
  assignedTo: string | null;
}): Promise<DoctorMismatch[]> {
  const rows = await unscoped("admin: one doctor's profile copies across clinics", () =>
    db
      .select({
        userId: users.id,
        clinicId: users.clinicId,
        clinicName: clinics.name,
        assignedTo: clinics.assignedTo,
        hash: users.nationalIdHash,
        maskedId: users.nationalIdMasked,
        prefix: users.prefix,
        fullName: users.fullName,
        username: users.username,
        qualifications: users.qualifications,
        practisingSinceYear: users.practisingSinceYear,
        practisingSinceMonth: users.practisingSinceMonth,
        registrationBody: users.registrationBody,
        registrationNumber: users.registrationNumber,
        about: users.about,
        languages: users.languages,
        updatedAt: users.updatedAt,
      })
      .from(users)
      .innerJoin(clinics, eq(clinics.id, users.clinicId))
      .where(
        and(
          isNotNull(users.nationalIdHash),
          eq(users.role, "doctor"),
          eq(users.isActive, true),
          notDeleted(users.deletedAt),
          notDeleted(clinics.deletedAt),
        ),
      ),
  );

  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!r.hash || !r.clinicId) continue;
    const list = groups.get(r.hash) ?? [];
    list.push(r);
    groups.set(r.hash, list);
  }

  const facts = (r: (typeof rows)[number]): PersonFacts => ({
    fullName: r.fullName,
    qualifications: storedQualifications(r.qualifications),
    practisingSinceYear: r.practisingSinceYear,
    practisingSinceMonth: r.practisingSinceMonth,
    registrationBody: r.registrationBody,
    registrationNumber: r.registrationNumber,
    about: r.about,
    languages: r.languages ?? [],
  });

  const out: DoctorMismatch[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const mine = (r: (typeof rows)[number]) => reader.assignedTo === null || r.assignedTo === reader.assignedTo;
    if (!list.some(mine)) continue;
    const sorted = [...list].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    const newest = facts(sorted[0]);
    const copies: MismatchCopy[] = sorted.map((r, i) => ({
      userId: r.userId,
      clinicId: r.clinicId!,
      clinicName: r.clinicName,
      managed: mine(r),
      doctorName: [r.prefix, r.fullName ?? r.username].filter(Boolean).join(" "),
      updatedAt: r.updatedAt,
      differences: i === 0 ? [] : personFactDifferences(facts(r), newest, { includeName: true }),
    }));
    if (copies.every((c) => c.differences.length === 0)) continue;
    out.push({ maskedId: sorted[0].maskedId, copies });
  }
  // Most recently changed first: the newest disagreement is the one to chase.
  return out.sort((a, b) => b.copies[0].updatedAt.getTime() - a.copies[0].updatedAt.getTime());
}
