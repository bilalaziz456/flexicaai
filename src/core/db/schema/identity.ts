import type { ClinicHour } from "@/core/lib/clinic-hours";
import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  doublePrecision,
  index,
  integer,
  jsonb,
  pgTable,
  serial,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";
import type { DayAvailability } from "@/core/lib/availability";
import type { DoctorQualification } from "@/core/users/doctor-profile";
import { softDeleteColumns } from "@/core/db/schema/_shared";
import {
  USER_ROLE_ROWS,
  THEME_PREFERENCE_ROWS,
  type UserRoleCode,
  type ThemePreferenceCode,
  CLINIC_STATUS_ROWS,
  BILLING_CYCLE_ROWS,
  INVOICE_PAPER_ROWS,
  DISCOUNT_BEARER_ROWS,
  discountBearerId,
  type ClinicStatusCode,
  type BillingCycleCode,
  type InvoicePaperCode,
  type DiscountBearerCode,
} from "@/core/db/vocabulary-seed";
import {
  userRoles,
  themePreferences,
  vocabularyRef,
  clinicStatuses,
  billingCycles,
  invoicePapers,
  discountBearers,
} from "@/core/db/schema/vocabulary";

/**
 * Tenants and people — clinics, staff, sessions, patients.
 *
 * `clinics` and `users` reference each other, so they share a file: split apart they
 * would be a circular import. `patients` lives here so scheduling and clinical can
 * each depend on it without depending on one another.
 *
 * Part of the schema split (delta D-09) — see `./index.ts`.
 */

/**
 * Tenants. `modulesEnabled` is the array the specialty checkboxes read/write —
 * e.g. ['dental']. Core code checks this list but never hardcodes a specialty.
 */
/**
 * Cities a clinic can be in — COMPANY-GLOBAL reference data, so no `clinic_id` and the
 * tenant guard ignores it.
 *
 * Exists so "how many clinics do we have in Lahore" is a GROUP BY rather than a guess
 * over free text, where "Lahore", "lahore" and "LHR" are three different answers. The
 * seed (`core/db/city-seed.ts`) covers the towns a clinic is plausibly in; the write
 * path FINDS OR CREATES, so a clinic somewhere smaller is never blocked from onboarding
 * — it just adds a row that everyone after them reuses.
 *
 * UNIQUE on (name, province), which is the real identity: two Mirpurs in different
 * provinces are two cities, and two rows for one place would split its count in half —
 * exactly the failure this table exists to prevent.
 */
export const cities = pgTable(
  "cities",
  {
    id: serial("id").primaryKey(),
    name: text("name").notNull(),
    // A `ProvinceCode` from core/clinics/provinces.ts. Plain text, not a lookup: the
    // list changes once a decade and a wrong value costs a wrong count, not a wrong
    // figure (ADR-027's own test for what earns a reference table).
    province: text("province").notNull(),
    isActive: boolean("is_active").notNull().default(true),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [
    uniqueIndex("cities_name_province_unique").on(t.name, t.province),
    index("cities_province_idx").on(t.province),
  ],
);

export type City = typeof cities.$inferSelect;

export const clinics = pgTable(
  "clinics",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    name: text("name").notNull(),
    // text[] of module ids, e.g. {dental}. Empty until a specialty is enabled.
    modulesEnabled: text("modules_enabled")
      .array()
      .notNull()
      .default([]),
    // text[] of optional platform-feature ids the super admin has switched on
    // for this clinic, e.g. {revenue_dashboard}. Specialty-agnostic (works for
    // dental/derma/hair alike) and off by default — see core/lib/features.ts.
    featuresEnabled: text("features_enabled")
      .array()
      .notNull()
      .default([]),
    // text[] of activity-log ACTION categories the clinic admin is allowed to
    // see (e.g. {login,view,update,delete}). Empty = the clinic has NO log
    // access. Granted per-clinic by the super admin — see core/audit/access.ts.
    logAccess: text("log_access").array().notNull().default([]),
    // Owner-set average revenue per visit (whole PKR). Drives the owner
    // dashboard's "Revenue Recovered" metric (recovered return visits × this).
    avgVisitValue: integer("avg_visit_value").notNull().default(3000),
    // How many days a trashed record stays in this clinic's Trash before it drops
    // out of the clinic-level view (still in the DB — only the super admin sees it
    // past this window). Super-admin-set; default 30. Never auto-purged.
    trashRetentionDays: integer("trash_retention_days").notNull().default(30),
    /**
     * How many hours before an appointment a PATIENT may still cancel it themselves
     * over WhatsApp (`whatsapp_cancel` feature). Later than this and the request goes
     * to the front desk instead — cancelling twenty minutes beforehand is a no-show
     * wearing a polite hat, and whether to accept one is a conversation, not a rule.
     *
     * A column and not a constant because clinics disagree about this and it gets
     * negotiated during a sale. 0 disables the cutoff (any time is acceptable).
     */
    cancelCutoffHours: integer("cancel_cutoff_hours").notNull().default(4),
    /**
     * The clinic's PUBLIC contact details — what a patient is told over WhatsApp,
     * edited by the clinic admin on their own settings page.
     *
     * Kept apart from `address` above, which is a super-admin CRM field used as the
     * bill-to line on FlexicaAI's subscription invoices. They are often the same
     * place, but not always — a group's billing may go to a head office while the
     * patient needs the branch — and one field would force whoever edits it to
     * silently pick which meaning wins.
     */
    publicAddress: text("public_address"),
    /**
     * The clinic's pin on the map, as Google Maps gives it: latitude first, longitude
     * second (owner, 2026-12-04). Set by the super admin or the clinic's account
     * manager; becomes the "Get directions" link in the patient's WhatsApp messages
     * (`core/clinics/location.ts#directionsUrl`). Both or neither — the CHECK below,
     * and the parser only ever writes them as a pair. NULL = no pin, no link.
     */
    latitude: doublePrecision("latitude"),
    longitude: doublePrecision("longitude"),
    /**
     * When the clinic is OPEN — one row per window, per weekday. A weekday with no
     * rows is CLOSED; several rows for one weekday is a split shift, which is the
     * case that decided the shape: a Friday that breaks for Jummah and reopens is
     * normal here, so one start and one end per day would have been wrong.
     *
     * Was free text for a day (migration `0099`) and is structured now (`0101`),
     * because "Mon–Sat 10–8" cannot be grouped, cannot be shown per day, and cannot
     * be checked. Nothing is migrated across: a sentence a human typed is not
     * reliably parseable into windows, and guessing would put words in a clinic's
     * mouth about when it is open.
     *
     * STILL DISPLAY-ONLY. It drives nothing — `checkDoctorSlot` is untouched — and
     * the WhatsApp reply prints these alongside the doctors' own hours so the two can
     * never disagree about when a patient can actually be seen. Validated on the way
     * in by `core/lib/clinic-hours.ts` (conventions §4: jsonb is not an exemption).
     */
    openingHours: jsonb("opening_hours").$type<ClinicHour[]>(),
    // Billing/invoice settings (Finance). `invoicePaper` is the default print size
    // (a4|a5|thermal); `invoicePrefix` prefixes the human invoice label (e.g.
    // "INV-"); `nextInvoiceNo` is the per-clinic counter atomically bumped when an
    // invoice is issued (so concurrent receptionists never collide). See core/billing.
    invoicePaper: vocabularyRef<InvoicePaperCode>(INVOICE_PAPER_ROWS, "invoice_paper")
      .notNull()
      .default("a4")
      .references(() => invoicePapers.id),
    /**
     * The print sizes this clinic actually USES — which buttons the print screens
     * offer. Distinct from `invoicePaper` above, which is only which of them opens
     * FIRST: a default is not the same question as what is available, and conflating
     * them left a clinic with one thermal printer being offered A5 on every invoice,
     * receipt, statement and estimate, where a receptionist could pick it by accident
     * and get a print the printer cannot produce.
     *
     * `text[]` of codes, matching `features_enabled` and `modules_enabled` rather than
     * the FK the single-value column uses — Postgres cannot foreign-key each element
     * of an array, and the codes are narrowed in the action instead.
     *
     * Defaults to ALL THREE, so nothing changes for a clinic that never touches it.
     * Two invariants live in the action, not here: the list can never be emptied, and
     * `invoicePaper` must be one of its members — a clinic that cannot print anything
     * is the failure this must not create.
     */
    invoicePapersEnabled: text("invoice_papers_enabled")
      .array()
      .notNull()
      .default(sql`ARRAY['thermal','a5','a4']::text[]`),
    /**
     * Who bears a NEW patient discount until someone picks otherwise — the clinic,
     * the visit's doctor, or a split (owner, 2026-11-11; migration 0147). A split's
     * doctor part is that doctor's own share % on the line (20% share → 20% of the
     * discount), so there is no percentage to store. Set by the clinic admin in
     * Settings. Only a starting choice: every discount still shows its own Clinic /
     * Doctor / Split and keeps what was chosen on it. Never "proportional", which is
     * for clinic offers only (CHECK below).
     */
    defaultDiscountBorneBy: vocabularyRef<DiscountBearerCode>(DISCOUNT_BEARER_ROWS, "default_discount_borne_by_id")
      .notNull()
      .default("clinic")
      .references(() => discountBearers.id),
    /**
     * Whether a NEW appointment, and separately a NEW invoice, opens with the doctor's
     * consultation fee ticked (owner, 2026-12-11). Off by default — what every clinic
     * had: the desk ticks it when the visit is a consultation. The clinic admin's two
     * switches in Settings; only a starting choice, a saved visit keeps its own.
     */
    consultationTickedOnAppointment: boolean("consultation_ticked_on_appointment").notNull().default(false),
    consultationTickedOnInvoice: boolean("consultation_ticked_on_invoice").notNull().default(false),
    invoicePrefix: text("invoice_prefix").notNull().default("INV-"),
    nextInvoiceNo: integer("next_invoice_no").notNull().default(100001),
    // Informational since migration 0121: numbers are ONE running series per clinic
    // (`<prefix><number>`, e.g. INV-100005, starting at 100001) that never resets.
    invoiceYear: integer("invoice_year"),
    // Payment-receipt numbering — a per-clinic series distinct from invoices, allocated
    // once per appointment on first money-in (`core/billing/payments.ts`). One running
    // series that never resets: `<receipt_prefix><number>`, e.g. RCP-100012.
    receiptPrefix: text("receipt_prefix").notNull().default("RCP-"),
    nextReceiptNo: integer("next_receipt_no").notNull().default(100001),
    receiptYear: integer("receipt_year"),
    // Clinic logo (branding) — an opaque storage key (local FS, per-clinic). Uploaded
    // by the owner/super-admin/account-manager (not the clinic). Printed in B&W at the
    // top of documents; NULL = show nothing. See core/clinics/logo.ts.
    logoKey: text("logo_key"),
    // The clinic's own LETTERHEAD (owner's call, 2026-10-14): a blank A4 page as PDF or
    // image, uploaded by the account manager, that typed prescriptions are printed ON.
    // Every clinic's design differs (header and footer sizes, text left or right), so
    // instead of a template the four margins say where the writing may go, in mm.
    // NULL key = no letterhead (a plain default header is used). See core/clinics/letterhead.ts.
    letterheadKey: text("letterhead_key"),
    letterheadTopMm: integer("letterhead_top_mm").notNull().default(45),
    letterheadBottomMm: integer("letterhead_bottom_mm").notNull().default(30),
    letterheadLeftMm: integer("letterhead_left_mm").notNull().default(20),
    letterheadRightMm: integer("letterhead_right_mm").notNull().default(20),
    // Whether a NEW prescription starts with "Print doctor's name" ticked — the clinic
    // admin's default; each prescription can still change it. Many letterheads already
    // carry the doctor's name, which is why it can be off.
    rxPrintDoctorName: boolean("rx_print_doctor_name").notNull().default(true),
    // Patient MRN SERIES (owner's call, 2026-10-13) — set by the super admin / account
    // manager as a "starting MRN" such as "FA-100001" or "GS-00000001", split into the
    // prefix ("FA-"), the digit width it is padded to (6) and the NEXT number (100001).
    // See core/patients/mrn-series.ts. The label a patient gets is STORED on the patient
    // (`patients.mrn_label`), so changing the series later never relabels anyone.
    // `nextMrn` is bumped under a lock on this row (the same scheme as `nextInvoiceNo`).
    mrnPrefix: text("mrn_prefix").notNull().default("FA-"),
    mrnWidth: integer("mrn_width").notNull().default(6),
    nextMrn: bigint("next_mrn", { mode: "number" }).notNull().default(100001),
    // When true, a CLINIC-borne discount needs approval (from a `discount_approval`
    // grantee) before it applies. Per-doctor discounts use users.discountNeedsApproval.
    // See docs/doctor-shares-plan.md §6.
    discountNeedsApproval: boolean("discount_needs_approval").notNull().default(false),
    // Per-clinic WhatsApp SENDER (Meta Cloud API). `whatsappPhoneNumberId` selects
    // which WABA number a message is sent FROM (so patients see the clinic's own
    // number); `whatsappDisplayNumber` (E.164) is for display + inbound routing.
    // NULL = not configured → falls back to the platform sender / graceful no-send.
    // `whatsappSignature` is the clinic-customisable footer fed into the template's
    // {{signature}} variable (no per-clinic Meta approval needed).
    // See docs/whatsapp-cloud-plan.md.
    whatsappPhoneNumberId: text("whatsapp_phone_number_id"),
    whatsappDisplayNumber: text("whatsapp_display_number"),
    whatsappSenderName: text("whatsapp_sender_name"),
    whatsappSignature: text("whatsapp_signature"),
    // ---- Super-admin control plane (docs/super-admin-plan.md §11 Migration A) ----
    // Lifecycle status. `active` = usable; a non-usable status blocks all the clinic's
    // staff from logging in (enforced server-side). Default `active` so existing clinics
    // stay usable; NEW clinics may be created as `trial`.
    status: vocabularyRef<ClinicStatusCode>(CLINIC_STATUS_ROWS, "status")
      .notNull()
      .default("active")
      .references(() => clinicStatuses.id),
    // When the clinic's trial began (set when it first enters `trial`; open-ended until
    // `trial_ends_at`). NULL = never trialled. Distinct from `created_at`.
    trialStartAt: timestamp("trial_start_at", { withTimezone: true }),
    trialEndsAt: timestamp("trial_ends_at", { withTimezone: true }),
    // When the clinic became a paying/active tenant (the subscription start). Set on the
    // status → active transition; also the billing-cycle anchor (see core/admin/billing.ts).
    activatedAt: timestamp("activated_at", { withTimezone: true }),
    suspendedAt: timestamp("suspended_at", { withTimezone: true }),
    suspendReason: text("suspend_reason"),
    // Owner / contact (CRM) + region. `timezone` drives availability/reminders per clinic.
    ownerName: text("owner_name"),
    ownerEmail: text("owner_email"),
    ownerPhone: text("owner_phone"),
    country: text("country"),
    // WHERE the clinic is, structured so it can be counted and filtered. `province` is
    // a ProvinceCode; `city_id` points at the shared list. Replaces a free-text `city`
    // that was never populated and could not be grouped.
    province: text("province"),
    cityId: integer("city_id").references(() => cities.id, { onDelete: "set null" }),
    address: text("address"),
    timezone: text("timezone").notNull().default("Asia/Karachi"),
    region: text("region"), // intended data region (compliance)
    // Manual billing (clinic → FlexicaAI). `paid_through` is pushed forward by payments;
    // owed/credit is derived (see core/admin/billing.ts). `capabilities` = the allowed
    // `resource:action` slugs for the whole clinic (NULL = all) — granular super-admin control.
    monthlyPrice: integer("monthly_price").notNull().default(0), // PKR
    billingCycle: vocabularyRef<BillingCycleCode>(BILLING_CYCLE_ROWS, "billing_cycle")
      .notNull()
      .default("monthly")
      .references(() => billingCycles.id),
    graceDays: integer("grace_days").notNull().default(7),
    // How many days BEFORE the paid-through date to surface a "payment coming up"
    // reminder on the admin clinics + overview pages (a soft, pre-due heads-up; distinct
    // from the due/overdue lists). Per-clinic, default 5. See core/admin/billing.ts.
    paymentReminderDays: integer("payment_reminder_days").notNull().default(5),
    // Whether the SOFT payment-due/overdue notice is shown to this clinic's own staff
    // (the workspace pill). Owner / super-admin / the account manager can turn it off
    // for a clinic (e.g. one on a payment plan) without affecting the super-admin dues
    // dashboard or the hard `past_due` access lock. (src/app/clinic/layout.tsx)
    paymentNoticeEnabled: boolean("payment_notice_enabled").notNull().default(true),
    // Whether this clinic's staff see the "Free trial · ends …" pill (0153, owner
    // 2026-11-17). The super admin / account manager can hide it; the trial still ends
    // on its date either way — this is only the reminder. (src/app/clinic/layout.tsx)
    trialNoticeEnabled: boolean("trial_notice_enabled").notNull().default(true),
    // Whether the CLINIC is listed in the FlexicaAI patient app (owner, 2026-12-09).
    // Off until someone turns it on: the clinic admin (`patient_app:edit`) on
    // /clinic/patient-app, or the super admin / account manager on the clinic's admin
    // page. A doctor is listed only when this AND their own `show_in_patient_app` are
    // on. (core/clinics/patient-app.ts)
    showInPatientApp: boolean("show_in_patient_app").notNull().default(false),
    // Follow-up on an OUTSTANDING balance: when a clinic partly pays and commits to
    // pay the rest by a date, we save it here so the super admin knows when to chase.
    // Cleared automatically once the balance settles. (core/admin/billing.ts)
    paymentCommitmentAt: timestamp("payment_commitment_at", { withTimezone: true }),
    paymentCommitmentNote: text("payment_commitment_note"),
    // Health follow-up / snooze: when a super-admin (or the account manager) has
    // actioned a churn-risk / usage-cost alert ("contacted them, they'll be back by
    // X"), we park it here. While `health_followup_at` is in the FUTURE the clinic is
    // suppressed from the at-risk + usage-flag alert lists (moved to "Following up")
    // so it stops nagging; once the date passes it re-surfaces. (core/admin/health.ts)
    healthFollowupAt: timestamp("health_followup_at", { withTimezone: true }),
    healthFollowupNote: text("health_followup_note"),
    capabilities: text("capabilities").array(), // NULL = all resource:action allowed
    // Account manager — the TEAM MEMBER (super-admin) who owns this clinic on our
    // side. NULL = unassigned. Drives "my clinics" + who to update on dues/follow-ups.
    // `AnyPgColumn` return type breaks the clinics⇄users circular type reference.
    assignedTo: uuid("assigned_to").references((): AnyPgColumn => users.id, { onDelete: "set null" }),
    // When the CURRENT account-manager assignment began — what the clinic-side
    // "your account manager is now X" notice is dated from.
    //
    // It cannot be `updated_at`: any clinic edit bumps that, so saving the grace days
    // would re-announce a manager who had not changed.
    //
    // Written ONLY through `accountManagerFields()`, which sets it to NULL whenever
    // `assigned_to` is NULL. That pairing is what makes "say nothing when a clinic is
    // left unassigned" true by construction rather than by a check in the view — and
    // being told "you no longer have an account manager" is alarming, un-actionable,
    // and usually internal churn the clinic should never see.
    //
    // NULL with `assigned_to` SET is a legitimate third state: an assignment made
    // before this column existed. The notice needs a real date, so those stay quiet,
    // which is why migration 0116 deliberately backfills nothing.
    assignedAt: timestamp("assigned_at", { withTimezone: true }),
    notes: text("notes"), // internal CRM notes
    ...softDeleteColumns(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    // Fast case-insensitive contains-search (ILIKE '%q%') on name via pg_trgm.
    // A plain btree can't serve a leading-wildcard LIKE; a GIN trigram index can.
    index("clinics_name_trgm_idx").using("gin", t.name.op("gin_trgm_ops")),
    // The default discount bearer is a PATIENT discount's — never an offer's "In
    // proportion".
    check(
      "clinics_default_bearer_not_proportional",
      sql`${t.defaultDiscountBorneBy} <> ${sql.raw(String(discountBearerId("proportional")))}`,
    ),
    // A map pin is a pair, on the globe: half a coordinate is no place at all.
    check(
      "clinics_location_pair",
      sql`(${t.latitude} is null and ${t.longitude} is null) or (${t.latitude} between -90 and 90 and ${t.longitude} between -180 and 180)`,
    ),
    // Trash listing (super admin): only the trashed rows.
    index("clinics_deleted_idx")
      .on(t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
    // Inbound WhatsApp routes by the receiving number → clinic. A phone_number_id
    // maps to exactly one clinic (unique when set); it's the routing lookup key.
    uniqueIndex("clinics_wa_phone_id_idx")
      .on(t.whatsappPhoneNumberId)
      .where(sql`${t.whatsappPhoneNumberId} is not null`),
  ],
);

/**
 * Staff accounts. Role + clinicId are the authorization anchors (CLAUDE.md §5).
 * clinicId is NULL for super_admin (company staff belong to no single clinic).
 * Passwords are bcrypt hashes — never store plaintext.
 */
export const users = pgTable(
  "users",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    // No FK-level cascade choice yet for super_admin (null); set null on clinic delete.
    clinicId: uuid("clinic_id").references(() => clinics.id, {
      onDelete: "set null",
    }),
    // Login identifier — a short handle like "admin" (not an email).
    username: text("username").notNull(),
    // Optional contact email (for future notifications / password reset).
    email: text("email"),
    // Contact number. Used for TEAM MEMBERS (super-admins): a clinic is shown its
    // account manager's name and number so it has somebody to call, so a manager
    // without one cannot be offered as a contact at all.
    //
    // Stored E.164 via `core/lib/phone.ts#toE164`, the same canonical form as
    // `patients.phone` — two phone formats in one database is how a number becomes
    // unmatchable, which that module exists to record.
    //
    // NULLABLE at the column but REQUIRED at the form. Existing members predate it,
    // and `ADD COLUMN … NOT NULL` with no default fails on a table with rows
    // (ADR-027); a default would be worse, since there is no plausible phone number
    // to invent. Zod requires it on create and edit, so every new or touched member
    // has one, and `getAccountManagerContact` falls back to the company number for
    // whoever has not been edited yet — the clinic never sees a name above a blank.
    phone: text("phone"),
    passwordHash: text("password_hash").notNull(),
    role: vocabularyRef<UserRoleCode>(USER_ROLE_ROWS, "role")
      .notNull()
      .references(() => userRoles.id),
    // Optional name prefix/title (e.g. Dr, Mr, Miss) — shown as "Dr. Bilal Aziz"
    // in the UI and patient messages. Free text from a fixed dropdown.
    prefix: text("prefix"),
    fullName: text("full_name"),
    // Storage key of the user's profile picture (core/integrations/storage), or
    // NULL. Served (self-only) via GET /api/me/avatar.
    avatarKey: text("avatar_key"),
    isActive: boolean("is_active").notNull().default(true),
    // Distinguishes the two inactive states for team members (both have
    // is_active=false): NULL = SUSPENDED (temporary, keeps their clinic
    // assignments); set = DEACTIVATED (their clinics were unassigned). Reactivating
    // clears it. (core/auth/admin-permissions.ts adminAccountState)
    deactivatedAt: timestamp("deactivated_at", { withTimezone: true }),
    // Set true when an admin creates the account with a temporary password;
    // cleared once the user sets their own (forced on first login).
    mustChangePassword: boolean("must_change_password").notNull().default(false),
    // Per-user permission slugs ("resource:action"). NULL = fall back to the
    // role's defaults (see core/auth/permissions.ts); a non-null array is an
    // admin override that fully replaces those defaults. Free-text (not enums)
    // so the catalog can grow without a schema change.
    permissions: text("permissions").array(),
    // Search box or tick boxes for procedures / services on an appointment / an
    // invoice — the person's own choice (core/users/item-pickers.ts, owner 2026-12-14).
    // NULL = the defaults (search everywhere); validated on write and on read.
    itemPickers: jsonb("item_pickers").$type<Partial<Record<string, "search" | "ticks">>>(),
    // UI theme preference; "system" follows the OS.
    theme: vocabularyRef<ThemePreferenceCode>(THEME_PREFERENCE_ROWS, "theme")
      .notNull()
      .default("system")
      .references(() => themePreferences.id),
    // Doctor scheduling (specialty-agnostic, core/lib/availability.ts). Empty for
    // non-doctors and for doctors with no restriction. `availability` is the
    // per-weekday working windows; `dailyAppointmentLimit` caps bookings per day
    // (0 = unlimited). Both only meaningful for role = doctor.
    availability: jsonb("availability")
      .$type<DayAvailability[]>()
      .notNull()
      .default([]),
    // When true, the doctor can be booked at ANY time — the working-hours in
    // `availability` are not enforced (leave and the daily cap still apply). When
    // false, appointments may only be made during those visiting hours.
    flexibleHours: boolean("flexible_hours").notNull().default(false),
    dailyAppointmentLimit: integer("daily_appointment_limit")
      .notNull()
      .default(0),
    // Doctor's consultation fee in whole PKR (0 = not set). Per-doctor.
    consultationFee: integer("consultation_fee").notNull().default(0),
    // A doctor's specialties as the clinic names them ("Orthodontist",
    // "Pediatrician", "Gynecologist") — free text, so a clinic is never limited to a
    // list and a new specialty needs no schema change (owner, 2026-12-04). Labels
    // only: nothing branches on them. Validated by core/users/doctor-specialties.ts.
    specialties: text("specialties").array().notNull().default(sql`'{}'::text[]`),
    // A doctor's profile for patients (PA-CL-4, owner 2026-12-08) — entered in the
    // clinic app, shown in the patient app. Rules and bounds in
    // core/users/doctor-profile.ts (every write goes through `parseDoctorProfile`).
    // Degrees: [{ degree, subject?, institution, year? }], at most 8.
    qualifications: jsonb("qualifications")
      .$type<DoctorQualification[]>()
      .notNull()
      .default([]),
    // "Practising since" is STORED; years of experience are worked out when shown,
    // so they grow by themselves. Month optional (1–12). NULL = not entered yet —
    // doctors added before this change (required on the form, not the column).
    practisingSinceYear: integer("practising_since_year"),
    practisingSinceMonth: integer("practising_since_month"),
    // Council + number ("PMDC", "12345-D"), both or neither. Optional; shown to
    // patients exactly as typed — FlexicaAI does not check it (PA-CL-10 not needed).
    registrationBody: text("registration_body"),
    registrationNumber: text("registration_number"),
    // Up to 300 characters, plain text.
    about: text("about"),
    languages: text("languages").array().notNull().default(sql`'{}'::text[]`),
    // Treatments the doctor offers (PA-CL-9): ids from the clinic's modules' lists,
    // prefixed by module ("dental:rct") — searchable in the patient app — plus typed
    // extras the list lacks, shown on the profile but not searched. Validated by
    // core/users/doctor-treatments.ts#parseDoctorTreatments.
    treatments: text("treatments").array().notNull().default(sql`'{}'::text[]`),
    treatmentExtras: text("treatment_extras").array().notNull().default(sql`'{}'::text[]`),
    // The clinic's choice to list the doctor in the patient app. Only ever true when
    // the profile is complete (specialty, degree, practising since, photo) — the
    // save forces it off otherwise (`missingForPatientApp`). The photo is the
    // doctor's account picture, `avatar_key`.
    showInPatientApp: boolean("show_in_patient_app").notNull().default(false),
    // A doctor's national identity number (PA-CL-11, owner 2026-12-08) — what links
    // one doctor's accounts at several clinics. NEVER stored as typed: `hash` is an
    // HMAC of "country:digits" under NATIONAL_ID_SECRET (core/users/national-id-hash.ts),
    // `masked` the only form ever shown again ("35202-*****67-1"). Required for a
    // doctor on Add and Edit (the form, not the column — older doctors have NULL).
    nationalIdCountry: text("national_id_country"),
    nationalIdHash: text("national_id_hash"),
    nationalIdMasked: text("national_id_masked"),
    // Doctor revenue share (percent 0-100) the clinic pays the doctor. `consultation`
    // = cut of the consultation fee; `procedure` = DEFAULT cut of procedures (a
    // per-procedure override in `doctor_procedure_shares` wins). See
    // docs/doctor-shares-plan.md.
    consultationSharePct: integer("consultation_share_pct").notNull().default(0),
    procedureSharePct: integer("procedure_share_pct").notNull().default(0),
    // When true, a discount taken from THIS doctor's share needs their approval
    // before it applies (the doctor's own policy; editable by them and the admin).
    discountNeedsApproval: boolean("discount_needs_approval").notNull().default(false),
    // When true, a clinical note someone ELSE writes for this doctor's patient waits
    // for this doctor's approval (owner, 2026-11-14). On by default — a medical record
    // should be checked by the treating doctor; the clinic admin switches it off.
    notesNeedApproval: boolean("notes_need_approval").notNull().default(true),
    // ---- 2FA / TOTP (super-admin panel security; usable by any account) ----
    // `totpSecret` = base32 shared secret (present once enrolled); `totpEnabled` gates
    // the login TOTP challenge + step-up; `totpBackup` = SHA-256 hashes of one-time
    // backup codes. See core/auth/totp.ts + docs/super-admin-plan.md §11 Feature 1.
    totpSecret: text("totp_secret"),
    totpEnabled: boolean("totp_enabled").notNull().default(false),
    totpBackup: text("totp_backup").array(),
    /** The last 30-second step whose code was used to RESET the password, so one code
     *  cannot be used twice (0175). Null until the first authenticator reset. */
    totpLastStep: bigint("totp_last_step", { mode: "number" }),
    // The import batch that created this account (bulk doctor import, owner
    // 2026-12-11); NULL = added in the app. Lets "Undo" trash the whole batch, as for
    // imported patients. No FK — batches are a company-side record.
    importBatchId: uuid("import_batch_id"),
    ...softDeleteColumns(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    // Username is the login credential — globally unique, stored lowercased.
    // PARTIAL: a trashed user keeps its row, so uniqueness ignores deleted rows —
    // otherwise the username/email could never be reused after a soft delete.
    uniqueIndex("users_username_unique")
      .on(table.username)
      .where(sql`${table.deletedAt} is null`),
    // Email is optional; unique when present (Postgres treats NULLs as distinct).
    uniqueIndex("users_email_unique")
      .on(table.email)
      .where(sql`${table.deletedAt} is null`),
    // Multi-tenant lookups filter by clinic_id constantly — index it.
    index("users_clinic_id_idx").on(table.clinicId),
    // Trash listing per clinic: only trashed staff.
    index("users_deleted_idx")
      .on(table.clinicId, table.deletedAt)
      .where(sql`${table.deletedAt} is not null`),
    // One doctor once per clinic (PA-CL-11). PARTIAL like the username: a doctor in
    // Trash does not stop the clinic adding them back.
    uniqueIndex("users_clinic_national_id_unique")
      .on(table.clinicId, table.nationalIdHash)
      .where(sql`${table.deletedAt} is null and ${table.nationalIdHash} is not null`),
    // The same doctor at OTHER clinics — Copy profile, and the patient app's grouping.
    index("users_national_id_idx")
      .on(table.nationalIdHash)
      .where(sql`${table.nationalIdHash} is not null`),
  ],
);

/**
 * Server-side sessions. The browser holds only an opaque random token in an
 * HTTP-only cookie; we store its SHA-256 hash here (so a DB leak can't be used
 * to impersonate users). Validated per request in Node (not in the Edge proxy).
 */
export const sessions = pgTable(
  "sessions",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    // Super-admin support impersonation: when set, this session ACTS AS that clinic
    // (Feature 5). Never set for clinic staff. See docs/super-admin-plan.md §11.
    impersonatedClinicId: uuid("impersonated_clinic_id"),
    // When this session last made a request — the basis of the IDLE timeout, which is
    // a different question from `expires_at`. That column is an ABSOLUTE ceiling ("no
    // session outlives seven days"); this one answers "has anybody been at this
    // terminal recently", which is what matters for a shared reception machine left
    // logged in overnight. Touched at most once a minute (see `core/auth/session.ts`),
    // because a write on every request would cost more than the risk it covers.
    lastSeenAt: timestamp("last_seen_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    uniqueIndex("sessions_token_hash_unique").on(table.tokenHash),
    index("sessions_user_id_idx").on(table.userId),
    index("sessions_expires_at_idx").on(table.expiresAt),
  ],
);

/**
 * `trusted_devices` — "Remember this device" at the authenticator step of sign-in
 * (owner, 2026-12-16): a browser that passed the code once is not asked again. The
 * PASSWORD is still asked every time; only the code is skipped. No expiry by the
 * owner's choice — it ends when the person forgets it on Security, changes or resets
 * their password, signs out other devices, or sets the authenticator up again.
 * Keyed by user like `sessions` (no clinic_id, not soft-deleted): the SHA-256 of an
 * opaque cookie token. `core/auth/trusted-device.ts`.
 */
export const trustedDevices = pgTable(
  "trusted_devices",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    /** "Chrome on Windows" — from the browser's user agent, for the list on Security. */
    label: text("label").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastUsedAt: timestamp("last_used_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("trusted_devices_token_hash_unique").on(table.tokenHash),
    index("trusted_devices_user_id_idx").on(table.userId),
  ],
);

/**
 * `password_reset_tokens` — self-service password reset. Follows the `sessions` pattern
 * (keyed by user; no clinic_id, not soft-deleted): store the SHA-256 of an opaque token,
 * single-use (`used_at`), short expiry. Consuming one revokes the user's sessions.
 * See `core/auth/password-reset.ts`.
 */
export const passwordResetTokens = pgTable(
  "password_reset_tokens",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex("password_reset_tokens_hash_unique").on(table.tokenHash),
    index("password_reset_tokens_user_idx").on(table.userId),
  ],
);

/**
 * `password_reset_requests` — "I forgot my password", filed from the sign-in screen
 * (owner, 2026-12-14). NOTHING is sent: the request waits, inside the app, for whoever
 * may reset this person — `route` says who:
 *   `clinic_admins`    a doctor / receptionist / manager → their clinic's admins;
 *   `account_manager`  a clinic admin → the clinic's account manager (`assignee_id`);
 *   `super_admin`      a clinic admin with no usable manager, or the company team.
 * One OPEN request per person (partial unique index): asking again refreshes it.
 * Closed by a reset (`resolution = 'reset'`), a dismissal, or by age — older than
 * 7 days it counts as expired and the next request starts a new one.
 * `clinic_id` is the requester's clinic (NULL for the company team).
 * Not soft-deleted: a request is a short-lived signal, never a record of care.
 * See `core/auth/reset-requests.ts`.
 */
export const passwordResetRequests = pgTable(
  "password_reset_requests",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    userId: uuid("user_id")
      .notNull()
      .references(() => users.id, { onDelete: "cascade" }),
    clinicId: uuid("clinic_id").references(() => clinics.id, { onDelete: "cascade" }),
    route: text("route").notNull(),
    assigneeId: uuid("assignee_id").references(() => users.id, { onDelete: "set null" }),
    requestCount: integer("request_count").notNull().default(1),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    lastRequestedAt: timestamp("last_requested_at", { withTimezone: true }).notNull().defaultNow(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedBy: uuid("resolved_by").references(() => users.id, { onDelete: "set null" }),
    resolution: text("resolution"),
  },
  (table) => [
    uniqueIndex("password_reset_requests_open_unique")
      .on(table.userId)
      .where(sql`${table.resolvedAt} is null`),
    index("password_reset_requests_clinic_idx").on(table.clinicId),
  ],
);

/**
 * Patients — shared across all specialties (CLAUDE.md §5). One patient may use
 * multiple modules at the same clinic. `phone` is the WhatsApp number (primary
 * contact channel for recalls). Specialty clinical data never lives here.
 */
export const patients = pgTable(
  "patients",
  {
    id: uuid("id").primaryKey().defaultRandom(),
    clinicId: uuid("clinic_id")
      .notNull()
      .references(() => clinics.id, { onDelete: "cascade" }),
    // The MRN's NUMBER within its series (100023 of "FA-100023"). Not unique on its own:
    // a clinic that moved from FA- to GS- has both FA-100001 and GS-100001.
    mrn: bigint("mrn", { mode: "number" }),
    // The MRN as printed ("FA-100023") — STORED, never re-derived: it is on the
    // patient's card and file, so changing the clinic's series must not change it.
    // Unique per clinic (index below). Nullable only for the add-then-backfill step.
    mrnLabel: text("mrn_label"),
    fullName: text("full_name").notNull(),
    // E.164 WhatsApp number (e.g. +9230…). Primary contact for reminders.
    phone: text("phone"),
    email: text("email"),
    dateOfBirth: date("date_of_birth"),
    gender: text("gender"),
    address: text("address"),
    notes: text("notes"),
    // How the patient was referred (free text) — e.g. "Dr. Khan", "Instagram",
    // another patient's name. Optional; for referral tracking.
    reference: text("reference"),
    // The clinic's OLD-system patient number, captured at data import so the front
    // desk can still search by it (kept distinct from `reference` = how referred).
    // See docs/import-plan.md.
    externalRef: text("external_ref"),
    // Pre-FlexicaAI dues carried in at import (whole PKR, ≥ 0). Added to the patient's
    // outstanding in receivables + the statement; settled by an `opening` payment
    // (patient_payments.kind = 'opening'). NULL/0 = none.
    openingBalance: integer("opening_balance").notNull().default(0),
    // The import batch this row came from (NULL = registered in-app). Enables a
    // one-click "undo import" (soft-delete the whole batch). No FK — batches are a
    // company-side record.
    importBatchId: uuid("import_batch_id"),
    // Consent for data use (CLAUDE.md §10). Photo consent added by modules that need it.
    dataConsent: boolean("data_consent").notNull().default(false),
    // Consent to take/store clinical PHOTOS (gates `is_photo` attachments — §10).
    // Separate from data_consent; a photo can't be uploaded/shown without it.
    photoConsent: boolean("photo_consent").notNull().default(false),
    ...softDeleteColumns(),
    createdAt: timestamp("created_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true })
      .notNull()
      .defaultNow(),
  },
  (t) => [
    index("patients_clinic_id_idx").on(t.clinicId),
    // The printed MRN is unique per clinic — including trashed patients, so a restore
    // can never collide — and this is the exact lookup for "open the patient by MRN".
    uniqueIndex("patients_clinic_mrn_label_idx")
      .on(t.clinicId, t.mrnLabel)
      .where(sql`${t.mrnLabel} is not null`),
    // "Patient 23" — the number alone, across series.
    index("patients_clinic_mrn_idx").on(t.clinicId, t.mrn),
    // Lookup by the clinic's old patient number (only rows that carry one).
    index("patients_clinic_external_ref_idx")
      .on(t.clinicId, t.externalRef)
      .where(sql`${t.externalRef} is not null`),
    // Tenant-scoped lookups by phone / name are common in reception search.
    index("patients_clinic_phone_idx").on(t.clinicId, t.phone),
    // One verified number's patients at EVERY clinic — the patient app's sign-in
    // (PA-ID-1). Exact match on E.164; numbers saved before that rule are rewritten
    // by scripts/normalize-patient-phones.ts. Live rows only: a trashed profile is
    // not shown to the patient.
    index("patients_phone_idx")
      .on(t.phone)
      .where(sql`${t.deletedAt} is null and ${t.phone} is not null`),
    index("patients_clinic_name_idx").on(t.clinicId, t.fullName),
    // Fast ILIKE '%q%' contains-search on name and phone (pg_trgm GIN).
    index("patients_name_trgm_idx").using("gin", t.fullName.op("gin_trgm_ops")),
    index("patients_phone_trgm_idx").using("gin", t.phone.op("gin_trgm_ops")),
    // Trash listing per clinic: only trashed patients.
    index("patients_deleted_idx")
      .on(t.clinicId, t.deletedAt)
      .where(sql`${t.deletedAt} is not null`),
  ],
);

// Inferred row types for use across the app.
export type Clinic = typeof clinics.$inferSelect;

export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;

export type User = typeof users.$inferSelect;

export type Session = typeof sessions.$inferSelect;

export type Patient = typeof patients.$inferSelect;
