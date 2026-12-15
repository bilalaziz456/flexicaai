# Database schema — FlexicaAI

> **Source of truth is `src/core/db/schema/`** (Drizzle) — split by domain behind a
> barrel, so `import { … } from "@/core/db/schema"` still reaches everything:
> `identity` (clinics, users, sessions, patients) · `scheduling` · `clinical` ·
> `billing` · `messaging` · `platform` · `_shared` (the soft-delete columns).
> The boundaries follow the FOREIGN KEYS — the files must form a DAG, since a cycle
> between two schema modules breaks at import time (delta D-09; see `schema/index.ts`).
> Migrations are generated from it (`npm run db:generate`) into `/drizzle`. Never
> hand-edit the database — change the schema and generate a migration. This document
> is the human-readable reference; if the two disagree, the schema wins.
>
> Referenced (not auto-imported — too large) by root `CLAUDE.md` §5.

---

## 1. Principles (always true)

**Design every table to support multiple specialties from day one.**

- **Core, specialty-agnostic.** Only shared platform tables live in `schema.ts`.
  Core never hardcodes a specialty; the `module` column is a free-text tag (NOT an
  enum) so adding derma/hair needs no schema change.
- **Specialty data goes in related tables, not core.** Dental-specific data (e.g.
  tooth-chart state) belongs in a `dental_records` table linked to `visits`, never
  as columns on core tables. When derma is added, `derma_records` is a new table;
  core tables never change.
- **Multi-tenancy:** every tenant table has `clinic_id`, and **every query filters
  by `clinic_id`** — enforced in the server-side query layer via the `byClinic()`
  helper (`src/core/db/tenant.ts`). The browser never touches the DB; all access is
  through Server Actions / Route Handlers. Native Postgres RLS is a possible future
  defense-in-depth; for now the query layer is the boundary.
- **Timestamps:** all `created_at` / `updated_at` are `timestamptz` defaulting to
  `now()`. All ids are `uuid` default random.
- **Soft delete (NOTHING is hard-deleted).** Every deletable table carries four
  columns (spread from `softDeleteColumns()` in `schema.ts`): `deleted_at`
  timestamptz (NULL = live; the source of truth), `deleted_by` uuid (who trashed
  it; no FK — users are themselves soft-deleted), `delete_group` uuid (one id
  shared by a parent and the children its deletion cascade-hid → Restore reverts
  exactly that batch), `deleted_by_cascade` bool (true = hidden only because a
  parent was trashed; the Trash list shows only the non-cascade rows). Tables with
  soft delete: `clinics`, `users`, `patients`, `appointments`, `visits`, `recalls`,
  `procedures`, `doctor_leaves`, `expenses`, `patient_payments`, `invoices`,
  `clinic_payments`, `company_expenses`, `clinic_invoices` (the last three are
  managed in their own ledgers, not the central Trash UI). The
  central Trash UI (`core/trash`, `/clinic/trash` + `/admin/trash`) currently lists +
  restores `clinics`/`users`/`patients`/`appointments`/`visits`/`recalls`/`procedures`/
  `expenses`/`doctor_leaves`, plus `prescriptions` and `treatment_plans` (2026-10-15)
  (payments/invoices soft-delete but are managed in their own ledgers, not the Trash UI). **Every normal read must filter `deleted_at IS
  NULL`.** A trashed record leaves the clinic-level Trash after
  `clinics.trash_retention_days` (default 30, super-admin-set) but stays in the DB
  and visible to the super admin forever; the ONLY physical delete is a super-admin
  legal purge. `users.username` / `email` uniqueness is PARTIAL (`WHERE deleted_at
  IS NULL`) so a name frees up after a soft delete. Each table has a partial trash
  index on (`clinic_id`,`deleted_at`) `WHERE deleted_at IS NOT NULL`.
  (Migration `0027`.)

---

## 2. Vocabularies

**There are no Postgres enums.** Every closed vocabulary is a REFERENCE TABLE and the
column carrying it is an `integer` foreign key (ADR-027, migrations `0087`–`0092`).
Twenty-eight tables covering thirty-six columns, all `(id, code, label, sort_order,
is_active)`, company-global — no
`clinic_id`, so the tenant guard ignores them and a clinic cannot invent its own.

| Table | Codes | Column(s) it backs |
|---|---|---|
| `appointment_statuses` | scheduled, confirmed, arrived, in_progress, completed, cancelled, no_show | `appointments.status` |
| `visit_statuses` | transcribing, draft, approved, failed, pending_approval, returned | `visits.status` |
| `recall_statuses` | pending, scheduled, sent, booked, completed, cancelled | `recalls.status` |
| `user_roles` | super_admin, clinic_admin, manager, doctor, receptionist | `users.role` |
| `theme_preferences` | system, light, dark | `users.theme` |
| `whatsapp_directions` | inbound, outbound | `whatsapp_messages.direction` |
| `whatsapp_statuses` | queued, sent, delivered, read, failed, received | `whatsapp_messages.status` |
| `chat_intents` | book, reschedule, cancel, price, clinical, other, fee, hours, **location** | `whatsapp_messages.intent` |
| `payment_kinds` | payment, advance, advance_applied, refund, opening | `patient_payments.kind` |
| `clinic_payment_kinds` | payment, refund, credit | `clinic_payments.kind` |
| `payment_methods` | cash, bank, cheque, other, **advance** (`is_tender = false`) | the five `method` columns |
| `settlement_kinds` | doctor_waive, clinic_waive, repayment, write_off, reversal | `doctor_settlement_actions.kind` |
| `settlement_parties` | clinic, doctor | `discount_settlements.party`, `appointment_discount_approvals.approver_kind` |
| `approval_statuses` | pending, approved, rejected | `appointment_discount_approvals.status` |
| `discount_statuses` | none, pending, approved, rejected | `appointments.discount_status` |
| `discount_types` | amount, percent | the three `discount_type` / `discount_split_type` columns |
| `discount_bearers` | clinic, doctor, split, **proportional** ("In proportion", offers only — `0138`) | `appointments.discount_borne_by` + `consultation_borne_by`, `appointment_procedures.discount_borne_by` + `offer_borne_by`, `procedures.offer_borne_by`, `treatment_plans.discount_borne_by`, `clinics.default_discount_borne_by` |
| `clinic_statuses` | trial, active, suspended, past_due, cancelled | `clinics.status` |
| `billing_cycles` | monthly, 2m, quarter, half, annual | `clinics.billing_cycle` |
| `invoice_papers` | thermal, a5, a4 | `clinics.invoice_paper` (the default) + `clinics.invoice_papers_enabled` (which are offered) |
| `treatment_plan_statuses` | proposed, active, completed, cancelled | `treatment_plans.status` |
| `treatment_item_statuses` | planned, in_progress, done, cancelled | `treatment_plan_items.status` |
| `attachment_kinds` | xray, photo, document, consent, **history** (`0127`) | `clinical_attachments.kind` |
| `import_batch_statuses` | active, undone | `import_batches.status` |
| `import_ai_run_statuses` | queued, running, done, failed | `import_ai_runs.status` |
| `announcement_levels` | info, warning | `announcements.level` |
| `ai_providers` | whisper, claude | `ai_usage.provider` (NOT `.model`) |
| `tax_modes` | itemized, total | `platform_cost_rates.tax_mode` |
| `recurrences` | monthly, weekly, **yearly** (`0123`) | `expenses.recurrence`, `company_expenses.recurrence` |
| `appointment_sources` | staff, whatsapp, **invoice** (`0170` — made from New invoice; older invoices stay staff) | `appointments.source` |
| `cash_transfer_kinds` | bank_deposit ("Banked"), owner_draw ("Taken by owner"), float_topup ("Cash added") | `cash_transfers.kind` |

**Three things to know before touching these.**

**The application still reads and writes CODES.** `core/db/schema/vocabulary.ts#vocabularyRef`
is a Drizzle `customType` storing the integer and presenting the code, so
`eq(appointments.status, "completed")` compiles and emits `status = 5`. Raw SQL is the
exception: it compares against `appointmentStatusId("completed")`, and a `pool.query`
in a test gets the integer back — join the lookup to read a code.

**Ids are written out, never assigned by a sequence** (`src/core/db/vocabulary-seed.ts`).
A `serial` assigns by insertion order, so a re-seed in a different order would silently
reclassify data already recorded. Never renumber; never reuse a retired id — set
`is_active = false` so historical rows still resolve.
`scripts/test-vocabulary-tables.ts` asserts the database matches the constants row for row.

**The database owns PRESENTATION; the code owns MEANING.** `core/db/vocabulary-cache.ts`
loads the label, sort order and active flag from the database and re-reads them on a
60-second TTL, so renaming a status or reordering a dropdown really is just a row
update — no deploy and no restart. Server components read that cache; client components
get it through `core/ui/vocabulary-provider.tsx`, which the root layout supplies. There
are no compiled label maps left. But `nextQueueAction` switches on a status and
`can()` on a role — a row inserted into the database alone is stored and never acted on,
so a NEW value is still a code change.

**Open vocabularies stay open** and must not be given a table: `module` above all (a
table of specialties would put a specialty name in core and break ADR-001), plus
`activity_logs.action`/`entity`, `notifications.type`, `imported_transactions.type` and
`.method`, and `ai_usage.model`. `activity_logs.actor_role` stays TEXT for a different
reason — it is a snapshot, like `sales.doctor_name`, and must survive the role
vocabulary changing.

---

## 3. Tables

### `clinics` — tenants
`id`, `name`, `modules_enabled` text[] (e.g. `{dental}`; specialty checkboxes
read/write this), `features_enabled` text[] (super-admin-toggled optional features,
e.g. `{revenue_dashboard}` — see `core/lib/features.ts`; `voice_scribe` is on for every
clinic unless unticked — migration `0148`, and new clinics start with it), `log_access` text[]
(activity-log action categories the clinic admin may see, e.g. `{login,update}`;
empty = no log access — see `core/audit/access.ts`), `avg_visit_value` int
(PKR, default 3000; drives "Revenue Recovered"), `trash_retention_days` int
(default 30; §1 soft-delete). `default_discount_borne_by_id` (→ `discount_bearers`,
default clinic, never proportional) — who bears a NEW patient discount until someone
picks otherwise; a split's doctor part is the doctor's own share %, so no percentage
is stored (`0147`, `core/clinics/discount-default.ts`). `consultation_ticked_on_appointment` / `consultation_ticked_on_invoice` bool
(default false, `0168`) — a NEW appointment / a NEW invoice opens with the consultation
fee ticked; a starting choice only, each visit keeps its own `charge_consultation`. **Per-clinic WhatsApp sender (Meta Cloud API — see
`docs/whatsapp-cloud-plan.md`):** `whatsapp_phone_number_id` (selects the sending
number; **unique when set** — the inbound routing key), `whatsapp_display_number`
(E.164), `whatsapp_sender_name`, `whatsapp_signature` (clinic-customisable footer
for the template's {{signature}} var). All NULL = not configured → platform sender /
graceful no-send. Timestamps + soft-delete columns.
Indexes: GIN pg_trgm on `name` (fast ILIKE search); partial unique on
`whatsapp_phone_number_id`; partial trash index on `deleted_at`.

### `users` — staff accounts
`id`, `clinic_id` → clinics (**nullable**; NULL for super_admin; `on delete set
null`), `username` (**unique**, lowercased), `email` (**unique when present**),
`password_hash` (bcrypt), `role` (→ `user_roles`), `prefix` (name title — Dr/Mr/Miss…, shown
as "Dr. Bilal Aziz"), `full_name`, `avatar_key` (profile-picture storage key, served
self-only via `GET /api/me/avatar`), `is_active` (default true),
`must_change_password` (default false), `theme` (→ `theme_preferences`), `item_pickers` (jsonb, `0174`: the person's own search box / tick boxes for procedures and services on an appointment and an invoice — `core/users/item-pickers.ts`; NULL = search everywhere), `phone`
(**contact number, E.164** — used for TEAM MEMBERS: a clinic is shown its account
manager's name and number, so a manager without one is never offered as a contact.
Nullable at the column but REQUIRED at the form; see migration `0116`). **Doctor-only fields:**
`availability` jsonb `DayAvailability[]` (per-weekday working windows — a weekday
may appear multiple times for split shifts, e.g. Mon 09:00–12:00 AND 16:00–19:00), 
`flexible_hours` bool (default false; true = bookable any time, hours not enforced —
leave + cap still apply), `daily_appointment_limit` int (0 = unlimited),
`consultation_fee` int (PKR, 0 = not set). **`specialties`** text[] not null default
`{}` (`0158`, 2026-12-04) — a doctor's specialty labels as the clinic names them
("Orthodontist", "Pediatrician"); free text, at most 6 of ≤60 chars, cleaned and
de-duplicated by `core/users/doctor-specialties.ts#parseDoctorSpecialties`; at least
one required when a doctor is saved (form and server); [] for non-doctors. Doctors
saved before `0158` keep [] until next edited. Labels only — shown on the team list, the staff page and the booking
form's doctor picker. **Profile for patients** (`0160`, 2026-12-08, PA-CL-4; rules in
`core/users/doctor-profile.ts`, every write through `parseDoctorProfile`):
`qualifications` jsonb `DoctorQualification[]` not null default `[]` (`{ degree,
subject?, institution, year? }`, at most 8, bounded by `doctorQualificationsSchema`;
read back through `storedQualifications`, never trusted); `practising_since_year` int
+ `practising_since_month` int (1–12) — the YEAR is stored, never years of
experience, which `experienceYears` works out when shown; `registration_body` +
`registration_number` text (both or neither, optional, shown to patients as typed —
no FlexicaAI check); `about` text (≤300); `languages` text[] not null default `{}`;
`show_in_patient_app` bool not null default false — set ONLY on the Patient app page
(`core/clinics/patient-app.ts`, 2026-12-09; the profile forms no longer write it), with
any profile: the app shows what the profile has, and removing the picture leaves it as
it is. Degree and practising since are required for a doctor on Add
AND Edit (form and server); the columns stay nullable / empty because doctors saved
before `0160` have none ("Profile incomplete" on the team list). **National identity
number** (`0161`, 2026-12-08, PA-CL-11): `national_id_country` (ISO code: PK, AE, SA,
QA, KW, OM, BH), `national_id_hash` (HMAC-SHA256 of "country:digits" under
`NATIONAL_ID_SECRET`, `core/users/national-id-hash.ts` — never the number itself) and
`national_id_masked` ("35202-*****67-1", the only form ever shown again). Required for
a doctor on Add and Edit (form + server); NULL for doctors saved before `0161`. Unique
`users_clinic_national_id_unique` on (clinic_id, hash) WHERE live and set — one doctor
once per clinic, Trash ignored so a clinic can add him back; `users_national_id_idx`
on the hash for the cross-clinic match (`findDoctorProfileElsewhere`, `unscoped`,
active accounts at live clinics only, public profile fields only). Listing in the
patient app needs it too (`missingForPatientApp`). **Treatments offered** (`0162`,
2026-12-08, PA-CL-9): `treatments` text[] not null default `{}` — ids from the clinic's
modules' lists, module-prefixed ("dental:rct"; never rename a module's id) — and
`treatment_extras` text[] not null default `{}` — typed treatments the list lacks,
shown on the profile, not searched. Both through `parseDoctorTreatments` (unknown ids
dropped, an extra naming a list entry becomes its id; at most 40 + 10). Optional. **`permissions`** text[] (nullable) —
per-user `resource:action` grant slugs; NULL = fall back to the role's defaults,
a non-null array fully replaces them (see `core/auth/permissions.ts`; two-tier
access = clinic capability ∩ this). **`import_batch_id`** uuid (`0169`, 2026-12-11, no
FK) — the bulk doctor import that created the account (NULL = added in the app);
"Undo" trashes the batch's accounts and ends their sessions. **`totp_last_step`**
bigint (`0175`, 2026-12-14) — the 30-second step of the last authenticator code used to
RESET a password, claimed by a conditional update (`totp_last_step < step`) so one code
cannot reset twice; cleared when the authenticator is set up again. Timestamps.
Indexes: unique `username`, unique `email`, `clinic_id`.

### `sessions` — server-side sessions
`id`, `user_id` → users (`on delete cascade`), `token_hash` (**unique**; SHA-256 of
the opaque cookie token), `expires_at`, `last_seen_at`, `created_at`. Validated per
request in Node (not the Edge proxy). Indexes: unique `token_hash`, `user_id`,
`expires_at`.

**Two different expiries, and conflating them is the mistake to avoid.**
`expires_at` is an ABSOLUTE ceiling — seven days from sign-in, always enforced, no
setting relaxes it. `last_seen_at` drives the optional IDLE timeout
(`company_settings.session_idle_minutes`, 0 = never and the default): has anybody
actually been at this terminal recently? A shared reception counter left logged in
overnight is the case it exists for, and a doctor's own laptop is not, which is why
the window is the owner's to choose (ADR-023's reasoning, applied to sessions).

`last_seen_at` is touched at most **once a minute** and from `after()`, so the write
never sits on the render path — a write per request would roughly double the cost of
a cheap page to record something only ever compared against tens of minutes. An idle
session's row is **DELETED**, not merely refused: rejecting it alone would leave a
session that becomes valid again the moment somebody lengthens the window or switches
the timeout off, resurrecting the very terminal the feature exists to close.
`scripts/test-session-security.ts`.

### `password_reset_requests` — "I forgot my password", waiting for someone (`0175`)
Owner, 2026-12-14: nothing is ever emailed or sent; a person who forgot their password
files a request in the app and someone who can set a temporary password answers it.
`id`, `user_id` → users (`cascade`), `clinic_id` → clinics (`cascade`, NULL for the
company team), `route` text (`clinic_admins` | `account_manager` | `super_admin` —
`core/auth/reset-request-rules.ts#routeResetRequest`), `assignee_id` → users (`set
null`; the account manager for `account_manager`), `request_count` int default 1 (asking
again refreshes the open one, never a second row), `created_at`, `last_requested_at`,
`resolved_at`, `resolved_by`, `resolution` (`reset` | `dismissed` | `expired`). Open =
unresolved and asked within 7 days (`isOpenRequest`). Partial unique
`password_reset_requests_open_unique` on `user_id` WHERE `resolved_at IS NULL`; index
`clinic_id`. Not soft-deleted — a request is closed, not deleted. Read through
`core/auth/reset-requests.ts` (`unscoped` for the company panel's cross-clinic list;
the clinic's lists filter `clinic_id`).

### `trusted_devices` — "Remember this device" at sign-in (`0176`)
Owner, 2026-12-16: a browser that passed the authenticator code once, with the tick,
skips the code (never the password) at later sign-ins. `id`, `user_id` → users
(`cascade`), `token_hash` (**unique**; SHA-256 of the opaque `flx_td` cookie token),
`label` ("Chrome on Windows", from the user agent, display only), `created_at`,
`last_used_at`. **No expiry** (owner's call); the cookie is renewed on each use
because browsers cap a cookie at ~400 days. Rows are DELETED (like `sessions`) on
Forget / Forget all (Security), a password change or reset, "Sign out other devices"
(all but this browser), a new or removed authenticator, and a team member's
suspend / deactivate / delete. `core/auth/trusted-device.ts`. Index `user_id`.

### `patients` — shared across specialties
`id`, `clinic_id` → clinics (`cascade`), `full_name`, `phone` (WhatsApp number,
primary contact), `email`, `date_of_birth`, `gender`, `address`, `notes`,
`reference` (free text — how the patient was referred, e.g. a doctor/patient/ad),
`data_consent` (default false), timestamps. Note: `date_of_birth` is still the
stored source of truth, but the UI enters/shows it as **age** (derived — see
`core/lib/age.ts`), so age never goes stale.
Indexes: `clinic_id`; (`clinic_id`,`phone`); (`clinic_id`,`full_name`); GIN pg_trgm
on `full_name` and `phone`; `patients_phone_idx` on `phone` alone WHERE live and set
(`0163`, PA-ID-1) — one verified number's patients at every clinic, for the patient
app, an EXACT match, so phones must be E.164: every write goes through `toE164`, and
numbers saved before that rule are rewritten by `npm run db:normalize-phones -- --apply`
(`scripts/normalize-patient-phones.ts`; dry run without `--apply`; a number that is
not a valid mobile is left and listed by patient id).

### `appointments` — shared
`id`, `clinic_id` → clinics (`cascade`), `patient_id` → patients (`cascade`),
`doctor_id` → users (`set null`), `module` (free-text tag), `scheduled_at`,
`duration_minutes` (default 30), `status` (→ `appointment_statuses`, default scheduled), `reason`,
`discount_type` (free-text, default 'amount'; 'amount' = flat PKR, 'percent' = % of
the doctor's fee), `discount_value` int (default 0; the raw figure — e.g. 500, or 20
for 20%; **CHECK: a 'percent' value must be 0–100** — unbounded, it overflowed int4
inside the bill SQL and made Postgres throw where TS clamped, see ADR-021/D-17. A
flat amount has no ceiling; the bill clamps it), `discount_borne_by` (free-text, default 'clinic'; 'clinic'|'doctor'|'split'
— who absorbs the discount in the doctor/clinic split), `discount_status` (free-text,
default 'none'; 'none'|'pending'|'approved'|'rejected' — a 'pending'/'rejected'
discount is treated as 0 in the bill/sale/split until approved, derived from
`appointment_discount_approvals`, see `core/appointments/approvals.ts`),
`charge_consultation` bool (default true; **false = procedure-only visit**,
the doctor's consultation fee is not billed — the bill/sale count only procedures),
`source` (free-text, default 'staff'; 'whatsapp' = patient self-booked →
stays a request until staff confirm), `reminder_sent_at` (set once the day-before
reminder is sent; NULL = not reminded), `queue_session` (text, NULL when no doctor;
groups a doctor's appointments for one visiting WINDOW on a day —
`${doctorId}:${YYYY-MM-DD}:w{idx}`, or `:day` for flexible/no-window), `queue_number`
(int, NULL when no doctor; the patient's appointment number, unique per doctor per
DAY across that day's sessions; at booking the LOWEST number nobody holds that
doctor-day, or one typed at the desk — e.g. #10 kept for a patient coming later,
after which bookings take 6, 7, 8, 9, 11 (owner, 2026-11-12,
`core/appointments/queue-number.ts`); stable across cancellations), timestamps. The net fee (doctor's
`consultation_fee` − discount) is derived live via `core/appointments/fee.ts`, never
stored, so a fee change flows through. Queue logic: `core/appointments/queue.ts`.
Indexes: `clinic_id`; `patient_id`; (`clinic_id`,`scheduled_at`); `doctor_id`;
(`scheduled_at`,`reminder_sent_at`) for the reminder cron; UNIQUE
(`clinic_id`,`queue_session`,`queue_number`) — token uniqueness + assignment lookup
(NULLs distinct, so un-queued rows never collide).

**Per-line discounts** (`0138`/`0139`, docs/per-line-discount-plan.md): the CONSULTATION
as a line — `consultation_discount_type_id`/`_value` (taken off the fee before the
overall discount), `consultation_borne_by_id` (+ `consultation_split_type_id`/`_value`),
`consultation_discount_held` (pending/declined → counts as 0) — and **`bearing_version`**
int (CHECK 1|2, default 1). Version 1 = the whole discount has ONE bearer
(`discount_borne_by`), spread over the visit's doctors: every visit before 2026-11-06,
and they stay 1. Version 2 = each discount is a piece with its own bearer, a doctor-borne
piece charged to THAT line's doctor (`share-context.ts` → `computeBearingPieces`). The
bill reads every column whatever the version (on a version-1 visit they are 0). Every
NEW visit is saved as 2; an edit moves an old visit to 2 only when its discounts change.

**Who writes the held flags:** only `approvals.ts#applyApprovalGates`, from the
approval rows (still one per party per visit). Each discount is gated by the parties
that BEAR it — a clinic-borne line by the clinic's row, a doctor-borne one by its
doctor's — so approving one side releases its discounts and leaves the other's held.
`appointments.discount_status` stays the gate for the WHOLE-VISIT discount alone (every
bill reader already treats it that way); the visit summary the queue shows is derived
from the rows. A plan's discount (`discount_from_plan`) asks nobody.

### `visits` — shared; stores the AI note
`id`, `clinic_id` (`cascade`), `patient_id` (`cascade`), `appointment_id` → appts
(`set null`), `doctor_id` → users (`set null`), `module`, `status` (→ `visit_statuses`, default
draft — **AI notes are draft until a doctor approves**), `transcript` (raw Whisper),
`note` jsonb (module-shaped, doctor's approved version), `ai_draft` jsonb (frozen
original for the accuracy flywheel), `audio_key` (storage key), `visit_date`,
`approved_at`, `approved_by` → users (`set null`), timestamps.
`treating_doctor_id` → users (`set null`) — whose patient the note is for (`0150`,
ADR-038): the appointment's doctor, the doctor chosen, or the author (`doctor_id`);
NULL on notes before 2026-11-14. `review_note` — why the treating doctor sent it back
(`returned`). `pending_chart` jsonb (`0151`) — the chart change a `pending_approval`
note proposes, applied only on approval and validated against the module's chart shape.
`appointment_id` is set on notes started from an appointment since 2026-11-14; older
notes are matched to one by patient + clinic day when listed, never rewritten.
`edited_at`, `edited_by` → users (`set null`) (`0157`, 2026-11-19) — the last edit of a
SAVED note (`clinical:edit`); NULL = never edited. `ai_draft` is never touched by an edit.
Indexes: `clinic_id`; `patient_id`; (`clinic_id`,`visit_date`); `appointment_id`.

### `clinical_note_versions` — a saved note's earlier texts (`0157`, 2026-11-19)
`id`, `clinic_id` (`cascade`), `visit_id` → visits (`cascade`), `note` jsonb (the text
until this edit), `edited_by` → users (`set null`), `edited_by_name` (snapshot),
`edited_at`. Append-only: one row per edit, nothing updates or deletes it; no soft-delete
columns of its own — it is read through its visit (`notDeleted(visits)`) and leaves only
with a purged visit. Index (`clinic_id`,`visit_id`,`edited_at`). `core/clinical/note-edit.ts`.

### `recalls` — recall engine reads/advances these
`id`, `clinic_id` (`cascade`), `patient_id` (`cascade`), `source_visit_id` → visits
(`set null`), `module`, `reason` (e.g. "6-month cleaning"), `due_at`, `status`
(→ `recall_statuses`, default pending), `sent_at`, timestamps.
Indexes: `clinic_id`; `patient_id`; (`clinic_id`,`due_at`); `status`.

### `whatsapp_messages` — inbound + outbound log
`id`, `clinic_id` → clinics (`cascade`, **nullable**), `patient_id` → patients (`set
null`, **nullable** — an unknown inbound number may be unattributed), `direction`
(→ `whatsapp_directions`), `phone`, `status` (→ `whatsapp_statuses`, default queued), `template_name` (AiSensy
campaign), `body` (preview text), `media_url`, `external_id` (provider id for
receipts), `error`, `payload` jsonb (raw), timestamps. Every send is recorded first
so nothing is lost when the provider is unconfigured; also the source for the
receptionist WhatsApp queue and inbound reschedule. Inbound rows are written by ONE
pipeline (`core/integrations/whatsapp/inbound.ts`) shared by both provider webhooks;
only the sender-resolution differs, because AiSensy has a single number for every
clinic (cross-tenant lookup, `unscoped`) while the Cloud API gives each clinic its
own (scoped to the routed clinic).
Indexes: `clinic_id`; `patient_id`; `phone`; (`clinic_id`,`created_at`);
`external_id`.

### `doctor_leaves` — leave / vacation
`id`, `clinic_id` → clinics (`cascade`), `doctor_id` → users (`cascade`),
`start_date` date, `end_date` date (inclusive; single day sets both equal),
`reason`, `created_at`. Set by receptionist/clinic admin; creating a leave cancels
the doctor's appointments in range and blocks new bookings on those days.
Indexes: `clinic_id`; (`doctor_id`,`start_date`,`end_date`) for the booking guard.

### `activity_logs` — audit / activity trail
`id`, `clinic_id` → clinics (`cascade`, **nullable** — NULL for pure super-admin
actions), `actor_user_id` → users (`set null`, **nullable**), `actor_name`
(snapshot, so the row survives the user being renamed/deleted), `actor_role`
(snapshot), `action` (free-text: create/update/delete/login/view/status),
`entity` (patient/appointment/staff/clinic/settings/session/leave), `entity_id`
(uuid, nullable), `summary` (human line), `metadata` jsonb, `created_at`. Records
**all clinic-staff actions + logins + record views**, plus **patient WhatsApp
self-service** (`core/audit/log.ts#logPatientAction`) — a booking, reschedule or
cancellation the patient made themselves. Those rows carry `actor_user_id` NULL and
`actor_role = 'patient'`, which is legitimate precisely because that column is a text
SNAPSHOT rather than an FK into `user_roles`; the patient is identified by id in
`metadata`, never by name in `actor_name` (§10). Access is PERMISSION-based
(not time-based): the super admin grants each clinic a set of visible ACTION
categories via `clinics.log_access` (see `core/audit/access.ts`, which holds TWO
role lists on purpose: `CLINIC_LOG_STAFF_ROLES` populates the employee picker, which
lists people, while `CLINIC_LOG_ROLES` adds `patient` and filters rows); the clinic admin
(`/clinic/logs`) sees only those categories for their own clinic, and no log page
at all when `log_access` is empty. The super admin (`/admin/logs`) always sees
everything across clinics. Both pages default to TODAY with date-range + employee
filters (+ clinic filter for the super admin). Written via best-effort
`logActivity`/`logActivityAs` (never throws/blocks); views come from a client
`ViewLogger` (avoids prefetch phantom logs). A view is written by ONE statement
(`INSERT … SELECT … WHERE NOT EXISTS`) that both de-duplicates within
`VIEW_DEDUPE_MINUTES` and inserts — see ADR-023, and note the `IS NOT DISTINCT FROM`
trap recorded there before touching it. **Retention:** append-only under ADR-006, so
`company_settings.activity_log_retention_days` bounds it (0 = keep everything, the
default; 90-day floor on anything set), pruned nightly by `GET /api/cron/log-retention`
— the only hard delete in the audit path.
Indexes: (`clinic_id`,`created_at`); (`created_at`); `actor_user_id`; partial
(`actor_user_id`,`entity`,`entity_id`,`created_at` desc) `WHERE action = 'view'` — the
dedupe lookup, which runs on every record open and was previously unindexed
(migration `0081`).

### `procedures` — priced services (Sales feature, phase 1)
`id`, `clinic_id` → clinics (`cascade`), `name`, `price` int (whole PKR),
`module` (free-text specialty tag), `is_active` bool (default true; inactive =
hidden from booking, kept for history), timestamps. CORE + specialty-agnostic —
each clinic manages its own list; the specialty MODULE only supplies suggested
defaults (`ModuleDefinition.procedureTemplates`, imported via
`config/modules.ts#procedureTemplatesFor`). CRUD by clinic admin OR receptionist
(`app/reception/procedure-actions.ts`), audit-logged, gated by the `sales`
feature (`core/lib/features.ts`). Indexes: `clinic_id`; (`clinic_id`,`is_active`).

**Clinic offers** (migration `0117`): `offer_type_id` (→ `discount_types`, default
amount), `offer_value` int (0 = no offer; CHECK ≤ 100 when percent),
`offer_starts_on` / `offer_ends_on` date (inclusive VISIT dates; the form REQUIRES a start date —
the column stays nullable only for the "from now" rule in code; NULL end = "No end
date"; CHECK end ≥ start). A discount the clinic gives EVERY patient
on that procedure — rules in `core/appointments/procedure-offer.ts` (pure, shared by the
booking form's preview and the server). **It is applied only by the server**, at
booking, as the line's `appointment_procedures.discount_*` (`applyClinicOffers`), which
DISCARDS any line discount the browser sends; an edit keeps each existing line's
discount, so changing or ending an offer never re-prices a visit already booked.
**An offer never needs approval; a patient discount still does** — approval measures
`share-context#patientDiscount` (the appointment-level discount alone), not gross − net,
which would count offers. So since `0117` a line discount on a booked visit IS a clinic
offer, and the invoice, receipt and appointment page print it as one. **Doctor shares
take an offer in proportion** (owner's call, 2026-10-11): a line's share base is its
price AFTER its offer (`share-context.ts`), so a 10% share of a Rs 1,000 procedure under
a 10% offer is Rs 90 and the clinic keeps Rs 810. `discount_borne_by` then places only
the PATIENT discount — it used to place the offer too, so the same visit could earn the
doctor Rs 100, Rs 90 or nothing depending on that field.

**Offer bearer** (`0138`): `offer_borne_by_id` (default **proportional** = the rule
above) + `offer_split_type_id`/`_value`, snapshotted onto the line with the offer by
`applyClinicOffers`. Clinic / doctor / split make the offer a bearing piece instead,
with the share worked out on the full price — read only on a version-2 visit. Set from
the price list's offer dialog (Procedures only); a Service's offer is always stored as
the default, which on a line with no doctor share is the clinic's.

### `appointment_procedures` — appointment line items (Sales feature, phase 2)
`id`, `clinic_id` → clinics (`cascade`), `appointment_id` → appointments
(`cascade`), `procedure_id` → procedures (`set null`), `name` + `unit_price`
(**snapshots** — catalog edits never rewrite past appointments; since `0140` an edit
keeps the booked price rather than re-reading the list), `list_price` int nullable
(`0140`, docs/line-price-plan.md: the price-list amount at FIRST booking — `unit_price`
is what was CHARGED and the desk may change it on a procedure or service; NULL on older
lines and one-off charges = "same as unit_price"; read by the Price changes report and
the "list Rs …" hint; a changed price is not a discount and asks no approval), `quantity`
(user-set in the booking form, ≥ 1), `discount_type` (free-text, default 'amount')
+ `discount_value` int (default 0) — an **optional per-line discount** applied to
THIS line's gross (`unit_price×quantity`) BEFORE the appointment-level discount —
and `created_at`. The bill is **layered**: each line is discounted first (`lineNet
= gross − line discount`), summed with the consultation fee into a **subtotal**,
then the appointment's own discount applies to that subtotal. **Since `0138` the line's
`discount_*` is its clinic offer** and the line carries its own PATIENT discount after
it: `patient_discount_type_id`/`_value`, borne by `discount_borne_by_id` (+
`discount_split_type_id`/`_value`; CHECK never "proportional"), `discount_from_plan`, and
`patient_discount_held` (`0139`; pending/declined → 0 in the bill). Plus the offer's
`offer_borne_by_id` (+ split) snapshot. A service or doctorless line stores its bearers
as the clinic's. One write path (`procedures.ts#saveAppointmentProcedures`). ONE formula does this
(ADR-015): `core/appointments/fee.ts#billFromTotals`, with `computeBill` (from lines)
and `computeSaleAmounts` (for the ledger snapshot) as projections of it. To keep the
many callers a single fast aggregate (not N queries), the same formula is expressed in
SQL by `procedures.ts#procedureRowNetSql` (per line) and
`bill-sql.ts#appointmentNetSql` (per appointment) — bound to the TS by
`scripts/test-bill-parity.ts`, which asserts they agree to the rupee, so the two can
no longer drift.

**How those inputs are OBTAINED is a parameter (ADR-030).** `appointmentProceduresNetSql`
/ `appointmentProceduresGrossSql` are correlated — right for one appointment or one page
— while **`procedureTotals(clinicId)` pre-aggregates the lines for a whole clinic in a
single pass** and is LEFT JOINed instead by anything aggregating or filtering across
many appointments (dashboard KPIs, receivables, the invoice register, the discounts
report, the nightly reconcile). The bill names its subtotal three times and Postgres
re-executes a scalar subquery for each mention, so the correlated form cost 279 subplan
executions over 134 rows on the dashboard, and nine sub-SELECTs per row in the
receivables report — one of them in a non-sargable WHERE. Same formula either way; the
parity test asserts the two agree, including on appointments with no lines at all. The
correlated `appointmentProceduresNetSql` / `appointmentProceduresGrossSql` helpers
used by both appointment lists, the WhatsApp confirmation + reschedule quote, the
sales ledger, and the report's per-procedure breakdown. Saved on create/edit via
`saveAppointmentProcedures` (replace-all, `{procedureId, quantity, discountType,
discountValue}[]`, clinic-scoped); `getAppointmentProcedureItems` reads the snapshots
back for the edit-form prefill and the read-only bill. Indexes: `appointment_id`;
`clinic_id`; `procedure_id`.

### `sales` — realised-revenue ledger (Sales feature, phase 3)
> **Since 2026-10-13 (ADR-035, migration `0124`) the model below is superseded in two
> ways:** rows are ONE PER DAY a visit's collected total moved (derived from its
> payment ledger by `core/sales/money-days.ts`), dated when the money arrived, and they
> exist whatever the visit's status — `appointment_id` is no longer unique. The same
> holds for `sale_shares`. Count visits with `count(distinct appointment_id)`.
`id`, `clinic_id` → clinics (`cascade`), `appointment_id` → appointments
(`cascade`, **UNIQUE** — one sale per appointment), `doctor_id` → users (`set
null`), `doctor_name` (**snapshot**, survives the doctor being renamed/deleted),
`gross_amount` / `discount_amount` / `net_amount` (int PKR, **snapshots** computed
via `computeSaleAmounts` = fee + procedures − discount; `gross` is the TRUE
pre-discount figure, so `gross − discount = net` always holds), `occurred_at`
(= the appointment's `scheduled_at`; drives the report's time buckets),
`created_at`. One row per **completed** appointment, written by
`core/sales/ledger.ts`: `recordSaleForAppointment` (upsert on the completion hook
in `setAppointmentStatus`, and re-snapshot when a completed appointment is edited),
`voidSaleForAppointment` (delete when it leaves "completed"),
`backfillClinicSales` (idempotent; run when the super admin first enables the
`sales` feature, in `admin/actions.ts#updateClinic`). The sale and its sibling derived
ledgers are written in ONE transaction, joined to the completion event so they cannot
disagree with the appointment (ADR-016); on the payment path the write stays
best-effort so a ledger hiccup never blocks taking money, and the nightly
`reconcile` cron (`core/sales/reconcile.ts`) re-derives any drift. The report (`core/sales/report.ts`,
`/clinic/sales`) reads this table: summary, per-doctor + per-procedure breakdown,
and a bucketed net-sales-over-time chart, filterable by period / custom range /
doctor. Gated by the `sales` feature; clinic-scoped. Indexes: UNIQUE
`appointment_id`; (`clinic_id`,`occurred_at`) for the range scan; `doctor_id`.

### `sale_shares` — per-doctor share ledger (revenue-share, phase 4)
`id`, `clinic_id` → clinics (`cascade`), `appointment_id` → appointments
(`cascade`), `doctor_id` → users (`set null`), `doctor_name` (**snapshot**),
`share_amount` int (PKR), `occurred_at` (= the appointment's `scheduled_at`),
`created_at`. One row per DOCTOR who earned a positive
share on a **completed** appointment — the CLINIC's cut is derived (sale net − Σ
these rows), so there is no clinic row. Snapshotted at completion via
`core/appointments/shares.ts#computeShare` on the **approval-gated** net, so later
rate/discount edits never rewrite history. Written by `core/sales/share-ledger.ts`,
folded into `recordSaleForAppointment` / `voidSaleForAppointment` /
`backfillClinicSales` so it stays in lockstep with the `sales` ledger (recording
REPLACES all rows for the appointment; a multi-doctor visit yields several).
**Inert** when no doctor has a share % (no rows). Earnings and payments are an
AMOUNT-based running balance (Phase 7 — no per-share paid flag). Indexes:
(`appointment_id`); (`clinic_id`,`occurred_at`); (`clinic_id`,`doctor_id`).

### `doctor_payouts` — doctor payments (revenue-share, phase 6-7)
`id`, `clinic_id` → clinics (`cascade`), `doctor_id` → users (`set null`),
`doctor_name` (**snapshot**), `amount` int (PKR), `method` (free-text —
cash/bank/cheque/other), `reference` (txn/cheque no.), `period_start` /
`period_end` date (optional; a period the payment covers), `note`, `created_by`
uuid (no FK) + `created_by_name` snapshot, `created_at`. One row per PAYMENT: an
AMOUNT-based running balance (Phase 7) — Earned = Σ `sale_shares.share_amount`
(lifetime), Paid = Σ these `amount`s, Outstanding = the difference. A payment is an
**arbitrary amount** (partial allowed), validated `0 < amount ≤ outstanding` by
`core/sales/payouts.ts#recordPayout`; `voidPayout` deletes the row → the balance
rises again. Clinic admin records/reverses from `/clinic/shares` (scoped to a
doctor) + prints a statement (`/clinic/shares/statement`); a doctor sees their own
read-only. Indexes: (`clinic_id`,`doctor_id`); (`clinic_id`,`created_at`).

### `discount_settlements` — doctor↔clinic discount bearing (discount-bearing, phase 1)
`id`, `clinic_id` → clinics (`cascade`), `appointment_id` → appointments (`cascade`),
`party` ('clinic' | 'doctor'), `doctor_id` → users (`set null`; NULL for the clinic
row), `doctor_name` (**snapshot**), `gross_share` int (party's pre-discount cut,
reference), `settlement_amount` int (**signed** balance adjustment; − = the party
bears a loss / a doctor may go into deficit), `occurred_at` (= scheduled_at),
`created_at`. One snapshot row per PARTY per completed appointment carrying an
effective discount. Captures the approved policy — whoever bears a discount absorbs it
fully (no spillover), computed as a **zero-sum transfer** on the NET bill + gross
shares (collection-independent), so Σ settlement = 0 and totals converge to make-whole
as the patient pays. Pure math in `core/appointments/discount-bearing.ts#computeBearing`;
written replace-all-per-appointment on the completion/edit/approval hooks (like
`sale_shares`). See `docs/discount-bearing-plan.md` §3. **Since 2026-12-12 every doctor
with a share on a discounted visit gets a row, even at `settlement_amount` 0** — a
split at the doctor's own share % costs them exactly what the share on the discounted
bill already took off, and the row's `gross_share` is the only record of their share
before the discount (the By visit card reads it). The clinic row is still written only
when non-zero. Readers sum, so a 0 row changes no total. **A doctor's settlement is
worked out from the share ledger's own rounding** (version-2 visits, 2026-12-12):
target (share before discount − what they bear) − Math.round(gross cut × net ÷ gross),
so their share rows + settlement always meet the target; the bearing math's largest-
remainder split had left a doctor a rupee up on a cut at 50 paisa. Indexes: (`appointment_id`);
(`clinic_id`,`occurred_at`); (`clinic_id`,`doctor_id`).

### `doctor_settlement_actions` — waives / repayments / write-offs (discount-bearing, phase 1)
`id`, `clinic_id` → clinics (`cascade`), `doctor_id` → users (`set null`),
`doctor_name` (**snapshot**), `appointment_id` → appointments (`set null`; NULL for a
standalone repayment/write-off), `line_ref` (procedure id | 'consultation' | NULL =
whole visit), `kind` ('doctor_waive' | 'clinic_waive' | 'repayment' | 'write_off' |
'reversal'), `amount` int (positive PKR; effect from `kind`), `reverses_id` (self-ref,
no FK — the row a reversal undoes), `note`, `created_by(+name)` snapshot, `occurred_at`,
`created_at`. The manual money moves on a doctor's share balance: a doctor forgoes his
own share (`doctor_waive`, by self-identity), the clinic forgives a deficit
(`clinic_waive`, a clinic cost) / records a doctor→clinic `repayment` / `write_off`, or
reverses any (`reversal`). Clinic-side kinds need the **`share_waive`** permission.
Indexes: (`clinic_id`,`doctor_id`); (`clinic_id`,`occurred_at`); (`appointment_id`);
**partial UNIQUE** (`appointment_id`,`line_ref`) `WHERE kind='doctor_waive' AND line_ref
IS NOT NULL AND appointment_id IS NOT NULL` — at most one per-line waive per line, so a
double-waive race can't create duplicates (migration `0042`).

### `patient_payments` — money in/out subledger (Finance, phase 1)
`id`, `clinic_id` → clinics (`cascade`), `patient_id` → patients (`cascade`),
`appointment_id` → appointments (`set null`; NULL = an unallocated **advance**),
`kind` (`payment` | `advance` | `advance_applied` | `refund`), `amount` int (PKR,
positive; sign from `kind`), `method` (cash/bank/cheque/other — the vocabulary is
declared ONCE in `core/finance/payment-methods.ts` and shared by every form, filter,
zod schema and the day-book grouping; the five `method` columns
[`patient_payments`, `expenses`, `doctor_payouts`, `clinic_payments`,
`company_expenses`] all use it. `imported_transactions.method` deliberately does NOT —
it archives whatever the clinic’s previous system wrote), `reference`, `note`,
`reverses_id` (nullable, self-ref for a void/refund), `occurred_at`, `created_by(+name)`
snapshot, soft-delete, timestamps. Collected on a visit = Σ(payment +
advance_applied) for that appointment; patient **credit** = Σadvance −
Σadvance_applied − Σrefund(unallocated). A void is a soft-delete; the
`appointments.amount_collected` cache is recomputed from the live ledger after every
change (no drift). See `core/billing/*`. Indexes: (`clinic_id`,`patient_id`);
(`appointment_id`); (`clinic_id`,`occurred_at`); partial trash index.

### `invoices` — numbered visit invoices (Finance, phase 1)
`id`, `clinic_id` → clinics (`cascade`), `appointment_id` → appointments (`cascade`),
`patient_id` → patients (`cascade`), `invoice_no` int (per-clinic sequence),
`issued_at`, `issued_by(+name)` snapshot, `note`, soft-delete. One LIVE invoice per
appointment (partial unique on `appointment_id WHERE deleted_at IS NULL`); the number
is allocated by locking the clinic row (`FOR UPDATE`) and bumping
`clinics.next_invoice_no`, shown with `clinics.invoice_prefix`. The bill amount is
NOT stored — derived from `computeBill` at render (thermal/A5/A4 print), the same
formula the lists aggregate in SQL. See
`core/billing/invoice.ts`. **Issued automatically** (migration `0118`, owner's call
2026-10-12): at booking for a staff booking, and when the front desk CONFIRMS a
WhatsApp request (`applyAppointmentStatus` → `autoIssueInvoice`) — never when the
patient merely sends one, so declined requests use up no numbers. Sales-feature clinics
only; best-effort, the manual "Create invoice #" button remains. **`voided_at` /
`void_reason`**: a cancelled or no-show visit's invoice is VOID — kept in the register,
marked, out of the total billed, its number never reused — and bringing the visit back
clears it, restoring the SAME number (`setInvoicesVoid`, on the status change's own
transaction; leave cancellations too). The RCP receipt number is unchanged: still
allocated at the first payment. **Every payment is held against an invoice number:**
taking a payment or applying an advance on a visit with no invoice issues one
(`recordPayment` / `applyAdvance` → `autoIssueInvoice`; born void for a cancelled or
no-show visit), and migration `0119` numbered the visits that had taken money before
`0118`, continuing each clinic's sequence for the year and never reusing a number. The
payments ledger, its CSV and the printed receipt show the invoice number, and the
ledger searches by it. **`voided_by` / `voided_by_name`** (migration `0120`): set only when a
PERSON deleted the invoice from the Invoices page (`core/billing/invoice-delete.ts`,
password-confirmed, refused while money is held; it also cancels the visit without
messaging the patient). A deleted invoice stays on the register marked Deleted with
who/when/why, and — unlike the automatic void of a cancellation — is NOT restored when
its visit is brought back (`setInvoicesVoid` skips rows with `voided_by` set). Indexes: unique(`clinic_id`,`invoice_no`);
(`clinic_id`,`issued_at`); (`patient_id`).

### `appointment_discount_approvals` — discount sign-off (revenue-share, phase 3)
`id`, `clinic_id` → clinics (`cascade`), `appointment_id` → appointments
(`cascade`), `approver_kind` ('clinic' | 'doctor'), `approver_doctor_id` → users (`cascade`; the
affected doctor for a 'doctor' row, NULL for a 'clinic' row),
`status` ('pending'|'approved'|'rejected', default pending),
`decided_by` uuid (no FK — users are soft-deleted) + `decided_by_name` snapshot +
`decided_at`, `note`, timestamps. One row per party (the clinic and/or each affected
doctor) that must sign off before an appointment's discount applies. Rows are
(re)generated on every discount/borne-by/procedures change by
`core/appointments/approvals.ts#syncDiscountApprovals`, which reads
`users.notes_need_approval` (default **true**, `0150`, ADR-038) — a note someone else
writes for this doctor's patient waits for this doctor; the clinic admin's per-doctor switch.
`clinics.discount_needs_approval` (clinic side) and `users.discount_needs_approval`
(each affected doctor) to decide who is required; the appointment's
`discount_status` is derived from the rows. A doctor decides only their own row; a
'clinic' row needs the `discount_approval` permission. With all switches off + borne
= clinic, no rows are made → status 'none' → the discount just applies (behaviour
unchanged). Indexes: (`appointment_id`); (`clinic_id`,`status`);
(`approver_doctor_id`,`status`).

### `import_batches.undo_data` — what an import CHANGED (owner, 2026-12-13, `0172`)
jsonb, null for an import that only ADDS rows (those undo by soft-deleting the batch's
rows). The doctor shares imports (`doctor_shares`, `doctor_procedure_shares`) change
doctors already at the clinic instead, so each batch keeps, per row, `{kind: "doctor" |
"procedure_share", doctorId, procedureId?, before, after}` (`before` null = there was no
override). Undo puts `before` back only where the value still equals `after` — a share
edited by hand since is left alone — and removes an override the import created
(`doctor_procedure_shares` is a settings table the share editor itself replaces
outright). `core/admin/import/doctor-shares.ts#undoShareBatch`.

### `import_ai_runs` — AI-prepared import files (owner, 2026-12-13, `0171`)
One row per upload on the Import page's **Prepare files with AI** card: the super admin
or the clinic's account manager uploads what a new clinic handed over (PDF, CSV, XLSX,
photos) and the AI turns it into Import templates. **Writes no clinic data.** `id`,
`clinic_id` → clinics (cascade), `status` → `import_ai_run_statuses`, `files` jsonb
(`{name, size, type, key}` — `key` is the source's storage key and is set to null, with
the file deleted, as soon as the run ends, success or not), `outputs` jsonb (one per kind
found: `{entity, key, rows, errors, duplicates, warnings}`, `key` = the prepared CSV
under `STORAGE_DIR/<clinic>/import-ai/`), `clinic_details` jsonb (the clinic's own
name/phone/address… if the files printed them — shown, never applied), `notes` jsonb
(what the reading could not use), `error`, `input_tokens`/`output_tokens` (the calls are
also metered into `ai_usage`, with `ai_usage.import_run_id` = the run — `0173`; set means
the company's onboarding cost, so every serving-cost read filters it out; no FK, so a
deleted run can never move its cost back onto the clinic), `created_by`/`created_by_name`, `created_at`,
`started_at`, `finished_at`, soft-delete. A run still `queued`/`running` 30 minutes after
it was made is marked failed when the list is next read; a run older than 30 days, or
deleted, loses its files for good (the row is soft-deleted, so who prepared what stays).
Index (`clinic_id`, `created_at`). `core/admin/import/ai-prepare.ts`.

### `imported_transactions` — read-only financial-history archive (financial-archive-plan.md)
A clinic migrating off its old PMS uploads its old **bills / receipts / expenses /
doctor-payouts** as per-transaction rows so the past is searchable inside FlexicaAI forever.
**READ-ONLY archive — NEVER joined by a live report.** FlexicaAI's money
(sales/shares/receivables/P&L) is DERIVED from completed appointments; these rows never
happened *in FlexicaAI*, so they must not enter those ledgers (a separate table, not an
`imported` flag, makes exclusion the default). ONE generic table with a `type`
discriminator (not five per-entity tables): `id`, `clinic_id` → clinics (cascade), `type`
(free text — 'invoice'|'payment'|'refund'|'expense'|'doctor_payout'), `txn_date` date
(as given, nullable → a warning), `amount` int (PKR, **always positive**; `type` carries
direction — money in = payment, out to a patient = refund, expense/payout = out),
`patient_id` → patients (set null; matched by old-ref → phone → exact name, else archived
UNLINKED) + `patient_name`/`external_patient_ref` snapshots, `doctor_id` → users (set
null; matched by name) + `doctor_name` snapshot, `description`/`reference`/`method`, `raw`
jsonb (**the ENTIRE original row verbatim** — nothing lost, a future specialised report
recoverable without re-import), `import_batch_id` (undo group, no FK), soft-delete,
timestamps. Uploaded ADMIN-side (owner/super-admin/account-manager) via the clinic-detail
importer (`/admin/clinics/[id]/import`, gated by `import:create` + assignment scope),
reusing the whole import machinery (parse → map → dry-run preview **with a reconciliation
totals footer** → batch commit → undo). The clinic gets a READ-ONLY viewer
(`/clinic/history`, gated by the `sales` feature + `billing:view`) with a "Historical —
read-only" banner + type/period/text filters + CSV; `core/finance/imported-history.ts` is
the ONLY reader. The one sanctioned bridge to live data: an **opt-in** (default off) toggle
on the payments commit **SETS** (never adds) each affected patient's
`patients.opening_balance` = max(0, Σ imported invoices − Σ payments + Σ refunds), so the
flat and derived dues paths can't stack. Indexes: (`clinic_id`,`type`,`txn_date`);
`patient_id`; `doctor_id`; `import_batch_id`; pg_trgm on `patient_name`/`doctor_name`;
(`clinic_id`,`reference`); partial trash index. (Migration `0074`.)

### `cash_counts` + `cash_transfers` — the petty-cash drawer (petty-cash-plan.md)

The shared front-desk drawer, reconciled at each handover. **These two tables are NOT a
cash ledger and must never become one.** Every cash movement is already recorded — a
cash patient payment, a cash refund, a cash expense, a cash doctor payout — so
`core/finance/petty-cash.ts` READS those and stores only the two facts they cannot
know: what was physically counted, and cash that left the drawer without being a cost.
A second place to type "paid 500 for gloves" would make the day book, the P&L and the
drawer disagree with nothing to arbitrate between them (ADR-015).

**`cash_counts`** — one handover. `id`, `clinic_id` → clinics (`cascade`), `counted_at`,
`counted_total` int (what was in the box), `expected_total` int **nullable**,
`variance` int **nullable and SIGNED**, `note`, `counted_by` uuid (no FK) +
`counted_by_name` snapshot, soft-delete, timestamps. Expected and variance are
**snapshots** — back-dating a cash expense into a counted window must not rewrite a
number somebody signed off — and are NULL on the FIRST count, which is the opening
float: "I do not know what was in the box to begin with" is not "the box was empty",
and printing 0 for it is a lie a reader cannot detect. `counted_total` IS editable and
the variance is then re-derived from the FROZEN `expected_total`.

**`cash_transfers`** — money out of the drawer that is not a cost. `id`, `clinic_id`
(`cascade`), `kind` (→ `cash_transfer_kinds`), `amount` int (**always positive**; the
direction comes from `kind`), `occurred_at`, `reference`, `note`, `created_by` +
`created_by_name` snapshot, soft-delete, timestamps. Banking the takings and topping
the drawer up move money between the clinic's own pockets, so they reach the drawer and
never the P&L.

**The formula lives in ONE place** (`getDrawerState`): `expected = the last count's
COUNTED total + cash in − cash out ± transfers`. Carrying the previous EXPECTED total
forward would let one bad Tuesday poison every figure after it; re-basing on what was
actually counted absorbs a shortfall at the handover where it was seen and explained.

**Every source is bounded by `created_at`, never `occurred_at`/`incurred_on`.** The day
book asks "what happened on this DAY"; a drawer asks "what has happened since I last
counted", and the honest test is whether the previous count could have SEEN the row.
`incurred_on` is a DATE with no time in it, so using it put every same-day cash expense
in BOTH windows — with two shifts on one day, the evening showed a shortfall equal to
the morning's spending, every day. Caught by `scripts/test-petty-cash.ts` on its first
run.

**ACL: `cash`** (view/create, no delete — a count is an assertion about a moment, and
the way to correct one is to count again). Gated by the `finance` feature. Clinic admin
may modify any entry; everyone else only their own, enforced in the WHERE clause
(`onlyOwnedBy`), while everyone with `cash:view` SEES every entry — a drawer is shared,
and a history with rows missing cannot be reconciled against the box.

### Where an expense was TYPED — `expenses.from_drawer`

`expenses` gained `from_drawer` (bool, NOT NULL, default false) — recorded at the
petty-cash drawer ("Paid for something") rather than on the Expenses screen. **It
changes nothing about what the row means**: an ordinary cash expense, in the P&L, in
Expenses, in every report, none of which know the column exists. It exists so the
drawer history can list the page's OWN records: an expense typed at the drawer is one,
an expense typed in Expenses is not, and nothing else distinguishes them (both cash,
both can be uncategorised, both can carry only a note). `updateExpense` deliberately
does NOT write it — where a row was first typed is a fact about the past, and editing
it later must not rewrite that.

---

## 3b. Super-admin control plane & Owner Finance

Company-side tables — how FlexicaAI runs its business (bill clinics, track its own
cost/profit). Some carry `clinic_id` (a tenant reference the super admin reads
cross-tenant via `unscoped`); several are **company-level (no `clinic_id`)** — FlexicaAI's
own data, which the tenant guard therefore ignores. See `docs/super-admin-plan.md`,
`docs/finance-plan.md` and `docs/owner-finance-plan.md`.

**Clinic/user columns added by this layer** (not new tables): `clinics` gained
subscription **billing** (`monthly_price`, `billing_cycle` = the package
monthly/2m/quarter/half/annual, `grace_days`, `payment_reminder_days` [days before the
paid-through date to show a "payment coming up" heads-up, default 5], lifecycle dates
`trial_start_at` / `trial_ends_at` / `activated_at` [= subscription/active start] +
`status` (a `trial` clinic is usable until `trial_ends_at` and is NOT billed —
`computeClinicBalance` returns `billingStatus: "trial"`; `activated_at` is written ONCE,
when it first becomes paid, and kept on a resume — ADR-039; `trial_notice_enabled`
[`0153`, default true] shows or hides the staff's "Free trial · ends …" pill, nothing else), `show_in_patient_app` [`0164`, default false — whether patients can find the clinic in the patient app at all; its doctors show only when this is on], invoice counter `next_invoice_no`/`invoice_prefix`/`invoice_paper`
[the size a print screen OPENS at] + `invoice_papers_enabled` [which sizes it OFFERS]),
**account-manager** `assigned_to` → users (self-ref FK) + `assigned_at` (when the
CURRENT assignment began — written ONLY through `accountManagerFields()`, which nulls
it whenever `assigned_to` is null; drives the clinic-side "your account manager is
now X" notice, and is deliberately NOT `updated_at`, which any clinic edit bumps), a
**payment-commitment** follow-up (`payment_commitment_at`/`_note`), a **health
follow-up / snooze** for churn/usage-flag alerts (`health_followup_at`/`_note` — a
future date parks the clinic under "Following up" on the Owner Overview instead of
nagging in the at-risk/usage-flag lists; `core/admin/health.ts`), and **owner
contact** (`owner_name`/`_email`/`_phone`, `city`, `country`). `users` gained
`deactivated_at` (NULL+inactive = suspended · set+inactive = deactivated),
`permissions` (admin `resource:action` slugs — a NULL list on a super_admin = the
`owner`), `prefix`, `avatar_key`, and the doctor revenue-share `%` columns.

### `clinic_payments` — clinic → FlexicaAI subscription payments
`id`, `clinic_id` → clinics (`cascade`), `amount` int (PKR, always positive),
`kind` (`payment` = money in / `refund` = money out / `credit` = non-cash goodwill;
sign for the balance + cash-collected math comes from this), `method`, `reference`,
`months_covered`, `note`, `occurred_at`, `recorded_by(+name)` snapshot, soft-delete,
timestamps, and **`invoice_id`** → clinic_invoices (`set null`, nullable; migration
`0142`) — the subscription invoice this money was for. It decides only which invoice
shows as paid; the balance never reads it (`computeClinicBalance` sums every payment,
linked or not). Set when a payment is recorded "for" an invoice, or later from the
payment history (`setPaymentInvoice`, same clinic + live invoice only). Payments made
before 0142 stay unlinked — nothing says which invoice they paid.
**`fee_amount`** int default 0 (migration `0152`) — how much of this money was for
one-time fees (`clinic_fees`), never for subscription months. Every subscription balance
(`computeClinicBalance` callers, `getClinicBalanceSummary`, `listDueClinics`, the payment
rating) reads `subscriptionShare` = amount − clamp(fee_amount); the P&L splits revenue
with `signedFeeShare`. Pure rules in `core/admin/clinic-fee-rules.ts`. A credit recorded
by hand always has `fee_amount` 0 (all subscription); only an invoice's discount credit
carries a fee share (0154, below).
**`discount_of_invoice_id`** uuid → `clinic_invoices` (set null; migration `0154`) — set
on the CREDIT an invoice's discount writes: `amount` = the discount, `fee_amount` = the
one-time fees' share of it (all of it for a fees-only discount, none for a
subscription-only one, else in proportion), so the subscription
balance AND the fees still owed both drop by what was forgiven. Written, changed and
voided only with its invoice (issue / edit / void / restore, `clinic-invoices.ts`); it
cannot be voided alone (`voidClinicPayment`) nor linked to an invoice as a payment
(`setPaymentInvoice`), and an invoice's open fees subtract it (`invoiceFeesOwed`).
Balance/status math in `core/admin/billing.ts` (advance/partial-payment,
`computeClinicBalance`); a refund subtracts from paid, a credit adds without cash.
Indexes: (`clinic_id`,`occurred_at`); partial `invoice_id` (not null); partial trash index.

### `announcements` — super-admin → clinic notices
`id`, `clinic_id` → clinics (`cascade`, **nullable** — NULL = broadcast to ALL
clinics, else targeted), `level` (info|warning), `title`, `body`, `active` bool,
`starts_at`/`ends_at` (optional window), `created_by(+name)`, timestamps, plus **`audience`** text[] (clinic role codes that
see it; **NULL = every staff member**, which is what every notice predating the column
carries) and **`batch_id`** uuid (groups the rows one post to SEVERAL clinics writes).
Shown in the clinic notice bar, filtered by the viewer's role in SQL.
The super-admin list pages over POSTS, not rows (`group by coalesce(batch_id, id)`),
and filters on state / level / clinic / audience / a date range that matches on WINDOW
OVERLAP — all pushed into SQL (ADR-024).
**Targeting stays one row per clinic** — `clinic_id` keeps its FK and the clinic-side
read is unchanged; `batch_id` exists so the admin screen shows that post as the single
thing it was, and so deactivating it is one click rather than one per clinic (which is
also why `countActiveAnnouncements` counts `distinct coalesce(batch_id, id)`).
`audience` is text rather than an FK into `user_roles`, like `clinics.log_access`: an
array cannot carry a per-element FK, and ADR-027's test does not apply — a bad code
produces no FIGURE, only an audience that matches nobody. Validated against
`CLINIC_STAFF_ROLES` at the action. (Migration `0106`.)
`core/admin/announcements.ts` (cross-clinic reads `unscoped`).

### `platform_cost_rates` — company serving-cost config (Owner Finance) · NO clinic_id
`id`, ESTIMATE rates `scribe_call_cost` (fallback) + `whatsapp_msg_cost`, METERED rates
`whisper_minute_cost` + `claude_input_cost`/`claude_output_cost` (per 1M tokens), all
`numeric` USD; `currency`, `usd_to_pkr` FX; **international-transaction bank TAX/charges**
(`tax_mode` 'itemized'|'total' + `foreign_txn_fee_pct` / `fed_pct` / `advance_tax_pct` /
`additional_tax_pct` and `total_tax_pct`, all `numeric` %, default 0) applied as a **%
markup on the PKR serving cost at report time** (ai_usage stays the raw provider cost).
Itemised effective % = fee + **(FED on the fee)** + advance + additional (FED is charged
on the fee, not the payment — so 16% FED on a 3% fee = 0.48%); or the single total.
Pure/client-safe math in `core/admin/cost-tax.ts#effectiveTaxPct`/`taxMultiplier`
(`FILER_TAX_DEFAULTS` = 3% fee · 16% FED · 5% advance ≈ 8.48%, pre-filled but editable);
`effective_from` (a NEW row per change = rate history; latest = current),
`created_by(+name)`, `created_at`. Drives `computeServingCost` + the dashboard serving-cost
KPI (`metrics.ts`). Index: `effective_from`. (Tax cols: migration `0077`.)

### `ai_usage` — precise AI metering (Owner Finance)
`id`, `clinic_id` → clinics (`cascade`), `visit_id` → visits (`set null`), `provider`
('whisper'|'claude'), `model`, `audio_seconds` (Whisper), `input_tokens`/`output_tokens`
(Claude), `cost_pkr` int (**snapshot** at record-time rates), `occurred_at`. One
whisper + one claude row per scribe run (`core/ai/usage.ts#recordScribeUsage`,
best-effort). `computeServingCost` sums these (falls back to the flat estimate for an
audio visit with no metered row). Indexes: (`clinic_id`,`occurred_at`); (`occurred_at`);
(`visit_id`).

### `company_expense_categories` + `company_expenses` — FlexicaAI's own opex · NO clinic_id
Company operating costs (payroll/rent/software/…). `company_expense_categories`:
`id`, `name`, `is_active`. `company_expenses`: `id`, `category_id` → categories
(`set null`), `amount` int, `incurred_on` date, `vendor`, `method`, `reference`,
`note`, `recurring` + `recurrence` + `next_run_on` (cron `GET /api/cron/company-expenses`),
`created_by(+name)`, **soft-delete**, timestamps. `core/admin/company-expenses.ts`.
Indexes: `incurred_on`; `category_id`; partial trash + recurring-due indexes.

### `clinic_invoices` — FlexicaAI → clinic subscription invoices (Owner Finance)
`id`, `clinic_id` → clinics (`cascade`), `invoice_no` int (**company-global**
sequence, allocated by locking `company_settings` + bumping its counter — distinct
from patient `invoices`), `period_start`/`period_end` date, **`due_on`** date (migration
`0142`: set at issue — typed, or the period start (else the issue day) + the clinic's
`grace_days`; back-filled the same way), `amount` int (BEFORE tax), **`tax_label` /
`tax_rate` numeric(5,2) / `tax_amount` int** (migration `0145`: the "Add tax" tick; NULL
rate = no tax; copied from the form, never read back from company settings, so a new
default cannot re-price an issued invoice; `tax_amount` = round(amount × rate%) via the
pure `invoiceTax`). **What the clinic owes = `amount + tax_amount`** — status, balance and
the "Invoiced" KPI all use that. **Known gap:** the company P&L (`pnl.ts`) counts every
`clinic_payments` row as collected revenue, so tax paid on an invoice shows as income
until the P&L separates it. `note`, `issued_at`,
`issued_by(+name)`, **`updated_at` / `updated_by(+name)`** (migration `0143`: last
correction; NULL = never edited — amount, period, due date and note can be edited under
`sub_invoices:edit`, never the clinic or the number; each edit is in the activity log
as old → new), **soft-delete** (a void keeps the number), `created_at`.
**Status is derived, never stored** (owner, 2026-11-11): paid = Σ live `clinic_payments`
with this `invoice_id` (refunds negative, credits count) → Paid / Partly paid / Unpaid,
plus Overdue once `due_on` has passed unpaid. Rules in the pure
`core/admin/invoice-status.ts`; the SQL twin (`invoicePaidSql` / `statusCondition` in
`clinic-invoices.ts`) is bound to it by `scripts/test-invoice-status.ts`.
**One-time fees on it** (migration `0152`): `fee_lines` jsonb `[{feeId, kind, label,
amount}]` (snapshot as billed, read back through zod) and `fee_amount` int (their sum).
`amount` INCLUDES them, so status/balance/tax need no change; the subscription line is
`amount − fee_amount`, and an edit changes only that part. A fee counts as invoiced only
while a LIVE invoice's `fee_lines` names it.
**Discount** (migration `0154`, owner 2026-11-17): `discount_amount` int default 0 and
`discount_percent` numeric(5,2) (NULL = typed in rupees), and `discount_on` text default
'all' (migration `0155`: 'all' | 'subscription' | 'fees' — what a % is of, the most it
can be, and how its credit splits; `splitInvoiceDiscount`). Before tax, typed as % or
Rs; only the rupees are printed ("Discount on one-time fees − Rs 500"). `amount`
is stored AFTER it (tax is on the discounted amount; every total/status query
unchanged), so the subscription line before it is `amount − fee_amount +
discount_amount`. Each discount writes a credit to the clinic
(`clinic_payments.discount_of_invoice_id`, above) — the balance never reads invoices.
Printable A4 invoice (`/admin/finance/invoices/[id]/print`). `core/admin/clinic-invoices.ts`. Indexes:
unique `invoice_no`; `clinic_id`; `issued_at`; partial trash index.
**Numbering** (owner, 2026-11-18, migration `0156`): from **1001** — FA-INV-1001, 1002…
1999, 2000… (`company_settings.next_invoice_no` default 1001, lifted to 1001 where it was
lower; `issueClinicInvoice` never allocates below `FIRST_SUBSCRIPTION_INVOICE_NO`).
Invoices issued before keep their numbers.

### `clinic_fees` — one-time fees charged to a clinic (training, implementation…)
Migration `0152` (owner, 2026-11-17). `id`, `clinic_id` → clinics (`cascade`), `kind`
text (`training` / `implementation` / `data_migration` / `other` — app-level set
`FEE_KINDS`, not an enum), `description` (optional), `amount` int PKR, `charged_on` date,
`created_by(+name)` snapshot, soft-delete, `created_at`/`updated_at`. What is paid is
DERIVED: the clinic's fee money (Σ `clinic_payments.fee_amount`, signed) spread over its
fees oldest first (`allocateFeePayments`). A fee on a live invoice cannot be removed.
`core/admin/clinic-fees.ts`. Indexes: `clinic_id`; partial trash index.

### `company_settings` — singleton company config · NO clinic_id
`id`, `tax_label` + `tax_rate` (defaults the invoice "Add tax" tick starts from) +
**`province_tax`** jsonb (migration `0146`: `{ <ProvinceCode>: { label, rate } }` —
picking a clinic on an invoice fills "Add tax" from its province's entry, falling back to
`tax_label`/`tax_rate`; read through zod in `getCompanyInvoiceSettings`, unknown
provinces and bad entries dropped; seeded Punjab PRA 5%, Sindh SRB 3%, ICT FBR 5%, KP KPRA 5%,
Balochistan BRA 6%, AJK 5% as starting values for the owner to confirm; GB left empty) + `ntn` / `strn` (printed only on a subscription invoice that carries tax, and only when set; `0145`, full admins edit
them on `/admin/finance/invoices`), `next_invoice_no` + `invoice_prefix` (the `clinic_invoices` counter; prefix `FA-INV-` since `0144`, was the placeholder `KL-INV-` — the label is read-time, so issued invoices re-label too),
`support_phone` + `support_email` (the COMPANY's own contact, shown to a clinic with
no account manager — or whose manager has no number; data rather than a constant so
the number changes without a deploy),
`churn_inactive_days` (Overview churn threshold default, 21), `thin_margin_pct` (50) +
`spike_multiple` (3) + `spike_floor_pkr` (200) (the Overview anomaly-flag rules),
timestamps. One row, seeded lazily. `core/admin/company-settings.ts`. The Owner
Overview (`/admin/overview`, `core/admin/health.ts` + `metrics.ts` + `pnl.ts`) reads
these for churn-risk + usage/cost anomaly flags.

---

## 4. Notes

- **Inferred types** are exported from `schema.ts` (`Clinic`, `User`, `Patient`,
  `Appointment`, `Visit`, `Recall`, `WhatsappMessage`, `DoctorLeave`, …) — import
  those rather than redefining row shapes.
- **Slot validation** (leave + working hours + daily cap) is centralised in
  `core/appointments/availability.ts#checkDoctorSlot`; both booking and the WhatsApp
  reschedule use it, so the rules can't drift.
- **Timezone caveat (deploy):** availability, "tomorrow" (reminder), and day
  bounds use the **server's local timezone**. For a multi-region rollout
  (Pakistan vs GCC), pin each clinic to its own timezone.
- Migrations `0000`–`0043` applied; almost always additive (the one drop:
  `0038` removes `sale_shares.payout_id`, superseded by amount-based payouts).
  `0039` adds the Finance billing foundation — `patient_payments` + `invoices`
  tables, `appointments.amount_collected`, and clinic invoice settings
  (`invoice_paper` / `invoice_prefix` / `next_invoice_no`). `0040` adds `expenses`
  (soft-deletable) + `expense_categories`. See docs/finance-plan.md. `0041`
  (discount-bearing phase 1) adds the `discount_settlements` + `doctor_settlement_actions`
  tables and `appointments.discount_split_type` / `discount_split_value` /
  `discount_split_stale`. See docs/discount-bearing-plan.md. `0042` adds the partial
  unique index on `doctor_settlement_actions` (one per-line doctor_waive per line).
  `0043` adds `expenses.recurrence` ('monthly'|'weekly') + `expenses.next_run_on`
  date (+ a partial due-index) — the recurring-expense cron
  (`core/expenses/recurring.ts`, `GET /api/cron/expenses`) clones a recurring
  template into a plain expense each period and advances `next_run_on`.
  (`0017` adds `appointments.discount_type` / `discount_value`; `0018` adds
  `appointments.queue_session` / `queue_number` + the queue unique index; `0019`
  adds the `activity_logs` table; `0020` adds `clinics.log_access` and drops the
  now-unused `activity_logs.visible` — log access is permission-based, not
  time-based; `0021` adds the `procedures` table; `0022` adds `appointment_procedures`;
  `0023` adds the `sales` ledger table; `0024` adds
  `appointments.charge_consultation`; `0025` adds
  `appointment_procedures.discount_type` / `discount_value` for per-line discounts;
  `0026` adds the `manager` user_role value + `users.permissions` (per-user ACL);
  `0027` adds soft-delete columns (`deleted_at`/`deleted_by`/`delete_group`/
  `deleted_by_cascade`) to the 8 deletable tables + `clinics.trash_retention_days`,
  makes `users` username/email uniqueness partial (`WHERE deleted_at IS NULL`), and
  adds per-table partial trash indexes; `0028` adds `patients.reference`; `0029`
  adds the per-clinic WhatsApp sender columns (`whatsapp_phone_number_id` [partial
  unique] / `whatsapp_display_number` / `whatsapp_sender_name` / `whatsapp_signature`);
  `0030` drops the unused `whatsapp_notes` (per-event notes feature removed);
  `0031` adds `users.prefix` (name title — Dr/Mr/Miss…, shown as "Dr. Bilal Aziz");
  `0032` adds `users.avatar_key` (profile picture, served self-only via
  GET /api/me/avatar; the `/account` self-service settings page); `0033` adds the
  doctor revenue-share foundation — `users.consultation_share_pct` /
  `procedure_share_pct`, `appointments.discount_borne_by`,
  `appointment_procedures.doctor_id` (performing doctor), and the
  `doctor_procedure_shares` table (per-doctor per-procedure % overrides). See
  `docs/doctor-shares-plan.md`; split math in `core/appointments/shares.ts`, rate
  config in `core/appointments/share-config.ts`. `0034` adds the discount-approval
  switches `users.discount_needs_approval` (per doctor) + `clinics.discount_needs_approval`
  (per clinic). `0035` adds `appointments.discount_status` + the
  `appointment_discount_approvals` table (the discount approval workflow —
  `core/appointments/approvals.ts`). `0036` adds the `sale_shares` per-doctor share
  ledger (`core/sales/share-ledger.ts`). `0037` adds the `doctor_payouts` table +
  the `sale_shares.payout_id` FK (`core/sales/payouts.ts`) — completing the doctor
  revenue-share v1. `0038` (Phase 7) switches payouts to an AMOUNT-based running
  balance: drops `sale_shares.payout_id`, adds `doctor_payouts.method`/`reference`
  — arbitrary/partial payments + a printable statement.)
- Migrations **`0044`–`0063`** — the **super-admin control plane + Owner Finance**
  (see §3b; `docs/super-admin-plan.md`, `docs/owner-finance-plan.md`). Roughly:
  `0044`–`0053` build the super-admin panel — clinic subscription **billing**
  (`clinic_payments` + the `clinics` billing columns), **2FA/security**, the admin
  **ACL** (`users.permissions` admin slugs), clinic **capabilities**/features,
  owner **contact** columns, **impersonation**, company **metrics**, and
  **`announcements`** (`0053`). `0054` adds `clinics.payment_commitment_at/_note`;
  `0055` adds `clinics.assigned_to` (account manager, self-ref FK); `0056` adds
  `users.deactivated_at` (suspend vs deactivate). Owner Finance: `0057`
  `platform_cost_rates`; `0058` `company_expenses` + `company_expense_categories`;
  `0059` `company_settings` + `clinic_invoices`; `0060` `clinic_payments.kind`
  (payment/refund/credit → cash-aware collected); `0061` `ai_usage` + the metered
  Whisper/Claude rate columns on `platform_cost_rates`; `0062`
  `company_settings.churn_inactive_days`; `0063` `company_settings` anomaly-flag
  thresholds (`thin_margin_pct`/`spike_multiple`/`spike_floor_pkr`).
- Migration **`0069`** adds `clinics.health_followup_at`/`health_followup_note` —
  the Owner Overview churn/usage-flag follow-up (snooze). A future date moves the
  clinic to the "Following up" list and out of the at-risk/usage-flag alerts until
  it passes. `core/admin/health.ts` (`getClinicHealth` + `setHealthFollowup`).
- Migration **`0070`** adds `clinics.payment_notice_enabled` (bool, default true) —
  whether the SOFT payment-due/overdue reminder is shown to the clinic's own staff
  (a bottom pill in the workspace). Owner / super-admin / the account manager toggle
  it per clinic; it does not affect the super-admin dues dashboard or the hard
  `past_due` lock. `core/admin/billing.ts#setPaymentNoticeEnabled`, gated in
  `src/app/clinic/layout.tsx`.
- Migration **`0071`** adds `clinics.logo_key` (text, nullable) — the clinic's logo
  (opaque local-FS storage key, per-clinic `logo/` subdir; cap 1 MB, see
  `core/clinics/logo-limits.ts`). Uploaded by owner/super-admin/account-manager (clinic
  detail "Logo" card + optionally the new-clinic form); printed **as uploaded** at the
  top of invoices/receipts (a B&W/thermal printer renders it mono), inlined as a base64
  data URI for print reliability (`core/clinics/logo.ts#getClinicLogoDataUri`); the admin
  preview is served via `GET /api/admin/clinics/[id]/logo`. NULL = print nothing.
- Migration **`0072`** — patient-invoice numbers **reset per year**. Adds
  `clinics.invoice_year` (the year `next_invoice_no` belongs to) + `invoices.invoice_year`,
  and swaps the invoice unique index to (`clinic_id`,`invoice_year`,`invoice_no`) since the
  number restarts at 1 each January. Label is now `<invoice_prefix><YYYY>-<7-digit>` (e.g.
  `INV-2026-0000005`, `core/billing/invoice.ts#formatInvoiceNo`); allocation locks the
  clinic row and resets on a year rollover. Existing invoices backfilled (`invoice_year`
  from `issued_at`) and re-rendered in the new format. (Distinct from the company-side
  `clinic_invoices`, which keeps its own global numbering.)
- Migration **`0073`** — **payment-receipt numbering** (RCP series, distinct from
  invoices). Adds `clinics.receipt_prefix`/`next_receipt_no`/`receipt_year` +
  `appointments.receipt_no`/`receipt_year` (partial-unique per clinic+year). The number
  is allocated ONCE on the first money-in for a visit (`core/billing/payments.ts#ensureReceiptNumber`,
  clinic-row-locked, resets per year) → label `<receipt_prefix><YYYY>-<7-digit>` (e.g.
  `RCP-2026-0000012`, `formatReceiptNo`). Existing paid visits backfilled. The receipt
  prints the RCP # + a per-payment breakdown; the `/clinic/payments` ledger is searchable
  by payment # (RCP) and MRN #.
- Migration **`0074`** — the **read-only financial-history archive**: adds the
  `imported_transactions` table (see §3). One generic table (type discriminator + `raw`
  jsonb) for a clinic's pre-FlexicaAI bills/receipts/expenses/doctor-payouts, uploaded
  admin-side via the existing clinic-detail importer (four new `ImportEntity` passes —
  `fin_invoice`/`fin_payment`/`fin_expense`/`fin_payout` — all writing this one table,
  undo via `import_batches`), viewed read-only at `/clinic/history`. Excluded from every
  live report by construction; the only bridge is the opt-in `opening_balance` derivation.
  See docs/financial-archive-plan.md.
- Migration **`0075`** adds `clinics.trial_start_at` (timestamptz) — when a clinic first
  enters `trial` (stamped by `setClinicStatus`/`extendTrial`, never overwritten; existing
  trial clinics backfilled from `created_at`). Distinct from `created_at`; pairs with
  `activated_at` (active/subscription start). The super-admin **clinics list** (`/admin`)
  now shows trial-start / active-start / **first payment** (earliest `clinic_payments`
  payment via `getFirstPaymentDates`) / **package** (`billing_cycle`); the two billing
  columns are billing-viewer-only, and the wide table scrolls horizontally.
- Migration **`0076`** adds `clinics.payment_reminder_days` (int, default 5) — how many
  days before the paid-through date a still-paid clinic surfaces in **"Payments coming
  up"** on `/admin` + `/admin/overview` (a pre-due heads-up, distinct from due/overdue).
  Set per clinic on the billing card (owner/super-admin/account-manager, `setPayment
  ReminderDaysAction`); `listDueClinics({ includeUpcoming })` adds the `upcoming` alert
  bucket (an `active` clinic with `daysRemaining ≤ payment_reminder_days`). 0 disables it.
- Migration **`0077`** adds international-transaction **bank tax/charge** columns to
  `platform_cost_rates` — `tax_mode` ('itemized'|'total') + `foreign_txn_fee_pct` /
  `fed_pct` / `advance_tax_pct` / `additional_tax_pct` / `total_tax_pct` (all `numeric`,
  default 0). The effective % (summed itemised, or the single total) is a **markup on the
  PKR serving cost** (a PK bank deducts a foreign-transaction fee + FED + advance tax when
  FlexicaAI pays the AI/WhatsApp providers in USD); applied in `computeServingCost` +
  `getCompanyMetrics` via `core/admin/cost.ts#taxMultiplier`. Editable on
  `/admin/finance/costs`. Verified: itemised 10% and total 8% scale the cost exactly; 0 = no change.
- Migration **`0079`** adds a partial unique index on `whatsapp_messages(external_id)`
  for INBOUND rows — provider webhook idempotency, so a redelivery can't log the
  message twice or re-run patient self-service booking. Scoped to inbound on purpose:
  outbound ids come from a loosely-typed provider response, and a unique index
  spanning them could start rejecting real sends at log time.
- Migration **`0080`** caps PERCENT discounts at 100 — CHECK constraints on
  `appointments` (`discount_value`, `discount_split_value`) and
  `appointment_procedures` (`discount_value`). Unbounded, a mistyped percentage
  overflowed int4 inside the bill SQL and made Postgres THROW where TypeScript
  clamped, 500-ing every list that aggregates bills for that clinic (ADR-021 / D-17).
  The migration clamps existing rows first, because `ADD CONSTRAINT` validates
  existing data and one stale row would fail the deploy. A flat AMOUNT stays
  unbounded — the bill clamps it, and a large write-off is legitimate.
- Migration **`0081`** bounds `activity_logs` (delta D-11 / ADR-023). Adds
  `company_settings.activity_log_retention_days` (int, default **0 = keep everything**
  — deliberately inert, since how long an access log over patient data must survive is
  a regulatory decision) and the partial index
  `activity_logs_view_dedupe_idx (actor_user_id, entity, entity_id, created_at desc)
  WHERE action = 'view'`. That index serves `logView`'s de-dupe check, which ran on
  every record open with NO index at all — Postgres walked the global `created_at`
  index and filtered, so one user opening one patient got slower as OTHER clinics got
  busier. **Do not rewrite the null-`entity_id` branch as `IS NOT DISTINCT FROM`:** it
  is not btree-indexable and silently drops the plan from an Index Only Scan to a
  bitmap scan plus filter (verified on 60k rows).
- Migration **`0084`** adds **vocabulary CHECK constraints to the 16 money-path
  columns** — `patient_payments.kind`/`.method`, `clinic_payments.kind`/`.method`,
  `doctor_payouts.method`, `expenses.method`, `company_expenses.method`,
  `doctor_settlement_actions.kind`, `discount_settlements.party`,
  `appointment_discount_approvals.approver_kind`/`.status`,
  `appointment_procedures.discount_type`, and `appointments.discount_type` /
  `discount_split_type` / `discount_borne_by` / `discount_status`. **The selection rule
  is the point:** each is a branch money arithmetic takes, and every consumer falls back
  to a default rather than raising — `plActionEffect` (`core/finance/pl.ts`) returns 0
  for an unrecognised settlement kind, `aggregateCash` ignores a payment kind it does
  not know, the bill treats any non-`'percent'` discount type as a flat amount. So a bad
  value produces a WRONG FIGURE, silently, not an error. Columns whose worst case is a
  wrong badge colour or paper size (`announcements.level`, `ai_usage.provider`,
  `clinics.invoice_paper`, `clinical_attachments.kind`, the treatment-plan statuses,
  `import_batches.status`, `recurrence`) are deliberately left unconstrained, and the
  open vocabularies (`module`, `activity_logs.action`/`entity`, `notifications.type`,
  `imported_transactions.type`/`.method`, `ai_usage.model`) must stay that way.
  **Two vocabularies were WIDER than their column comments claimed**, found by auditing
  the writes rather than trusting the comments: `patient_payments.kind` has a fifth
  value `'opening'` (`settleOpeningBalance`, read in five places), and
  `doctor_settlement_actions.kind` permits `'reversal'`, designed for but not yet
  written. Constraining to the documented set would have rejected live rows.
  **Unlike `0080`, this migration rewrites NOTHING**: there is no safe automatic mapping
  for an unknown vocabulary value, since silently reclassifying a money row would change
  ledger and P&L figures unasked. It opens with a `DO` block that fails loudly instead,
  naming the table, column, row count and offending values. Note a CHECK is satisfied
  when its expression is true **or NULL**, which is what keeps the nullable `method`
  columns writable when unset — never "tighten" one with `and … is not null`.
  `scripts/test-vocabulary-bounds.ts` proves all 16 fire (32 checks; tables that are
  empty on a fresh install are exercised with rolled-back probe INSERTs rather than
  skipped, since an unproven constraint reported as passing is how a decorative one
  survives).
- Migration **`0085`** widens `patient_payments_method_valid` to include **`'advance'`**.
  `0084` constrained the column to the four TENDERS a receptionist can pick, but
  `applyAdvance` (`core/billing/payments.ts`) settles a bill from stored credit and
  records `method = 'advance'` — a **system marker**, not a tender: no money changes
  hands, so it is deliberately absent from every dropdown. `0084` therefore rejected a
  legitimate write path. `core/finance/payment-methods.ts` now distinguishes the two:
  `PAYMENT_METHODS` (offered in forms, validated by zod) vs `SYSTEM_PAYMENT_METHODS`,
  with `STORED_PAYMENT_METHODS` — what the column may hold — mirroring the constraint.
  The other four `method` columns stay tender-only; nothing writes a marker to them.
  **Why the `0084` audit missed it, worth remembering before adding the next
  constraint:** the pre-flight ran `SELECT DISTINCT` over existing DATA and found
  nothing out of set — but no advance had ever been applied on that database, so the
  value was not there to find. Auditing rows proves what HAS been written; it says
  nothing about what the CODE can write. Grep the write paths too.
- Migration **`0086`** adds `appointments.custom_time` (bool, default false) — staff
  booked this visit at a time OUTSIDE the doctor's configured windows (a procedure at
  6pm for a doctor who consults 1–3pm). Passed to
  `checkDoctorSlot(..., { customTime })`, which then skips the **working-hours** check
  and **only** that one: leave and the daily cap still apply, because agreeing to come
  in at 6pm is not the same as being available during your holiday or past your own
  cap. **Stored rather than derived** — the schedule can change afterwards, and without
  the flag a later edit would re-validate against TODAY's hours and refuse to save a
  visit that was deliberately booked outside them. Distinct from `users.flexible_hours`
  (per DOCTOR, always free) and from a `kind: "procedure"` availability window (per
  DOCTOR, recurring weekly): this is the per-APPOINTMENT exception. The booking form
  frees its time picker on the same condition, so it can never offer a time the action
  would refuse. Default false leaves every existing appointment unchanged.
  `scripts/test-custom-time.ts`.
- Migrations **`0087`–`0088`** turn the money-path vocabularies into **reference tables
  with integer foreign keys** (owner's direction, 2026-09-02), replacing the CHECK
  constraints of `0084` with referential integrity. Nine tables — `payment_kinds`,
  `clinic_payment_kinds`, `payment_methods`, `settlement_kinds`, `settlement_parties`,
  `approval_statuses`, `discount_statuses`, `discount_types`, `discount_bearers` — each
  `(id, code, label, sort_order, is_active)`, company-global (no `clinic_id`, so the
  tenant guard ignores them). The 16 columns gained a `*_id` FK; the 11 whose text
  source is NOT NULL are NOT NULL too, and the 7 with a text default carry the matching
  id default (`0088`), so inserts that never mention a discount keep working.
  **Ids are written out, never assigned by a sequence.** A surrogate key only means
  anything if the same number means the same thing in every environment; a `serial`
  assigns by insertion order, so a re-seed in a different order would silently
  reclassify money already recorded. The literals live in `src/core/db/vocabulary-seed.ts`
  and `scripts/test-vocabulary-tables.ts` asserts the DB matches it row for row.
  **The text columns are deliberately KEPT for now** — dropped only once every read uses
  the id, so the step is reversible and the two can be proven to agree first. Writes go
  through paired helpers (`paymentKindFields("refund")` sets `kind` AND `kindId`), so
  the two cannot drift while both exist. **What an FK cannot do:** it enforces "exists
  in the table", not "is in a SUBSET of it". `payment_methods` holds the four tenders
  plus the system marker `advance` (written only by `applyAdvance`); `0084`/`0085` kept
  `advance` out of the four non-patient method columns and an FK cannot, so that
  restriction now lives in zod alone.
- Migrations **`0088`–`0089`** finish the conversion: `0088` mirrors each text column's
  DEFAULT onto its id column, and `0089` **drops the 16 text columns** together with the
  CHECK constraints of `0084`/`0085`, which the foreign key subsumes. The columns in the
  database are now `kind_id`, `method_id`, `party_id`, `approver_kind_id`, `status_id`,
  `discount_type_id`, `discount_split_type_id`, `discount_borne_by_id`,
  `discount_status_id` — all `integer NOT NULL` (except the five nullable `method_id`),
  all with an FK.
  **The application still reads and writes CODES.** `core/db/schema/vocabulary.ts#vocabularyRef`
  is a Drizzle `customType` storing the integer and presenting the code, so
  `eq(patientPayments.kind, "refund")` still compiles and emits `kind_id = 4`. That is
  what let ~120 read sites — every one of them money arithmetic or a money report —
  stay untouched; rewriting them by hand was the largest risk in the change. The
  property types are now literal unions, so a mistyped code fails to COMPILE.
  **What is genuinely lost:** `select … where kind = 'refund'` at a psql prompt is now
  `kind_id = 4`; join the lookup table to read it. Raw SQL in the app compares against
  `paymentKindId("refund")` rather than a string.
  **Two drizzle-kit outputs had to be hand-corrected**, both silent if missed: `ADD
  COLUMN … NOT NULL` with no default (fails on a table with rows — rewritten as
  add-nullable → backfill → SET NOT NULL), and `SET DEFAULT 'pending'` on an integer
  column, because drizzle-kit does not run a custom type's `toDriver` when generating
  DDL. `scripts/test-vocabulary-tables.ts` replaces `test-vocabulary-bounds.ts`.
- Migration **`0090`** converts the **seven ENUM-backed vocabularies** to reference
  tables with integer foreign keys: `appointment_statuses`, `visit_statuses`,
  `recall_statuses`, `user_roles`, `theme_preferences`, `whatsapp_directions`,
  `whatsapp_statuses`. `appointments.status`, `visits.status`, `recalls.status`,
  `users.role`, `users.theme`, `whatsapp_messages.direction`/`.status` are all
  `integer` now. **The FK adds no integrity here** — Postgres already refused a value
  outside an enum. What it adds is a ROW per value, which is what lets a label be
  renamed, a dropdown reordered, or a value retired without a deploy; the old enum
  TYPES are left in place, unreferenced, so the migration stays reversible.
  **Three drizzle-kit outputs had to be corrected, each silently wrong:**
  `SET DATA TYPE integer` with no `USING` (Postgres will not cast an enum to an integer
  — and the USING must be a literal `CASE`, since a SUBQUERY is rejected outright with
  "cannot use subquery in transform expression"); the existing DEFAULT must be DROPPED
  before the type change; and `SET DEFAULT 'scheduled'` on an integer column.
  **A partial index blocked the conversion:** `wa_messages_inbound_external_id_unique`
  (migration `0079`) has the predicate `direction = 'inbound'::whatsapp_direction`, so
  the ALTER failed with "operator does not exist: integer = whatsapp_direction". It is
  dropped before the type change and recreated against the id.
  **`activity_logs.actor_role` is deliberately NOT converted** — it is a text SNAPSHOT
  that must survive the role vocabulary changing, like `sales.doctor_name`.
- **`src/core/db/vocabulary-cache.ts`** makes the DATABASE the source of the label,
  sort order and active flag for every vocabulary, loaded once at start-up from
  `src/instrumentation.ts` (guarded on `NEXT_RUNTIME === "nodejs"`; the Edge runtime
  has no pool). `vocabularyOptions()` / `vocabularyLabel()` read it, so renaming
  "In progress" to "With the doctor" is a row update — verified end to end.
  **Why the compiled constants remain:** Drizzle's `customType` mappers are
  SYNCHRONOUS and cannot query, so the id↔code map must be resolvable in memory; the
  cache falls back to the seed when cold, which is safe precisely because
  `loadVocabularies` reports any disagreement between the two at start-up. **The code
  still owns what a value MEANS** — `nextQueueAction` switches on a status, `can()` on
  a role — so a row inserted into the database alone would be stored and never acted
  on. Adding a NEW value is still a code change; the database owns presentation.
- Migration **`0091`** drops the seven enum TYPES themselves, now that `0090` has moved
  every column off them; `pg_attribute` was checked first and showed zero columns using
  each. The `pgEnum` declarations are gone from the schema files with them. **This is
  the point of no easy return for `0090`** — recreating a type is trivial, but the data
  would have to be mapped back from ids, which is why `0090` deliberately left them
  standing until the conversion had been exercised.
- Migration **`0092`** converts the last twelve free-text vocabularies — `clinic_statuses`,
  `billing_cycles`, `invoice_papers`, `treatment_plan_statuses`, `treatment_item_statuses`,
  `attachment_kinds`, `import_batch_statuses`, `announcement_levels`, `ai_providers`,
  `tax_modes`, `recurrences`, `appointment_sources` — covering thirteen columns
  (`recurrences` backs both `expenses.recurrence` and `company_expenses.recurrence`).
  **Here the FK is genuine NEW integrity:** these had no enum, no CHECK, nothing. They
  came last because a bad value's worst case was a wrong badge or paper size rather
  than a wrong money figure. `appointments.source` is included because it drives
  behaviour — `whatsapp` marks a self-booking that stays a request until staff confirm.
  Both `recurrence` columns and `ai_usage.provider` keep their nullability.
  **Sixteen columns are now covered by `scripts/test-vocabulary-tables.ts` — thirty-six
  in total across `0087`/`0090`/`0092`**, each asserted to carry its FK in `pg_constraint`.
- Migration **`0094`** adds the dental MODULE's own vocabularies — `dental_lab_statuses`
  and `dental_lab_items` — and turns `lab_cases.status` and `.item` into integer foreign
  keys. The tables live in `src/modules/dental/db/schema.ts` and their seed rows in
  `src/modules/dental/vocabulary.ts`; **core never imports either** (ADR-028). The
  module declares them on its `ModuleDefinition`, `config/modules.ts` aggregates, and
  the app injects at start-up — so core keeps walking only what it is handed. Same rules
  as core's vocabularies: ids written out and never renumbered, the database owns the
  label, the code owns what a value means. **NOT converted: the tooth chart.** Its
  vocabulary lives in jsonb, which cannot carry a foreign key, so `tooth-status.ts`
  stays the source and a compile-time exhaustiveness check keeps it in step with the
  `ToothStatus` union.
  **Since 2026-10-15 a tooth is ONE status plus SEVERAL conditions** — `ChartTooth`
  gained `conditions` (caries / fractured / to_extract / watch) beside `endo`, so a
  crown can also carry caries and be root treated. Those four codes used to be
  statuses; charts written before still hold them there and `tooth-status.ts#normalizeTooth`
  reads them as sound + that condition (and `root_canal` as sound + root treated)
  rather than rewriting anyone's clinical data. The rules (`toothRuleError`: nothing on
  an absent tooth; no root treatment or caries on an implant) are applied by the
  editor, the three tooth write paths and `dentalChartSchema`.
- Migration **`0095`** adds `clinics.cancel_cutoff_hours` (int, default 4) — how many
  hours before an appointment a PATIENT may still cancel it themselves over WhatsApp
  (`whatsapp_cancel` feature). Later than that the request goes to the front desk:
  cancelling twenty minutes beforehand is a no-show wearing a polite hat, and whether
  to accept one is a conversation rather than a rule. A column and not a constant
  because clinics disagree and it gets negotiated during a sale; 0 disables it.
- Migration **`0096`** adds the `chat_intents` vocabulary and
  `whatsapp_messages.intent` (nullable integer FK) — what the AI assistant read an
  INBOUND message as. NULL on outbound and whenever the assistant never ran (feature
  off, rate limited, or the deterministic handler took it, which is the common case).
  Recorded for ONE reason: `clinical` is countable rather than merged into `other`,
  and how often patients ask clinical questions is the number that decides whether
  triage is ever worth building (docs/whatsapp-ai-plan.md). Without it the question is
  unanswerable.
- Migration **`0097`** adds the `fee` chat intent (id 7) — a patient asking what a
  NAMED DOCTOR charges for a consultation, answered from `users.consultation_fee`.
  **Data-only**, so drizzle-kit generates nothing: the journal entry and snapshot are
  hand-written. Id **7**, not slotted in beside `price` where it belongs by meaning,
  because ids are never renumbered (ADR-027) — reordering would silently reclassify
  rows already recorded.
- Migration **`0098`** adds the `hours` chat intent (id 8) — a patient asking when
  the clinic or a doctor is available. Data-only, like `0097`. **There is deliberately
  NO clinic-level opening-hours column behind it:** the only hours in the system are
  per doctor (`users.availability`), and those are what govern bookability. A separate
  clinic field could say "Sun 10–2" while no doctor works Sunday, so a patient would
  read it, try to book and be refused — two sources of truth, one of which lies.
  `clinics.address` is unrelated and NOT patient-facing: it is a super-admin CRM field
  used as the bill-to line on FlexicaAI's own subscription invoices.
- Migrations **`0099`–`0100`** add the clinic's PUBLIC contact details —
  `clinics.public_address` and `clinics.opening_hours` (both text, nullable), plus the
  `location` chat intent (id 9). Edited by the CLINIC ADMIN on `/clinic/settings`.
- Migration **`0159`** adds the clinic's map pin: `clinics.latitude` /
  `clinics.longitude` (double precision, nullable; CHECK `clinics_location_pair`: both
  NULL, or both set and in range). Entered by the super admin or the clinic's account
  manager as one pasted "latitude, longitude" (latitude first, as Google Maps shows it),
  required on New clinic and on the clinic page, form and action alike (can be corrected, never cleared; the column
  stays nullable for clinics made before it),
  read by the pure `core/clinics/location.ts#parseClinicLocation`, which refuses a pair
  that is only valid swapped. It becomes the Google Maps "Get directions" link
  (`directionsUrl`, no API key) in the booking confirmation, the day-before reminder,
  the desk's Send on WhatsApp text and the assistant's "where are you?" reply.
  **`public_address` is deliberately NOT the existing `address`**, which is a
  super-admin CRM field used as the bill-to line on FlexicaAI's subscription invoices;
  a group's billing may go to a head office while the patient needs the branch, and
  there is no fallback between them. **`opening_hours` is STRUCTURED jsonb (migration `0101`) and DISPLAY-ONLY**
  — it drives nothing, and `checkDoctorSlot` is untouched. Bookability comes from each
  doctor's `availability`, and the WhatsApp timings reply prints BOTH ("we're open" and
  "when our doctors see patients") so the clinic's own words can never mislead about
  when a patient can actually be seen.
- Migration **`0101`** retypes `clinics.opening_hours` from text to **jsonb** — one row
  per window, `{weekday, start, end}`, like `users.availability` minus its `kind`. A
  weekday with no rows is CLOSED; several rows for one weekday is a split shift (a
  Friday that breaks for Jummah and reopens), which is the case that decided the shape.
  **Hand-written as DROP + ADD:** drizzle-kit emitted `ALTER COLUMN … SET DATA TYPE
  jsonb`, which fails on any existing row, and free text like "Mon–Sat 10–8" is not
  reliably parseable into windows — guessing would put words in a clinic's mouth.
  Validated on the way in by `core/lib/clinic-hours.ts` (jsonb is not an exemption,
  conventions §4), capped at 21 windows. Still display-only; `checkDoctorSlot` is
  untouched.
- Migrations **`0103`–`0104`** add the `cities` table and replace the free-text
  `clinics.city` with `clinics.province` (a `ProvinceCode`) + `clinics.city_id` (FK,
  `set null`). `cities` is company-global — `(id, name, province, is_active)`, no
  `clinic_id`, so the tenant guard ignores it — with **UNIQUE (name, province)**, which
  is the real identity: two Mirpurs in different provinces are two places, and two rows
  for ONE place would split its clinic count in half and both halves would look
  plausible. `0103` seeds 162 towns from `core/db/city-seed.ts`.
  **Why the column had to go:** "how many clinics are in Lahore" cannot be answered over
  free text, where "Lahore", "lahore" and "LHR" are three different answers.
  **Province is a CONSTANT, not a lookup table** (`core/clinics/provinces.ts`) — ADR-027's
  test is whether a bad value produces a wrong FIGURE silently, and a bad province
  produces a wrong COUNT, which is visible; the list also changes about once a decade.
  **The write path FINDS OR CREATES** (`core/clinics/cities.ts`), matching
  case-insensitively so "lahore" reuses the seeded row. The seed covers towns above
  roughly 50k people and Pakistan has many clinics below that line; a dropdown that
  could not express those would push whoever is onboarding into picking the nearest big
  city, which is worse than free text because it produces a confident wrong number
  instead of an obviously missing one.
  **`0104` back-fills before it drops**, then RAISES if any `city` value has no matching
  row rather than discarding it — the column was NULL everywhere here, but a migration
  must not assume that of every environment. **Deliberately NOT merged with
  `clinics.public_address`** (migration `0099`): the address is the patient-facing line
  a clinic writes in its own words, the city is the dimension the company counts by.
  `scripts/test-clinic-geo.ts`.
  **Required since 2026-12-06** (owner, PA-CL-8 — the patient app searches by city): the
  New clinic and Owner & contact forms refuse a save without province + city
  (`resolveClinicCity`). The column stays NULLABLE — clinics made before the rule have
  none and a city cannot be inferred — and `set null` on the FK is unchanged; those
  clinics are filled in once (the admin list's "No city yet" filter, `city=none`).
- Migration **`0102`** adds `clinics.invoice_papers_enabled` text[] (default all three)
  — which paper sizes a clinic's print screens OFFER, distinct from `invoice_paper`,
  which is the one they OPEN at. A clinic with no A5 printer had no way to stop being
  asked about A5 on every invoice, receipt, statement, chart print and estimate.
  **Two invariants, both enforced in `core/clinics/settings.ts#setInvoicePapers` rather
  than in the form**, because the form is not the only thing that could ever write here:
  the list is never empty, and the default is always a member of it (switching off the
  current default MOVES the default rather than leaving a print screen opening at a size
  it no longer offers). The action rejects both violations with a message; the write path
  also repairs them, so a bad pair cannot be stored either way.
  **A single enabled size hides the picker entirely** — `InvoicePrintFrame` drops the
  whole Format row at `offered.length <= 1`, since a one-option chooser is a control
  that cannot do anything. `allowed` is optional and falls back to ALL sizes when
  absent or unrecognised, so the admin-side subscription-invoice print (a COMPANY
  document, not a clinic one) is deliberately left unchanged.
  `scripts/test-print-papers.ts`.
- Migration **`0105`** adds `clinic_price_changes` (`id`, `clinic_id` → clinics
  (`cascade`), `price` int, `effective_from` timestamptz, `created_by` + `created_by_name`
  snapshot, `created_at`) — **what a clinic was charged, month by month**.
  **The bug it fixes:** `clinics.monthly_price` is ONE number, so every calculation that
  walked a clinic's history charged all of it at TODAY's price. Raising a clinic from
  5,000 to 8,000 turned six months of perfect payment into three unpaid months and a
  0.67 rating — a price rise reading as a payment collapse, in the figure the company
  uses to decide who to chase. A month is charged at the price in force **on its due
  date**, so a rise applies from the next month that falls due after it and never
  re-invoices a month already billed.
  **ONE schedule feeds BOTH calculators** (`core/admin/price-schedule.ts` →
  `computeClinicBalance` and `computePaymentBehaviour`). That is the point of a separate
  module rather than the logic living in either: the dues dashboard and the scorecard
  disagreeing about whether March was paid would be worse than either being
  retrospectively wrong. `monthsCoveredBy` walks the months instead of `paid / price`,
  which is only correct while the price never moves.
  **Every READER must actually pass it, and for a while three did not** (fixed
  2026-09-13): `priceSchedule` is optional on `computeClinicBalance`, so `listDueClinics`,
  `getClinicBilling` and `getClinicBalanceSummary` silently priced whole histories at
  today's figure and put a clinic that had paid everything on the dues dashboard. Load it
  with `getPriceSchedule` / `getPriceSchedules` (batched) — never read `monthly_price`
  straight into a balance. `scripts/test-dues-schedule.ts` guards the readers.
  **`buildPriceSchedule` takes a fallback** covering the gap before the earliest recorded
  row — a clinic priced before this table existed. Without it those months would have no
  price at all and would silently read as free.
  **The safety property is inertness**, and it is what the test asserts first: a clinic
  whose price has never moved must behave exactly as before, *field for field*
  (`scripts/test-price-schedule.ts`, 30 checks). This is money — the same balance drives
  the dues dashboard, the overdue sweep and the `past_due` lock — so the change had to be
  provably a no-op for every clinic it does not concern.
  Existing clinics were backfilled with one row at their current price, effective from
  `activated_at ?? created_at`, so nothing is retrospectively re-priced.
- Migration **`0107`** is DATA-ONLY and changes no column: it backfills the ACL split
  that gave the doctor schedule its own resource (ADR-033). `schedule` (view/edit) came
  out of `leave`, so `users.permissions` and `clinics.capabilities` — both `text[]` of
  `resource:action` slugs — had to gain the new slugs for anyone who already held the
  old ones (`leave:view → schedule:view`, `leave:edit → schedule:edit`).
  **Why a migration at all, when nothing in the schema moved:** `can()` is a set
  membership test over a stored array, and an array written before a slug existed cannot
  contain it. So adding a resource silently REVOKES it from every user a clinic admin
  has customised and every clinic the super admin has scoped — no error, the screen is
  just gone. The backfill preserves what each already had rather than applying the new
  role defaults; a user on `permissions IS NULL` is deliberately untouched and reads the
  new defaults from code. Each statement is idempotent (`NOT (… = ANY(…))`), and a
  clinic whose capabilities are NULL or `'*'` is skipped because both already mean
  "everything allowed". `scripts/test-schedule-acl.ts` covers the code side.
- Migration **`0115`** backfills `patients.mrn` for every patient that had none — the
  column was nullable only so it could be added and filled later, and the money screens
  now search by MRN, so a patient without one is unfindable by the number on their card.
  **Three rules, each about not breaking an identity.** An MRN already assigned is never
  touched (it may be on a card in somebody's wallet — ADR-027's never-renumber rule,
  applied to patients). Numbering continues from `GREATEST(max assigned, next_mrn - 1)`,
  **not** from the highest MRN present: a clinic here had `next_mrn = 5` with no MRNs
  assigned, meaning 1–4 had already been issued to patients since removed, and starting
  at 1 would REUSE them — the one outcome worse than a gap. Order is registration order
  (`created_at`, then `id`), so the first patient registered gets the lowest number.
  **Soft-deleted patients are numbered too**, because `patients_clinic_mrn_idx` is
  unique on (clinic_id, mrn) `WHERE mrn IS NOT NULL` and does not exclude deleted rows —
  skipping them would let a restore collide with a number since given to somebody else.
  A second statement moves every clinic's `next_mrn` past its highest MRN, for all
  clinics rather than only backfilled ones: a counter behind its own patients is the
  same bug whether the migration caused it or found it. Idempotent.
- Migrations **`0109`–`0113`** are **petty cash** (see §3 and `docs/petty-cash-plan.md`).
  `0109` adds `cash_counts` + `cash_transfers` and the `cash_transfer_kinds` vocabulary
  table — **with its seed INSERT hand-appended**, because drizzle-kit creates a
  vocabulary TABLE and never its ROWS, and an empty lookup makes the first write fail on
  the FK rather than at review time. `0110` is data-only and backfills the new **`cash`
  ACL** onto both tiers (`billing:create → cash:view + cash:create` on `users.permissions`
  and `clinics.capabilities`) — ADR-033's rule: a new resource is a silent revocation for
  every user and clinic whose access was ever customised. `0111` is data-only and renames
  the `float_topup` label to "Cash added" (owner's wording; a row update, because ADR-027
  puts presentation in the database). `0112` adds `expenses.from_drawer`.
  **`0113` is the one worth reading**: it backfills `from_drawer` for spends recorded at
  the drawer before the column existed. `DEFAULT false` answers "not recorded here" for
  every pre-existing row, so the entries somebody had typed at the drawer silently
  stopped being that page's records — the owner noticed within the hour. **The evidence
  is the audit log, not a heuristic**: nothing on an expense row tells the two apart, but
  `submitCashSpend` writes a distinct summary the Expenses form does not, so the join
  matches on that (same clinic, the amount rendered as the action rendered it, within
  five seconds of the INSERT — the observed gap was 13ms). Idempotent. The lesson
  generalises past the ACL: **any new field that gates VISIBILITY ships with its
  backfill, or it hides existing data from exactly the people who created it.**
- Migration **`0116`** adds the **account-manager contact** — `users.phone`,
  `clinics.assigned_at`, and `company_settings.support_phone`/`support_email`. A clinic
  can now see who looks after it and how to reach them (`/clinic/settings`), and is told
  once when that changes; `core/clinics/account-manager.ts` owns both answers.
  **`assigned_to` and `assigned_at` are written as a PAIR** by `accountManagerFields()`,
  the `paymentKindFields()` shape from ADR-027 applied to a different couple. Five call
  sites change a clinic's manager — the assign action, clinic creation, the bulk
  `reassignClinics`, and the two that clear it when a member is deactivated or deleted —
  and the one that matters most is the BULK move, which runs when a manager leaves the
  company. A date maintained only by the edit form would leave exactly that case silent
  while looking perfectly healthy (ADR-032). `scripts/test-account-manager.ts` asserts it
  from the bulk path specifically, verified to go red by reverting that one write.
  **NULL in, NULL out:** clearing the manager clears the date, so "say nothing when a
  clinic is left unassigned" holds by construction rather than by a check in the view.
  Being told you no longer have an account manager is alarming, un-actionable, and
  usually internal churn.
  **`assigned_at` is DELIBERATELY NOT BACKFILLED, and that is the opposite call from
  `0113` for a reason worth keeping straight.** ADR-033's rule is that a new field
  gating VISIBILITY ships with its backfill — `from_drawer` hid records somebody had
  already created, so a default of "no" erased real history. This field dates an EVENT
  instead. Inventing a value would not restore anything; it would announce a change
  that never happened, to every clinic in the product at once. The test is what the
  field describes: **backfill a field that hides existing DATA, never one that dates an
  EVENT that did not occur.** So `assigned_to SET` + `assigned_at NULL` is a legitimate
  third state meaning "assigned before the column existed" — the contact still
  resolves for those clinics, only the 14-day notice stays quiet.
  **Skipping the announcement needed NO new column.** `accountManagerFields(id, { notify:
  false })` simply leaves `assigned_at` unset, which is the state a pre-existing
  assignment is already in — assigned, not announced. The super admin ticks "Don't
  notify the clinic" for a temporary cover (a colleague covering leave); a clinic told
  twice in a week that it has a new account manager reads that as instability on our
  side. The default is `true` and that is deliberate against ADR-032: here the default
  is the SAFE one, so a caller that forgets the argument announces rather than silences.
  A silent change also CLEARS a live notice, because that banner names a manager who no
  longer holds the account. The assign control saves on a BUTTON for this reason — it
  used to save the moment the dropdown moved, which cannot carry a modifier the user
  has not been shown yet.
  **`assigned_at` is also what the admin CHECKBOX reads.** "Don't notify the clinic"
  is seeded from `assigned_at IS NULL` rather than defaulting to unticked, because
  local-only state reset on every page load: ticking it, saving, and coming back showed
  it clear again, which reads as the setting having been thrown away. The column
  already answers the question the box is asking — has this clinic been told about the
  assignment it currently has — so there is no second flag to keep in step. The one
  care needed is that picking a DIFFERENT manager resets the tick to "announce":
  otherwise every clinic assigned before the column existed loads ticked, and the next
  handover there would inherit "stay quiet" from a row that merely predates the
  feature.
  **The fallback bottoms out at `BRAND_PHONE`/`BRAND_EMAIL` (`core/lib/brand.ts`), not
  at nothing.** `company_settings` WINS per field when the owner sets it, but a
  "default" that must be configured before it says anything is not a default — it is
  an empty card on the screen of a clinic that wanted a phone number, which is exactly
  what shipped first and was caught in review. `BRAND_PHONE` is the right floor rather
  than a new constant because it is already printed on every invoice, receipt and
  statement the clinic hands out, so the card repeats a number they have in their hands
  instead of introducing a second company number. (`BRAND_EMAIL` was added there for
  this: core may not import `app/(marketing)/contact-details.ts` — ADR-029 — so the two
  have to be kept in step by hand.)
  **`users.phone` is nullable but required at the form.** `ADD COLUMN … NOT NULL` fails
  on a table with rows (ADR-027) and no phone number can honestly be defaulted, so zod
  requires it on create AND edit — which fills the existing members in one save at a
  time — while `getAccountManagerContact` falls back to the company number for whoever
  has not been edited yet. It never shows a name above a blank line, and it falls back
  for a SUSPENDED or deleted manager too: somebody who cannot sign in will not answer.
- Migration **`0121`** makes invoice and receipt numbers ONE running series per clinic
  that never resets — `INV-100001`, `INV-100002` … and `RCP-100001` … (owner's call,
  2026-10-12), replacing the yearly reset of `0072`/`0073` (`INV-2026-0000005`). The
  uniqueness moves from (clinic, year, number) to (clinic, number); `invoice_year` /
  `receipt_year` stay as informational columns; both counters default to 100001
  (`DOCUMENT_SERIES_START`). **Existing numbers were RENUMBERED** in issue order (the
  owner's decision, safe only because there are no live clinics yet) — never repeat
  that once patients hold printed invoices: a document number is an identity, like an
  MRN (`0115`). Search reads the digits as the number (`core/billing/doc-number.ts`).
  **The receipt is no longer a patient document** (owner's call, 2026-10-12): the
  invoice is the one paper a patient gets, carrying every payment and refund. The RCP
  number is still ALLOCATED and stored (`appointments.receipt_no`, nothing dropped, so
  it can return) but is shown and searched nowhere; the receipt print routes redirect
  to the invoice print.
- Migration **`0122`** adds `appointments.created_by` (uuid, no FK) +
  `created_by_name` (snapshot) — WHO booked it, shown as "Created by" on the
  appointments list (owner's ask, 2026-10-12). Written by the staff booking action
  (and so by New invoice); NULL on a patient's WhatsApp self-booking, where
  `source = whatsapp` says who instead. Existing staff bookings were backfilled from
  the activity log's `create` row for that appointment (earliest wins); one with no such
  row stays NULL and shows "—" rather than a guess. `listAppointmentCreators` reads the
  filter's options from the bookings themselves, so a member who has left is still
  findable by the name the rows carry.
- Migration **`0124`** drops `sales_appointment_unique` for a plain index: revenue
  counts on the DAY money is received (ADR-035), so a visit paid in instalments or
  refunded has a sale row per such day. Existing rows are re-dated by
  `npm run db:rederive-sales` (`scripts/rederive-sales.ts`), which must run after this
  migration on every environment — the nightly reconcile compares totals and would not
  notice a sale on the wrong date.
- Migration **`0125`** adds **services** (owner's call, 2026-10-13): `procedures.is_service`
  and `appointment_procedures.is_service` (bool, default false). A service — room, X-ray,
  dressing, medicines — lives in the SAME table as procedures so the bill formula,
  invoice, payments and revenue need no second rule; what differs is enforced on the
  flag: **no doctor share** (`share-context.ts` gives a service line no doctor and 0%),
  **a clinic offer like a procedure's** (since 2026-10-18 — "no offer" until the owner
  asked; `setProcedureOffer` takes the list's kind so each screen sets only its own, and
  `applyClinicOffers` applies it to a service line on the price as billed), and the
  **price may be typed on the bill** (`saveAppointmentProcedures` honours a typed price
  for a service only). A one-off **other charge** ("Medicines Rs 2,000") is a service
  line with `procedure_id` NULL. The line flag is a SNAPSHOT, like the name and price.
  Every catalog call takes a `kind` (`listProcedureCatalog`, `updateProcedure`,
  `softDeleteProcedure`) so the Procedures and Services screens — each behind its own
  ACL resource, `services` being new — cannot touch each other's rows. The migration
  backfills the `services` capability onto scoped clinics from their `procedures`
  slugs (ADR-033). The Procedures report counts procedures only; Sales lists services
  in their own group.
- Migration **`0126`** gives each clinic its own **MRN series** (owner's call,
  2026-10-13) and STORES each patient's MRN. The super admin / account manager types a
  starting MRN on the new-clinic form or the clinic page — letters, numbers and `-`,
  3–15 characters, ending in at least 3 digits, e.g. `FA-100001` or `GS-00000001`
  (empty = `FA-100001`). It is split into `clinics.mrn_prefix` + `clinics.mrn_width` +
  `clinics.next_mrn` (now `bigint`), and every patient gets the printed form in
  `patients.mrn_label` (unique per clinic, trashed rows included) with the number in
  `patients.mrn` (`bigint`, no longer unique — `FA-100001` and `GS-100001` may coexist).
  **The label is stored, never re-derived**, because it is on the patient's card: the
  old `<prefix><YYYYMMDD><7 digits>` was re-assembled from the clinic's prefix at every
  read, so changing the prefix would have relabelled everyone. Changing the series
  affects NEW patients only, and is refused at or below the highest number already given
  under that prefix (`core/patients/mrn.ts#setClinicMrnSeries`); allocation skips a
  number already held, and a series that outgrows its width just adds a digit
  (`AB-999` → `AB-1000`). The clinic sees its next MRN read-only in Settings. The
  migration RENUMBERED every patient to `FA-100001` onwards per clinic, in registration
  order — the owner's call, safe only because no clinic is live (`0115`'s rule stands:
  never renumber a number that has been printed). `scripts/test-mrn-series.ts`.
- Migration **`0128`** adds **typed prescriptions on the clinic's letterhead** (owner's
  call, 2026-10-14). `prescriptions` (`clinic_id`, `patient_id`, optional
  `appointment_id`, `doctor_id` + `doctor_name` snapshot = the PRESCRIBING doctor,
  `prescribed_on` date, `items` jsonb of medicine lines in the medical history's shape —
  name, dose, type, frequency or a typed "2-2-2", when to take it (none by default since 2026-10-21, else after/before a meal or a named meal — added 2026-10-18, no migration: it is a key in the jsonb); picking a listed medicine fills its dose and type, duration — checked and bounded by
  `core/lib/prescription-items.ts`, `notes`, `print_doctor_name`, `created_by(+name)` =
  who TYPED it, soft-delete → Trash). Distinct from the prescriptions inside an approved
  scribe note (`visits.note`), which stay where they are; both are listed together.
  `clinics` gained the **letterhead**: `letterhead_key` (a blank A4 PDF/PNG/JPG, uploaded
  by the account manager) and four margins in mm (`letterhead_top/bottom/left/right_mm`)
  saying where the writing goes — every clinic's design differs, so the page itself is
  the template (`core/lib/letterhead-pdf.ts`, `core/clinics/letterhead.ts`); and
  `rx_print_doctor_name`, once the default for a per-prescription "Print the doctor's name"
  tick. **Both `print_doctor_name` columns are no longer read** (owner's call, 2026-10-18):
  the PDF always ends "By Dr. …" when a doctor is chosen, because an unticked box printed
  prescriptions naming no doctor at all. Left in place rather than dropped — nothing reads
  them, and dropping is a migration for no gain. `scripts/test-prescriptions.ts`.
- Migration **`0129`** adds the lab's point of contact to `lab_cases` (dental module):
  `lab_contact_name` and `lab_contact_phone` (E.164, the app-wide phone rule), both
  optional and per CASE rather than per lab — labs rotate technicians, and the person
  who took this crown is the one to call. `lab_cases.tooth` stays text but may now hold
  a LIST ("47, 48, 53" — a bridge or a set of crowns is one case), checked and tidied
  by `modules/dental/tooth-status.ts#parseToothList`. `scripts/test-lab-cases.ts`.
- Migration **`0130`** adds **treatment-plan discounts** (owner's call, 2026-10-18).
  `treatment_plans` gains an optional `doctor_id` (→ users, `set null`), an OVERALL
  discount (`discount_type_id` + `discount_value`) and who gives the plan's discounts —
  `discount_borne_by_id` (clinic / doctor / split) with `discount_split_type_id` +
  `discount_split_value` (the doctor's part), chosen ONCE per plan.
  `treatment_plan_items` gains `offer_type_id`/`offer_value` — the clinic offer
  SNAPSHOTTED when the item was added (the estimate is a promise; "Remove offer" zeroes
  it) — and its own `discount_type_id`/`discount_value`. All percent columns carry the
  ADR-021 CHECKs; the vocabulary defaults were hand-corrected to ids (ADR-027).
  **The money is one pure module**, `core/patients/plan-bill.ts`: per item, price →
  offer → item discount; the overall discount on the subtotal; and the overall discount
  ALLOCATED back to the items (largest remainder, exact to the rupee).
  **Booking items from the plan** books each line with the visit's doctor (it used to
  have none, so the doctor earned no share) and the item's offer as the line discount;
  the items' plan discounts become the appointment's PATIENT discount, with the plan's
  "Discount by" as its "Discount borne by", so it comes out of that side's share. The
  form fills it in (`visitPlanDiscount`, shared with the server). `appointments.discount_from_plan`
  marks it as the plan's, unchanged: such a discount needs NO approval
  (`syncDiscountApprovals` clears it), and any edit to the discount clears the flag.
  Items from plans whose discounts are given differently are refused on one visit.
  `scripts/test-plan-bill.ts` (incl. 300 random plans: a booked visit bills exactly what
  the plan promised) and `scripts/test-plan-discounts.ts`.
  The estimate prints on the clinic's LETTERHEAD too (`GET /api/estimate/[id]`, `?pad=1` for
  pre-printed paper): `core/lib/letterhead-pdf.ts` now opens every letterhead document
  through one `openLetterhead` (background, margins box, plain header, paging), shared by
  the prescription and `generateLetterheadEstimatePdf`.
- Migration **`0131`** adds `appointments.edited_at` — when the INVOICE was last edited:
  the visit saved from its edit form (`updateAppointment`) or a payment on it cancelled
  (`voidPayment`). The invoice prints it as "Edited:" under the appointment date, when it
  is later than the invoice's issue date, so a copy handed over earlier is visibly not the
  latest. Deliberately NOT `updated_at`, which reminders, status changes and the
  collected-amount cache also bump; and NOT backfilled — it dates an event (ADR-033).
- Migration **`0132`** adds **medicines** (owner's call, 2026-10-19). `medicines` is the
  company MASTER list — no `clinic_id`, so the tenant guard ignores it: `name` (unique
  case-insensitively), `brands` text[], `form`, `strength`, `specialties` text[] (module
  ids as plain TEXT tags, like `module` — data, so a new specialty needs no schema
  change; a clinic with that module sees the medicine first), `is_active` (RETIRED, never
  deleted: prescriptions name it). `clinic_medicines` is a clinic's OWN list (`clinic_id`,
  same fields minus specialties, soft-delete, unique per clinic among live rows); a name
  the master list already has is refused there. Seeded with the dental formulary's nine
  medicines. Two ACL backfills ride along (ADR-033): a team member holding every admin
  permission gets `medicines:*` — `canManageTeam` requires ALL of them, so a new admin
  resource would otherwise quietly demote every full super admin — and a scoped clinic
  gets `medicines:view` / `:create,:edit,:delete` where it holds `prescriptions:view` /
  `:create`. No doses are stored: picking a medicine fills its name only.
- Migration **`0133`** is data-only: a starting list of 196 common medicines in Pakistan
  (pain, antibiotics, antifungals, allergy, gut, steroids, skin, hair, vitamins, mouth and
  dental incl. local anaesthetics, heart, diabetes, thyroid, breathing, nerves), each with
  local brands, form, a common strength and its specialty tags. `ON CONFLICT DO NOTHING`,
  so a name already on the list is skipped, never overwritten. Names only — still to be
  read through by a doctor (brands and strengths), and edited at `/admin/medicines`.
- Migration **`0136`** is data-only: 91 more medicines from Pakistan's **National
  Essential Medicines List 2025** (the Ministry of NHS's gazette adoption of the WHO
  Model List, 24th list, notified 20 Oct 2025) — the ones a dental, skin or hair clinic
  prescribes or meets in a medical history and that `0132`/`0133` did not have.
  Hospital and programme medicines (cancer, HIV, TB, vaccines, IV fluids, anaesthesia
  gases) were left out, and so were four found not to be sold in Pakistan. Brands are
  the main ones on Pakistani listings (drugsinfo.pk and pharmacy sites), veterinary
  products excluded; an empty `brands` means it is sold under its generic name. Same
  rules as `0133`: `ON CONFLICT DO NOTHING`, names only, still to be read through by a
  doctor.
- Migration **`0137`** is data-only: the other 144 medicines on that list, judged for
  EVERY clinic on the platform — heart, ENT, children's, gynae, chest, general — since
  the master list is company-wide and `0136` had judged only dental/skin/hair. Children's
  vaccines, TB first-line, HIV and hepatitis tablets, antimalarials, cancer and hormone
  tablets, gynae, eye drops, psychiatry, clinic injections. Still out: anaesthesia, IV
  fluids, blood products, ICU and labour-ward drugs, drip chemotherapy, reserve
  antibiotics, devices, disinfectants, and anything with no Pakistani listing. **A brand
  sits under the ONE medicine it is, never under each ingredient** — every generic AND
  every brand is its own suggestion, de-duplicated by text, so a brand under two medicines
  is labelled with whichever comes first. Combination vaccines are therefore their own
  entries (MMR → Priorix, 6-in-1 → Infanrix Hexa/Hexaxim, 5-in-1 → Easyfive-TT) and the
  single-disease vaccines carry no combination brand. An empty `brands` usually means
  programme supply (HIV, TB). No specialty tag except six
  skin medicines — there is no heart/ENT/children's module, so `specialties` (module ids)
  has nothing to name.
- Migration **`0134`** adds `visits.scribe_language` (text, nullable) — the language
  the doctor said they dictated in ("en" / "ur"; NULL = let speech-to-text detect),
  stored so a retry and the recovery sweep transcribe the recording the same way.
  Text, not a lookup table: a bad value costs a worse transcript the doctor reviews,
  never a figure (ADR-027's test). See `.claude/ai-scribe.md` §3b.
- Migrations **`0138`/`0139`** — **per-line discounts**, each with its own "Borne by"
  (owner's decisions 2026-11-06, docs/per-line-discount-plan.md). ADDITIVE: every column
  defaults to what the app already did, so no existing bill, share or settlement moves —
  `scripts/test-old-visits-unchanged.ts` re-derives every visit's sales, shares and
  settlements in a rolled-back transaction and asserts they match what is stored (822 of
  822 on the dev database). Adds `discount_bearers` id 4 `proportional` (inserted FIRST,
  since the new columns default to it), the columns described under `appointments`,
  `procedures` and `appointment_procedures`, and CHECKs: percents 0–100 (ADR-021) and
  "proportional" on offers only (`treatment_plans` included). drizzle-kit wrote the
  vocabulary defaults as codes, which Postgres cannot cast to integer — the SQL carries
  the ids, as `0117` does. `bill-sql.ts` gained the consultation discount and
  `procedureRowNetSql` the patient line discount; `test-bill-parity.ts` covers both,
  held and not.
- Migration **`0135`** adds `prescriptions.visit_id` (→ visits, `set null`, UNIQUE
  where set): an APPROVED scribe note's medicines become a real prescription (owner's
  call, 2026-10-24), so they print with/without the letterhead, download, edit and
  delete like a typed one — the signed note is never changed. Created on approval
  (`core/patients/prescriptions.ts#createPrescriptionFromVisit`, idempotent), and the
  migration converted notes approved before, by the same rule as
  `core/lib/prescription-items.ts#noteDrugToItem` (drug → name, dosage → dose,
  "5 days" → duration, other duration wording → the line's note). A deleted one still
  counts, so the note's copy does not come back; the list shows each note once. An
  unapproved draft never becomes a prescription (CLAUDE.md §8).
- Migration **`0082`** makes the scribe ASYNC (delta D-08 / ADR-020). Adds
  `transcribing` and `failed` to the `visit_status` enum, plus
  `visits.transcribe_started_at` (timestamptz) and `visits.transcribe_error` (text).
  `POST /api/ai/scribe` now stores the audio, inserts the visit as `transcribing` and
  returns **202**; `core/ai/scribe-job.ts` fills it in from Next's `after()`. **Both new
  states are invisible to every clinical surface by construction** — each one filters
  `= 'draft'` or `= 'approved'` — which is worth preserving if you ever add a status.
  `transcribe_started_at` is the CLAIM: the job sets it before calling a provider, so a
  retry racing the recovery cron does the paid work once. The recovery sweep
  (`/api/cron/scribe-recover`, the 8th job) matches on
  **`coalesce(transcribe_started_at, created_at) < cutoff`** — a run whose `after()`
  callback never fired has a NULL start time, and `null < cutoff` is NULL, so a plain
  comparison would miss forever exactly the runs it exists to catch.
