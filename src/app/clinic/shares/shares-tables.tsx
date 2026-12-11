"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { DataTable, type Column } from "@/core/ui/data-table";
import { Badge } from "@/core/ui/badge";
import { VoidPayoutButton } from "./payout-ui";

const money = new Intl.NumberFormat("en-PK", { style: "currency", currency: "PKR", maximumFractionDigits: 0 });
// The year only when it is not this year — the room it takes is what keeps the By
// visit table on a laptop's width without scrolling.
const stampFmt = (d: Date) =>
  `${d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) })}, ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
const dayFmt = (d: Date) => d.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });

type BalanceRow = { doctorId: string; name: string; earned: number; paid: number; outstanding: number };

/** Per-doctor share balances (client) — sortable + mobile cards. Doctor links to filter. */
export function BalancesTable({ rows }: { rows: BalanceRow[] }) {
  // Clicking a doctor shows THAT doctor in every section (owner, 2026-12-12): each
  // section's own doctor choice is cleared so it follows the page's, and the periods
  // picked are kept — the link used to drop them, so every section fell back to Today.
  const current = useSearchParams();
  const doctorHref = (id: string) => {
    const q = new URLSearchParams(current.toString());
    for (const k of ["doctorId", "cdoctorId", "vdoctorId", "pdoctorId", "vpage", "ppage", "page"]) q.delete(k);
    q.set("doctorId", id);
    return `/clinic/shares?${q.toString()}`;
  };
  const columns: Column<BalanceRow>[] = [
    {
      id: "doctor",
      header: "Doctor",
      cardTitle: true,
      sortValue: (b) => b.name,
      cell: (b) => (
        <Link href={doctorHref(b.doctorId)} className="underline underline-offset-4 hover:text-foreground">
          {b.name}
        </Link>
      ),
    },
    { id: "earned", header: "Earned", align: "right", sortValue: (b) => b.earned, cell: (b) => <span className="tabular-nums">{money.format(b.earned)}</span> },
    { id: "paid", header: "Paid", align: "right", sortValue: (b) => b.paid, cell: (b) => <span className="tabular-nums">{money.format(b.paid)}</span> },
    { id: "outstanding", header: "Outstanding", align: "right", sortValue: (b) => b.outstanding, cell: (b) => <span className="font-medium tabular-nums">{money.format(b.outstanding)}</span> },
  ];
  return <DataTable rows={rows} columns={columns} getRowKey={(b) => b.doctorId} minWidthClassName="min-w-[30rem]" initialSort={{ id: "outstanding", dir: "desc" }} empty="No doctor shares yet." />;
}

type PayoutRow = {
  id: string;
  createdAt: Date;
  createdByName: string | null;
  doctorName: string | null;
  method: string | null;
  reference: string | null;
  note: string | null;
  amount: number;
};

/** Doctor payouts (client) — Doctor column shows only in the all-doctors view; the void
 *  action shows only to admins. Sortable + mobile cards. */
export function PayoutsTable({ rows, singleDoctor, isAdmin }: { rows: PayoutRow[]; singleDoctor: boolean; isAdmin: boolean }) {
  const columns: Column<PayoutRow>[] = [
    {
      id: "date",
      header: "Date",
      cardTitle: true,
      sortValue: (p) => p.createdAt.getTime(),
      cell: (p) => (
        <span className="whitespace-nowrap">
          {dayFmt(p.createdAt)}
          {p.createdByName ? <span className="block text-xs text-muted-foreground">by {p.createdByName}</span> : null}
        </span>
      ),
    },
    ...(!singleDoctor
      ? [{ id: "doctor", header: "Doctor", sortValue: (p: PayoutRow) => p.doctorName ?? "", cell: (p: PayoutRow) => p.doctorName ?? "—" } as Column<PayoutRow>]
      : []),
    {
      id: "method",
      header: "Method",
      sortValue: (p) => p.method ?? "",
      cell: (p) => (
        <span className="capitalize">
          {p.method ?? "—"}
          {p.reference ? <span className="block text-xs text-muted-foreground">{p.reference}</span> : null}
          {p.note ? <span className="block text-xs">{p.note}</span> : null}
        </span>
      ),
    },
    { id: "amount", header: "Amount", align: "right", sortValue: (p) => p.amount, cell: (p) => <span className="tabular-nums">{money.format(p.amount)}</span> },
    ...(isAdmin
      ? [{ id: "actions", header: "", align: "right", cell: (p: PayoutRow) => <VoidPayoutButton payoutId={p.id} /> } as Column<PayoutRow>]
      : []),
  ];
  return <DataTable rows={rows} columns={columns} getRowKey={(p) => p.id} minWidthClassName="min-w-[26rem]" initialSort={{ id: "date", dir: "desc" }} paginate={{ sizes: [20, 50, 100], always: true }} empty="No payments in this period." />;
}

export type ShareVisitListRow = {
  appointmentId: string;
  occurredAt: Date;
  patientName: string;
  patientMrn: string | null;
  doctorNames: string;
  createdAt: Date;
  editedAt: Date | null;
  invoiceLabel: string | null;
  invoiceVoided: boolean;
  origin: "invoice" | "appointment" | "whatsapp";
  gross: number;
  discount: number;
  net: number;
  share: number;
  discountBorne: number;
  doctorEarned: number;
  clinicKept: number;
};

const ORIGIN_LABEL = { invoice: "Invoice", appointment: "Appointment", whatsapp: "WhatsApp" } as const;

const signed = (n: number) => (n < 0 ? `−${money.format(-n)}` : money.format(n));

/**
 * Revenue shares visit by visit (owner, 2026-12-11): the patient, the bill before
 * discount, the discount, what was received, the doctor's share, the doctor's part of
 * the discount, what the doctor earned and what the clinic kept. "Clinic kept" is left
 * off a doctor's own view. On a phone each visit is a card.
 */
export function ShareVisitsTable({
  rows,
  showDoctor,
  showClinic,
  filtered = false,
}: {
  rows: ShareVisitListRow[];
  showDoctor: boolean;
  showClinic: boolean;
  /** A search or filter is on — the empty message says so. */
  filtered?: boolean;
}) {
  const num = (v: number, opts: { strong?: boolean; neg?: boolean } = {}) => (
    <span className={`whitespace-nowrap tabular-nums ${opts.strong ? "font-semibold" : ""} ${opts.neg && v < 0 ? "text-destructive" : ""}`}>
      {v === 0 ? <span className="text-muted-foreground">—</span> : signed(v)}
    </span>
  );
  const columns: Column<ShareVisitListRow>[] = [
    {
      id: "patient",
      header: "Patient",
      card: "primary",
      sortValue: (r) => r.patientName.toLowerCase(),
      cell: (r) => (
        <Link href={`/clinic/appointments/${r.appointmentId}`} className="block min-w-28 hover:underline">
          <span className="font-medium">{r.patientName}</span>
          {r.patientMrn ? <span className="block text-xs text-muted-foreground">{r.patientMrn}</span> : null}
        </Link>
      ),
    },
    {
      // The visit in one cell, so the table fits without scrolling sideways (owner,
      // 2026-12-12): its invoice number and where it was made (New invoice / New
      // appointment / WhatsApp — older invoices read Appointment), when it was added,
      // and when it was edited, if it was. Sorted by when it was added, newest first.
      id: "added",
      header: "Visit",
      card: "secondary",
      sortValue: (r) => r.createdAt.getTime(),
      cell: (r) => (
        <span className="flex flex-col items-start gap-0.5 whitespace-nowrap touch:inline-flex touch:flex-row touch:flex-wrap touch:items-center touch:gap-x-1.5">
          {/* The number, and its label UNDER it on a computer — side by side they made
              this the widest column. One line on a phone card. */}
          <span className="flex flex-col items-start gap-1 touch:flex-row touch:items-center touch:gap-1.5">
            {r.invoiceLabel ? (
              <Link href={`/clinic/invoices/${r.appointmentId}`} className="font-medium tabular-nums text-primary-text hover:underline">
                {r.invoiceLabel}
                {r.invoiceVoided ? <span className="ml-1 text-xs text-destructive-text">void</span> : null}
              </Link>
            ) : (
              <span className="text-muted-foreground">No invoice</span>
            )}
            <Badge variant={r.origin === "invoice" ? "info" : r.origin === "whatsapp" ? "success" : "secondary"}>{ORIGIN_LABEL[r.origin]}</Badge>
          </span>
          <span className="text-xs text-muted-foreground tabular-nums touch:text-sm">{stampFmt(r.createdAt)}</span>
          {r.editedAt ? (
            <span className="text-xs text-muted-foreground tabular-nums touch:text-sm">Edited {stampFmt(r.editedAt)}</span>
          ) : null}
        </span>
      ),
    },
    ...(showDoctor
      ? [{ id: "doctor", header: "Doctor", card: "secondary" as const, sortValue: (r: ShareVisitListRow) => r.doctorNames, cell: (r: ShareVisitListRow) => <span className="block min-w-20">{r.doctorNames || "—"}</span> }]
      : []),
    { id: "gross", header: "Bill", align: "right", card: "hidden", sortValue: (r) => r.gross, cell: (r) => num(r.gross) },
    { id: "discount", header: "Discount", align: "right", card: "hidden", sortValue: (r) => r.discount, cell: (r) => num(r.discount === 0 ? 0 : -r.discount, { neg: true }) },
    { id: "net", header: "Received", align: "right", card: "secondary", sortValue: (r) => r.net, cell: (r) => num(r.net) },
    { id: "share", header: "Doctor share", align: "right", card: "hidden", sortValue: (r) => r.share, cell: (r) => num(r.share) },
    { id: "borne", header: "Discount cut", align: "right", card: "hidden", sortValue: (r) => r.discountBorne, cell: (r) => num(r.discountBorne, { neg: true }) },
    { id: "earned", header: "Doctor earned", align: "right", card: "amount", sortValue: (r) => r.doctorEarned, cell: (r) => num(r.doctorEarned, { strong: true, neg: true }) },
    ...(showClinic
      ? [{ id: "clinic", header: "Clinic kept", align: "right" as const, card: "hidden" as const, sortValue: (r: ShareVisitListRow) => r.clinicKept, cell: (r: ShareVisitListRow) => num(r.clinicKept, { strong: true, neg: true }) }]
      : []),
  ];
  // Space between the columns: the shared table has none, and seven money columns
  // side by side ran together.
  const spaced = columns.map((c, i) => {
    const pad = i === 0 ? "pr-2" : i === columns.length - 1 ? "pl-2" : "px-2";
    return { ...c, headerClassName: pad, cellClassName: pad };
  });
  return (
    <DataTable
      rows={rows}
      columns={spaced}
      getRowKey={(r) => r.appointmentId}
      // Fits a computer's width (owner, 2026-12-12: no sideways scroll there); only a
      // narrow window scrolls, and a phone shows cards.
      minWidthClassName="min-w-[46rem]"
      // The visit added last on top, as the server orders them.
      initialSort={{ id: "added", dir: "desc" }}
      paginate={{ sizes: [20, 50, 100], always: true }}
      empty={filtered ? "No visits match these filters." : "No visits with money in this period."}
    />
  );
}
