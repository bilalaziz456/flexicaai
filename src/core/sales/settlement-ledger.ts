import "server-only";

import { eq, inArray } from "drizzle-orm";
import { byClinic } from "@/core/db/tenant";
import type { Executor } from "@/core/db/tx";
import { discountSettlements, users } from "@/core/db/schema";
import { computeShare } from "@/core/appointments/shares";
import { computeBearing, computeBearingPieces } from "@/core/appointments/discount-bearing";
import { getAppointmentShareContext } from "@/core/appointments/share-context";
import type { SettlementPartyCode } from "@/core/db/vocabulary-seed";

/**
 * Discount settlement ledger (discount-bearing, phase 2) — snapshots how a completed
 * visit's EFFECTIVE (approved) discount is borne between the clinic and its doctor(s),
 * per docs/discount-bearing-plan.md §3. The bearing party absorbs it in full (no
 * spillover); the settlement is a zero-sum transfer computed on the NET bill + gross
 * shares (collection-independent), so it doesn't move when the patient pays. Recording
 * REPLACES all rows for the appointment. Takes an executor and THROWS on failure —
 * one step of the derived-write transaction; the outer boundary is the only
 * best-effort one (ADR-016).
 *
 * NOTE (phase 2): this is a SHADOW ledger — it is written on the completion hook but
 * nothing reads it yet; the reader cutover (balances / reports / P&L) is a later phase.
 */
export async function recordDiscountSettlementForAppointment(
  clinicId: string,
  appointmentId: string,
  exec: Executor,
): Promise<void> {
    const ctx = await getAppointmentShareContext(clinicId, appointmentId, exec);

    // Replace-all: clear first so an edit that removed the discount leaves nothing.
    await exec
      .delete(discountSettlements)
      .where(byClinic(discountSettlements.clinicId, clinicId, eq(discountSettlements.appointmentId, appointmentId)));

    if (!ctx.found || !ctx.occurredAt) return;

    // The EFFECTIVE discount (a pending/rejected one is gated to 0 via netEffective).
    const discount = Math.max(0, ctx.grossTotal - ctx.netEffective);
    if (discount <= 0) return;

    // Each party's pre-discount gross cut (no discount → full gross share).
    const gross = computeShare({
      consultation: ctx.consultation,
      lines: ctx.lines,
      netTotal: ctx.grossTotal,
      borneBy: "clinic",
    });
    const clinicGross = gross.clinic;
    const doctorGross = gross.doctors;

    // Version 2: each discount borne by its own bearer, a doctor-borne part by THAT
    // line's doctor (docs/per-line-discount-plan.md §3). Version 1 — every visit saved
    // before per-line discounts — keeps the single whole-visit bearer, unchanged.
    const bearing =
      ctx.bearingVersion === 2
        ? computeBearingPieces({ clinicGross, doctorGross, pieces: ctx.pieces })
        : computeBearing({
            clinicGross,
            doctorGross,
            discount,
            borneBy: ctx.borneBy,
            split: { type: ctx.discountSplitType === "amount" ? "amount" : "percent", value: ctx.discountSplitValue },
          });

    // Each doctor's settlement is what takes their SHARE ROWS to their target (share
    // before discount − the discount they bear). The share ledger rounds each doctor's
    // cut on the bill with Math.round (share-ledger.ts); `computeBearing*` splits the
    // bill by largest remainder. The two can disagree by a rupee when a cut lands on
    // 50 paisa (two doctors on a visit, 2026-12-12: Rs 2,737.50 → 2,738 there, 2,737
    // here), which left the doctor a rupee up and the clinic a rupee down. Worked out
    // from the share ledger's own rounding they always meet; the clinic row takes the
    // opposite, so the ledger still sums to 0.
    if (ctx.grossTotal > 0 && bearing.doctorBorneById) {
      let doctorsTotal = 0;
      for (const id of Object.keys(doctorGross)) {
        const sharesAtFullPayment = Math.round((doctorGross[id] ?? 0) * (ctx.netEffective / ctx.grossTotal));
        const target = (doctorGross[id] ?? 0) - (bearing.doctorBorneById?.[id] ?? 0);
        bearing.doctors[id] = target - sharesAtFullPayment;
        doctorsTotal += bearing.doctors[id];
      }
      bearing.clinic = -doctorsTotal;
    }

    // Rows for every party that actually bears/receives something (Σ = 0).
    type Row = {
      party: SettlementPartyCode;
      doctorId: string | null;
      settlementAmount: number;
      grossShare: number;
    };
    const rows: Row[] = [];
    if (bearing.clinic !== 0) {
      rows.push({ party: "clinic", doctorId: null, settlementAmount: bearing.clinic, grossShare: clinicGross });
    }
    // A doctor's row is written even when its settlement is 0 (owner, 2026-12-12): a
    // split whose doctor part equals their share % (the default) costs them exactly
    // what the share on the discounted bill already took off — Rs 400 share, Rs 100
    // borne, Rs 300 earned, settlement 0. Without the row the By visit card had no
    // record of the Rs 400, so it showed Rs 300 and "—" and the Rs 100 vanished.
    // Every reader SUMS settlement_amount, so a 0 row changes no balance or total.
    for (const id of Object.keys(doctorGross)) {
      const amt = bearing.doctors[id] ?? 0;
      if (amt !== 0 || (doctorGross[id] ?? 0) > 0) {
        rows.push({ party: "doctor", doctorId: id, settlementAmount: amt, grossShare: doctorGross[id] ?? 0 });
      }
    }
    if (rows.length === 0) return;

    // Name snapshots for the doctor rows (clinic-scoped).
    const doctorIds = rows.map((r) => r.doctorId).filter((v): v is string => Boolean(v));
    const names = new Map<string, string>();
    if (doctorIds.length > 0) {
      const nameRows = await exec
        .select({ id: users.id, fullName: users.fullName, username: users.username })
        .from(users)
        .where(byClinic(users.clinicId, clinicId, inArray(users.id, doctorIds)));
      for (const r of nameRows) names.set(r.id, r.fullName ?? r.username);
    }

    await exec.insert(discountSettlements).values(
      rows.map((r) => ({
        clinicId,
        appointmentId,
        party: r.party,
        doctorId: r.doctorId,
        doctorName: r.doctorId ? (names.get(r.doctorId) ?? null) : null,
        grossShare: r.grossShare,
        settlementAmount: r.settlementAmount,
        occurredAt: ctx.occurredAt as Date,
      })),
    );
}

/** Removes an appointment's settlement rows (when it leaves "completed"). Throws on
 *  failure — one step of the derived-write transaction (ADR-016). */
export async function voidDiscountSettlementForAppointment(
  clinicId: string,
  appointmentId: string,
  exec: Executor,
): Promise<void> {
  await exec
    .delete(discountSettlements)
    .where(byClinic(discountSettlements.clinicId, clinicId, eq(discountSettlements.appointmentId, appointmentId)));
}
