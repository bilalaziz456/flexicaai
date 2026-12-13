import Link from "next/link";
import { ArrowRight, Building2, ChevronRight, KeyRound } from "lucide-react";
import { openAdminResetRequests } from "@/core/auth/reset-requests";
import { requireAdminCapability } from "@/core/auth/user";
import { canAdmin, canManageTeam, canSeeBilling } from "@/core/auth/admin-permissions";
import { getCompanyMetrics } from "@/core/admin/metrics";
import { getClinicHealth, ANOMALY_META, type AnomalyFlag } from "@/core/admin/health";
import { getChurnInactiveDays, getAnomalyThresholds, CHURN_DAYS_OPTIONS } from "@/core/admin/company-settings";
import { listDueClinics } from "@/core/admin/billing";
import { FlagRulesForm } from "./flag-rules-form";
import { FollowupModal } from "./followup-modal";
import { setHealthFollowupAction, setPaymentCommitmentAction } from "../actions";
import { resolveSalesRange } from "@/core/sales/report";
import { OverviewFilters } from "./overview-filters";
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/core/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/core/ui/table";
import { EmptyState } from "@/core/ui/empty-state";
import { Badge } from "@/core/ui/badge";
import { RowLink } from "@/core/ui/row-link";
import { ClinicStatusBadge } from "../clinics/status-badge";
import { cn } from "@/core/lib/utils";

const rs = (n: number) => `Rs ${n.toLocaleString("en-PK")}`;
const signed = (n: number) => `${n < 0 ? "−" : ""}Rs ${Math.abs(n).toLocaleString("en-PK")}`;
const ago = (d: Date | null, days: number | null) =>
  d === null || days === null ? "never" : days === 0 ? "today" : days === 1 ? "1 day ago" : `${days} days ago`;
const fmtDate = (d: Date | null) =>
  d ? d.toLocaleDateString("en-PK", { day: "numeric", month: "short", year: "numeric" }) : "—";

function FlagBadges({ flags }: { flags: AnomalyFlag[] }) {
  return (
    <>
      {flags.map((f) => {
        const m = ANOMALY_META[f];
        return (
          <Badge
            key={f}
            variant="outline"
            title={m.hint}
            className={cn(
              "border-transparent",
              m.severity === "high" ? "bg-destructive/10 text-destructive" : "bg-warning/10 text-warning-text",
            )}
          >
            {m.label}
          </Badge>
        );
      })}
    </>
  );
}

function Kpi({ label, value, sub, tone }: { label: string; value: string; sub?: string; tone?: string }) {
  return (
    <Card className="gap-2">
      <CardHeader><CardDescription>{label}</CardDescription></CardHeader>
      <CardContent>
        <div className={cn("text-2xl font-semibold tabular-nums", tone)}>{value}</div>
        {sub ? <div className="mt-0.5 text-xs text-muted-foreground">{sub}</div> : null}
      </CardContent>
    </Card>
  );
}

type FollowupProps = { clinicId: string; clinicName: string; followupAt: string | null; followupNote: string | null };

/** Health-alert follow-up (churn / usage flag) — a snooze that parks the clinic. */
function HealthFollowup(props: FollowupProps) {
  return (
    <FollowupModal
      {...props}
      action={setHealthFollowupAction}
      description="Snooze this clinic’s alert until a date you’ll check back. It moves to “Following up” until then, then re-surfaces."
      notePlaceholder="e.g. owner travelling, back next week"
    />
  );
}

/** Payment-due follow-up — the promised-payment date; shown alongside, never hides. */
function PaymentFollowup(props: FollowupProps) {
  return (
    <FollowupModal
      {...props}
      action={setPaymentCommitmentAction}
      description="When did the clinic promise to clear the balance? It’s shown on the dues list. It does not hide the clinic."
      notePlaceholder="e.g. will pay after salary, ~5th"
    />
  );
}

/**
 * Owner Overview — the company at a glance: money (from getCompanyMetrics) + health
 * (getClinicHealth) + alerts (payments due, churn risk) + a per-clinic engagement /
 * usage / cost / margin table. Gated by `metrics:view`; the money columns
 * (MRR/serving cost/margin) show only with `revenue:view`. Scoped to the assignee for
 * a non-full-access team member, like the rest of the admin panel.
 */
export default async function OverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ period?: string; from?: string; to?: string; days?: string }>;
}) {
  const user = await requireAdminCapability("metrics:view");
  const seesAll = canManageTeam(user);
  const showRevenue = canAdmin(user, "revenue:view");
  const showBilling = canSeeBilling(user);
  const scope = seesAll ? {} : { assignedTo: user.id };

  const sp = await searchParams;
  const range = resolveSalesRange(sp.period ?? "30d", sp.from, sp.to);
  const rangeLabel = `${range.from} → ${range.to}`;

  // Churn threshold: the company DEFAULT (persisted in company_settings), overridden
  // by the `days` query param for this view. Only a full admin can save the default.
  const [defaultDays, anomaly] = await Promise.all([getChurnInactiveDays(), getAnomalyThresholds()]);
  const inactiveDays = (CHURN_DAYS_OPTIONS as readonly number[]).includes(Number(sp.days)) ? Number(sp.days) : defaultDays;
  const canSetDefault = seesAll; // full admins (owner/super_admin) set company-wide

  const [metrics, health, dueAll, resetRequests] = await Promise.all([
    getCompanyMetrics({ ...scope, withCost: showRevenue }),
    getClinicHealth(range, { ...scope, withCost: showRevenue, inactiveDays, anomaly }),
    showBilling ? listDueClinics({ includeUpcoming: true }) : Promise.resolve([]),
    openAdminResetRequests({ id: user.id, fullAdmin: seesAll }),
  ]);
  const visibleAlerts = seesAll ? dueAll : dueAll.filter((c) => c.assignedTo === user.id);
  const due = visibleAlerts.filter((c) => c.alert !== "upcoming");
  const upcoming = visibleAlerts.filter((c) => c.alert === "upcoming");

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-[-0.02em]">Overview</h1>
          <p className="max-w-prose text-sm leading-relaxed text-muted-foreground">
            {seesAll ? "The whole company" : "Your assigned clinics"} at a glance. Money, health &amp; usage.
          </p>
        </div>
        <Link
          href="/admin/finance"
          className="inline-flex min-h-7 items-center gap-1.5 text-sm font-medium text-primary-text underline-offset-4 transition-colors hover:underline"
        >
          Full P&amp;L
          <ArrowRight className="size-3.5 shrink-0" aria-hidden="true" />
        </Link>
      </div>

      {resetRequests.length > 0 ? (
        <Link
          href="/admin/password-requests"
          className="flex min-h-11 items-center gap-3 rounded-xl border border-info/30 bg-info/10 p-3 text-sm text-info-text"
        >
          <KeyRound className="size-4 shrink-0" aria-hidden="true" />
          <span className="flex-1">
            <b className="font-semibold">Password requests ({resetRequests.length})</b> ·{" "}
            {resetRequests.length === 1 ? `${resetRequests[0].name} is` : `${resetRequests.length} people are`} waiting
            for a temporary password.
          </span>
          <ChevronRight className="size-4 shrink-0" aria-hidden="true" />
        </Link>
      ) : null}

      <OverviewFilters
        period={range.period}
        from={range.from}
        to={range.to}
        days={String(inactiveDays)}
        defaultDays={defaultDays}
        canSetDefault={canSetDefault}
      />

      {/* Money + health KPIs */}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi
          label="Clinics"
          value={String(metrics.totalClinics)}
          sub={`${metrics.clinicsByStatus.active ?? 0} active · ${metrics.clinicsByStatus.trial ?? 0} trial`}
        />
        <Kpi
          label="At risk (churn)"
          value={String(health.atRisk.length)}
          sub={`no activity ≥ ${health.inactiveDays}d`}
          tone={health.atRisk.length > 0 ? "text-warning-text" : undefined}
        />
        {showBilling ? (
          <Kpi
            label="Overdue"
            value={rs(metrics.overdueTotal)}
            sub={`${metrics.overdueCount} clinic${metrics.overdueCount === 1 ? "" : "s"}`}
            tone={metrics.overdueTotal > 0 ? "text-destructive" : undefined}
          />
        ) : null}
        <Kpi label="Collected (period-to-date)" value={rs(metrics.collectedThisMonth)} sub={`${rs(metrics.collectedThisYear)} this year`} />
        {showRevenue ? (
          <>
            <Kpi label="MRR" value={rs(metrics.mrr)} sub={`${rs(metrics.mrr * 12)} ARR`} />
            <Kpi label="Serving cost (this month)" value={rs(metrics.servingCostThisMonth)} sub="AI scribe + WhatsApp" />
            <Kpi
              label="Gross margin (this month)"
              value={signed(metrics.grossMarginThisMonth)}
              sub="Collected − serving cost"
              tone={metrics.grossMarginThisMonth < 0 ? "text-destructive" : "text-success-text"}
            />
            <Kpi
              label="Usage flags"
              value={String(health.flagged.length)}
              sub="cost / usage anomalies"
              tone={health.flagged.some((f) => f.flags.includes("loss")) ? "text-destructive" : health.flagged.length > 0 ? "text-warning-text" : undefined}
            />
          </>
        ) : null}
      </div>

      {/* Payments due / overdue — the actionable subscription-dues list */}
      {showBilling && due.length > 0 ? (
        <Card className={due.some((c) => c.balance.billingStatus === "overdue") ? "border-destructive/30" : "border-warning/35"}>
          <CardHeader>
            <CardTitle>Payments due / overdue ({due.length})</CardTitle>
            <CardDescription>Clinics with an unpaid subscription balance, worst first. Record a follow-up when they promise to pay.</CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Clinic</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead className="text-right">Owed</TableHead>
                    <TableHead>Follow up</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead>Account manager</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {due.map((c) => {
                    const overdue = c.balance.billingStatus === "overdue";
                    return (
                      <RowLink key={c.id} href={`/admin/clinics/${c.id}`} className="border-b">
                        <TableCell className="font-medium">{c.name}</TableCell>
                        <TableCell>
                          <Badge
                            variant="outline"
                            className={cn(
                              "border-transparent",
                              overdue ? "bg-destructive/10 text-destructive" : "bg-warning/10 text-warning-text",
                            )}
                          >
                            {overdue ? `Overdue · ${c.balance.daysOverdue}d` : `Due · ${c.balance.daysOverdue}d`}
                          </Badge>
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{rs(c.balance.owed)}</TableCell>
                        <TableCell className="whitespace-nowrap text-sm">{fmtDate(c.commitmentAt)}</TableCell>
                        <TableCell className="max-w-52 truncate text-sm text-muted-foreground">{c.commitmentNote ?? "—"}</TableCell>
                        <TableCell className="text-sm">{c.assigneeName ?? <span className="text-muted-foreground">unassigned</span>}</TableCell>
                        <TableCell className="text-right">
                          <PaymentFollowup
                            clinicId={c.id}
                            clinicName={c.name}
                            followupAt={c.commitmentAt ? c.commitmentAt.toISOString() : null}
                            followupNote={c.commitmentNote}
                          />
                        </TableCell>
                      </RowLink>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Payments coming up — a pre-due heads-up (still paid; lapses within N days) */}
      {showBilling && upcoming.length > 0 ? (
        <Card className="border-info/35">
          <CardHeader>
            <CardTitle>Payments coming up ({upcoming.length})</CardTitle>
            <CardDescription>
              Paid clinics whose subscription lapses soon (within each clinic&apos;s reminder window). Reach out before they fall due.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Clinic</TableHead>
                    <TableHead>Due date</TableHead>
                    <TableHead>In</TableHead>
                    <TableHead className="text-right">Amount</TableHead>
                    <TableHead>Account manager</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {upcoming.map((c) => (
                    <RowLink key={c.id} href={`/admin/clinics/${c.id}`} className="border-b">
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{fmtDate(c.balance.paidThrough)}</TableCell>
                      <TableCell>
                        <Badge variant="outline" className="border-transparent bg-info/10 text-info-text">
                          {c.balance.daysRemaining === 0 ? "Due today" : `${c.balance.daysRemaining}d`}
                        </Badge>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{rs(c.balance.monthlyPrice)}</TableCell>
                      <TableCell className="text-sm">{c.assigneeName ?? <span className="text-muted-foreground">unassigned</span>}</TableCell>
                    </RowLink>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* At-risk clinics — the actionable churn list (who to contact) */}
      <Card className={health.atRisk.length > 0 ? "border-warning/35" : undefined}>
        <CardHeader>
          <CardTitle>At-risk clinics ({health.atRisk.length})</CardTitle>
          <CardDescription>
            Live clinics quiet for ≥ {health.inactiveDays} days (or never active). Activity counts visits, appointments, WhatsApp &amp; staff logins.
          </CardDescription>
        </CardHeader>
        <CardContent>
          {health.atRisk.length === 0 ? (
            <p className="py-4 text-center text-sm text-muted-foreground">Every live clinic is active. 🎉</p>
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Clinic</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last active</TableHead>
                    <TableHead>Account manager</TableHead>
                    <TableHead>Contact</TableHead>
                    {showRevenue ? <TableHead className="text-right">MRR</TableHead> : null}
                    <TableHead className="text-right">Appts</TableHead>
                    <TableHead className="text-right">Scribe</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {health.atRisk.map((c) => (
                    <RowLink key={c.clinicId} href={`/admin/clinics/${c.clinicId}`} className="border-b">
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell><ClinicStatusBadge status={c.status} /></TableCell>
                      <TableCell className="whitespace-nowrap text-warning-text">{ago(c.lastActivityAt, c.daysInactive)}</TableCell>
                      <TableCell className="text-sm">{c.assigneeName ?? <span className="text-muted-foreground">unassigned</span>}</TableCell>
                      <TableCell className="text-sm text-muted-foreground">{c.ownerPhone ?? c.ownerEmail ?? "—"}</TableCell>
                      {showRevenue ? <TableCell className="text-right tabular-nums">{rs(c.mrr)}</TableCell> : null}
                      <TableCell className="text-right tabular-nums">{c.appointments}</TableCell>
                      <TableCell className="text-right tabular-nums">{c.scribeCalls}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <HealthFollowup clinicId={c.clinicId} clinicName={c.name} followupAt={null} followupNote={null} />
                          <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                        </div>
                      </TableCell>
                    </RowLink>
                  ))}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Following up — at-risk / flagged clinics someone has snoozed with a date. */}
      {health.followingUp.length > 0 ? (
        <Card>
          <CardHeader>
            <CardTitle className="text-base">Following up ({health.followingUp.length})</CardTitle>
            <CardDescription>
              Snoozed clinics: parked out of the alert lists until their follow-up date, then they re-surface.
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Clinic</TableHead>
                    <TableHead>Why</TableHead>
                    <TableHead>Follow up</TableHead>
                    <TableHead>Note</TableHead>
                    <TableHead>Account manager</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {health.followingUp.map((c) => (
                    <TableRow key={c.clinicId}>
                      <TableCell className="font-medium">
                        <Link href={`/admin/clinics/${c.clinicId}`} className="hover:underline">{c.name}</Link>
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-center gap-1">
                          {c.isAtRisk ? <Badge variant="outline" className="border-transparent bg-warning/10 text-warning-text">Churn risk</Badge> : null}
                          {showRevenue ? <FlagBadges flags={c.flags} /> : null}
                        </div>
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm">{fmtDate(c.followupAt)}</TableCell>
                      <TableCell className="max-w-52 truncate text-sm text-muted-foreground">{c.followupNote ?? "—"}</TableCell>
                      <TableCell className="text-sm">{c.assigneeName ?? <span className="text-muted-foreground">unassigned</span>}</TableCell>
                      <TableCell className="text-right">
                        <HealthFollowup
                          clinicId={c.clinicId}
                          clinicName={c.name}
                          followupAt={c.followupAt ? c.followupAt.toISOString() : null}
                          followupNote={c.followupNote}
                        />
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Flag rules (full admins) — always available so you can tune the thresholds. */}
      {showRevenue && canSetDefault ? (
        <Card>
          <CardHeader className="pb-2">
            <CardTitle className="text-base">Flag rules</CardTitle>
            <CardDescription>Company-wide thresholds for the usage/cost flags. The &ldquo;Cost &gt; MRR&rdquo; loss flag isn&apos;t tunable.</CardDescription>
          </CardHeader>
          <CardContent>
            <FlagRulesForm thinMarginPct={anomaly.thinMarginPct} spikeMultiple={anomaly.spikeMultiple} spikeFloorPkr={anomaly.spikeFloorPkr} />
          </CardContent>
        </Card>
      ) : null}

      {/* Usage / cost anomaly flags (cost-side → revenue:view) */}
      {showRevenue && health.flagged.length > 0 ? (
        <Card className="border-destructive/30">
          <CardHeader>
            <CardTitle>Usage flags ({health.flagged.length})</CardTitle>
            <CardDescription>
              Cost / usage anomalies over {rangeLabel}. Cost ≥ {anomaly.thinMarginPct}% of MRR (high), &gt; MRR (loss), or ≥ {anomaly.spikeMultiple}× the prior period (spike).
            </CardDescription>
          </CardHeader>
          <CardContent>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Clinic</TableHead>
                    <TableHead>Flags</TableHead>
                    <TableHead>Account manager</TableHead>
                    <TableHead className="text-right">MRR</TableHead>
                    <TableHead className="text-right">Serving cost</TableHead>
                    <TableHead className="text-right">Margin</TableHead>
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {health.flagged.map((c) => (
                    <RowLink key={c.clinicId} href={`/admin/clinics/${c.clinicId}`} className="border-b">
                      <TableCell className="font-medium">{c.name}</TableCell>
                      <TableCell><div className="flex flex-wrap gap-1"><FlagBadges flags={c.flags} /></div></TableCell>
                      <TableCell className="text-sm">{c.assigneeName ?? <span className="text-muted-foreground">unassigned</span>}</TableCell>
                      <TableCell className="text-right tabular-nums">{rs(c.mrr)}</TableCell>
                      <TableCell className="text-right tabular-nums">{rs(c.servingCost)}</TableCell>
                      <TableCell className={cn("text-right tabular-nums", c.margin < 0 ? "text-destructive" : "")}>{signed(c.margin)}</TableCell>
                      <TableCell className="text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <HealthFollowup clinicId={c.clinicId} clinicName={c.name} followupAt={null} followupNote={null} />
                          <ChevronRight className="size-4 text-muted-foreground" aria-hidden="true" />
                        </div>
                      </TableCell>
                    </RowLink>
                  ))}
                </TableBody>
              </Table>
            </div>
          </CardContent>
        </Card>
      ) : null}

      {/* Per-clinic health / usage / cost */}
      <Card>
        <CardHeader>
          <CardTitle>Clinic activity &amp; usage ({rangeLabel})</CardTitle>
          <CardDescription>Quietest clinics first. Usage over the period. Last-active is all-time.</CardDescription>
        </CardHeader>
        <CardContent>
          {health.rows.length === 0 ? (
            <EmptyState
              compact
              icon={Building2}
              title="No clinics yet"
              description="Create the first one from the Clinics page and its health appears here."
            />
          ) : (
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Clinic</TableHead>
                    <TableHead>Status</TableHead>
                    <TableHead>Last active</TableHead>
                    <TableHead className="text-right">Appts</TableHead>
                    <TableHead className="text-right">Scribe</TableHead>
                    <TableHead className="text-right">WhatsApp</TableHead>
                    <TableHead className="text-right">New pts</TableHead>
                    {showRevenue ? <TableHead className="text-right">Serving cost</TableHead> : null}
                    <TableHead className="text-right">Collected</TableHead>
                    {showRevenue ? <TableHead className="text-right">Margin</TableHead> : null}
                    <TableHead />
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {health.rows.map((c) => {
                    const stale = (c.status === "active" || c.status === "trial") && (c.daysInactive === null || c.daysInactive >= health.inactiveDays);
                    return (
                      <RowLink key={c.clinicId} href={`/admin/clinics/${c.clinicId}`} className="border-b">
                        <TableCell className="font-medium">
                          <div className="flex flex-wrap items-center gap-1.5">
                            {c.name}
                            {showRevenue ? <FlagBadges flags={c.flags} /> : null}
                          </div>
                        </TableCell>
                        <TableCell><ClinicStatusBadge status={c.status} /></TableCell>
                        <TableCell className="whitespace-nowrap text-sm">
                          {ago(c.lastActivityAt, c.daysInactive)}
                          {stale ? <Badge variant="outline" className="ml-1.5 border-transparent bg-warning/10 text-warning-text">quiet</Badge> : null}
                        </TableCell>
                        <TableCell className="text-right tabular-nums">{c.appointments}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.scribeCalls}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.whatsappOut}</TableCell>
                        <TableCell className="text-right tabular-nums">{c.patientsNew}</TableCell>
                        {showRevenue ? <TableCell className="text-right tabular-nums">{rs(c.servingCost)}</TableCell> : null}
                        <TableCell className="text-right tabular-nums">{rs(c.collected)}</TableCell>
                        {showRevenue ? <TableCell className={cn("text-right tabular-nums", c.margin < 0 ? "text-destructive" : "")}>{signed(c.margin)}</TableCell> : null}
                        <TableCell className="text-right">
                          <ChevronRight className="ml-auto size-4 text-muted-foreground" aria-hidden="true" />
                        </TableCell>
                      </RowLink>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          )}
        </CardContent>
      </Card>
    </div>
  );
}
