import Link from "next/link";
import { buttonVariants } from "@/core/ui/button";
import { cn } from "@/core/lib/utils";
import { Download } from "lucide-react";
import { requireWorkspace } from "@/core/auth/user";
import { can } from "@/core/auth/permissions";
import { getClinic } from "@/core/clinics/get-clinic";
import { getSalesDoctors, resolveSalesRange } from "@/core/sales/report";
import { getSharesReport } from "@/core/sales/share-report";
import { listShareVisits } from "@/core/sales/share-visits";
import { getDoctorBalances, listPayouts } from "@/core/sales/payouts";
import { listSettlementActions } from "@/core/sales/settlement-actions";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import { TrendChart } from "@/core/ui/charts/trend-chart";
import { StatCard } from "@/core/ui/charts/stat-card";
import { SalesFilters } from "@/core/ui/report-filters";
import { PageDownloadPdf } from "@/core/ui/page-download-pdf";
import { PrintFileName } from "@/core/ui/print-file-name";
import { ReportPeriod, formatReportRange } from "@/core/ui/report-period";
import { RecordPayoutForm } from "./payout-ui";
import { SettlementForm, VoidSettlementButton } from "./settlement-ui";
import { BalancesTable, PayoutsTable, ShareVisitsTable } from "./shares-tables";
import { vocabularyLabel } from "@/core/db/vocabulary-cache";
import { DownloadLink } from "@/core/ui/download-link";
import { PrintLinks } from "@/core/ui/print-links";

const money = new Intl.NumberFormat("en-PK", {
  style: "currency",
  currency: "PKR",
  maximumFractionDigits: 0,
});

/**
 * Revenue-share earnings + payments. Balances (Earned / Paid / Outstanding) are
 * LIFETIME and amount-based; the period filter scopes only the earnings-over-time
 * chart. A DOCTOR sees only their own; a clinic admin sees every doctor and can
 * record an arbitrary (partial) payment against a doctor's outstanding balance.
 */
export default async function ClinicSharesPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string; doctorId?: string }>;
}) {
  const user = await requireWorkspace("shares");
  const { clinicId } = user;
  const selfOnly = user.role === "doctor";
  const isAdmin = user.role === "clinic_admin";

  const sp = await searchParams;
  // Opens on Today (owner's call, 2026-11-06: every finance page does).
  const range = resolveSalesRange(sp.period || "today", sp.from, sp.to, (await getClinic(clinicId))?.createdAt);
  const doctorId = selfOnly ? user.id : sp.doctorId?.trim() || null;
  const singleDoctor = selfOnly || Boolean(doctorId);

  const canWaive = can(user, "share_waive", "view");
  const [balances, report, payouts, doctors, settlementActions, visits] = await Promise.all([
    getDoctorBalances(clinicId, doctorId),
    getSharesReport(clinicId, range, doctorId),
    listPayouts(clinicId, doctorId),
    selfOnly ? Promise.resolve([]) : getSalesDoctors(clinicId),
    singleDoctor && doctorId ? listSettlementActions(clinicId, doctorId) : Promise.resolve([]),
    listShareVisits(clinicId, range, doctorId),
  ]);
  // The "By visit" CSV: the same period and doctor as the page.
  const visitsExport = new URLSearchParams({ type: "share-visits", period: range.period, from: range.from, to: range.to });
  if (doctorId && !selfOnly) visitsExport.set("doctorId", doctorId);

  // Balance figures: one doctor when scoped, else clinic-wide totals.
  const scoped = singleDoctor
    ? (balances[0] ?? { earned: 0, borne: 0, adjustments: 0, paid: 0, outstanding: 0 })
    : {
        earned: balances.reduce((s, b) => s + b.earned, 0),
        borne: balances.reduce((s, b) => s + b.borne, 0),
        adjustments: balances.reduce((s, b) => s + b.adjustments, 0),
        paid: balances.reduce((s, b) => s + b.paid, 0),
        outstanding: balances.reduce((s, b) => s + b.outstanding, 0),
      };

  // Lifetime per-doctor balances CSV (mirrors the "By doctor" table); scoped when a
  // single doctor is in view.
  const exportParams = new URLSearchParams({ type: "shares" });
  if (doctorId) exportParams.set("doctorId", doctorId);

  // Discount bearing + waives net (so Earned + this − Paid = Outstanding).
  const netAdjust = scoped.borne + scoped.adjustments;
  const owes = scoped.outstanding < 0;
  const summary = [
    { title: "Earned", value: money.format(scoped.earned), note: selfOnly ? "Your lifetime share" : "Doctor shares, all time", tone: "" },
    ...(netAdjust !== 0
      ? [{
          title: "Discount adjustment",
          value: money.format(netAdjust),
          note: "Bearing + waives",
          tone: netAdjust < 0 ? "text-destructive" : "text-success-text",
        }]
      : []),
    { title: "Paid", value: money.format(scoped.paid), note: "Settled to date", tone: "" },
    {
      title: owes ? "Owes clinic" : "Outstanding",
      value: money.format(Math.abs(scoped.outstanding)),
      note: owes ? "Doctor owes the clinic" : "Still owed",
      tone: owes ? "text-destructive" : "",
    },
  ];

  // Named in the PDF's file name and period line when the view is one doctor's.
  const pickedDoctorName = selfOnly
    ? user.fullName
    : doctorId
      ? (doctors.find((d) => d.id === doctorId)?.name ?? null)
      : null;

  return (
    <div className="space-y-6">
      <PrintFileName
        name={`Revenue shares${pickedDoctorName ? ` ${pickedDoctorName}` : ""} ${formatReportRange(range.start, range.end)}`}
      />
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Revenue shares</h1>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            {selfOnly
              ? "Your share of completed visits, and what's been paid."
              : "What each doctor has earned from completed visits, and what's owed."}
          </p>
        </div>
        <div className="no-print flex flex-wrap items-center gap-2">
          {balances.length > 0 ? (
            <a
              href={`/api/finance/export?${exportParams.toString()}`}
              className={cn(buttonVariants({ variant: "outline", size: "sm" }))}
            >
              <Download aria-hidden="true" /> CSV
            </a>
          ) : null}
          {singleDoctor ? (
            <Link
              href={selfOnly ? "/clinic/shares/statement" : `/clinic/shares/statement?doctorId=${doctorId}`}
              className="inline-flex h-8 items-center rounded-lg border px-3 text-sm font-medium transition-colors hover:bg-accent"
            >
              View statement
            </Link>
          ) : null}
          {singleDoctor ? (
            <PrintLinks
              href={selfOnly ? "/clinic/shares/statement" : `/clinic/shares/statement?doctorId=${doctorId}`}
              papers={["a4"]}
              single="Print statement"
              className="h-8 rounded-lg border px-3 hover:bg-accent hover:no-underline"
            />
          ) : null}
          {singleDoctor ? (
            <DownloadLink
              href={selfOnly ? "/clinic/shares/statement" : `/clinic/shares/statement?doctorId=${doctorId}`}
              label="Download statement"
              className="h-8 rounded-lg border px-3 hover:bg-accent hover:no-underline"
            />
          ) : null}
          <PageDownloadPdf />
        </div>
      </div>
      {/* The balances above are lifetime; the period below governs the charts and
          the payments list. Named for paper, where the filter bar is left off. */}
      <ReportPeriod range={range} extra={pickedDoctorName ?? undefined} />

      {/* Balance (lifetime) */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        {summary.map((s) => (
          <StatCard
            key={s.title}
            label={s.title}
            value={s.value}
            hint={s.note}
            tone={s.tone.includes("destructive") ? "bad" : s.tone ? "good" : "default"}
          />
        ))}
      </div>

      {/* Record a payment — clinic admin, scoped to one doctor with a balance. */}
      {isAdmin && doctorId ? (
        <Card className="no-print">
          <CardHeader>
            <CardTitle className="text-base">Record payment</CardTitle>
            <CardDescription>
              Pay any amount against this doctor&apos;s outstanding balance (partial
              is fine).
            </CardDescription>
          </CardHeader>
          <CardContent>
            {scoped.outstanding > 0 ? (
              <RecordPayoutForm doctorId={doctorId} outstanding={scoped.outstanding} />
            ) : (
              <p className="text-sm text-muted-foreground">
                Nothing outstanding for this doctor.
              </p>
            )}
          </CardContent>
        </Card>
      ) : null}

      {/* Settle balance — waive / write-off / repayment (share_waive), or a doctor
          waiving his own owed share (self). */}
      {singleDoctor && doctorId && (canWaive || (selfOnly && scoped.outstanding > 0)) ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Settle balance</CardTitle>
            <CardDescription>
              {owes
                ? "Forgive the debt, write it off, or record the doctor's repayment."
                : "Waive part of what's owed to this doctor."}
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4">
            <div className="no-print">
              <SettlementForm
                key={scoped.outstanding}
                doctorId={doctorId}
                outstanding={scoped.outstanding}
                canClinic={canWaive}
                canDoctorWaive={canWaive || selfOnly}
              />
            </div>
            {settlementActions.length > 0 ? (
              <ul className="divide-y divide-border/60 rounded-lg border border-border/60 text-sm">
                {settlementActions.map((a) => (
                  <li key={a.id} className="flex items-center justify-between gap-3 px-3 py-2">
                    <div className="min-w-0">
                      <span className="font-medium">
                        {vocabularyLabel("settlement_kinds", a.kind)} · {money.format(a.amount)}
                      </span>
                      <span className="block text-xs text-muted-foreground">
                        {a.createdAt.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" })}
                        {a.createdByName ? ` · by ${a.createdByName}` : ""}
                        {a.note ? ` · ${a.note}` : ""}
                      </span>
                    </div>
                    {canWaive ? (
                      <div className="no-print">
                        <VoidSettlementButton actionId={a.id} />
                      </div>
                    ) : null}
                  </li>
                ))}
              </ul>
            ) : null}
          </CardContent>
        </Card>
      ) : null}

      {/* Per-doctor balances (full, unscoped view) — click a doctor to pay them. */}
      {!singleDoctor ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">By doctor</CardTitle>
            <CardDescription>Lifetime earned, paid and outstanding.</CardDescription>
          </CardHeader>
          <CardContent>
            <BalancesTable rows={balances} />
          </CardContent>
        </Card>
      ) : null}

      {/* Earnings over time (period-filtered analysis) */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <CardTitle className="text-base">Earned vs paid over time</CardTitle>
              <CardDescription>
                {money.format(report.shareTotal)} earned · {money.format(report.paidTotal)} paid
                in the selected period.
                {doctorId ? (
                  <>
                    {" "}
                    <Link href="/clinic/shares" className="underline underline-offset-4">
                      Show all doctors
                    </Link>
                  </>
                ) : null}
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="no-print">
            <SalesFilters
              period={range.period}
              from={range.from}
              to={range.to}
              doctorId={selfOnly ? "" : (doctorId ?? "")}
              doctors={doctors}
              showDoctor={!selfOnly}
            />
          </div>
          {report.count === 0 && report.paidTotal === 0 ? (
            <p className="py-12 text-center text-sm text-muted-foreground">
              No earnings or payments in this period.
            </p>
          ) : (
            <div className="space-y-8">
              <TrendChart
                ariaLabel={selfOnly ? "Your earned vs paid per period" : "Doctor shares earned vs paid per period"}
                points={report.activityBuckets.map((b) => ({
                  label: b.label,
                  value: b.earned,
                  second: b.paid,
                }))}
                valueLabel="Earned"
                overlay={{ label: "Paid" }}
              />
              <div>
                <div className="text-sm font-medium">Cumulative earned vs paid</div>
                <p className="mb-3 text-xs text-muted-foreground">
                  The gap between the lines is the outstanding balance over time.
                </p>
                {/* The GAP is the point of this chart — what the clinic still owes
                    — so it is tinted rather than left for the eye to measure. */}
                <TrendChart
                  ariaLabel="Cumulative earned versus paid"
                  points={report.cumulativeBuckets.map((b) => ({
                    label: b.label,
                    value: b.earned,
                    second: b.paid,
                  }))}
                  valueLabel="Cumulative earned"
                  mode="line"
                  overlay={{
                    label: "Cumulative paid",
                    fillGap: true,
                    gapLabel: "Outstanding",
                  }}
                />
              </div>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Visit by visit (owner, 2026-12-11): each patient, the bill, the discount, what
          came in, the doctor's share and discount cut, and what the clinic kept. */}
      <Card>
        <CardHeader>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <CardTitle className="text-base">By visit</CardTitle>
              <CardDescription>
                {`${visits.totals.visits} visit${visits.totals.visits === 1 ? "" : "s"} in the selected period — `}
                each patient&apos;s bill, discount, what was received
                {selfOnly ? ", your share, and your part of any discount." : ", the doctor's share and discount cut, and what the clinic kept."}
              </CardDescription>
            </div>
            {visits.totals.visits > 0 ? (
              <a
                href={`/api/finance/export?${visitsExport.toString()}`}
                className={cn(buttonVariants({ variant: "outline", size: "sm" }), "no-print")}
              >
                <Download className="size-4" aria-hidden="true" /> CSV
              </a>
            ) : null}
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          {visits.totals.visits > 0 ? (
            <dl className="grid grid-cols-2 gap-2 sm:grid-cols-3 desk:grid-cols-6">
              {[
                { label: "Bill", value: visits.totals.gross },
                { label: "Discount", value: visits.totals.discount === 0 ? 0 : -visits.totals.discount },
                { label: "Received", value: visits.totals.net },
                { label: selfOnly ? "Your share" : "Doctor share", value: visits.totals.share },
                { label: "Discount cut", value: visits.totals.discountBorne },
                selfOnly
                  ? { label: "You earned", value: visits.totals.doctorEarned, strong: true }
                  : { label: "Clinic kept", value: visits.totals.clinicKept, strong: true },
              ].map((t) => (
                <div key={t.label} className="rounded-lg border well px-3 py-2">
                  <dt className="text-xs text-muted-foreground">{t.label}</dt>
                  <dd className={cn("tabular-nums", t.strong ? "font-semibold" : "font-medium", t.value < 0 && "text-destructive")}>
                    {t.value < 0 ? `−${money.format(-t.value)}` : money.format(t.value)}
                  </dd>
                </div>
              ))}
            </dl>
          ) : null}
          <ShareVisitsTable rows={visits.rows} showDoctor={!singleDoctor} showClinic={!selfOnly} />
        </CardContent>
      </Card>

      {/* Payment history */}
      <Card>
        <CardHeader>
          <CardTitle className="text-base">Payments</CardTitle>
          <CardDescription>
            {singleDoctor ? "Recorded payments." : "Recent payments across doctors."}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <PayoutsTable rows={payouts} singleDoctor={singleDoctor} isAdmin={isAdmin} />
        </CardContent>
      </Card>
    </div>
  );
}
