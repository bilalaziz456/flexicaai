import {
  Archive,
  BadgeCheck,
  Banknote,
  BellRing,
  CalendarClock,
  CalendarRange,
  CalendarX2,
  ClipboardList,
  ConciergeBell,
  Contact,
  FileSpreadsheet,
  FileText,
  HandCoins,
  LayoutDashboard,
  MessageCircle,
  Mic,
  Stethoscope,
  PieChart,
  Pill,
  Receipt,
  ScrollText,
  Settings,
  Smartphone,
  TicketPercent,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
} from "lucide-react";
import type { PanelNav } from "@/core/ui/panel-nav";

/**
 * The clinic workspace's navigation — owned by the workspace, not by the shared
 * shell (ADR-019). Adding a page here is a change to this file only.
 *
 * Every item declares its own gating, and `PanelShell` applies it uniformly:
 *   `resource` — the per-user permission needed (see core/auth/permissions.ts)
 *   `feature`  — the clinic feature the super admin must have enabled
 *   `gate`     — a boolean the layout computes per request
 * An item with none of these is visible to every clinic user.
 */
export const CLINIC_NAV: PanelNav = {
  brand: "/clinic",
  search: {
    patientBase: "/clinic/patients",
    appointmentBase: "/clinic/appointments",
    documentPages: true,
    newPatientHref: "/clinic/patients/new",
    newAppointmentHref: "/clinic/appointments/new",
    invoiceBase: "/clinic/invoices",
    newInvoiceHref: "/clinic/invoices/new",
    teamBase: "/clinic/staff",
  },
  // Phone / tablet tabs (the front desk's four; a doctor's are DOCTOR_TABS below): the
  // first four of these the person can see.
  bottomTabs: ["/clinic", "/clinic/appointments", "/clinic/patients", "/clinic/invoices", "/clinic/scribe"],
  // Top-level items stay flat; the rest are grouped under collapsible parents.
  nodes: [
    { href: "/clinic", label: "Dashboard", short: "Today", Icon: LayoutDashboard, exact: true },
    { href: "/clinic/appointments", label: "Appointments", Icon: CalendarClock, resource: "appointments", shortcut: "a" },
    // Top level, beside Appointments (owner's call, 2026-11-06): the desk bills the
    // visit it has just seen, so the two are used together all day.
    { href: "/clinic/invoices", label: "Invoices", Icon: FileText, resource: "billing", feature: "sales", shortcut: "i" },
    { href: "/clinic/patients", label: "Patients", Icon: Contact, resource: "patients", shortcut: "p" },
    // For whoever may RECORD (the `scribe` grant, in a clinic with the scribe on).
    { href: "/clinic/scribe", label: "Clinical history", short: "Notes", Icon: Mic, resource: "scribe", feature: "voice_scribe", drillParams: ["appointment", "review"] },
    // The same page for everyone else with clinical access — writing notes by hand,
    // the doctor's queue, the recent notes — under a name that doesn't promise a
    // recorder (`notesNav`, computed by the layout). Never both.
    { href: "/clinic/scribe", label: "Clinical notes", short: "Notes", Icon: Stethoscope, resource: "clinical", gate: "notesNav", drillParams: ["appointment", "review"] },
    // Top level, not under Finance: it now holds appointment and procedure reports
    // as well as the money ones. Shown when the user can open at least one report
    // (`reports/catalog.ts`, computed by the layout).
    { href: "/clinic/reports", label: "Reports", Icon: FileSpreadsheet, gate: "reports" },
    {
      group: "Finance",
      Icon: Wallet,
      items: [
        { href: "/clinic/sales", label: "Sales", Icon: TrendingUp, resource: "sales", feature: "sales" },
        { href: "/clinic/payments", label: "Payments", Icon: HandCoins, resource: "billing", feature: "sales" },
        { href: "/clinic/receivables", label: "Receivables", Icon: HandCoins, resource: "receivables", feature: "sales" },
        { href: "/clinic/discounts", label: "Discounts", Icon: TicketPercent, resource: "discounts", feature: "sales" },
        // NOT feature-gated: shares accrue from consultation fees even without Sales.
        // One doctor (from By doctor) is an inner view: the top bar shows Back.
        { href: "/clinic/shares", label: "Revenue shares", Icon: PieChart, resource: "shares", drillParams: ["doctorId"] },
        { href: "/clinic/expenses", label: "Expenses", Icon: Receipt, resource: "expenses", feature: "finance" },
        // Next to Expenses: both are money leaving the clinic, and the drawer reads
        // the cash half of that ledger.
        { href: "/clinic/cash", label: "Petty cash", Icon: Banknote, resource: "cash", feature: "finance" },
        { href: "/clinic/pl", label: "Profit & Loss", Icon: Wallet, resource: "finance", feature: "finance" },
        { href: "/clinic/history", label: "History", Icon: Archive, resource: "billing", feature: "sales" },
        // Shown to potential approvers — a doctor, or anyone holding the capability.
        { href: "/clinic/approvals", label: "Discount approvals", Icon: BadgeCheck, gate: "approvals" },
      ],
    },
    {
      group: "Operations",
      Icon: ClipboardList,
      items: [
        { href: "/clinic/procedures", label: "Procedures", Icon: ClipboardList, resource: "procedures", feature: "sales" },
        { href: "/clinic/services", label: "Services", Icon: ConciergeBell, resource: "services", feature: "sales" },
        { href: "/clinic/medicines", label: "Medicines", Icon: Pill, resource: "medicines" },
        { href: "/clinic/schedule", label: "Doctor schedule", Icon: CalendarRange, resource: "schedule" },
        { href: "/clinic/no-shows", label: "No-shows", Icon: CalendarX2, resource: "appointments" },
        { href: "/clinic/whatsapp", label: "WhatsApp", Icon: MessageCircle, resource: "whatsapp" },
        { href: "/clinic/recalls", label: "Recalls", Icon: BellRing, resource: "recalls" },
      ],
    },
    {
      group: "Admin",
      Icon: Users,
      items: [
        { href: "/clinic/staff", label: "Team", Icon: Users, resource: "staff" },
        { href: "/clinic/patient-app", label: "Patient app", Icon: Smartphone, resource: "patient_app", feature: "patient_app" },
        { href: "/clinic/settings", label: "Settings", Icon: Settings },
        { href: "/clinic/trash", label: "Trash", Icon: Trash2, resource: "trash" },
        // Only when the super admin granted this clinic log access.
        { href: "/clinic/logs", label: "Activity log", Icon: ScrollText, gate: "logs" },
      ],
    },
  ],
};

/** A doctor's phone / tablet tabs: their notes and their week, not the desk's billing. */
export const DOCTOR_TABS: readonly string[] = ["/clinic", "/clinic/scribe", "/clinic/patients", "/clinic/schedule"];
