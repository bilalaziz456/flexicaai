import type { ReactNode } from "react";
import { headers } from "next/headers";
import { PRINT_FRAME_HEADER } from "@/core/lib/print-papers";
import { reportsFor } from "@/app/clinic/reports/catalog";
import { Megaphone, ShieldAlert, UserRound } from "lucide-react";
import { PaymentNoticePill } from "@/core/ui/payment-notice-pill";
import { TrialNoticePill } from "@/core/ui/trial-notice-pill";
import { trialDaysLeft } from "@/core/clinics/status";
import { requireWorkspace } from "@/core/auth/user";
import { getItemPickers } from "@/core/users/profile";
import { endImpersonation } from "@/core/auth/actions";
import { getClinic } from "@/core/clinics/get-clinic";
import { getAccountManagerContact, isRecentAssignment } from "@/core/clinics/account-manager";
import { getClinicBalanceSummary } from "@/core/admin/billing";
import { listActiveForClinic } from "@/core/admin/announcements";
import { TickerText } from "@/core/ui/ticker-text";
import { clinicHasFeature } from "@/core/lib/features";
import { getUnreadCount } from "@/core/notifications/in-app";
import { accessibleResourceIds, can } from "@/core/auth/permissions";
import { displayStaffName, staffInitials } from "@/core/types/auth";
import { ClinicShell } from "@/app/clinic/clinic-shell";
import { DOCTOR_TABS } from "@/app/clinic/nav";
import { DiscountDefaultProvider } from "@/app/clinic/discount-default-context";
import { discountDefaultOf } from "@/core/clinics/discount-default";
import { getClinicShareRates } from "@/core/appointments/share-config";

/**
 * Clinic Admin panel shell. Guards to clinic_admin (with a guaranteed clinicId)
 * and shows the clinic's own name. Every child page/action is scoped to this
 * clinic — the admin never sees another clinic's data. The responsive chrome
 * (sidebar / hamburger) is the shared PanelShell.
 */
export default async function ClinicLayout({
  children,
}: {
  children: ReactNode;
}) {
  const user = await requireWorkspace();
  // A print page in a Print / Download button's hidden frame: the page alone. Nobody
  // sees the sidebar there, and starting it was most of the wait before the print
  // dialog opened (src/proxy.ts sets the header). Sign-in is still checked above, and
  // each print page checks its own permission as before.
  if ((await headers()).get(PRINT_FRAME_HEADER) === "1") {
    return <div className="app-root min-h-screen">{children}</div>;
  }
  // ONE wave, not four. These are independent of each other and every one of them runs
  // on EVERY page in the workspace, so awaiting them in sequence spent four round trips
  // of latency before the page even started. getClinic is request-cached, so the page
  // below reuses this read rather than issuing its own.
  //
  // The announcements read is fetched here but RENDERED further down, where the notice
  // order is decided: the impersonation banner has to come first.
  const [clinic, unread, announcements, itemPickers] = await Promise.all([
    getClinic(user.clinicId),
    getUnreadCount(user.clinicId, user.id),
    listActiveForClinic(user.clinicId, user.role),
    getItemPickers(user.id),
  ]);
  // A clinic admin only sees the activity log if the super admin granted it; the
  // log nav is otherwise gated by the per-user `logs`… (kept as log_access).
  const logsEnabled =
    user.role === "clinic_admin" && (clinic?.logAccess?.length ?? 0) > 0;

  // The nav item is keyed on `schedule`, which a doctor holds — so they now reach
  // the schedule screen and see their OWN row (the page scopes them). It used to be
  // keyed on `leave` and hidden from doctors, which made sense when the page was a
  // stack of every doctor's leave cards and a doctor's own leave lived on the
  // dashboard. A rota is the one thing a clinician does want to look at.
  const navResources = accessibleResourceIds(user);

  // Discount approvals nav shows for potential approvers: a doctor (decides
  // discounts off their own share) or anyone with the clinic approval capability.
  const approvalsEnabled =
    user.role === "doctor" || can(user, "discount_approval", "view");

  // Who bears a new discount (Settings). With a split, the doctor's part is their own
  // share %, so the doctors' rates come along — only then, and only for someone who
  // books or plans treatment, since they say what each doctor earns.
  const discountBorneBy = discountDefaultOf(clinic);
  const booksOrPlans =
    can(user, "appointments", "create") ||
    can(user, "appointments", "edit") ||
    can(user, "plans", "create") ||
    can(user, "plans", "edit");
  const shareRates =
    discountBorneBy === "split" && booksOrPlans ? await getClinicShareRates(user.clinicId) : null;

  // Stacked shell notices, shown to EVERY clinic user.
  const notices: ReactNode[] = [];

  // Impersonation banner (Feature 5): a persistent, unmissable bar while a
  // super-admin is viewing this clinic read-only, with a one-click Exit.
  if (user.impersonation) {
    notices.push(
      <div
        key="impersonation"
        className="flex items-center justify-between gap-3 border-b border-warning/35 bg-warning/15 px-4 py-2 text-sm text-warning-text"
      >
        <span className="flex items-center gap-2">
          <ShieldAlert className="size-4 shrink-0" aria-hidden="true" />
          Viewing <span className="font-semibold">{user.impersonation.clinicName}</span> as
          support: read-only.
        </span>
        <form action={endImpersonation}>
          <button
            type="submit"
            className="rounded-md border border-warning/45 px-2.5 py-1 text-xs font-medium transition-colors hover:bg-warning/20"
          >
            Exit
          </button>
        </form>
      </div>,
    );
  }

  // Payment-due notice (Feature 6 toolkit): warn ALL staff while the subscription is
  // past its paid-through date but the clinic is still usable (within grace, or
  // overdue-but-not-yet-locked). Priced clinics only; skipped during impersonation;
  // and suppressible per clinic by the super-admin / account manager via
  // `payment_notice_enabled`. Rendered as a floating bottom pill (PaymentNoticePill),
  // matching the connectivity indicator — NOT a top banner.
  let paymentPill: ReactNode = null;
  if (!user.impersonation && clinic && clinic.monthlyPrice > 0 && clinic.paymentNoticeEnabled) {
    const bal = await getClinicBalanceSummary(clinic);
    if (bal.billingStatus === "due" || bal.billingStatus === "overdue") {
      paymentPill = <PaymentNoticePill status={bal.billingStatus} />;
    }
  }

  // Free trial (owner, 2026-11-17): every user sees when it ends, in the same bottom
  // slot — a trial clinic is never billed, so it never has a payment pill as well. An
  // open-ended trial (no date) has nothing to count down and shows nothing.
  // The super admin / account manager can hide it (`trial_notice_enabled`, 0153).
  if (!user.impersonation && clinic?.status === "trial" && clinic.trialEndsAt && clinic.trialNoticeEnabled) {
    const daysLeft = trialDaysLeft(clinic.trialEndsAt) ?? 0;
    // Who to call is only said in the last week, so the contact is fetched only then.
    const contact = daysLeft <= 7 ? await getAccountManagerContact(clinic.id) : null;
    paymentPill = (
      <TrialNoticePill
        endsOn={clinic.trialEndsAt.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
        daysLeft={daysLeft}
        contact={contact ? [contact.name, contact.phone].filter(Boolean).join(", ") || null : null}
      />
    );
  }

  // "Your account manager is now X" — a DERIVED notice, not an announcement row.
  //
  // Nobody has to write it, it cannot be left active by mistake, and it expires on its
  // own after ACCOUNT_MANAGER_NOTICE_DAYS; the settings card is the permanent answer
  // once it goes. Clinic admin only, matching where that card lives — the front desk
  // does not deal with the account.
  //
  // The window is tested against the clinic row the layout ALREADY has, so the usual
  // answer ("nothing changed") costs no query at all; the contact is only fetched
  // inside the window. Suppressed during impersonation, where the "you" on screen is
  // a support agent rather than the clinic.
  //
  // An unassignment cannot reach here: clearing the manager clears `assigned_at` too
  // (accountManagerFields), so there is no date to be recent. Telling a clinic it now
  // has nobody is alarming and un-actionable.
  if (
    !user.impersonation &&
    user.role === "clinic_admin" &&
    clinic &&
    isRecentAssignment(clinic.assignedAt)
  ) {
    const contact = await getAccountManagerContact(clinic.id);
    // Only when we have a NAME and a NUMBER. A manager with no number resolves to the
    // company fallback, and announcing "your account manager is now [support]" would
    // be worse than saying nothing — the settings card still shows them who to ring.
    if (contact.kind === "manager") {
      notices.push(
        <div
          key="account-manager"
          className="flex items-start gap-2 border-b border-info/35 bg-info/12 px-4 py-2 text-sm text-info-text"
        >
          <UserRound className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>
            <span className="font-semibold">Your account manager is now {contact.name}</span>
            {contact.phone ? <> — {contact.phone}</> : null}
          </span>
        </div>,
      );
    }
  }

  // Super-admin announcements (Feature 10): global + clinic-targeted, active + in
  // window. Fetched in the wave above; rendered here so it follows the impersonation
  // banner.
  for (const a of announcements) {
    const warn = a.level === "warning";
    notices.push(
      <div
        key={`ann-${a.id}`}
        className={
          "relative flex items-start gap-2 border-b px-4 py-2 text-sm touch:min-h-11 touch:items-center " +
          (warn
            ? "border-warning/35 bg-warning/12 text-warning-text"
            : "border-info/35 bg-info/12 text-info-text")
        }
      >
        <Megaphone className="mt-0.5 size-4 shrink-0 touch:mt-0" aria-hidden="true" />
        {/* One moving line on a phone or tablet, however long it is. */}
        <TickerText label="Show or hide the whole announcement">
          <span className="font-semibold">{a.title}</span>: {a.body}
        </TickerText>
      </div>,
    );
  }

  const banner = notices.length ? <>{notices}</> : null;

  return (
    <ClinicShell
      banner={banner}
      identityLabel={clinic?.name ?? user.username}
      userName={displayStaffName(user.prefix, user.fullName, user.username)}
      userInitials={staffInitials(user.fullName, user.username)}
      accountHref="/clinic/settings"
      avatarVersion={user.avatarKey ?? "none"}
      notificationCount={unread}
      // Keyed by what the nav items declare, so adding a gated page is a change to
      // nav.ts alone (ADR-019).
      features={{
        sales: clinicHasFeature(clinic?.featuresEnabled, "sales"),
        finance: clinicHasFeature(clinic?.featuresEnabled, "finance"),
        voice_scribe: clinicHasFeature(clinic?.featuresEnabled, "voice_scribe"),
        patient_app: clinicHasFeature(clinic?.featuresEnabled, "patient_app"),
      }}
      gates={{
        notesNav: !(clinicHasFeature(clinic?.featuresEnabled, "voice_scribe") && can(user, "scribe", "create")),
        logs: logsEnabled,
        approvals: approvalsEnabled,
        reports:
          reportsFor(user, {
            sales: clinicHasFeature(clinic?.featuresEnabled, "sales"),
            finance: clinicHasFeature(clinic?.featuresEnabled, "finance"),
          }).length > 0,
      }}
      accessibleResources={navResources}
      // In-app tabs (owner's call: clinic workspace only). Keyed per user, so two
      // people sharing the front-desk computer keep their own.
      tabs={{ storageKey: `klenic:tabs:${user.id}`, homeHref: "/clinic" }}
      bottomPill={paymentPill}
      bottomTabs={user.role === "doctor" ? DOCTOR_TABS : undefined}
    >
      <DiscountDefaultProvider
        value={{
          borneBy: discountBorneBy,
          shareRates,
          consultationTicked: {
            appointment: clinic?.consultationTickedOnAppointment ?? false,
            invoice: clinic?.consultationTickedOnInvoice ?? false,
          },
          itemPickers,
        }}
      >{children}</DiscountDefaultProvider>
    </ClinicShell>
  );
}
