import "server-only";

import { and, eq, inArray, isNotNull } from "drizzle-orm";
import { db } from "@/core/db";
import { clinics, users } from "@/core/db/schema";
import { notDeleted } from "@/core/db/tenant";
import { unscoped } from "@/core/db/tenant-guard";
import { storedQualifications } from "@/core/users/doctor-profile";
import {
  FACT_FIELDS,
  personFactDifferences,
  personFactPatch,
  personFactText,
  type FactField,
  type PersonFacts,
} from "@/core/users/doctor-profile-match";

/**
 * Doctors whose clinics' copies of their profile disagree (PA-CL-11, owner
 * 2026-12-10) — the super admin's list, and an account manager's for the clinics
 * they look after. The same national identity number at two or more ACTIVE accounts
 * at live clinics is one doctor; the copies are compared on the PERSON facts and the
 * name (`personFactDifferences`). Specialties and treatments may honestly differ per
 * clinic and never put a doctor here.
 *
 * The list shows EVERY clinic's value for each field that differs, and the super
 * admin or account manager can confirm one value per field, which is then written to
 * every clinic's copy (`confirmDoctorDetails`) — so all clinics, and the patient app,
 * show the same thing (owner, 2026-12-10).
 *
 * Cross-tenant by nature (the whole point is to compare clinics), so `unscoped`. The
 * national ID is shown only masked, as everywhere; its hash never leaves this module.
 */

export type MismatchCopy = {
  userId: string;
  clinicId: string;
  clinicName: string;
  /** False when the reader is an account manager and this clinic is not theirs. */
  managed: boolean;
  doctorName: string;
  updatedAt: Date;
  /** This copy's value for each field that differs ("" = not filled in). */
  values: Partial<Record<FactField, string>>;
};

export type DoctorMismatch = {
  /** The newest copy's account — names the group to `confirmDoctorDetails`. */
  groupId: string;
  maskedId: string | null;
  doctorName: string;
  /** Newest first. */
  copies: MismatchCopy[];
  /** The fields on which at least two copies disagree. */
  fields: FactField[];
};

const copyColumns = {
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
};

/** Active doctor accounts at live clinics — the only copies that link (PA-CL-11). */
const liveDoctor = and(
  isNotNull(users.nationalIdHash),
  eq(users.role, "doctor"),
  eq(users.isActive, true),
  notDeleted(users.deletedAt),
  notDeleted(clinics.deletedAt),
);

type CopyRow = {
  fullName: string | null;
  qualifications: unknown;
  practisingSinceYear: number | null;
  practisingSinceMonth: number | null;
  registrationBody: string | null;
  registrationNumber: string | null;
  about: string | null;
  languages: string[] | null;
};

function factsOf(r: CopyRow): PersonFacts {
  return {
    fullName: r.fullName,
    qualifications: storedQualifications(r.qualifications),
    practisingSinceYear: r.practisingSinceYear,
    practisingSinceMonth: r.practisingSinceMonth,
    registrationBody: r.registrationBody,
    registrationNumber: r.registrationNumber,
    about: r.about,
    languages: r.languages ?? [],
  };
}

/** The fields on which any two of these copies disagree, in display order. */
function differingFields(all: readonly PersonFacts[]): FactField[] {
  const found = new Set<FactField>();
  for (let i = 0; i < all.length; i++) {
    for (let j = i + 1; j < all.length; j++) {
      for (const d of personFactDifferences(all[i], all[j], { includeName: true })) found.add(d.field);
    }
  }
  return FACT_FIELDS.filter((f) => found.has(f));
}

export async function listDoctorMismatches(reader: {
  /** null = sees every clinic (a full admin); else only groups touching clinics
   *  this account manager looks after (`clinics.assigned_to`). */
  assignedTo: string | null;
}): Promise<DoctorMismatch[]> {
  const rows = await unscoped("admin: one doctor's profile copies across clinics", () =>
    db.select(copyColumns).from(users).innerJoin(clinics, eq(clinics.id, users.clinicId)).where(liveDoctor),
  );

  const groups = new Map<string, typeof rows>();
  for (const r of rows) {
    if (!r.hash || !r.clinicId) continue;
    const list = groups.get(r.hash) ?? [];
    list.push(r);
    groups.set(r.hash, list);
  }

  const out: DoctorMismatch[] = [];
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const mine = (r: (typeof rows)[number]) => reader.assignedTo === null || r.assignedTo === reader.assignedTo;
    if (!list.some(mine)) continue;
    const sorted = [...list].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime());
    const facts = sorted.map(factsOf);
    const fields = differingFields(facts);
    if (fields.length === 0) continue;
    out.push({
      groupId: sorted[0].userId,
      maskedId: sorted[0].maskedId,
      doctorName: [sorted[0].prefix, sorted[0].fullName ?? sorted[0].username].filter(Boolean).join(" "),
      fields,
      copies: sorted.map((r, i) => ({
        userId: r.userId,
        clinicId: r.clinicId!,
        clinicName: r.clinicName,
        managed: mine(r),
        doctorName: [r.prefix, r.fullName ?? r.username].filter(Boolean).join(" "),
        updatedAt: r.updatedAt,
        values: Object.fromEntries(fields.map((f) => [f, personFactText(facts[i], f)])),
      })),
    });
  }
  // Most recently changed first: the newest disagreement is the one to chase.
  return out.sort((a, b) => b.copies[0].updatedAt.getTime() - a.copies[0].updatedAt.getTime());
}

/**
 * The super admin or account manager confirms the right value for each field — by
 * naming the copy it comes from — and it is written to EVERY clinic's copy of the
 * doctor, in one transaction (owner, 2026-12-10). The group is found again from the
 * account named, never trusted from the browser; each pick must be a copy in it. An
 * account manager may do this only for a doctor at one of their clinics (the same
 * rule that shows them the doctor).
 */
export async function confirmDoctorDetails(input: {
  groupId: string;
  picks: Partial<Record<FactField, string>>;
  assignedTo: string | null;
}): Promise<
  | { ok: true; doctorName: string; fields: FactField[]; clinics: { clinicId: string; userId: string }[] }
  | { error: string }
> {
  return unscoped("admin: confirm one doctor's details at all their clinics", () =>
    db.transaction(async (tx) => {
      const [anchor] = await tx
        .select({ hash: users.nationalIdHash })
        .from(users)
        .innerJoin(clinics, eq(clinics.id, users.clinicId))
        .where(and(eq(users.id, input.groupId), liveDoctor))
        .limit(1);
      if (!anchor?.hash) return { error: "This doctor is no longer at more than one clinic." };

      const copies = await tx
        .select(copyColumns)
        .from(users)
        .innerJoin(clinics, eq(clinics.id, users.clinicId))
        .where(and(eq(users.nationalIdHash, anchor.hash), liveDoctor))
        .for("update", { of: users });
      if (copies.length < 2) return { error: "This doctor is no longer at more than one clinic." };
      if (input.assignedTo !== null && !copies.some((c) => c.assignedTo === input.assignedTo)) {
        return { error: "You can only confirm details for doctors at clinics you manage." };
      }

      const patch: Partial<PersonFacts> = {};
      const fields: FactField[] = [];
      for (const field of FACT_FIELDS) {
        const from = input.picks[field];
        if (!from) continue;
        const source = copies.find((c) => c.userId === from);
        if (!source) return { error: "That choice is no longer one of this doctor's clinics. Reload the page." };
        Object.assign(patch, personFactPatch(factsOf(source), field));
        fields.push(field);
      }
      if (fields.length === 0) return { error: "Choose the right value for at least one detail." };

      await tx
        .update(users)
        .set({ ...patch, updatedAt: new Date() })
        .where(inArray(users.id, copies.map((c) => c.userId)));

      const newest = [...copies].sort((a, b) => b.updatedAt.getTime() - a.updatedAt.getTime())[0];
      return {
        ok: true as const,
        doctorName: [newest.prefix, patch.fullName ?? newest.fullName ?? newest.username].filter(Boolean).join(" "),
        fields,
        clinics: copies.map((c) => ({ clinicId: c.clinicId!, userId: c.userId })),
      };
    }),
  );
}
