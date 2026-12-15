@AGENTS.md

# CLAUDE.md — FlexicaAI

This file guides Claude Code when developing this application. Read it fully before writing any code. Follow these conventions strictly.

---

## 1. What we are building

FlexicaAI is a modular SaaS platform for dental clinics in Pakistan and the GCC. The first specialty is **dental**, but the architecture MUST support adding **derma** and **hair transplant** modules later without rewriting the core.

**The golden rule of this codebase: 70-80% of the code is shared CORE. 20-30% is specialty-specific MODULES. Never mix the two.**

### Current scope (build now)
- Core platform (shared infrastructure)
- Dental module only

### Future scope (architect for, do NOT build yet)
- Derma module
- Hair transplant module

When writing any feature, always ask: "Would a dentist, dermatologist, and hair surgeon all use this identically?" If yes → it goes in `/core`. If no → it goes in `/modules/{specialty}`.

---

## 2. Tech stack (do not deviate)

- **Framework:** Next.js 14+ (App Router, not Pages Router)
- **Language:** TypeScript (strict mode)
- **Styling:** Tailwind CSS + shadcn/ui components
- **Database:** PostgreSQL (self-hosted / local; no Supabase)
- **ORM / query layer:** Drizzle ORM over `pg` (node-postgres), single pool.
  Default to Drizzle; drop to raw SQL via `db.execute(sql\`…\`)` on the SAME pool
  for heavy analytics / hand-tuned queries. See `src/core/db/index.ts` for the policy.
- **Auth:** Custom session auth — `users` table (bcrypt hashes) + `sessions` table +
  HTTP-only cookie holding an opaque token (SHA-256 hash stored). No third-party auth.
- **File storage:** local filesystem — a real, persistent disk on the server
  (audio, PDFs, photos, attachments, logos). All access goes through
  `core/integrations/storage`, so an S3-compatible store can be swapped in later
  by changing that one module. (Was Supabase Storage.)
- **AI reasoning:** Anthropic Claude API (scribe, chat)
- **Voice transcription:** OpenAI Whisper API — or any OpenAI-compatible server via
  `WHISPER_BASE_URL`. A self-hosted **Speaches** (faster-whisper, large-v3-turbo) runs
  on the server for the TEST site since 2026-10-26, so patient audio stays on our
  machine; production still points at OpenAI until the owner says otherwise
  (`.claude/architecture.md` §7).
- **WhatsApp:** AiSensy (WhatsApp Business API provider)
- **Background jobs:** system **cron / systemd timers** on the server calling the
  `/api/cron/*` endpoints with the `CRON_SECRET`; add BullMQ + Redis only when needed
- **Hosting:** a **self-managed Linux server** (single node), Node running
  `next start` behind **nginx** as the TLS-terminating reverse proxy
- **PDF generation:** react-pdf or pdfkit

Do not introduce new libraries or frameworks without a clear reason. Prefer boring, proven choices.

> **Stack note (2026-07-06):** The DB/Auth/Storage stack was changed from Supabase to
> **local PostgreSQL + Drizzle + custom session auth** at the owner's direction. Any older
> references to Supabase elsewhere in this file are superseded by this section.

> **Hosting note (2026-08-21):** Hosting was changed from **Vercel** to a
> **self-managed Linux server** at the owner's direction. This is not a cosmetic
> swap — it is what makes several existing design choices CORRECT rather than
> merely tolerated, and it moves three constraints. See §2a. Any older reference to
> Vercel elsewhere in this file or in `/docs` is superseded.

---

## 2a. What the Linux server means (read before touching infra)

The app was architected **single-node-first** on purpose, and a persistent Linux box
is the deployment that assumption was written for. Two things that would be
liabilities on a serverless host are therefore *correct* here: **local-filesystem
storage** (a real disk persists, so clinical attachments are safe) and the
**in-memory rate limiter** (one Node process, so brute-force protection works).

**Three constraints this moves — do not lose these:**

1. **Nothing schedules the jobs unless you configure it.** There is no platform
   cron; `vercel.json` is inert. Run `sudo ./deploy/install-cron.sh all` (eight jobs;
   `core` installs only the six needing no API). Miss it and recalls, reminders and
   the nightly sales **reconciliation** never fire — silently, because a job that is
   never invoked raises no error. Verify afterwards with `./deploy/install-cron.sh
   check`. **Currently held** until launch (delta D-19), which is safe only while
   there are no live clinics.
2. **nginx's `proxy_read_timeout` is the request ceiling** (default **60s**), and
   `maxDuration` is a platform hint that does nothing here. The scribe no longer needs
   it raised — it returns 202 and the AI runs in a background job (ADR-020) — but
   **`client_max_body_size 6m` for the app** (uploads are Server Actions capped at 5 MB;
   `serverActions.bodySizeLimit` is 6mb in next.config.ts) **and `25m` on
   `/api/ai/scribe` are still required**, or a normal
   dictation is rejected at the proxy before the app sees it. Any future route that
   does hold a connection open still has to reckon with the 60s default.
3. **Single node is an assumption with teeth.** A second instance or PM2 *cluster*
   mode breaks local storage and the limiter **quietly**. Going multi-instance means
   doing the S3 and Redis swaps FIRST.

**Also ours to own:** TLS/HSTS at nginx · a process manager (systemd, or PM2 in
*fork* mode) · **backups of Postgres and `STORAGE_DIR` together** (one dataset —
restoring one without the other leaves rows pointing at missing attachments) · disk
monitoring · the server timezone that availability and reminders read from.

Full detail, and the triggers that force each change: `.claude/architecture.md` §7.

---

## 3. Folder structure (enforce strictly)

> **Architecture source of truth: `.claude/architecture.md`** — layer contracts,
> dependency rules, the decision log (ADRs), the deltas between code and intent, and
> the scaling triggers. Read it before any structural work, and **if your change
> alters a layer boundary, a dependency rule, the module contract, the deployment
> shape, or an architectural decision, update it in the SAME commit** (its §0 defines
> when). Ordinary features and fixes need no update.
>
> It is **not auto-imported** (it is ~94k chars and would push the always-loaded
> instructions past Claude Code's 150k limit) — **open it with Read** before any
> structural work, an ADR question, or touching deployment.

```
/src
  /app                          # Next.js App Router routes
    /(marketing)                # Public pages (SSG) — landing, pricing
    /(auth)                     # Login, signup
    /admin                      # Super Admin panel (you, the company)
    /clinic                     # Clinic Admin panel (clinic owner)
    /doctor                     # Doctor interface (voice scribe)
    /reception                  # Receptionist interface
    /api                        # API routes (backend)
      /ai
      /whatsapp
      /recall

  /core                         # SHARED PLATFORM — used by all specialties
    /auth                       # Session, roles, permissions
    /db                         # Database client, schema types, queries
    /ai
      /scribe-engine            # Generic voice→note engine (calls Whisper + Claude)
      /chat-engine              # Generic WhatsApp AI agent base
      /prompt-runner            # Generic prompt execution + error handling
    /integrations
      /whatsapp                 # WhatsApp send/receive (specialty-agnostic)
      /storage                  # File upload/download
      /payments                 # JazzCash, Easypaisa, Raast, Stripe
    /recall                     # Recall scheduler (runs rules, sends reminders)
    /notifications              # Email, WhatsApp, in-app alerts
    /ui                         # Shared UI components (buttons, tables, cards)
    /lib                        # Shared utilities, constants, helpers
    /types                      # Shared TypeScript types

  /modules                      # SPECIALTY-SPECIFIC — one folder per specialty
    /dental                     # BUILD THIS NOW
      /prompts                  # Dental-specific AI prompts
      /components               # Tooth chart, dental-specific UI
      /recall-rules.ts          # 6-month cleaning, etc.
      /drug-formulary.ts        # Dental medications (Pakistan brands)
      /treatment-templates.ts   # Dental treatment plan templates
      /config.ts                # Module metadata (name, features, pricing)
    /derma                      # DO NOT BUILD YET — folder may not exist
    /hair-transplant            # DO NOT BUILD YET — folder may not exist

  /config
    modules.ts                  # Registry of available modules
```

### Rules for this structure
- Nothing in `/core` may import from `/modules`. Core must never know which specialties exist.
- Modules may import from `/core`. That's the whole point — modules build on core.
- Each module is self-contained in its folder.
- If you're tempted to put specialty logic in core, stop. Make it a module.

---

## 4. The module system (the heart of the architecture)

### Every clinic has enabled modules

The `clinics` table has a `modules_enabled` column: a string array like `["dental"]` or `["derma", "hair_transplant"]`.

### Core must be module-aware, module-agnostic

Core code checks *which* modules are enabled but never hardcodes *what* they are:

```typescript
// GOOD — core checks the list, doesn't know specifics
const enabledModules = clinic.modules_enabled;
const prompts = enabledModules.map(m => loadModulePrompt(m));

// BAD — core hardcodes a specialty
if (clinic.specialty === "dental") { /* ... */ }  // NEVER do this in core
```

### Module registry pattern

`/config/modules.ts` is the single registry. Each module registers itself with a consistent interface:

```typescript
export interface ModuleDefinition {
  id: string;                    // "dental"
  name: string;                  // "Dental"
  scribePrompt: string;          // specialty AI prompt
  recallRules: RecallRule[];     // recall intervals
  drugFormulary: Drug[];         // specialty medications
  components: ModuleComponents;  // specialty UI components
  navItems: NavItem[];           // sidebar menu items
}
```

When you add derma later, you create `/modules/derma/config.ts` following the same interface and register it. No core changes needed. This is the test of good modular design: adding a module touches only `/modules` and the registry, never core logic.

### Loading modules at runtime

```typescript
function getClinicWorkspace(clinic: Clinic) {
  const modules = clinic.modules_enabled.map(id => loadModule(id));
  return {
    navItems: modules.flatMap(m => m.navItems),
    prompts: modules.map(m => m.scribePrompt),
    // ... only what the clinic's modules provide
  };
}
```

---

## 5. Database schema principles

Design every table to support multiple specialties from day one. The
**non-negotiable guardrails** (keep these in mind on every query):

- **Core tables are specialty-agnostic.** The `module` column is a free-text tag,
  never an enum — adding derma/hair must need no schema change.
- **Specialty data goes in related tables, not core.** Dental tooth-chart state
  lives in a `dental_records` table linked to `visits`, never as columns on core
  tables. When derma is added, `derma_records` is a new table; core tables never
  change.
- **Multi-tenancy:** every tenant table has `clinic_id`, and **every query filters
  by `clinic_id`** via the `byClinic()` helper (`src/core/db/tenant.ts`). The
  browser never queries the DB; all access is via Server Actions / Route Handlers.

**`src/core/db/schema/` is the source of truth** (split by domain behind a barrel —
import from `@/core/db/schema`). The full table-by-table
reference (columns, FK behaviours, enums, indexes) lives in
**`.claude/database.md`** — **open it with Read before touching the schema or a
migration**. It is not auto-imported (~115k chars; it would push the always-loaded
instructions past Claude Code's 150k limit).

---

## 6. The four user panels

Build these as separate route groups. Each respects the clinic's enabled modules.

1. **Super Admin** (`/admin`) — for the company (you). Create clinics, toggle modules, view billing, monitor usage. Only internal staff access this.
2. **Clinic Admin** (`/clinic`) — for the clinic owner. Manage staff, settings, view analytics, billing.
3. **Doctor** (`/doctor`) — voice scribe, patient records, prescriptions. Mobile-friendly (doctors use tablets).
4. **Receptionist** (`/reception`) — appointments, WhatsApp queue, payments.

Patients are NOT a panel — they interact via WhatsApp only (for now).

UI must show/hide features based on `modules_enabled`. A dental-only clinic never sees derma UI.

---

## 7. Rendering strategy (Next.js)

- **Marketing pages** (`/(marketing)`) → static (SSG). SEO matters.
- **Logged-in panels** → server components by default (SSR). Fresh data, no SEO needed.
- **Interactive features** (voice recorder, live WhatsApp queue) → client components (`"use client"`).

Default to server components. Only use client components for genuine interactivity.

This split is now load-bearing for security, not just speed: **a CSP nonce can only be
applied to a server-rendered response**, so the panels get a strict nonce-based
`script-src` and the prerendered public pages cannot (ADR-026). Changing what is static
here changes the CSP — check `src/proxy.ts` in the same breath.

---

## 8. The AI scribe engine (core) — the most important feature

Flow: doctor records (MediaRecorder) → `/api/ai/scribe` → Whisper transcribes →
Claude structures it using the ENABLED MODULE's prompt → saved as a **draft** visit →
doctor reviews, edits, approves. Full flow map, timeout budget and failure taxonomy:
`@.claude/ai-scribe.md`.

### Critical AI rules (non-negotiable)
- The scribe engine in `/core` is generic. It receives a prompt; it does not know dental from derma.
- The dental prompt lives in `/modules/dental/prompts`.
- **Every AI output is a DRAFT.** A clinician must review and approve before it becomes the record. Never auto-finalize medical notes or prescriptions. Who may record and approve is the `scribe:create` PERMISSION (split out of `clinical:create` on 2026-11-14), not the `doctor` role — in this market the clinic owner is usually the practising dentist, so the scribe actions gate on `can()` and admit any workspace role holding that grant. A note a clinician TYPES (`clinical:create`) is not AI output: it is saved approved, signed by its author. **A note written for ANOTHER doctor's patient** (any note — dictated or typed) waits in `pending_approval` for that doctor when their per-doctor `notes_need_approval` is on (default on, the clinic admin's switch); its chart change, prescription and recall wait too (ADR-038). A draft still belongs to whoever dictated it: only its author can reopen or approve it — with ONE opt-in exception, the `handover` grant, and only for a draft whose author can no longer log in (ADR-022).
- Drug names must be validated against the module's drug formulary before showing.
- Always include confidence handling: if transcription is unclear, flag it for the doctor rather than guessing.
- Log every AI interaction (input, output, doctor's edits) for the accuracy flywheel.
- **Never log a transcript or note** to console or an error tracker (§10).

### Claude API usage
- Use `claude-sonnet-5-5` for scribe (quality matters; effort `medium`, with a server-side
  fallback to `claude-sonnet-5` if it declines). Pinned in one place: `core/ai/prompt-runner`.
  Moved from Sonnet 4.6 on 2026-12-06 after a side-by-side on made-up dictations.
- Use a cheaper model (Haiku — `claude-haiku-5-5`, effort `low`) for simple WhatsApp auto-replies.
- Prompt the model to return ONLY JSON for structured notes; parse safely; handle malformed responses.

Read the imported contract before touching anything under `core/ai`.

@.claude/ai-scribe.md

---

## 9. Coding conventions

- TypeScript strict mode. No `any` unless truly unavoidable (comment why).
- Use server actions or API routes for mutations; never expose secrets to the client.
- All secrets (API keys) in environment variables, never committed.
- Validate all inputs (use zod) — including anything written into a `jsonb` column.
- Every database query filters by `clinic_id`; every read of a soft-deletable table
  filters `deleted_at IS NULL`.
- Keep functions small and single-purpose.
- Name things clearly: `generateDentalNote` not `genNote`.
- Prefer composition over inheritance.
- Write a brief comment above any non-obvious logic explaining WHY (not what).
- Handle errors explicitly — especially around AI calls, WhatsApp, and payments (these fail often).
- **A swallowed failure is `report()`ed, never silent** (`core/observability`).

---

## 10. Security & compliance (healthcare data)

- Patient data is sensitive. Encrypt in transit (HTTPS); enable Postgres encryption
  at rest on the deployment (disk/volume encryption or `pgcrypto` for specific fields).
- Enforce tenant isolation in the server query layer (filter every query by `clinic_id`);
  add native Postgres RLS later as defense-in-depth.
- Role-based access: a receptionist should not see clinical notes unless the clinic allows it.
- Audit log every action that touches patient data.
- Never log patient PII to console or error trackers in plain text. Report **ids, not names**.
- Consent: track patient consent for data use and (later) photo use.
- Data residency: architect so Pakistan data can stay in a Pakistan/nearby region and GCC data in-region later.
- Public surfaces (webhooks, cron endpoints, signed links) verify their secret in
  **constant time** and **fail closed in production**.

Working detail for §9 and §10 — server/client boundary, action shapes, the `report()`
contract, tenant guard, PII redaction, audit snapshots, consent, public surfaces:

@.claude/conventions.md

---

## 11. What to build first (strict order)

Do not jump ahead. Build in this sequence:

1. Project setup: Next.js + PostgreSQL/Drizzle + Tailwind + shadcn/ui
2. Auth: login/signup, roles, session
3. Core DB schema: clinics (with `modules_enabled`), users, patients, appointments, visits, recalls
4. Module registry + dental module skeleton (`/modules/dental/config.ts`)
5. Super Admin panel: create a clinic, enable dental module
6. Clinic Admin panel: dashboard, add staff, add patients
7. Doctor panel: **voice scribe** (record → transcribe → Claude → structured dental note → approve → save)
8. Prescription generator (dental formulary, PDF, WhatsApp delivery)
9. WhatsApp integration (send/receive)
10. Recall engine (capture next-visit date → schedule → send reminder → book)
11. Receptionist panel: appointments + WhatsApp queue
12. Owner dashboard: "Revenue Recovered" metric

Stop after this. That's the MVP. Do not build derma, hair, mobile apps, or advanced analytics until instructed.

### Post-MVP additions (built after the §11 MVP, at the owner's direction)

The §11 MVP is complete; the features below were added afterward on the owner's
instruction. They all still honour the core guardrails (core-vs-module, `clinic_id`
scoping, draft-then-approve, notifications best-effort). **Source of truth:**
`src/core/db/schema/` (schema) and `PROGRESS.md` (dated change log); new env vars
are in `.env.example`.

- **Owner "Revenue Recovered" dashboard** — an optional per-clinic feature the super
  admin toggles. Columns `clinics.avg_visit_value`, `clinics.features_enabled`
  (registry in `core/lib/features.ts`; specialty-agnostic).
  **The clinic Dashboard has one period for every figure** (owner, 2026-11-11): Today,
  This month (the calendar month so far, compared with the same days last month; the
  default), 3 months, 6 months, Year (rolling), remembered until sign-out. Two figures
  stay outside it and say so: upcoming appointments and doctors' unpaid shares (a
  balance). Outstanding is what visits in the period still owe, like Receivables.
  It has a Download PDF of the period shown (`PageDownloadPdf`).
- **Doctor scheduling** — per-weekday working hours + daily appointment cap +
  consultation fee. On `users`: `availability` (jsonb), `daily_appointment_limit`,
  `consultation_fee`. One validator — `core/appointments/availability.ts#checkDoctorSlot`
  — is enforced by both booking and reschedule. Seen as a week grid at
  `/clinic/schedule` (who is in, who is away, what is booked against them).
  **Specialties** (owner, 2026-12-04, `users.specialties`, `0158`): the clinic admin
  gives a doctor one or more specialty labels — at least one is REQUIRED for a doctor
  (owner, same day) — on Add / Edit team member (type or pick:
  the clinic's own names, then its modules' `doctorSpecialties`, then core's general
  list — any name is accepted); shown under the name on the team list and staff page
  and beside the name in the booking doctor picker.
  **Profile for patients** (owner, 2026-12-08, PA-CL-4, `0160`): on Add / Edit team
  member a doctor also has qualifications (degree + institution, subject and year
  optional, up to 8), practising since (a year, or "10 years" turned into one — the
  experience is worked out, never stored), registration (council + number, optional;
  "Registration number not added" until it is), About (300) and languages. A degree and practising since are OPTIONAL (owner, 2026-12-11;
  required 12-08 to 12-11): a doctor without them is saved and the Team list says
  "Profile incomplete". The CNIC stays REQUIRED (red * on Add and Edit). The photo is the doctor's ACCOUNT picture — the clinic admin can set it on the
  staff record (`/api/staff/[id]/avatar` serves it there). A doctor edits their own profile (not fee, hours, specialties) in
  Settings; managers cannot. Team list: "Profile incomplete". Rules in
  `core/users/doctor-profile.ts` (pure); degree suggestions from the module's
  `doctorQualifications`. `scripts/test-doctor-profile.ts`.
  **Patient app page** (owner, 2026-12-09, `0164`): WHETHER the clinic and each doctor
  are listed in the patient app is no longer a tick on the profile — it is
  `/clinic/patient-app`, a clinic switch (`clinics.show_in_patient_app`) and one switch
  per doctor. A doctor can be switched on whatever their profile has — the app shows
  what is there (owner, 2026-12-09); the row only notes what is missing (specialty,
  degree, practising since, CNIC, photo). **ACL `patient_app`**
  (view/edit) — clinic admin by default, grantable per person. The super admin or the
  clinic's account manager sets the same switches on the clinic's admin page
  (`clinics:edit` + `managesClinic`). One shared `core/ui/patient-app-manager.tsx`;
  rules in `core/clinics/patient-app.ts`. A doctor shows only when the clinic does.
  **Whether a clinic has the patient app at all** is a clinic FEATURE, `patient_app`
  (opt-in, off by default), ticked by the super admin or the clinic's account manager
  under Plan & features. Off: no Patient app page, menu item or permission at the
  clinic, no card on the admin page, the switches cannot be changed, and nobody at the
  clinic is listed (the stored switches are kept for when it is turned back on).
  **National identity number** (owner, 2026-12-08, PA-CL-11, `0161`): REQUIRED for a
  doctor on Add and Edit (a Pakistan CNIC only for now — owner, 2026-12-09; the GCC formats stay
  written in `OFFERED_NATIONAL_ID_CODES`'s module, off, and the save refuses a country not offered), stored only
  as an HMAC hash (`NATIONAL_ID_SECRET`, production-required, never change it) plus a
  masked form; never shown in full again, never to patients, never logged. It links
  one doctor across clinics; the same number twice in one clinic is refused. Typing
  one an active doctor elsewhere has offers **Copy profile** (public profile fields
  only, no clinic name, editable). **One doctor, several clinics** (owner, 2026-12-10): the
  doctor's PERSON facts (practising since, qualifications, registration, About,
  languages) should match everywhere — a save that differs from their newest copy
  elsewhere is held back with the differences side by side ("Use the other clinic's
  details" / "Keep these and save", the other clinic never named); the patient app shows
  the most recently saved; `/admin/doctors` (admin ACL `doctors:view` / `:edit`,
  `0165`/`0166`; account managers see their own clinics) shows every clinic's value of
  each differing detail, and the super admin or account manager ticks the right one and
  **saves it for every clinic**. Specialties and treatments may differ per clinic: each
  clinic's row shows its own, the heading and search all of them. Rules:
  `core/users/doctor-profile-match.ts` (pure), `core/admin/doctor-mismatches.ts`,
  `scripts/test-doctor-profile-match.ts`. `core/users/national-id.ts` (pure),
  `scripts/test-national-id.ts`.
  **Treatments offered** (owner, 2026-12-08, PA-CL-9, `0162`): chips on the profile,
  optional — picked from the module's `doctorTreatments` and core's general-medicine
  list (name + synonyms, English and Urdu; typing "RCT" or "taar" finds the entry) and
  stored as prefixed ids the patient app will search ("dental:rct", "general:ecg"), or
  typed extras shown but "not searched". **They follow the specialties** (owner,
  2026-12-09): each treatment names its specialties, and the form suggests those of
  the doctor's chosen specialties (all of them when none is on the list); typing still
  finds any. `core/users/treatment-catalog.ts`, `core/users/doctor-treatments.ts`,
  `app/clinic/doctor-specialties-context.tsx`, `scripts/test-doctor-treatments.ts`.
  **Specialty list for search** (PA-CL-5): core's general medical specialties
  (`core/users/specialty-catalog.ts`) + the module's `doctorSpecialties` (now entries
  with synonyms and problems: "dil", "chest pain" → Cardiologist). A doctor's label is
  searchable when it names an entry (worked out on read); otherwise its chip says "not
  searched". `scripts/test-specialty-catalog.ts`.
  **Procedures and services are searched** on New appointment / invoice (owner,
  2026-12-14, `MultiSearchPicker`: type, ↓, Enter); each person who books or bills can
  switch any of the four lists back to tick boxes in their own Settings → "Procedures &
  services" (`users.item_pickers`, `0174`, `core/users/item-pickers.ts`).
  **Reception's appointments list refreshes itself** every 30 s (`core/ui/auto-refresh.tsx`,
  PA-CL-7). **Patients' phones are all E.164** (PA-ID-1, `0163` index on `phone`;
  `npm run db:normalize-phones -- --apply` once per environment).
  **Map location** (owner, 2026-12-04, `clinics.latitude/longitude`, `0159`): the super
  admin or the clinic's account manager pastes the clinic's Google Maps coordinates
  (latitude first; a swapped pair is refused) under Patient-facing details. REQUIRED
  (owner, same day): Save stays off until a valid pair is typed, and a pin can be
  corrected but never cleared; also required on New clinic (one shared
  `app/admin/clinics/location-input.tsx`); clinics made before it show "No map location set". Patients
  then get a "Get directions" Google Maps link in the booking confirmation, the
  day-before reminder, the desk's Send on WhatsApp text and the "where are you?" reply
  (`core/clinics/location.ts`). The link is APPENDED as the last template param —
  booking `{{8}}`, reminder `{{6}}` — so the AiSensy templates need that placeholder
  added before it shows in a template message.
  **City** (owner, 2026-12-06, PA-CL-8): province + city are required the same way, on
  New clinic and the Owner & contact card (`app/admin/clinics/city-input.tsx`,
  `core/clinics/cities.ts#resolveClinicCity`) — the patient app searches by city; older
  clinics are found with the list's "No city yet" filter and filled in once.
  **Appointment number** (owner, 2026-11-12): once a doctor and date are picked, the
  booking form shows the number this visit will get — the lowest free number for that
  doctor that day — and staff may type another (#10 for a patient coming in an hour;
  the next bookings then take 6, 7, 8, 9, 11). A number already given is refused.
  Posted only when changed, so an untouched one is picked again at save time.
  **Print token** (owner, 2026-11-20): an appointment with a number has a thermal token
  slip — the number very large, the doctor, the patient and the "Powered by" line
  (`/clinic/appointments/[id]/token`, `appointments:view`). Since 2026-12-11 it is 54 mm
  wide (the clinic's old slip; `InvoicePrintFrame sheetWidthMm`) and also carries the
  clinic name, the appointment date and time, Referred to (specialty), MR#, phone,
  gender and invoice number — our big-number look kept — from the appointment
  page and each list row's "⋯" menu. **Save & print token** (owner, 2026-12-11) on New
  appointment books and prints it at once (once a doctor is picked; `?printDoc=token`
  on the landing page). The slip also shows the **bill** — each charge, Total, Paid and
  Due — only where the clinic has `sales` and the person `billing:view`.
  **Send on WhatsApp** (owner, 2026-11-20) on an appointment or invoice opens the patient's
  chat in the person's OWN WhatsApp (app or WhatsApp Web, a `wa.me` link) with the
  appointment — date, number, doctor, and the bill for whoever may see it — typed in; they
  press Send. Not the WhatsApp API. Needs `whatsapp:create`
  (`core/appointments/whatsapp-share.ts`, pure; `scripts/test-whatsapp-share.ts`). The same
  button is on each prescription and treatment plan on the patient's page
  (`core/ui/whatsapp-share-button.tsx`). Text only — a website cannot attach a file to a
  WhatsApp chat; the owner chose text over a link to the PDF.
  **Save & send WhatsApp** (owner, 2026-11-30) on New appointment, New invoice and the
  prescription form: saves, then opens that chat. A browser opens a tab only from a
  click, so the click opens a placeholder tab and the saved page points it at the chat
  (`core/ui/whatsapp-on-arrival.tsx`, `?wa=1`); without the tab it asks with one button.
  The appointments list and its printout run day by day in appointment-number order
  — those still to be seen first, then completed / cancelled / no-show — (time breaks
  ties; visits with no doctor, so no number, come last in each group).
  **ACL: `schedule`** — `view` for everyone in the clinic (a doctor sees only their own
  row), `edit` (the daily cap) for clinic admin + manager. The full editor — hours,
  flexible hours, fee — stays on the staff record behind `requireClinicAdmin()`.
- **Doctors and Patients directories** (owner, 2026-12-11): `/admin/doctors` (all
  doctors at every clinic; second tab "Details to confirm" = the PA-CL-11 confirm view at
  `/admin/doctors/differences`) and `/admin/patients` (all patients), each with search,
  Added period, clinic, city and its own filters, totals over the whole filtered set, and
  a CSV of exactly the list (same parser `core/admin/directory-params.ts`, same query
  `core/admin/directory.ts`). Admin ACL `doctors:view` / `patients:view`, given to every
  team role (`0167`); an account manager sees their own clinics only. Each CSV download
  is in the activity log with its count. No clinical notes in either.
- **Doctors in bulk** (owner, 2026-12-11): the clinic's Import data page
  (`/admin/clinics/[id]/import`, super admin / full admin / the clinic's account
  manager, on a new or existing clinic) has a **Doctors** pass — one row per doctor,
  Add team member's rules (name, mobile, specialty, CNIC required; hours optional),
  a username + password in the sheet are saved (the doctor sets their own at first
  sign-in); with both blank the doctor is added with NO login yet and the clinic admin
  sets it on Team ("No login yet", Set up login — owner, 2026-12-12; `core/auth/no-login.ts`); undoable (`users.import_batch_id`, `0169`).
  `core/admin/import/doctor-rows.ts` (pure) + `doctors.ts`; docs/import-plan.md §9.
  **Doctor shares by import** (owner, 2026-12-13): the doctors file also takes
  `consultation_share` and `procedure_share` (%); two more kinds CHANGE doctors already at
  the clinic — **Doctor shares** (fee, consultation share, all-procedures share; blank =
  unchanged) and **Doctor procedure shares** (one doctor × one procedure, the override;
  "Rs 1,500" becomes a % of the row's or the list's price). Doctor found by CNIC, mobile,
  then exact name. Undo puts the old values back except ones edited since
  (`import_batches.undo_data`, `0172`). `core/admin/import/doctor-shares.ts`,
  `share-rows.ts` (pure); docs/import-plan.md §11.
  **Prepare files with AI** (owner, 2026-12-13, ADR-040): a card on the same page takes
  whatever the clinic handed over (PDF, CSV, `.xlsx`, photos; 10 files / 25 MB) and Claude
  turns it into the Import templates, one CSV per kind, each row with `ai_warnings` (the
  Import page's own validation + what the cleaning changed) and `ai_source`. Claude only
  LOCATES on a spreadsheet (header + columns from the first 20 rows; code copies every
  row) and copies a PDF's rows verbatim; dates, money and dropped passwords are pure code.
  It writes NO clinic data — the files are checked and imported as usual. A price list
  with doctors' shares (a column per doctor, a doctor column, or one share for all)
  becomes the Doctor procedure shares file too. Patient data
  goes to Anthropic (privacy page); sources deleted once read, outputs after 30 days.
  **Its cost is OURS, not the clinic's** (owner, 2026-12-13): never in a clinic's
  serving cost or margin; the P&L counts it with operating expenses; shown (each run's
  cost, a card on Serving cost, the P&L breakdown) only with the admin grant
  `ai_import_cost:view` — full admins have it (`0173`), grantable on Team.
  `core/admin/import/ai-prepare.ts`, `import_ai_runs` (`0171`), docs/import-plan.md §10.
- **Team member mobile number** (owner, 2026-12-11): REQUIRED for every clinic role —
  doctor, receptionist, manager, clinic admin — on Add and Edit team member (`users.phone`,
  E.164 via `toE164`; members added before cannot be saved until one is typed). Shown
  on the Team list (tap to call, "No number yet" when missing), searchable there, and in
  the staff CSV. `formatPhoneForDisplay` (`core/lib/phone.ts`) writes it as the desk does.
- **Forgot password without sending anything** (owner, 2026-12-14, ADR-041, `0175`):
  a person who forgot their password files a request in the app — doctor / receptionist
  / manager → their clinic admins (bell, Team badge, notice on the staff record); a
  clinic admin → their account manager, else a full admin; the company team → a full
  admin (`/admin/password-requests` + an Overview card). The answer is "Set temporary
  password" (a suggestion, Copy; they change it at sign-in) or "Not them, dismiss". The
  **owner and full admins** reset with their **authenticator app** or a backup code
  instead — so it is REQUIRED for them (`must_set_up_authenticator` →
  `/setup-authenticator`, QR code, backup codes; cannot be turned off, only moved to a
  new phone). **"Remember this device"** (owner, 2026-12-16, `0176` `trusted_devices`): a
  tick on the code step skips the CODE (never the password) on that browser from then on,
  with no expiry; forgotten on Security → Remembered devices, by a password change or
  reset, "Sign out other devices" (keeps this one) or a new authenticator
  (`core/auth/trusted-device.ts`). **Forgot password shows everyone one form**
  (owner, 2026-12-16): username → Send request. An owner or full admin with the
  authenticator is then taken to the code step (`resetsWithAuthenticator`; "Not you?",
  backup code, or "Lost your phone and backup codes? Send a request instead"); anyone
  else sees "Request sent". The owner accepted that this tells the page which usernames
  are full admins (bounded by the request limits). Never pick the form from the
  browser's remembered device — a shared computer remembers one person.
  Last resort on the server: `npm run user:reset-password -- <username>`.
  `core/auth/reset-request-rules.ts` (pure), `reset-requests.ts`, `authenticator-reset.ts`,
  `scripts/test-reset-requests.ts`. Keep the server clock synced.
- **Doctor leave / vacation** — `doctor_leaves` table. Setting leave cancels the
  doctor's appointments in the range and blocks new bookings. **ACL: `leave`**
  (view/create/edit/delete) — held by receptionist, manager and clinic admin; a doctor
  holds it for their OWN leave only, re-checked in the actions. Deliberately separate
  from `schedule` (ADR-033): reading the rota to book against it is not the same
  authority as declaring a doctor absent, or as re-shaping their capacity.
- **Appointments beyond reception** — clinic admin can manage appointments
  (`/clinic/appointments`, `…/new`) and full staff records (`/clinic/staff/[id]`);
  the appointment actions accept receptionist OR clinic_admin.
- **WhatsApp appointment lifecycle** (`core/notifications/appointment.ts`, campaigns in
  env): booking confirmation, cancellation notice, day-before reminder (cron
  `/api/cron/reminders`, `appointments.reminder_sent_at`), and patient self-service
  over inbound replies — **reschedule** (`core/appointments/reschedule.ts`) and
  **new booking** (`core/appointments/booking.ts`), both parsing dates via
  `parse-when.ts` and validating via `checkDoctorSlot`. Wired in the inbound webhook.
- **Voice scribe switched per clinic** (`0148`, owner 2026-11-14) — the `voice_scribe`
  feature, on for every clinic (and every new one) until the super admin or the
  clinic's account manager unticks it. Off: no recording, no AI drafts (route and
  actions refuse, not just the UI), and the page becomes "Clinical notes" — queue and
  recent notes stay. **Two per-person grants the clinic admin gives** (`0149`):
  **Voice scribe** (`scribe:create` — record and approve the AI draft; offered only
  where the clinic has the scribe) and **Clinical notes → Create** (`clinical:create` —
  write a note by hand: "Type the note" beside "Start recording", or "Write note" on
  the patient's page; saved approved, signed by its author, with the same allergy and
  medicine checks, chart, prescription and recall as an approved draft). Doctors and
  clinic admins hold both by default. **The page lists the period's appointments**
  (`0150`/`0151`, owner 2026-11-14): Today, This month, 3/6/9 months, Year or two dates;
  a Doctor filter (a doctor sees only their own) and a Note filter (none yet / waiting /
  written); each row says who wrote its note, recorded or typed, and who approved it, and
  one without a note opens the note screen for that appointment (so does a row of the
  compact "Your queue today" card above it; a row with a note opens the patient).
  **A saved note can be edited or deleted** (`0157`, owner 2026-11-19/20), dictated or
  typed, from the patient's clinical history — on the **Clinical notes** ACL row: `clinical:edit`
  (doctors + clinic admins by default; the earlier text is kept in `clinical_note_versions` and the
  note shows "edited by …") and `clinical:delete` (clinic admins by default; password step-up, to
  Trash with the prescription and waiting recall made from it, restored together). **Whose patient**: every
  note has a treating doctor; one someone else writes waits for that doctor's approval
  unless the clinic admin turned it off for them (staff record → Clinical notes) —
  Approve, or Send back with a reason (ADR-038). **A team member who
  is not a full admin can change only the clinics they manage** — EVERY admin action that
  names a clinic or a clinic's staff member re-checks it on the server through one
  predicate, `core/auth/admin-permissions.ts#managesClinic` (settings, status, trial,
  contacts, account manager, price, payments, impersonation, logo/letterhead, import,
  staff profile/password/suspend, delete). The staff actions reach CLINIC users only
  (`clinicOfClinicUser`), never the company's own team.
- **Per-user ACL (permissions)** — two-tier: super admin → clinic capabilities, and
  clinic admin → per-user `resource:action` grants (`users.permissions`; catalog +
  role defaults in `core/auth/permissions.ts`). A `manager` role was added. Unified
  `/clinic` workspace: all clinic staff share it, nav + pages gate on permissions
  (`requireWorkspace`). Staff/settings management stays clinic-admin-only — but a
  clinic may now have **more than one `clinic_admin`** (2026-08-26): admins are peers
  and can create, edit, suspend and delete each other, because the alternative people
  reach for is a shared login, which destroys the audit trail §10 exists to keep. The
  one invariant that makes that safe: **a clinic can never be left with no active
  admin** (`core/users/clinic-staff.ts#assertNotLastAdmin`; the last one's suspend and
  delete controls are withheld in the UI and refused server-side).
- **Sales** — priced `procedures`, per-appointment `appointment_procedures` line
  items (+ per-line & appointment discounts), and a realised-revenue `sales` ledger
  → the `/clinic/sales` report + dashboard card. Gated by the `sales` feature.
  Bill math is centralised in `core/appointments/fee.ts`.
- **Soft delete + Trash** — NOTHING is hard-deleted. Every deletable table carries
  `deleted_at`/`deleted_by`/`delete_group`/`deleted_by_cascade` (`softDeleteColumns()`);
  every read filters `notDeleted()`; deletes UPDATE those columns and cascade-hide
  children under one group. `/clinic/trash` (within `clinics.trash_retention_days`,
  default 30) and `/admin/trash` (all clinics, no window) list + **Restore**
  (`core/trash`), gated by the `trash` permission. The ONLY physical delete is a
  super-admin legal **purge**. Search + type/actor/date/clinic filters on both.
- **Super-admin control plane** (`/admin`) — the COMPANY's panel (`docs/super-admin-plan.md`):
  clinic subscription **billing** (`clinic_payments`, advance/partial + overdue +
  follow-up), a two-tier **admin ACL** (`users.permissions` admin `resource:action`
  slugs; NULL = the `owner`), **team** management (suspend/deactivate + a `team`
  capability + password step-up on delete), account-manager **assignment**
  (`clinics.assigned_to`) with scoped visibility, **impersonation** (read-only "view
  as clinic"), **announcements**, 2FA/security, and per-clinic **capabilities**/features.
- **Owner Finance** — "how much are WE (FlexicaAI) earning?" (`docs/owner-finance-plan.md`),
  all **core**, each area under its own admin capability (`pnl` · `serving_cost` ·
  `expenses` · `sub_invoices`, independently grantable) + the `revenue:view` gate:
  **serving cost** (AI + WhatsApp, **metered** per Whisper-minute / Claude-token via
  `ai_usage`, flat estimate fallback; `platform_cost_rates`), a company **operating-
  expenses** ledger (`company_expenses`), the **P&L** (collected − serving cost − opex
  = net profit; cash-aware for refunds/credits), **subscription invoices** to clinics
  (`clinic_invoices`, company-global numbering from FA-INV-1001, `0156`), and a CSV export. `core/admin/cost.ts`
  / `pnl.ts` / `company-expenses.ts` / `clinic-invoices.ts`.
  **Each invoice has a status** (`0142`, owner's call 2026-11-11): a payment is recorded
  AGAINST an invoice ("Record payment" on the invoice, or linked later from the payment
  history), and the invoice shows Paid / Partly paid / Unpaid / Overdue (past `due_on`)
  with a payment-status filter — derived in the pure `core/admin/invoice-status.ts`,
  never stored. The clinic's balance is unchanged by this: it still counts every payment.
  An issued invoice can be **edited** (`0143`, admin ACL `sub_invoices:edit`, granted to
  whoever could already issue one): amount, period, due date, note — never its clinic or
  number; the list marks it "Edited", the activity log keeps old → new.
  **The period sets the amount** (owner, 2026-11-16): on Issue invoice, Period start and
  end fill Amount with the clinic's monthly price × the months between them (a part
  month pro rata on 30 days; a new start proposes one month's end). Still editable — a
  typed amount is kept until "Use Rs …" puts the worked-out one back.
  The printed invoice and its PDF show a **Months** column ("6 months", "2 months 10
  days"), counted by the same pure `periodLength` in `core/admin/invoice-status.ts`.
  **Tax is an "Add tax" tick per invoice** (`0145`, owner 2026-11-11): name + rate typed
  on the invoice (defaults and the company NTN/STRN set by full admins on the invoices
  page); the clinic owes amount + tax and the printout (always titled "Invoice") shows the tax
  line and the NTN/STRN (an invoice without tax prints neither). No rate
  is assumed — which tax applies depends on registration and the clinic's province.
  **The rate fills from the clinic's province** (`0146`, owner 2026-11-11): a name + rate
  per province on the same card (`company_settings.province_tax`, pure
  `taxForProvince`), the default when the province has none; still editable per invoice.
  Editing an invoice opens on the province rate too, naming the rate it was issued with
  and offering "Keep" for it.
  The P&L does not yet separate tax collected from revenue.
  **One-time fees** (`0152`, owner 2026-11-17): training & implementation (the default),
  training, implementation, data migration or other one-off charges to a clinic (`clinic_fees`, admin ACL **`fees`**
  view/create/delete; an account manager on their own clinics only). Added and listed on
  the clinic page ("One-time fees" card: charged / paid / still owed, per fee). Billed by
  ticking them on Issue invoice — the invoice's `amount` includes them (`fee_amount`
  subtotal, `fee_lines` snapshot), printed one line each beside the subscription; a fee
  is "invoiced" only while a live invoice lists it, so voiding frees it and a restore
  that would bill it twice is refused. **Fee money is never subscription months:** each
  payment carries `fee_amount` (fees FIRST by default — the invoice's open fees, else the
  clinic's — or as typed), and every balance, dues list and payment rating reads
  `subscriptionShare` (pure `core/admin/clinic-fee-rules.ts`). Unpaid fees never make a
  clinic overdue. The P&L splits collected revenue into subscription and one-time fees.
  **Invoice discount** (`0154`, owner 2026-11-17): Issue / Edit invoice take a Discount
  as % or Rs, before tax, on the whole invoice, the subscription only or the one-time
  fees only (`discount_on`, `0155`; the choice shows when the invoice has both); the invoice and its
  PDF show only the rupees ("Discount − Rs 1,000", never "10%"), and a fees-only one names
  the fee ("Discount on Training & implementation"); the PDF never says "one-time fees". Each discount also
  writes a matching **credit** to the clinic, split between subscription and fees as the
  discount was (in proportion for the whole invoice), because the balance never reads invoices — without it the clinic would
  still owe, and go overdue for, what was forgiven. The credit changes, voids and
  restores only with its invoice (shown as "Discount on FA-INV-…", no Void, no link).
  `scripts/test-invoice-discount.ts`.
  `scripts/test-clinic-fees.ts`.
  A team member who is not a full admin sees and acts on only the clinics they manage.
- **Free trials** (owner, 2026-11-17, ADR-039) — "Start this clinic on a free trial"
  with an end date on New clinic, or **Start free trial** on an active clinic never
  billed; on the clinic page the super admin or its account manager sets the end date
  (any day after today); **End trial now** is the owner's / a full admin's, with a
  password, because it locks the clinic out. A trial clinic is not billed; **Activate
  (paid)** starts billing that day, and billing starts only once (a resume keeps it).
  Every staff member sees a "Free trial · ends …" notice — a bottom pill on a computer, a
  bar under the top bar on a phone or tablet (amber, with the account
  manager's number, in the last 7 days) — the super admin or account manager can hide
  it ("Show trial notice to clinic staff", `clinics.trial_notice_enabled`, `0153`; the
  trial still ends on its date); when it ends they are locked out and the lock
  screen says who to call. **A clinic that cannot be used sends its patients nothing**
  (one check in `sendWhatsAppToPatient`; the crons skip it via `clinicUsableSql`; an
  inbound message is stored but not acted on), and when it comes back the recalls that
  fell due meanwhile are cancelled, not sent late. `scripts/test-clinic-trial.ts`.
- **Owner Overview** (`/admin/overview`, the super-admin's landing page) — company at a
  glance: money KPIs (`getCompanyMetrics`), **churn risk** (a live clinic quiet ≥ N
  days — visits/appointments/WhatsApp/logins — threshold persisted in
  `company_settings`), per-clinic **activity/usage/margin**, and **usage/cost anomaly
  flags** (loss / high-cost / spike, tunable thresholds). `core/admin/health.ts`,
  `core/admin/company-settings.ts`.
- **Clinic analytics** (`/admin/clinics/[id]`, a printable modal) — the per-clinic
  scorecard, in two halves the owner asked for together: (A) **how the clinic pays US** —
  a 0–5 rating derived from how late each month settled, category bands (Early / On-Time /
  Delayed / Overdue / Defaulter / Outstanding, plus **Not yet due** for a month still
  inside `grace_days`, which is excluded from every figure), an adaptive period ladder,
  and the month-by-month history; and (B) **how the clinic's own business is doing** —
  patients, appointments, no-show rate (over EXPECTED visits, i.e. completed + no-show),
  visits and scribe runs, WhatsApp traffic, collected and outstanding. The period buttons
  drive both halves. `core/admin/clinic-analytics.ts`, `payment-behaviour.ts`,
  `payer-categories.ts`.
- **Clinic price history** (`clinic_price_changes`, ADR-032) — what a clinic was charged,
  month by month. `clinics.monthly_price` is only "what the NEXT month costs"; anything
  walking a clinic's billing history reads `core/admin/price-schedule.ts` instead, so a
  price rise can never re-price months already paid. Both the dues balance and the
  payment rating read the one schedule.
- **Petty cash** (`cash_counts` + `cash_transfers`, `docs/petty-cash-plan.md`) — the
  shared front-desk drawer, reconciled at each handover: "does the cash in the box match
  the system?" **It is a RECONCILIATION over the existing cash ledgers, not a second
  ledger** — `core/finance/petty-cash.ts` reads cash payments, refunds, expenses and
  payouts and stores only what they cannot know (what was counted, and cash moved
  without being a cost). One formula, one place. **ACL: `cash`** (view/create, no
  delete) ∩ the `finance` feature; clinic admin may change any entry, everyone else only
  their own, and everyone sees all. "Paid for something" writes a real EXPENSE
  (`expenses.from_drawer` marks where it was typed) — a cash purchase is a cost and
  belongs in the P&L, while banking or topping up only moves money between pockets.

- **Account manager contact** (`core/clinics/account-manager.ts`, migration `0116`) —
  the clinic is shown who looks after its account and how to reach them
  (`/clinic/settings`), falling back to the company's own contact
  (`company_settings.support_phone`, and beneath that `BRAND_PHONE`/`BRAND_EMAIL` so it
  is never empty) when it has no manager, when the manager has no number, or when they
  can no longer sign in. A clinic admin is also told ONCE, for 14
  days, when the manager changes — a DERIVED notice in the workspace, not an
  announcement row, so nobody has to write it and it cannot be left active. A
  "Don't notify the clinic" tick on the assign control skips that announcement for a
  temporary cover, by simply not writing `assigned_at`. Team
  members carry a `phone` (E.164, required at the form). `assigned_to` and
  `assigned_at` are written only as a pair by `accountManagerFields()`; clearing the
  manager clears the date, which is what keeps an UNASSIGNED clinic silent rather than
  told it has nobody.

- **Revenue shares by visit** (owner, 2026-12-11): `/clinic/shares` has a "By visit"
  card for the period — each patient (MRN, date), the bill before discount, the
  discount, what was received, the doctor's share, the doctor's discount cut, what the
  doctor earned and what the clinic kept (not on a doctor's own view), with totals and a
  CSV (`type=share-visits`). The doctor's share is BEFORE the discount and
  the cut is what the discount really cost them (owner, 2026-12-12: Rs 4,000 filling,
  Rs 1,000 off, split at a 10% share → Rs 400, −Rs 100, Rs 300 — it had shown Rs 300
  and "—", because the share on the discounted bill already takes the doctor's part).
  Each row shows its **invoice number** (opens the invoice; "void" when voided) and
  **where the visit was made** — Invoice / Appointment / WhatsApp (owner, 2026-12-12;
  `appointments.source` = `invoice` for New invoice from `0170`; older invoices read
  Appointment, nothing recorded which). By visit's own filters, in the URL under `v`:
  Search (`vq` — patient name, phone, MR# or the invoice number, exactly), Made from
  (`vorigin`) and Discount (`vdiscount`: with / none / the doctor bore part); the CSV
  carries them and the Invoice and Made from columns. `SalesFilters` gained `search`.
  Each row shows when the visit was **added** (date and time) and, under it, "Edited …"
  when it was (`appointments.edited_at`, the invoice's "Edited:"); the visit added LAST
  is on top (`order by created_at desc`, owner 2026-12-12); the CSV has Added and Edited. One query, `core/sales/share-visits.ts`, read from the same
  ledgers as the page; `scripts/test-share-visits.ts` holds its totals to the page's.
  A doctor's CSV is always their own (the balances CSV too, fixed the same day).
  Each section of the page — Earned vs paid, By visit, Payments — has its OWN period
  and doctor (owner, same day), in the URL under a prefix (`c` / `v` / `p`:
  `vperiod`, `vdoctorId`…; `SalesFilters prefix`, which rewrites only its own params);
  a section without its own doctor follows the page's (`doctorId`, from By doctor).
  Clicking a doctor in By doctor clears every section's own doctor and KEEPS the periods
  picked, so all sections show that doctor; "All doctors" keeps the periods too
  (owner, 2026-12-12). `SalesFilters` re-reads its values when the URL changes. On
  that one doctor's page the sections offer NO doctor dropdown and all show them.
  By visit and Payments page 20/50/100; Payments opens on All, has no dates.

- **Services & other charges, deposits** (`0125`, ADR-036) — a Services price list
  beside Procedures (room, X-ray, medicines: no doctor share, price editable on the bill,
  and — since 2026-10-18 — a clinic offer like a procedure's; **ACL: `services`**, clinic admin by default, scoped per clinic by the super
  admin / account manager), one-off "other charges" on any bill, and a deposit held on
  the visit until it is settled by a refund or **Keep as credit**.

- **Price changed on one bill** (`0140`, `docs/line-price-plan.md`, owner's call
  2026-11-06) — a procedure's price, like a service's, can be changed on one booking
  or invoice; not the consultation fee. A changed price is FINAL — the clinic offer
  does not come off it (only "+ Discount" shows as a discount); the doctor's share
  follows the charged price; the patient's invoice shows only that. A lower price is not a
  discount and asks no approval (yet — §5 of the plan keeps room for it); the list
  price is kept on the line (`list_price`) and every changed line is listed under
  "Price changes" on the Discounts page. **ACL: `bill_price`** (edit only, covers
  procedures AND services, not one-off charges) — clinic admin only by default; the
  clinic admin ticks it per person (owner's call, 2026-11-07). Without it the price box
  is hidden and the server drops a typed price (`actions.ts#withPricePermission`).

- **MRN series per clinic** (`0126`) — the super admin / account manager sets a
  clinic's starting MRN (`FA-100001`, `GS-00000001`; letters, numbers, `-`, 3–15 chars,
  ≥3 trailing digits). Each patient's MRN is STORED and never changes; changing the
  series affects new patients only (`core/patients/mrn.ts`, `mrn-series.ts`).

- **Typed prescriptions on the clinic letterhead** (`0128`) — the desk enters what the
  doctor wrote (medicine lines like the medical history's, notes, the prescribing doctor,
  optional appointment); downloaded or printed as A4 on the clinic's own letterhead, which
  the account manager uploads with four margins and a live preview. "Print without letterhead" (was "Print on pad") prints
  only the writing for pre-printed pads. **ACL:** receptionist and manager now hold
  `prescriptions` view/create/edit/delete by default. An APPROVED scribe note's
  medicines become one of these on approval (`0135`), so they get every option too;
  the signed note itself is never changed.

- **Treatment-plan discounts** (`0130`) — per treatment and overall, with an optional plan
  doctor and "Discount by" clinic / doctor / both (a split), chosen once per plan and
  shown on the plan's card — NOT printed on the estimate (owner's call, 2026-10-21: who
  gives the discount is between the clinic and its doctor). A procedure's clinic offer is
  snapshotted onto the item and can be removed. Booking items from the plan puts each
  item's share of the plan discount on ITS OWN line, borne as the plan says, with **no
  approval** while it is left unchanged (`appointment_procedures.discount_from_plan`).
  Math in `core/patients/plan-bill.ts`. The estimate also prints on the clinic's letterhead
  (`/api/estimate/[id]`, with or without the letterhead, like a typed prescription).

- **Per-line discounts** (`0138`/`0139`, ADR-037, `docs/per-line-discount-plan.md`) —
  each procedure, service, other charge and the consultation can carry its own patient
  discount, and a procedure's or the consultation's has its own Borne by (clinic /
  doctor / split; a doctor-borne one is charged to THAT line's doctor). The whole-visit
  discount stays. Each discount waits only on the approval of whoever bears it.
  `appointments.bearing_version` keeps every older visit on the old one-bearer rule.
  Offers gained a Borne by too (default "In proportion", the old rule).
  **Each clinic sets who bears a NEW discount** (`0147`, owner 2026-11-11): Clinic,
  Doctor or Split in `/clinic/settings`, clinic admin only. Every discount box — whole
  visit, consultation, each line, a treatment plan — opens on it
  (`DiscountDefaultProvider` in the clinic layout); staff can still change it, a
  doctor-borne part still needs that doctor's approval, and discounts already given
  are untouched. Offers keep their own default.
  **Consultation fee ticked by default** (`0168`, owner 2026-12-11): two clinic admin
  switches in `/clinic/settings`, New appointments and New invoices
  (`clinics.consultation_ticked_on_appointment` / `_on_invoice`, off by default as
  before) — on, that form opens with the doctor's consultation fee ticked (handed down with the discount default,
  `DiscountDefaultProvider`); staff can still untick it, and saved visits keep theirs.
  **A split's doctor part is the doctor's own share %** (owner, 2026-11-11): 20% share
  → bears 20%, 0% → none; per procedure (overrides included), the consultation share
  for the consultation, and the share of the bill for the whole visit
  (`weightedSharePart`). The form fills it as an ordinary split % (so billing and
  approvals are unchanged) and keeps it in step with the doctor until someone types a
  part (`LineDisc.splitAuto`). The doctors' rates reach the browser only where Split
  is the default, and only for someone who books or plans.

- **Medicines** (`0132`, owner's call 2026-10-19) — a company MASTER list
  (`medicines`, no clinic_id, `/admin/medicines`, admin ACL **`medicines`**) that every
  clinic's prescription and medical-history medicine lines suggest from, plus each
  clinic's OWN list (`clinic_medicines`, `/clinic/medicines`, clinic ACL **`medicines`**,
  clinic admin manages, others view) that only that clinic sees and that never reaches
  the master list by itself — the super admin sees what clinics added and copies a
  useful one in. Names only: picking a medicine fills the name, no dose, no warning.
  A medicine's `specialties` (module ids as text) put it first for clinics of that
  specialty. `core/clinical/medicines.ts`, `scripts/test-medicines.ts`.

- **WhatsApp message credits per clinic** — PLANNED, not built (owner, 2026-11-10;
  `docs/whatsapp-allowance-plan.md`): the super admin adds packs of any size (300, 500…)
  that never expire; no free messages with the subscription. Each pack has a price and
  is Unpaid / Partly paid / Paid, usable at once either way; its payments live with the
  pack, NOT in `clinic_payments` (which would pay subscription months). At zero the
  automatic and AI messages stop (cancellation notices still go). The rate per message is
  typed per pack (paisa allowed); the limit starts with a clinic's first pack; warnings at
  20% of the last pack and at zero (owner, 2026-11-11).
- **WhatsApp build order** — `docs/whatsapp-build-plan.md` (2026-11-10) sequences the
  three WhatsApp plans below plus receiving and going live; read it before starting any
  WhatsApp step.
- **Sending through WeTarSeel** — PLANNED, not built (owner, 2026-11-10;
  `docs/whatsapp-wetarseel-sending-plan.md`): a third provider (`WHATSAPP_PROVIDER=wetarseel`)
  with one WeTarSeel API key per clinic, stored ENCRYPTED (`WHATSAPP_KEY_SECRET`), set by
  `clinics:edit` admins; a clinic without a key does not send; no automatic retries; the
  AI reply in `{{1}}` is shortened to stay under Meta's 1,024-character body limit.
  Coexistence is confirmed; receiving waits on WeTarSeel's webhook answers.
- **WhatsApp automations per clinic** — PLANNED, not built (owner, 2026-11-10;
  `docs/whatsapp-automations-plan.md`): every automatic message or reply is an on/off
  switch per clinic, set only by the super admin or the clinic's account manager, under
  a main "WhatsApp API" switch. A notice that is off goes on a "To send by hand" list; a
  reply that is off goes to the staff queue.

Still NOT to build without instruction (§11/§12 unchanged): derma, hair, mobile apps,
advanced analytics.

---

## 12. Anti-patterns — do NOT do these

- Do NOT hardcode "dental" logic in `/core`. Core is specialty-agnostic.
- Do NOT build derma or hair modules now. Only architect for them.
- Do NOT over-abstract. Build dental concretely; extract patterns into core only when a second module actually needs them.
- Do NOT auto-finalize AI-generated medical content. Always approved by a clinician holding `scribe:create`, and only ever by the author of that draft — unless the author can no longer log in AND the approver holds `handover` (ADR-022; nothing else relaxes this).
- Do NOT put specialty columns on core tables. Use related specialty tables.
- Do NOT skip `clinic_id` filtering on any query.
- Do NOT hard-delete records. Everything soft-deletes to Trash (`softDeleteColumns()`);
  a delete UPDATEs `deleted_at` and every read must include `notDeleted()`. The only
  `db.delete()` on a soft-deletable table is the super-admin legal purge (`core/trash`).
- Do NOT add features outside the current MVP scope, even if they seem quick.
- Do NOT introduce new major dependencies without justification.
- Do NOT build a separate backend. Next.js API routes are the backend for now.

---

## 13. When adding a new module later (reference for the future)

To add derma (or hair) — this should touch ONLY `/modules` and the registry:
1. Create `/modules/derma/` with: `config.ts`, `prompts/`, `components/`, `recall-rules.ts`, `drug-formulary.ts`
2. Register it in `/config/modules.ts`
3. Enable it for a clinic via `modules_enabled`
4. Zero changes to `/core` should be required.

If adding a module requires changing core logic, the core was not properly abstracted — fix the abstraction, don't patch the module in.

---

## 14. Definition of done for any feature

- Works for a dental clinic end to end
- Respects `modules_enabled` (hidden/shown correctly)
- Filters by `clinic_id` everywhere
- AI outputs are draft-then-approved
- Errors handled gracefully — a swallowed failure is `report()`ed, never silent
- No secrets in client code, and no patient PII in logs or reports
- TypeScript compiles with no errors
- Core has no knowledge of specific specialties
- **If it changed the architecture, `.claude/architecture.md` was updated in the
  same commit** (its §0 defines "changed the architecture")

---

## 15. Quick reference — the mental test

Before writing any code, ask:
1. **Core or module?** Would all three specialties use this identically? → core. Else → module.
2. **Does it respect modules_enabled?** Will a dental-only clinic correctly not see other modules?
3. **Is patient data filtered by clinic_id?**
4. **Is AI output approved by its author, not auto-finalized?**
5. **Am I staying in MVP scope?**
6. **Which layer owns this?** A query belongs in `core/<domain>`, never in a page or
   action; anything two panels share belongs in `core/ui`. (`.claude/architecture.md` §2)

If all six pass, proceed. If not, rethink before coding.
`.claude/architecture.md` §8 is the longer version of this checklist.

---

## 16. When this file grows — how to split it

Keep this as a single file while it is under ~500 lines. Do NOT split prematurely — the right boundaries only become clear once the project grows. Split when this file crosses ~500 lines, or when a single section (e.g. the full database schema, or a module spec) becomes large enough to stand on its own.

### The split principle
Keep the **always-true guardrails** in this root file. Move **reference detail** into imported files. Claude Code loads the root on every session, so the non-negotiable rules must live here; bulky detail can be imported as needed.

- **Stays in root CLAUDE.md (always loaded, keep short):** the golden rule (70-80% core / 20-30% modules), tech stack, build order, anti-patterns, and the section 15 mental test.
- **Moves into imported files (loaded as needed):** detailed database schema, full architecture spec, and each module's specification.

### Target structure when splitting
```
/CLAUDE.md                    # short: golden rules + imports + build order
/.claude/
  database.md                 # schema, multi-tenancy, RLS (section 5) — DONE (read on demand, §5)
  architecture.md             # layers, dependency rules, DECISION LOG, deltas — DONE (read on demand, §3)
  ai-scribe.md                # scribe engine rules (section 8) — DONE (imported by §8)
  conventions.md              # coding style + security (sections 9-10) — DONE (imported by §9/§10)
  /modules/
    dental.md                 # dental module spec (build now)
    derma.md                  # later
    hair.md                   # later
```
**Status:** all four are split out and referenced from the section each expands —
`architecture.md` (§3), `database.md` (§5), `ai-scribe.md` (§8), `conventions.md`
(§9/§10). Root keeps the non-negotiables inline so they are impossible to miss; the
split file carries the working detail. The `/modules/*.md` specs are still to come.

`architecture.md` went further than a §3/§4 extraction: it is the **living**
architecture record — layer contracts, dependency rules, a numbered decision log
(ADRs, each dated, never deleted, only superseded), the deltas between the code and
the intended design, and the triggers that would force a change. It is the one file
to update when an architectural decision is made or reversed; its §0 states exactly
when that is required.

### How to reference split files from root
Two ways, and the choice is forced by a budget: **Claude Code refuses more than 150k
chars of always-loaded instructions** (root + every `@` import, recursively).

- **`@` import** (`@` + path, on its own line) — pulled in every session. Only for
  files small enough to afford it. Live imports today:
  - `@.claude/ai-scribe.md` → §8 (~15k)
  - `@.claude/conventions.md` → §9/§10 (~37k)
- **Read on demand** — named in the section it expands, with an instruction to open
  it before the relevant work. For the reference-heavy files:
  - `.claude/architecture.md` → §3 (~94k)
  - `.claude/database.md` → §5 (~115k)

Keep the always-loaded total well under 150k (check with `wc -c CLAUDE.md AGENTS.md`
plus each imported file). If an imported file grows past ~40k, move it to read-on-demand
rather than letting the total creep up. Do not add an import line for a file that does
not exist yet.

### Rule when splitting
Moving content into a new file must not change its meaning. After splitting, verify the root still contains every non-negotiable guardrail, and that no rule was lost in a file Claude Code doesn't load. Split content, never dilute it.
