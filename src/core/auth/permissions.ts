/**
 * Permission model — CORE, specialty-agnostic, PURE (no DB / no server-only) so
 * both server guards and the clinic-admin permission grid (a client component)
 * share one source of truth.
 *
 * Access is TWO-TIER:
 *   1. Super admin → clinic capabilities (`clinics.modules_enabled` /
 *      `features_enabled` / `log_access`).
 *   2. Clinic admin → per-user permissions (`users.permissions`), granted here as
 *      `resource:action` slugs.
 *
 * A user's effective permissions = their stored array, or — when that is NULL —
 * the defaults for their role. Feature-gated resources (e.g. Sales) are still
 * additionally gated by the clinic having the feature; that check stays at the
 * page/query layer, and the grid only offers rows the clinic can use.
 */

import type { UserRole } from "@/core/types/auth";

export const PERM_ACTIONS = ["view", "create", "edit", "delete"] as const;
export type PermAction = (typeof PERM_ACTIONS)[number];

export type PermResource = {
  id: string;
  label: string;
  /** Which of view/create/edit/delete are meaningful for this resource. */
  actions: PermAction[];
  /** Clinic feature this resource requires (grid hides it unless enabled). */
  feature?: string;
  /** For the "create" column: some resources read better as "send" etc. */
  createLabel?: string;
};

/**
 * The full resource catalog. Not every resource supports all four actions — a
 * report is view-only, settings is view/edit, WhatsApp is view + "send". The grid
 * greys out the actions a resource doesn't declare.
 */
export const PERM_RESOURCES: PermResource[] = [
  { id: "appointments", label: "Appointments", actions: ["view", "create", "edit", "delete"] },
  { id: "patients", label: "Patients", actions: ["view", "create", "edit", "delete"] },
  // `create` = WRITE a note by hand (typed, signed on save — no AI, so no draft);
  // `edit` = the patient's clinical records (chart, perio, medical history) AND a note
  //   after it was saved, dictated or typed, anyone's in the clinic (owner, 2026-11-19):
  //   each edit keeps the earlier text (`clinical_note_versions`) and marks it "Edited";
  // `delete` = move a saved note to Trash with the prescription and waiting recall made
  //   from it, restored together (owner, 2026-11-20). Clinic admin only by default —
  //   removing a medical record is the clinic's call; the admin ticks it per person.
  // Both on this row because that is where the clinic admin looks for them (owner's
  // report, 2026-11-20: a separate "Saved clinical notes" row went unnoticed).
  { id: "clinical", label: "Clinical notes", actions: ["view", "create", "edit", "delete"] },
  // RECORD a visit and approve the AI's draft. Split out of `clinical:create`
  // (owner, 2026-11-14) so the clinic admin decides separately who may dictate (a paid
  // AI service) and who may write a note — until then `clinical:create` meant the
  // scribe and nothing else. Gated by the clinic's `voice_scribe` feature, so the grid
  // offers it only where the super admin / account manager left the scribe on.
  // Migration 0149 gave it to everyone who held `clinical:create`.
  { id: "scribe", label: "Voice scribe", actions: ["create"], feature: "voice_scribe", createLabel: "Record" },
  // Taking over an unapproved note dictated by SOMEONE ELSE. Its own slug — split out
  // of `clinical` the same way `refund` was split out of `billing:delete` — because it
  // is a different authority in kind, not a bigger dose of the same one: `clinical`
  // says you document YOUR patients, this says you may finish a colleague's.
  //
  // It exists because ADR-007's author-only rule is otherwise absolute. When a
  // clinician's account is deleted their unapproved drafts become unreachable by
  // everyone (delta D-18), and no permission could unlock them because the rule lives
  // in a WHERE clause, not in the ACL. This is that rule's one configurable exception.
  //
  // DELIBERATELY NARROW: holding it does NOT let you approve any colleague's draft on
  // demand — only one whose author can no longer log in (`core/clinical/drafts.ts`).
  // A permission that let an admin sign off a note while its author sat next to them
  // would defeat ADR-007 for the normal case in order to fix the rare one.
  { id: "handover", label: "Colleague's unapproved notes", actions: ["view", "create", "delete"] },
  // Clinical imaging/photos/docs (x-rays, before/after photos, consent forms).
  // `delete` soft-deletes. Photo attachments are additionally gated by the patient's
  // photo_consent, enforced server-side. Doctor + clinic admin hold it by default.
  { id: "attachments", label: "Clinical attachments", actions: ["view", "create", "delete"] },
  // Multi-visit treatment plans (priced, tooth-tagged). Its own slug so the front
  // desk can be granted plan VIEW (to schedule plan items onto appointments) without
  // full clinical access. Doctor + clinic admin author; reception views by default.
  { id: "plans", label: "Treatment plans", actions: ["view", "create", "edit", "delete"] },
  // Lab-case tracker (crowns/dentures). Reception gets VIEW for handoffs ("is the
  // crown back yet?") — its own slug, no clinical grant. Doctor + admin manage.
  { id: "lab", label: "Lab cases", actions: ["view", "create", "edit", "delete"] },
  { id: "prescriptions", label: "Prescriptions", actions: ["view", "create", "edit", "delete"] },
  // The clinic's OWN medicines (/clinic/medicines) — brands the master list lacks,
  // suggested on this clinic's prescriptions only. Writing a prescription never needs
  // it: the suggestions come with `prescriptions`. Clinic admin manages; everyone else
  // views by default (2026-10-19).
  { id: "medicines", label: "Medicines", actions: ["view", "create", "edit", "delete"] },
  { id: "recalls", label: "Recalls", actions: ["view", "create", "edit", "delete"] },
  { id: "whatsapp", label: "WhatsApp", actions: ["view", "create"], createLabel: "Send" },
  { id: "procedures", label: "Procedures", actions: ["view", "create", "edit", "delete"], feature: "sales" },
  // The SERVICES price list (room, X-ray, dressing, medicines — owner's call,
  // 2026-10-13). Its own slug because it is a different list with different money
  // rules (no doctor share, price editable on the bill), and the owner wanted it held
  // by the clinic admin alone by default; the super admin / account manager scope it
  // per clinic through the capability whitelist like any other resource. Adding a
  // service LINE to a bill is NOT this permission — that is editing the appointment
  // or invoice, so the front desk can still charge for a service it cannot re-price
  // in the list.
  { id: "services", label: "Services", actions: ["view", "create", "edit", "delete"], feature: "sales" },
  // Change a procedure's or service's price on ONE bill (docs/line-price-plan.md;
  // owner's call, 2026-11-07: the clinic admin decides who may). Without it the line
  // bills its list price, or the price it was booked at. A one-off "other charge" has
  // no list price and is not covered. Clinic admin only by default.
  { id: "bill_price", label: "Change price on a bill", actions: ["edit"], feature: "sales" },
  { id: "sales", label: "Sales report", actions: ["view"], feature: "sales" },
  // Discounts report — who got what discount, borne by whom, approval state.
  { id: "discounts", label: "Discounts report", actions: ["view"], feature: "sales" },
  // Patient billing: `view` = see bills/balances/invoices; `create` = Collect a
  // payment / issue an invoice; `edit` = apply advance / edit a note; `delete` =
  // Void a payment/advance (stricter — front-desk collects, a manager/admin
  // reverses). NOTE: refunds are a SEPARATE resource (`refund`) below — a clinic
  // can grant refund without also granting the power to void arbitrary payments.
  { id: "billing", label: "Billing & payments", actions: ["view", "create", "edit", "delete"], feature: "sales", createLabel: "Collect" },
  // Refunds — money back to the patient. Split OUT of billing so refund can be
  // granted independently of voiding payments. `create` = issue a refund;
  // `delete` = reverse (void) a refund entry. No `edit` — a refund isn't edited,
  // it's reversed and re-issued (the grid greys Edit out automatically). Same
  // `sales` gate as billing.
  { id: "refund", label: "Refunds", actions: ["view", "create", "delete"], feature: "sales", createLabel: "Refund" },
  // Receivables report — what patients owe on completed visits (view-only). Its own
  // ACL slug so a clinic can expose the "who owes us" report independently of who may
  // collect a payment (billing).
  { id: "receivables", label: "Receivables report", actions: ["view"], feature: "sales" },
  // Revenue-share earnings report. A DOCTOR holds this by default but only ever
  // sees their OWN earnings (self-scoped at the page); a clinic admin / granted
  // manager sees every doctor + the clinic's cut. Not feature-gated (shares can
  // accrue from consultation fees without the sales feature).
  { id: "shares", label: "Revenue shares", actions: ["view"] },
  // WHO IS IN, and how much they can take on. Split from `leave` because they are
  // different authorities: `leave` says a doctor is away on these dates (and
  // cancels their appointments), `schedule` says when a doctor works and how many
  // patients a day they will see. The front desk needs to SEE the week to book
  // against it, which is not a reason to let it re-shape a doctor's capacity.
  //
  // Only view/edit: a schedule is not created or deleted, it is a property of the
  // doctor that is always there and gets changed (the grid greys the other two).
  //
  // `edit` covers the daily appointment cap on the schedule screen. The full
  // schedule editor (working hours, flexible hours, fee) lives on the STAFF record
  // and stays clinic-admin-only — editing a colleague's employment record is a
  // staff authority, and the ACL should not be the thing that quietly widens it.
  { id: "schedule", label: "Doctor schedule", actions: ["view", "edit"] },
  { id: "leave", label: "Doctor leave", actions: ["view", "create", "edit", "delete"] },
  { id: "staff", label: "Team", actions: ["view", "create", "edit", "delete"] },
  { id: "settings", label: "Settings", actions: ["view", "edit"] },
  // Patient app (owner, 2026-12-09): whether the clinic and each of its doctors is
  // listed in the FlexicaAI patient app — /clinic/patient-app. Clinic admin by
  // default; the company side (super admin, account manager) sets the same switches
  // from the clinic's admin page. A doctor no longer switches themselves on.
  { id: "patient_app", label: "Patient app", actions: ["view", "edit"], feature: "patient_app" },
  // Expenses (Finance feature) — owner-level; clinic admin holds it by default,
  // grantable to a manager. `delete` soft-deletes (recoverable).
  { id: "expenses", label: "Expenses", actions: ["view", "create", "edit", "delete"], feature: "finance" },
  // P&L + the unified finance reports/dashboard KPIs (owner overview).
  { id: "finance", label: "Profit & Loss", actions: ["view"], feature: "finance" },
  // The petty-cash drawer: `view` reads what should be in it, `create` records a
  // handover count or a transfer (banking the takings, topping the float up).
  //
  // ITS OWN RESOURCE RATHER THAN `finance`, for two reasons. `finance` is view-only —
  // a count is a write, so it would have had to grow actions it does not otherwise
  // want — and the people are different: `finance` is the owner reading a P&L, this
  // is the front desk counting a box at the end of a shift. Nothing about holding one
  // implies the other.
  //
  // No `delete`: a count is an assertion somebody made about a moment, and the way to
  // correct it is another count, not the quiet removal of the first.
  { id: "cash", label: "Petty cash", actions: ["view", "create"], feature: "finance" },
  // Discount approvals: `view` = review & decide CLINIC-borne discount requests in
  // the approval queue (createLabel "Approve" is just the column's label). A doctor
  // always decides discounts off their OWN share regardless of this — it is only
  // for the clinic-borne side. Clinic admin holds it by default; grantable to a
  // manager. Not feature-gated (discounts exist without the sales feature).
  { id: "discount_approval", label: "Discount approvals", actions: ["view"] },
  // Doctor↔clinic discount SETTLEMENT actions — `view` = perform them: waive a
  // doctor's deficit, record a doctor→clinic repayment, write off a balance, and
  // reverse any of these (see docs/discount-bearing-plan.md). A doctor waiving their
  // OWN share needs no permission (self-identity). Clinic admin holds it by default;
  // grantable to a manager. Not feature-gated (shares accrue without sales/finance).
  { id: "share_waive", label: "Doctor share settlement", actions: ["view"] },
  // Trash: `view` = see the clinic's Trash; `create` = RESTORE a trashed item
  // (reusing the create column, relabelled "Restore"). Permanent purge is NOT an
  // ACL action — it is super-admin-only. Clinic admin holds this by default (ALL);
  // other roles only if the admin grants it.
  { id: "trash", label: "Trash", actions: ["view", "create"], createLabel: "Restore" },
];

const RESOURCE_BY_ID = new Map(PERM_RESOURCES.map((r) => [r.id, r]));

/** Build a `resource:action` slug. */
export function permId(resource: string, action: PermAction): string {
  return `${resource}:${action}`;
}

/** Every valid slug in the catalog. */
export const ALL_PERMISSIONS: string[] = PERM_RESOURCES.flatMap((r) =>
  r.actions.map((a) => permId(r.id, a)),
);

/**
 * The `:view` slug of every resource — used as the capability whitelist for
 * READ-ONLY super-admin impersonation (Feature 5), so a support session can see a
 * clinic's workspace but never mutate its patient data.
 */
export const VIEW_ONLY_CAPABILITIES: string[] = PERM_RESOURCES.filter((r) =>
  r.actions.includes("view"),
).map((r) => permId(r.id, "view"));
const ALL_PERMISSION_SET = new Set(ALL_PERMISSIONS);
const VALID = ALL_PERMISSION_SET;

/** True if the slug is a recognised permission. */
export function isPermission(slug: string): boolean {
  return VALID.has(slug);
}

/** Keeps only recognised slugs (drops anything unknown / duplicated). */
export function sanitizePermissions(slugs: string[]): string[] {
  const seen = new Set<string>();
  return slugs.filter((s) => VALID.has(s) && !seen.has(s) && seen.add(s));
}

// ---- Role defaults -------------------------------------------------------

/** Compact builder: { appointments: ["view","create"], … } → slug list. */
function grant(map: Partial<Record<string, PermAction[]>>): string[] {
  return Object.entries(map).flatMap(([res, acts]) =>
    (acts ?? []).map((a) => permId(res, a)),
  );
}

const V: PermAction = "view";
const C: PermAction = "create";
const E: PermAction = "edit";
const D: PermAction = "delete";

/**
 * Default permissions per role. super_admin / clinic_admin get everything (they
 * are the delegators — enforced by a short-circuit in `permissionSet`, so this is
 * just documentation for them). The rest mirror today's behaviour so nothing
 * changes until a clinic admin customises a user.
 */
export const ROLE_DEFAULTS: Record<UserRole, string[]> = {
  super_admin: [...ALL_PERMISSIONS],
  clinic_admin: [...ALL_PERMISSIONS],
  // Operations manager — runs the front desk end-to-end, oversees leave &
  // procedures, and can VIEW clinical/prescriptions/sales/staff (but not author
  // clinical notes or change settings).
  manager: grant({
    appointments: [V, C, E, D],
    patients: [V, C, E, D],
    recalls: [V, C, E, D],
    whatsapp: [V, C],
    procedures: [V, C, E],
    sales: [V],
    discounts: [V],
    receivables: [V],
    // Full billing incl. void (manager oversees the money).
    billing: [V, C, E, D],
    // A manager runs the front desk, so they count the drawer too.
    cash: [V, C],
    // Manager can refund + reverse a refund (money oversight).
    refund: [V, C, D],
    // Capacity is a manager function: they run the rota and the daily caps.
    schedule: [V, E],
    leave: [V, C, E, D],
    clinical: [V],
    // Manager sees treatment plans (oversight + scheduling).
    plans: [V],
    // Manager oversees the lab tracker (can update status too).
    lab: [V, C, E],
    // The desk TYPES what the doctor wrote and prints it on the letterhead (owner's
    // call, 2026-10-14), and may correct or delete it.
    prescriptions: [V, C, E, D],
    // Sees the clinic's own medicine list; adding to it is the clinic admin's call.
    medicines: [V],
    // Trash: view + restore on by default (C = "Restore"); purge stays super-admin.
    trash: [V, C],
    // staff / settings management stays clinic-admin-only for now.
  }),
  // Clinical user — authors notes & prescriptions; sees (not edits) their
  // patients/appointments/recalls.
  doctor: grant({
    clinical: [V, C, E],
    scribe: [C],
    // Clinical imaging — a doctor uploads/views x-rays & photos, and can remove them.
    attachments: [V, C, D],
    // Treatment plans — a doctor proposes/edits the course.
    plans: [V, C, E, D],
    // Lab cases — a doctor sends/tracks crowns & dentures.
    lab: [V, C, E, D],
    prescriptions: [V, C, E, D],
    // Sees the clinic's own medicine list; adding to it is the clinic admin's call.
    medicines: [V],
    patients: [V],
    appointments: [V],
    recalls: [V],
    // A doctor sees their OWN revenue-share earnings (self-scoped in the page).
    shares: [V],
    // A doctor SEES the rota (their own row on the schedule screen) but does not
    // set their own capacity — that is the clinic's call, not the clinician's.
    schedule: [V],
    // A doctor manages their OWN leave only (self-scoped in the page + actions).
    leave: [V, C, E, D],
    // Trash: view + restore on by default (C = "Restore"); purge stays super-admin.
    trash: [V, C],
  }),
  // Front desk — books/edits appointments & patients, WhatsApp, recalls,
  // procedures catalog and doctor leave (matches current receptionist scope).
  receptionist: grant({
    appointments: [V, C, E, D],
    patients: [V, C, E, D],
    whatsapp: [V, C],
    recalls: [V, C, E],
    procedures: [V, C, E, D],
    // Front desk collects payments + applies advances, but not void (no D) and
    // not refund (the `refund` resource is not granted) — an admin/manager reverses.
    billing: [V, C, E],
    // Front desk chases balances → sees the receivables report.
    receivables: [V],
    // Front desk READS the week to book against it. Setting a doctor's daily cap
    // is not a booking decision, so no edit by default — grantable per user.
    schedule: [V],
    // The drawer is counted at handover, by whoever is handing over.
    cash: [V, C],
    leave: [V, C, E, D],
    // Front desk types the doctor's prescription, prints it on the letterhead, and may
    // correct or delete it (owner's call, 2026-10-14).
    prescriptions: [V, C, E, D],
    // Sees the clinic's own medicine list; adding to it is the clinic admin's call.
    medicines: [V],
    // Front desk sees treatment plans to schedule their items onto appointments.
    plans: [V],
    // Front desk tracks lab cases for handoffs ("is the crown back?").
    lab: [V],
    // Trash: view + restore on by default (C = "Restore"); purge stays super-admin.
    trash: [V, C],
  }),
};

/** The default slug list for a role. */
export function defaultPermissionsForRole(role: UserRole): string[] {
  return ROLE_DEFAULTS[role] ?? [];
}

// ---- Clinic capabilities (super-admin per-clinic control) ----------------

/**
 * `clinics.capabilities` is a WHITELIST of `resource:action` slugs the super admin
 * allows for the WHOLE clinic — the granular control lever (e.g. drop
 * `appointments:create` to disable "New appointment" for every user in that
 * clinic). NULL (or a `'*'` entry) means "all allowed" — the default, so an
 * unconfigured clinic behaves exactly as before. This is the FIRST tier of the
 * two-tier model: a user's effective access = clinic capability ∩ user permission.
 */
export function clinicAllows(
  capabilities: readonly string[] | null | undefined,
  resource: string,
  action: PermAction,
): boolean {
  if (!capabilities || capabilities.includes("*")) return true;
  return capabilities.includes(permId(resource, action));
}

// ---- Runtime checks ------------------------------------------------------

type PermUser = {
  role: UserRole;
  permissions?: string[] | null;
  /** The user's clinic capabilities (see `clinicAllows`). Undefined = all allowed
   *  (so callers that don't carry it — e.g. super-admin paths — are unaffected). */
  capabilities?: string[] | null;
};

/**
 * A user's effective permission set. super_admin / clinic_admin implicitly hold
 * everything; everyone else uses their stored array, or the role defaults when it
 * is NULL. NOTE: this is the USER tier only — clinic capabilities are applied on
 * top in `can`/`canAccess`. (Feature-gating is separate, at the page/query layer.)
 */
export function permissionSet(user: PermUser): ReadonlySet<string> {
  if (user.role === "super_admin" || user.role === "clinic_admin") {
    return ALL_PERMISSION_SET;
  }
  return new Set(user.permissions ?? defaultPermissionsForRole(user.role));
}

/**
 * Does the user hold `resource:action`? TWO-TIER: the clinic must ALLOW the slug
 * (super-admin capability) AND the user must hold it (clinic-admin permission).
 * Capabilities ride here so every existing `can()` call — nav, page guards, button
 * booleans, server actions — respects the super admin's per-clinic control with no
 * extra wiring. super_admin has undefined capabilities → unrestricted.
 */
export function can(user: PermUser, resource: string, action: PermAction): boolean {
  return (
    clinicAllows(user.capabilities, resource, action) &&
    permissionSet(user).has(permId(resource, action))
  );
}

/** True if the user can do ANY (clinic-allowed) action on a resource — drives nav. */
export function canAccess(user: PermUser, resource: string): boolean {
  const res = RESOURCE_BY_ID.get(resource);
  if (!res) return false;
  const set = permissionSet(user);
  return res.actions.some(
    (a) => clinicAllows(user.capabilities, resource, a) && set.has(permId(resource, a)),
  );
}

/** Resources a clinic can use (drops feature-gated ones it hasn't enabled). */
export function resourcesForClinic(featuresEnabled: string[] | null | undefined): PermResource[] {
  const features = new Set(featuresEnabled ?? []);
  return PERM_RESOURCES.filter((r) => !r.feature || features.has(r.feature));
}

/**
 * What a clinic admin may GRANT on a team member's access grid: the clinic's
 * resources, each narrowed to the actions the super admin allows this clinic, and
 * a module with none left dropped entirely (owner's call, 2026-10-18 — Recalls was
 * removed from a clinic and gone from the nav, but still offered on every profile,
 * where ticking it did nothing). The narrowed actions show as "—", like an action
 * a module never had.
 *
 * Only the OFFER narrows. Ticks a person already holds for a hidden module stay
 * stored (the grid re-posts them), so when the super admin turns it back on, each
 * person gets back exactly what they had — rather than everyone losing it in
 * silence (ADR-033). Effective access needs no help: `can()` applies the clinic tier.
 * Not for the super admin's own capability editor, which must show everything.
 */
export function grantableResourcesForClinic(
  featuresEnabled: string[] | null | undefined,
  capabilities: readonly string[] | null | undefined,
): PermResource[] {
  return resourcesForClinic(featuresEnabled).flatMap((r) => {
    const actions = r.actions.filter((a) => clinicAllows(capabilities, r.id, a));
    return actions.length > 0 ? [{ ...r, actions }] : [];
  });
}

/** Resource ids the user can access (any action) — drives nav visibility. */
export function accessibleResourceIds(user: PermUser): string[] {
  return PERM_RESOURCES.filter((r) => canAccess(user, r.id)).map((r) => r.id);
}
