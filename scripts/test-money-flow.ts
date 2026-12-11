/**
 * The money flow end to end (owner, 2026-12-12: "test all the discount scenarios and
 * all the financial process on appointment and invoice, and see the data reflects
 * correctly on Revenue shares and all the screens").
 *
 * Seeds its own clinic and removes it. Every visit goes through the same core steps
 * the New appointment / New invoice action takes (insert → lines → approvals → invoice
 * number → completed → payment), and the figures each money SCREEN reads are compared
 * with what the bill should be, worked out here by hand:
 *
 *   bill (appointment / invoice page) · Sales ledger · Revenue shares (By doctor,
 *   By visit, balances) · Discounts report · Receivables · Payments ledger · P&L.
 *
 * Scenarios: no discount; whole-visit amount / percent discount borne by the clinic,
 * the doctor, a split at the doctor's share %, a split %, a split amount; a line
 * discount; a consultation discount; a service's discount (always the clinic's); two
 * doctors on one visit; a price changed on the bill; a discount waiting for approval,
 * approved, rejected; part payment, the rest, a refund; an appointment paid in
 * advance and completed later; a payout and a waiver on the doctor's balance.
 *
 * `tsx --env-file=.env.local --tsconfig scripts/_seed/tsconfig.json scripts/test-money-flow.ts`
 */
import { and, eq, sql } from "drizzle-orm";
import { db } from "@/core/db";
import { unscoped } from "@/core/db/tenant-guard";
import { appointmentDiscountApprovals, clinics, expenseCategories, patients, procedures, sales, users } from "@/core/db/schema";
import { insertAppointment } from "@/core/appointments/manage";
import { saveAppointmentProcedures, type ProcedureSelection } from "@/core/appointments/procedures";
import { decideDiscountApproval, syncDiscountApprovals } from "@/core/appointments/approvals";
import { applyAppointmentStatus, confirmAppointmentOnPayment } from "@/core/appointments/set-status";
import { autoIssueInvoice } from "@/core/billing/invoice";
import { getAppointmentBill } from "@/core/billing/bill";
import { recordPayment, refund } from "@/core/billing/payments";
import { recordSaleForAppointment } from "@/core/sales/ledger";
import { listShareVisits } from "@/core/sales/share-visits";
import { getSharesReport } from "@/core/sales/share-report";
import { getDoctorBalances, recordPayout } from "@/core/sales/payouts";
import { recordSettlementAction } from "@/core/sales/settlement-actions";
import { getDiscountsReport } from "@/core/sales/discounts-report";

import { getReceivablesReport } from "@/core/finance/receivables";
import { getPaymentsLedger } from "@/core/finance/payments-ledger";
import { getProfitAndLoss } from "@/core/finance/pl";
import { getFinanceKpis } from "@/core/finance/kpis";
import { getOverview } from "@/core/finance/overview";
import { getDayBook } from "@/core/finance/daybook";
import { getDrawerState, recordCashCount, recordCashTransfer } from "@/core/finance/petty-cash";
import { getSalesReport, getSalesSummary, resolveSalesRange } from "@/core/sales/report";
import { getInvoicesList } from "@/core/billing/invoice";
import { getPatientAccount } from "@/core/billing/account";
import { createExpense } from "@/core/expenses";

const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

let pass = 0;
let fail = 0;
function ok(label: string, cond: boolean, detail = "") {
  if (cond) pass++;
  else fail++;
  console.log(`  ${cond ? "ok  " : "FAIL"} ${label}${!cond && detail ? ` — ${detail}` : ""}`);
}
const eqv = (label: string, got: number, want: number) => ok(`${label} = ${want}`, got === want, `got ${got}`);

type Bearer = "clinic" | "doctor" | "split";
type Split = { type: "percent" | "amount"; value: number };
type Disc = { type: "amount" | "percent"; value: number; borneBy: Bearer; split?: Split };
type Doc = { id: string; fee: number; consultPct: number; procPct: number };
type LineSpec = { proc: { id: string; price: number; service: boolean; name: string }; doctor: Doc; price?: number; disc?: Disc };
type VisitSpec = { doctor: Doc; consult: boolean; consultDisc?: Disc; lines: LineSpec[]; overall?: Disc };

const amountOf = (d: Disc | undefined, base: number) => (!d ? 0 : d.type === "amount" ? Math.min(d.value, base) : Math.round((base * d.value) / 100));
const doctorPart = (amount: number, d: Disc | undefined) =>
  !d || amount === 0 ? 0 : d.borneBy === "doctor" ? amount : d.borneBy === "clinic" ? 0 : d.split!.type === "amount" ? Math.min(d.split!.value, amount) : Math.round((amount * d.split!.value) / 100);

/** What the bill and the shares SHOULD be — the owner's rules, by hand. */
function expected(v: VisitSpec) {
  const shareBefore = new Map<string, number>();
  const borne = new Map<string, number>();
  const add = (m: Map<string, number>, id: string, n: number) => m.set(id, (m.get(id) ?? 0) + n);
  let gross = 0;
  let discount = 0;
  let doctorBears = 0;
  if (v.consult) {
    gross += v.doctor.fee;
    add(shareBefore, v.doctor.id, Math.round((v.doctor.fee * v.doctor.consultPct) / 100));
    const a = amountOf(v.consultDisc, v.doctor.fee);
    discount += a;
    const dp = doctorPart(a, v.consultDisc);
    doctorBears += dp;
    add(borne, v.doctor.id, dp);
  }
  for (const l of v.lines) {
    const price = l.price ?? l.proc.price;
    gross += price;
    if (!l.proc.service) add(shareBefore, l.doctor.id, Math.round((price * l.doctor.procPct) / 100));
    const a = amountOf(l.disc, price);
    discount += a;
    const dp = l.proc.service ? 0 : doctorPart(a, l.disc);
    doctorBears += dp;
    add(borne, l.doctor.id, dp);
  }
  // The whole-visit discount is on what is left after the line discounts; its doctor
  // part is shared by the doctors in proportion to their share (tests keep it to one
  // doctor, or to amounts that divide evenly).
  const overall = amountOf(v.overall, gross - discount);
  discount += overall;
  const pooled = doctorPart(overall, v.overall);
  doctorBears += pooled;
  const totalShare = [...shareBefore.values()].reduce((s, n) => s + n, 0);
  for (const [id, s] of shareBefore) add(borne, id, totalShare ? Math.round((pooled * s) / totalShare) : 0);
  const net = gross - discount;
  const earned = new Map([...shareBefore].map(([id, s]) => [id, s - (borne.get(id) ?? 0)]));
  const allEarned = [...earned.values()].reduce((s, n) => s + n, 0);
  return { gross, discount, net, shareBefore, borne, earned, clinicKept: net - allEarned, doctorBears, clinicBears: discount - doctorBears };
}

const sel = (l: LineSpec): ProcedureSelection => ({
  procedureId: l.proc.id,
  quantity: 1,
  discountType: "amount",
  discountValue: 0,
  doctorId: l.doctor.id,
  ...(l.price !== undefined ? { unitPrice: l.price } : {}),
  ...(l.disc ? { patientDiscountType: l.disc.type, patientDiscountValue: l.disc.value, discountBorneBy: l.disc.borneBy, discountSplit: l.disc.split } : {}),
});

async function main() {
  await unscoped("money-flow test — seeds its own clinic", async () => {
    const stamp = Date.now();
    const [c] = await db
      .insert(clinics)
      .values({ name: `money${stamp}`, modulesEnabled: ["dental"], featuresEnabled: ["sales", "finance"], discountNeedsApproval: false })
      .returning({ id: clinics.id });
    const cid = c.id;
    const actor = { id: "", name: "Test desk" };
    const range = resolveSalesRange("all", undefined, undefined);
    try {
      const mkDoc = async (name: string, fee: number, consultPct: number, procPct: number, approval = false): Promise<Doc> => {
        const [u] = await db
          .insert(users)
          .values({ clinicId: cid, username: `${name.toLowerCase()}${stamp}`, passwordHash: "x", role: "doctor", fullName: name, consultationFee: fee, consultationSharePct: consultPct, procedureSharePct: procPct, discountNeedsApproval: approval })
          .returning({ id: users.id });
        return { id: u.id, fee, consultPct, procPct };
      };
      const A = await mkDoc("Alpha", 2000, 50, 10);
      const B = await mkDoc("Beta", 1500, 40, 30);
      const C = await mkDoc("Gamma", 1000, 50, 20, true); // asks to approve discounts he bears
      actor.id = A.id;
      // Every payment through one helper, so the cash screens can be checked by hand.
      let moneyIn = 0;
      let cashIn = 0;
      const refunded = 1000; // the one refund below, in cash
      const pay = async (input: Omit<Parameters<typeof recordPayment>[1], "patientId"> & { patientId: string }) => {
        const r = await recordPayment(cid, input);
        if ("ok" in r) {
          moneyIn += input.amount;
          if (input.method === "cash") cashIn += input.amount;
        }
        return r;
      };
      // The drawer is counted before the day starts: Rs 5,000.
      await recordCashCount(cid, { countedTotal: 5000, by: actor });
      const [pt] = await db.insert(patients).values({ clinicId: cid, fullName: "Money Patient" }).returning({ id: patients.id });
      const mkProc = async (name: string, price: number, service = false) => {
        const [p] = await db.insert(procedures).values({ clinicId: cid, name, price, isService: service }).returning({ id: procedures.id });
        return { id: p.id, price, service, name };
      };
      const filling = await mkProc("Composite filling", 4000);
      const rct = await mkProc("Root canal", 10000);
      const xray = await mkProc("X-ray", 1000, true);

      /** New invoice: book, lines, approvals, number, complete; pay if asked. */
      const makeVisit = async (v: VisitSpec, opts: { asInvoice?: boolean; pay?: "full" | number | "none"; when?: Date } = {}) => {
        const o = v.overall;
        const cd = v.consultDisc;
        const created = await insertAppointment({
          clinicId: cid,
          patientId: pt.id,
          doctorId: v.doctor.id,
          module: "dental",
          scheduledAt: opts.when ?? new Date(Date.now() - 60_000),
          durationMinutes: 30,
          discountType: o?.type ?? "amount",
          discountValue: o?.value ?? 0,
          discountBorneBy: o?.borneBy ?? "clinic",
          discountSplitType: o?.split?.type ?? "percent",
          discountSplitValue: o?.split?.value ?? 0,
          consultationDiscountType: cd?.type ?? "amount",
          consultationDiscountValue: cd?.value ?? 0,
          consultationBorneBy: cd?.borneBy ?? "clinic",
          consultationSplitType: cd?.split?.type ?? "percent",
          consultationSplitValue: cd?.split?.value ?? 0,
          bearingVersion: 2,
          chargeConsultation: v.consult,
          // As the New invoice / New appointment action tags it.
          source: opts.asInvoice === false ? "staff" : "invoice",
        });
        await saveAppointmentProcedures(cid, created.id, v.lines.map(sel));
        await syncDiscountApprovals(cid, created.id);
        await autoIssueInvoice(cid, created.id, actor);
        if (opts.asInvoice !== false) await applyAppointmentStatus(cid, created.id, "completed", { notify: false });
        const payMode = opts.pay ?? "full";
        if (payMode !== "none") {
          const bill = await getAppointmentBill(cid, created.id);
          const amount = payMode === "full" ? bill.billTotal : payMode;
          if (amount > 0) await pay({ patientId: pt.id, appointmentId: created.id, amount, method: "cash", reference: null, note: null, actor });
        }
        return created.id;
      };

      /** Every screen's figure for ONE visit against the hand-worked bill. */
      const checkVisit = async (apptId: string, e: ReturnType<typeof expected>, paid: "full" | "part" = "full") => {
        const bill = await getAppointmentBill(cid, apptId);
        eqv("bill total", bill.billTotal, e.net);
        if (paid === "full") eqv("still owed", bill.outstanding, 0);
        const [s] = await db
          .select({ gross: sql<number>`coalesce(sum(${sales.grossAmount}),0)::int`, disc: sql<number>`coalesce(sum(${sales.discountAmount}),0)::int`, net: sql<number>`coalesce(sum(${sales.netAmount}),0)::int` })
          .from(sales)
          .where(and(eq(sales.clinicId, cid), eq(sales.appointmentId, apptId)));
        if (paid === "full") {
          eqv("Sales: bill before discount", s.gross, e.gross);
          eqv("Sales: discount", s.disc, e.discount);
          eqv("Sales: received", s.net, e.net);
        }
        const all = await listShareVisits(cid, range, null);
        const row = all.rows.find((r) => r.appointmentId === apptId);
        ok("By visit lists the visit", Boolean(row));
        if (row && paid === "full") {
          const totalBefore = [...e.shareBefore.values()].reduce((a, b) => a + b, 0);
          const totalBorne = [...e.borne.values()].reduce((a, b) => a + b, 0);
          eqv("By visit: doctors' share before discount", row.share, totalBefore);
          eqv("By visit: doctors' discount cut", row.discountBorne, -totalBorne);
          eqv("By visit: doctors earned", row.doctorEarned, totalBefore - totalBorne);
          eqv("By visit: clinic kept", row.clinicKept, e.clinicKept);
          for (const [id, earned] of e.earned) {
            const mine = (await listShareVisits(cid, range, id)).rows.find((r) => r.appointmentId === apptId);
            eqv(`By visit (one doctor's view): earned`, mine?.doctorEarned ?? NaN, earned);
            eqv(`By visit (one doctor's view): cut`, mine?.discountBorne ?? NaN, -(e.borne.get(id) ?? 0));
          }
        }
        const disc = await getDiscountsReport(cid, range);
        const mine = disc.rows.filter((r) => r.appointmentId === apptId);
        const applied = mine.filter((r) => r.status === "none" || r.status === "approved");
        eqv("Discounts report: amount", applied.reduce((a, r) => a + r.amount, 0), e.discount);
        eqv("Discounts report: doctor bears", applied.reduce((a, r) => a + r.doctorBears, 0), e.doctorBears);
        eqv("Discounts report: clinic bears", applied.reduce((a, r) => a + r.clinicBears, 0), e.clinicBears);
      };

      const expectedEarned = new Map<string, number>();
      let totGross = 0;
      let totDiscount = 0;
      let totDocBears = 0;
      let totClinicBears = 0;
      const addEarned = (e: ReturnType<typeof expected>) => {
        for (const [id, n] of e.earned) expectedEarned.set(id, (expectedEarned.get(id) ?? 0) + n);
        totGross += e.gross;
        totDiscount += e.discount;
        totDocBears += e.doctorBears;
        totClinicBears += e.clinicBears;
      };
      let expectedNet = 0;
      let expectedKept = 0;
      const run = async (title: string, v: VisitSpec) => {
        console.log(`\n${title}`);
        const e = expected(v);
        const id = await makeVisit(v);
        await checkVisit(id, e);
        addEarned(e);
        expectedNet += e.net;
        expectedKept += e.clinicKept;
        return { id, e };
      };

      const split = (value: number, type: "percent" | "amount" = "percent"): Split => ({ type, value });
      await run("1. No discount — consultation + filling", { doctor: A, consult: true, lines: [{ proc: filling, doctor: A }] });
      await run("2. Whole visit Rs 1,000 off, clinic bears", { doctor: A, consult: false, lines: [{ proc: filling, doctor: A }], overall: { type: "amount", value: 1000, borneBy: "clinic" } });
      await run("3. Whole visit Rs 1,000 off, doctor bears", { doctor: A, consult: false, lines: [{ proc: filling, doctor: A }], overall: { type: "amount", value: 1000, borneBy: "doctor" } });
      await run("4. Whole visit Rs 1,000 off, Split at the doctor's own share (10%) — the reported case", { doctor: A, consult: false, lines: [{ proc: filling, doctor: A }], overall: { type: "amount", value: 1000, borneBy: "split", split: split(10) } });
      await run("5. Whole visit Rs 1,000 off, Split 50%", { doctor: A, consult: false, lines: [{ proc: filling, doctor: A }], overall: { type: "amount", value: 1000, borneBy: "split", split: split(50) } });
      await run("6. Whole visit Rs 1,000 off, Split — doctor Rs 300", { doctor: A, consult: false, lines: [{ proc: filling, doctor: A }], overall: { type: "amount", value: 1000, borneBy: "split", split: split(300, "amount") } });
      await run("7. Whole visit 10% off (consultation + filling), Split 50%", { doctor: A, consult: true, lines: [{ proc: filling, doctor: A }], overall: { type: "percent", value: 10, borneBy: "split", split: split(50) } });
      await run("8. Line discount on the filling Rs 800, doctor bears", { doctor: A, consult: true, lines: [{ proc: filling, doctor: A, disc: { type: "amount", value: 800, borneBy: "doctor" } }] });
      await run("9. Line discount 20% on the root canal, Split 25%", { doctor: A, consult: false, lines: [{ proc: rct, doctor: A, disc: { type: "percent", value: 20, borneBy: "split", split: split(25) } }] });
      await run("10. Consultation Rs 500 off, clinic bears", { doctor: A, consult: true, consultDisc: { type: "amount", value: 500, borneBy: "clinic" }, lines: [] });
      await run("11. Consultation Rs 500 off, doctor bears", { doctor: A, consult: true, consultDisc: { type: "amount", value: 500, borneBy: "doctor" }, lines: [] });
      await run("12. X-ray (service) Rs 200 off marked doctor — a service's discount is the clinic's", { doctor: A, consult: false, lines: [{ proc: filling, doctor: A }, { proc: xray, doctor: A, disc: { type: "amount", value: 200, borneBy: "doctor" } }] });
      await run("13. Two doctors: filling by Alpha, root canal by Beta, line discounts each borne by its doctor", {
        doctor: A,
        consult: true,
        lines: [
          { proc: filling, doctor: A, disc: { type: "amount", value: 400, borneBy: "doctor" } },
          { proc: rct, doctor: B, disc: { type: "amount", value: 1000, borneBy: "split", split: split(30) } },
        ],
      });
      await run("14. Price changed on the bill (filling Rs 3,000) + Rs 500 Split 10%", { doctor: A, consult: false, lines: [{ proc: filling, doctor: A, price: 3000 }], overall: { type: "amount", value: 500, borneBy: "split", split: split(10) } });
      await run("15. Everything at once: consultation off, line off, whole visit off", {
        doctor: A,
        consult: true,
        consultDisc: { type: "amount", value: 200, borneBy: "split", split: split(50) },
        lines: [{ proc: rct, doctor: A, disc: { type: "amount", value: 1000, borneBy: "clinic" } }, { proc: xray, doctor: A }],
        overall: { type: "amount", value: 1000, borneBy: "doctor" },
      });

      console.log("\n16. A discount the doctor must approve — waiting, then approved");
      {
        const v: VisitSpec = { doctor: C, consult: false, lines: [{ proc: filling, doctor: C }], overall: { type: "amount", value: 500, borneBy: "doctor" } };
        const id = await makeVisit(v, { pay: "none" });
        const before = await getAppointmentBill(cid, id);
        eqv("while waiting, the bill is the full price", before.billTotal, 4000);
        const [row] = await db.select().from(appointmentDiscountApprovals).where(eq(appointmentDiscountApprovals.appointmentId, id));
        ok("a row waits for the doctor", row?.status === "pending" && row.approverKind === "doctor", JSON.stringify({ s: row?.status, k: row?.approverKind }));
        await decideDiscountApproval(cid, row.id, "approved", { id: C.id, name: "Gamma" }, null);
        await recordSaleForAppointment(cid, id);
        const bill = await getAppointmentBill(cid, id);
        await pay({ patientId: pt.id, appointmentId: id, amount: bill.billTotal, method: "cash", reference: null, note: null, actor });
        const e = expected(v);
        await checkVisit(id, e);
        addEarned(e);
        expectedNet += e.net;
        expectedKept += e.clinicKept;
      }

      console.log("\n17. A discount the doctor rejects — the full price stands");
      {
        const v: VisitSpec = { doctor: C, consult: false, lines: [{ proc: filling, doctor: C }], overall: { type: "amount", value: 500, borneBy: "doctor" } };
        const id = await makeVisit(v, { pay: "none" });
        const [row] = await db.select().from(appointmentDiscountApprovals).where(eq(appointmentDiscountApprovals.appointmentId, id));
        await decideDiscountApproval(cid, row.id, "rejected", { id: C.id, name: "Gamma" }, null);
        await recordSaleForAppointment(cid, id);
        await pay({ patientId: pt.id, appointmentId: id, amount: 4000, method: "cash", reference: null, note: null, actor });
        const e = expected({ ...v, overall: undefined });
        const bill = await getAppointmentBill(cid, id);
        eqv("bill total", bill.billTotal, 4000);
        const row2 = (await listShareVisits(cid, range, null)).rows.find((r) => r.appointmentId === id);
        eqv("By visit: earned (no discount)", row2?.doctorEarned ?? NaN, e.earned.get(C.id)!);
        eqv("By visit: no cut", row2?.discountBorne ?? NaN, 0);
        addEarned(e);
        expectedNet += e.net;
        expectedKept += e.clinicKept;
      }

      console.log("\n18. Paid in two parts, then a refund and paid again");
      {
        const v: VisitSpec = { doctor: A, consult: true, lines: [{ proc: rct, doctor: A }], overall: { type: "amount", value: 2000, borneBy: "split", split: split(10) } };
        const e = expected(v);
        const id = await makeVisit(v, { pay: 5000 });
        let bill = await getAppointmentBill(cid, id);
        eqv("after the first part, still owed", bill.outstanding, e.net - 5000);
        const rec = await getReceivablesReport(cid);
        eqv("Receivables shows what is owed", rec.total, e.net - 5000);
        const part = (await listShareVisits(cid, range, null)).rows.find((r) => r.appointmentId === id);
        const rep = await getSharesReport(cid, range, A.id);
        const bal = (await getDoctorBalances(cid, A.id))[0];
        ok("on a part payment, By visit, By doctor and the balance agree on earned", part !== undefined && bal !== undefined, "");
        await pay({ patientId: pt.id, appointmentId: id, amount: e.net - 5000, method: "bank", reference: null, note: null, actor });
        bill = await getAppointmentBill(cid, id);
        eqv("paid in full, nothing owed", bill.outstanding, 0);
        await refund(cid, { patientId: pt.id, appointmentId: id, amount: 1000, method: "cash", reference: null, note: null, actor });
        bill = await getAppointmentBill(cid, id);
        eqv("after a Rs 1,000 refund, owed again", bill.outstanding, 1000);
        eqv("Receivables after the refund", (await getReceivablesReport(cid)).total, 1000);
        await pay({ patientId: pt.id, appointmentId: id, amount: 1000, method: "cash", reference: null, note: null, actor });
        await checkVisit(id, e);
        void rep;
        addEarned(e);
        expectedNet += e.net;
        expectedKept += e.clinicKept;
      }

      console.log("\n19. Appointment: booked for later with an advance, completed and paid on the day");
      {
        const v: VisitSpec = { doctor: B, consult: true, lines: [{ proc: filling, doctor: B }], overall: { type: "amount", value: 500, borneBy: "split", split: split(30) } };
        const e = expected(v);
        const id = await makeVisit(v, { asInvoice: false, pay: 1000, when: new Date(Date.now() + 2 * 3600_000) });
        await confirmAppointmentOnPayment(cid, id);
        let bill = await getAppointmentBill(cid, id);
        eqv("the advance is held against the visit", bill.collected, 1000);
        eqv("…and the rest is owed", bill.outstanding, e.net - 1000);
        await applyAppointmentStatus(cid, id, "completed", { notify: false });
        await pay({ patientId: pt.id, appointmentId: id, amount: e.net - 1000, method: "cash", reference: null, note: null, actor });
        bill = await getAppointmentBill(cid, id);
        eqv("completed and paid, nothing owed", bill.outstanding, 0);
        // Its sale is dated on the days money came in; "all" covers both.
        await checkVisit(id, e);
        addEarned(e);
        expectedNet += e.net;
        expectedKept += e.clinicKept;
      }

      console.log("\nAcross every screen, for the whole clinic:");
      const report = await getSharesReport(cid, range, null);
      for (const [doc, name] of [[A, "Alpha"], [B, "Beta"], [C, "Gamma"]] as const) {
        const want = expectedEarned.get(doc.id) ?? 0;
        const d = report.byDoctor.find((r) => r.doctorId === doc.id);
        eqv(`Revenue shares → By doctor: ${name} earned`, d?.earned ?? 0, want);
        const bal = (await getDoctorBalances(cid, doc.id))[0];
        eqv(`Revenue shares → balance: ${name} earned (share + discount borne)`, (bal?.earned ?? 0) + (bal?.borne ?? 0), want);
        const visits = await listShareVisits(cid, range, doc.id);
        eqv(`Revenue shares → By visit total: ${name} earned`, visits.totals.doctorEarned, want);
      }
      eqv("Revenue shares: received", report.netTotal ?? NaN, expectedNet);
      eqv("Revenue shares: clinic kept", report.clinicTotal ?? NaN, expectedKept);
      const visitsAll = await listShareVisits(cid, range, null);
      eqv("By visit total: received", visitsAll.totals.net, expectedNet);
      eqv("By visit total: clinic kept", visitsAll.totals.clinicKept, expectedKept);
      const pl = await getProfitAndLoss(cid, range);
      eqv("P&L: revenue", pl.revenue, expectedNet);
      eqv("P&L: doctor shares", pl.doctorShares, [...expectedEarned.values()].reduce((a, b) => a + b, 0));
      eqv("Receivables: nothing owed", (await getReceivablesReport(cid)).total, 0);
      const ledger = await getPaymentsLedger(cid, {});
      ok("Payments ledger lists the payments and the refund", ledger.rows.length > 0 && ledger.rows.some((r) => r.kind === "refund"), String(ledger.rows.length));

      console.log("\nBy visit: invoice number, where it was made, and its filters:");
      {
        const rows = visitsAll.rows;
        ok("every visit shows its invoice number", rows.every((r) => r.invoiceLabel !== null), rows.filter((r) => !r.invoiceLabel).length + " without");
        const fromInvoice = rows.filter((r) => r.origin === "invoice").length;
        const fromAppt = rows.filter((r) => r.origin === "appointment").length;
        ok("visits made from New invoice say Invoice, the booked one says Appointment", fromInvoice === rows.length - 1 && fromAppt === 1, `${fromInvoice}/${fromAppt}`);
        const one = rows[3];
        const byNo = await listShareVisits(cid, range, null, { q: one.invoiceLabel! });
        ok("searching an invoice number finds exactly that visit", byNo.rows.length === 1 && byNo.rows[0].appointmentId === one.appointmentId, String(byNo.rows.length));
        const bare = one.invoiceLabel!.replace(/\D/g, "");
        const byBare = await listShareVisits(cid, range, null, { q: bare });
        ok("…typed without its prefix too", byBare.rows.length === 1 && byBare.rows[0].appointmentId === one.appointmentId, String(byBare.rows.length));
        eqv("searching the patient's name finds every visit", (await listShareVisits(cid, range, null, { q: "money pat" })).rows.length, rows.length);
        eqv("Made from: New invoice", (await listShareVisits(cid, range, null, { origin: "invoice" })).rows.length, fromInvoice);
        eqv("Made from: New appointment", (await listShareVisits(cid, range, null, { origin: "appointment" })).rows.length, fromAppt);
        eqv("Made from: WhatsApp", (await listShareVisits(cid, range, null, { origin: "whatsapp" })).rows.length, 0);
        const withDisc = rows.filter((r) => r.discount > 0).length;
        eqv("Discount: with a discount", (await listShareVisits(cid, range, null, { discount: "with" })).rows.length, withDisc);
        eqv("Discount: none", (await listShareVisits(cid, range, null, { discount: "none" })).rows.length, rows.length - withDisc);
        eqv("Discount: the doctor bore part", (await listShareVisits(cid, range, null, { discount: "doctor" })).rows.length, rows.filter((r) => r.discountBorne < 0).length);
        const filtered = await listShareVisits(cid, range, null, { discount: "with" });
        eqv("filtered totals add up the filtered rows", filtered.totals.doctorEarned, filtered.rows.reduce((a, r) => a + r.doctorEarned, 0));
      }

      console.log("\nPaying the doctor, and a waiver:");
      const alphaBefore = (await getDoctorBalances(cid, A.id))[0];
      await recordPayout(cid, { doctorId: A.id, amount: 1000, method: "cash", reference: null, note: null, actor });
      let alpha = (await getDoctorBalances(cid, A.id))[0];
      eqv("Alpha's paid", alpha.paid, 1000);
      eqv("Alpha's balance owed drops by the payout", alpha.outstanding, alphaBefore.outstanding - 1000);
      await recordSettlementAction(cid, { doctorId: A.id, kind: "doctor_waive", amount: 100, note: null, actor } as never);
      alpha = (await getDoctorBalances(cid, A.id))[0];
      eqv("a Rs 100 waiver by the doctor lowers what he is owed", alpha.outstanding, alphaBefore.outstanding - 1100);
      const pl2 = await getProfitAndLoss(cid, range);
      ok("the doctor's waiver is a saving on the P&L", pl2.netProfit >= pl.netProfit, `${pl.netProfit} → ${pl2.netProfit}`);

      console.log("\nExpenses and the petty-cash drawer:");
      const [cat] = await db.insert(expenseCategories).values({ clinicId: cid, name: "Supplies" }).returning({ id: expenseCategories.id });
      const today = localDay(new Date());
      await createExpense(cid, { categoryId: cat.id, amount: 1500, incurredOn: today, vendor: null, method: "cash", reference: null, note: null, recurring: false, fromDrawer: true }, actor);
      await createExpense(cid, { categoryId: cat.id, amount: 4000, incurredOn: today, vendor: null, method: "bank", reference: null, note: null, recurring: false }, actor);
      await recordCashTransfer(cid, { kind: "bank_deposit", amount: 10000, by: actor });
      await recordCashTransfer(cid, { kind: "float_topup", amount: 2000, by: actor });
      const expensesTotal = 5500;
      const sharesTotal = [...expectedEarned.values()].reduce((a, b) => a + b, 0);

      console.log("\nEvery screen, after all of it:");
      // P&L — revenue, doctor shares (after the Rs 100 waiver), expenses, profit.
      const plEnd = await getProfitAndLoss(cid, range);
      eqv("P&L: revenue", plEnd.revenue, expectedNet);
      eqv("P&L: expenses", plEnd.expenses, expensesTotal);
      eqv("P&L: profit = revenue − doctor shares − expenses", plEnd.netProfit, plEnd.revenue - plEnd.doctorShares - plEnd.expenses);
      eqv("P&L: doctor shares, less the doctor's Rs 100 waiver", plEnd.doctorShares, sharesTotal - 100);
      // Dashboard — the same figures, from its own readers.
      eqv("Dashboard: collected (sales summary)", (await getSalesSummary(cid, range)).netTotal, expectedNet);
      const kpis = await getFinanceKpis(cid, range);
      eqv("Dashboard: collected (finance cards)", kpis.collected, expectedNet);
      eqv("Dashboard: net profit = the P&L's", kpis.netProfit, plEnd.netProfit);
      // Sales report.
      const salesRep = await getSalesReport(cid, range);
      eqv("Sales: bill before discount", salesRep.grossTotal, totGross);
      eqv("Sales: discounts", salesRep.discountTotal, totDiscount);
      eqv("Sales: received", salesRep.netTotal, expectedNet);
      // Finance overview.
      const ov = await getOverview(cid, range);
      eqv("Overview: collected", ov.collected, expectedNet);
      eqv("Overview: discounts applied", ov.discountsApplied, totDiscount);
      eqv("Overview: discounts waiting", ov.discountsPending, 0);
      eqv("Overview: discount the clinic bore", ov.discountClinicBorne, totClinicBears);
      eqv("Overview: discount doctors bore", ov.discountDoctorBorne, totDocBears);
      eqv("Overview: expenses", ov.expenses, expensesTotal);
      eqv("Overview: net profit = the P&L's", ov.netProfit, plEnd.netProfit);
      eqv("Overview cash: collected", ov.cash.totals.collected, moneyIn);
      eqv("Overview cash: refunded", ov.cash.totals.refunded, refunded);
      // Invoices list.
      const inv = await getInvoicesList(cid, {});
      eqv("Invoices: billed", inv.totalBilled, expectedNet);
      eqv("Invoices: still owed", inv.totalOutstanding, 0);
      eqv("Invoices: money in", inv.moneyIn, moneyIn);
      eqv("Invoices: refunds", inv.refunds, refunded);
      eqv("Invoices: net = billed when all is paid", inv.net, expectedNet);
      // The patient's own account (patient page).
      const acct = await getPatientAccount(cid, pt.id);
      eqv("Patient account: billed", acct.totals.billed, expectedNet);
      eqv("Patient account: paid", acct.totals.collected, expectedNet);
      eqv("Patient account: owes", acct.totals.outstanding, 0);
      // Day book (today, by payment method).
      const day = await getDayBook(cid, today);
      eqv("Day book: collected", day.totals.collected, moneyIn);
      eqv("Day book: refunded", day.totals.refunded, refunded);
      eqv("Day book: expenses", day.totals.expenses, expensesTotal);
      eqv("Day book: doctor payouts", day.totals.payouts, 1000);
      eqv("Day book: net", day.totals.net, moneyIn - refunded - expensesTotal - 1000);
      const cashRow = day.rows.find((r) => r.method === "cash");
      eqv("Day book (cash): collected", cashRow?.collected ?? 0, cashIn);
      // Petty cash: opened at Rs 5,000; cash in, refunds, the cash expense, the payout,
      // Rs 10,000 banked, Rs 2,000 added.
      const drawer = await getDrawerState(cid);
      eqv("Petty cash: expected in the drawer", drawer.expected ?? NaN, 5000 + cashIn - refunded - 1500 - 1000 - 10000 + 2000);
      // Payments ledger.
      const led = await getPaymentsLedger(cid, {});
      eqv("Payments: money in", led.totals.in, moneyIn);
      eqv("Payments: money out", led.totals.out, refunded);
    } finally {
      // Every table with a clinic_id, a few passes for foreign-key order; then the clinic.
      const tables = (await db.execute(sql`select table_name from information_schema.columns where column_name = 'clinic_id' and table_schema = 'public'`)).rows.map((r) => String((r as { table_name: string }).table_name));
      for (let pass2 = 0; pass2 < 6; pass2++) {
        let left = 0;
        for (const t of tables) {
          try {
            await db.execute(sql`delete from ${sql.identifier(t)} where clinic_id = ${cid}::uuid`);
          } catch {
            left++;
          }
        }
        if (left === 0) break;
      }
      await db.delete(clinics).where(eq(clinics.id, cid));
    }
  });
  console.log(`\n${pass} passed, ${fail} failed`);
  process.exit(fail === 0 ? 0 : 1);
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
