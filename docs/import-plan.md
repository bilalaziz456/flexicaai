# Data import / clinic onboarding — plan

How a new clinic's existing data gets into FlexicaAI. Owner/super-admin-run, gated by a
new admin capability. Built in phases so a clinic is usable fast.

> Status: **Phases 1 & 2 BUILT.** Phase 1 = patients + procedures + opening balances
> (migration `0067`). Phase 2 = clinical-notes history — freeform, imported, approved
> `visits` with patient (external_ref → phone → name) + doctor-by-name matching,
> rendered in the clinical timeline with an "Imported" badge (migration `0068`).
> Opening balances are now **settleable** — a `Settle opening balance` form on the
> patient's Account card records an `opening` payment (billing:create) that reduces
> what's owed. Phase 3 pending. The admin capability slug shipped as `import:create` (single-action
> resource) rather than `import:run`, to fit the existing view/create/edit/delete ACL
> matrix. Recording an `opening` payment to *settle* an imported balance is the one
> deferred piece of the opening-balance flow (the balance imports + shows as owed;
> reducing it is a fast-follow). Migration `0067`.

---

## 1. Decisions (locked)

| Decision | Choice |
|---|---|
| Scope | Patients + procedures + history |
| Who runs it | Owner / super-admin only, behind a new admin ACL capability `import:run` |
| Upload format | CSV **and** Excel (`.xlsx`) |
| Patient number | Fresh `KL-<YYYYMMDD><7-digit>` MRN; the clinic's **old** number kept as a searchable reference |
| Financial history (dues) | **Opening balance per patient** (one figure), not per-visit reconstruction |
| Clinical history | Old notes as **freeform, imported, approved** visit records; **skip** raw past appointment slots |
| Sequencing | **Phased** — Phase 1 first |

### The one principle that drives the design
FlexicaAI's money (sales / shares / receivables) is **derived** from the billing engine
(fee + procedures − discount, via the appointment-completion hook), never stored. So
imported history is **facts-as-given and MUST bypass that derivation** — we never re-run
an imported past visit through our fee model (the old clinic never used it). That is why
dues come in as a flat **opening balance**, not as reconstructed appointment→sale→payment
chains.

---

## 2. Schema changes (migrations)

- `patients.external_ref` text (nullable) — the clinic's **old patient number**. Kept
  distinct from `reference` (which means "how referred"). Add it to patient search so
  front desk can still look a patient up by their old ID. Index (`clinic_id`,`external_ref`).
- `patients.opening_balance` int (default 0) — pre-FlexicaAI dues carried in at import. The
  receivables report + patient statement add the **unsettled** portion to what the patient
  owes; a payment against it is a `patient_payments` row with `appointment_id = NULL` and a
  new `kind = 'opening'` (money in, reduces the opening balance). Outstanding for a patient
  = Σ(appointment outstanding) + opening_balance − Σ(opening payments).
- `patient_payments.kind` gains `'opening'` (settling an opening balance).
- `visits.imported` bool (default false) — marks a note that was imported, not authored in
  FlexicaAI (so it's never confused with an AI-scribe draft). Imported notes are
  `status = 'approved'` with the old text stored as freeform (Phase 2).
- **Import batches (undo):** new table `import_batches` (`id`, `clinic_id`, `entity`,
  `filename`, `row_counts` jsonb, `status` active|undone, `created_by(+name)`, `created_at`)
  + an `import_batch_id` uuid (nullable, no FK) column on `patients` / `procedures` /
  `visits`. "Undo import" = soft-delete every row with that batch id (one action, reuses the
  soft-delete machinery) and roll the clinic's `next_mrn` back if nothing newer was added.

All new columns are additive; core stays specialty-agnostic (patients/procedures/visits are
core tables — no dental coupling).

---

## 3. ACL

Add `import:run` to the admin capability catalog (`core/auth/admin-permissions.ts`). The
owner (NULL permissions) always has it; grant it to specific super-admin team members. Gate
the page and every import server action with `canAdmin(user, "import:run")`. No clinic-side
access at all in v1.

---

## 4. Module + routes

```
core/admin/import/
  parse.ts        # CSV + .xlsx  → normalized string rows (SheetJS xlsx, read-only)
  patients.ts     # zod validate + dry-run + commit (MRN alloc, dedup, batch tag)
  procedures.ts   # zod validate + dry-run + commit
  balances.ts     # opening-balance apply (Phase 1)
  visits.ts       # freeform clinical-note import (Phase 2)
  batches.ts      # record + undo an import batch
app/admin/clinics/[id]/import/   # page + actions, gated by import:run
```

- **Excel:** add `xlsx` (SheetJS), pinned/current, used only server-side to turn a sheet
  into rows. After parsing, CSV and Excel run the **identical** validation path.
- **Templates:** a downloadable CSV template per entity with the exact expected columns
  (removes the column-mapping guesswork).

---

## 5. Flow (every entity)

1. Pick entity (Patients / Procedures / Clinical notes) → **download template**.
2. **Upload** CSV or `.xlsx`.
3. **Dry-run preview** — server validates every row and returns counts + the offending rows:
   **ready / warnings / duplicates / errors**. Nothing is written yet.
4. **Column mapping** — the preview also returns the auto-detected column mapping and the
   file's headers; a panel lets the user correct any wrong match (target field → their
   column) and **re-check**. So a clinic's sheet never has to match our exact headers.
   Fields + aliases live in `core/admin/import/fields.ts` (`resolveMapping`/`applyMapping`).
5. **Confirm** → one transaction, tagged with a new `import_batch_id`.
6. **Summary** — "312 imported, 4 skipped (duplicate phone), 2 flagged (bad phone)" + an
   **Undo import** button.

Re-running the same file is idempotent (dedup catches it). Undo is one click.

---

## 6. Validation & rules

**Patients**
- `full_name` required.
- `phone` normalized to E.164 (`+92…`/`+971…`); invalid → **warning**, still imported (phone
  is nullable, but it's the WhatsApp key so we flag bad ones).
- Age **or** DOB accepted; stored as DOB. A "registered on" column, if present, sets
  `created_at` so the **MRN's date segment reflects the real first visit**, not the import day.
- `gender`, `address` optional. `data_consent` defaults **false** (importing doesn't imply
  consent — §10 compliance); clinic sets it later.
- `external_ref` ← old patient number. `opening_balance` ← dues (int PKR, ≥ 0).
- **Dedup by (`clinic_id`, `phone`)** — skip existing by default (option: update).
- **MRN:** batch **locks the clinic row**, assigns sequential `mrn`, advances `next_mrn`
  past the batch (same rule as `createPatient`, batched).

**Procedures**
- `name` required, `price` int ≥ 0, `module` tag, `is_active` default true. Dedup by name.

**Opening balances** (can be a column on the patient sheet or its own sheet keyed by
external_ref/phone) — sets `patients.opening_balance`.

---

## 7. Phasing

- **Phase 1 (makes a clinic fully usable):** Patients (MRN + external_ref + phone-normalize
  + dedup) · Procedures · Opening balances. Template + CSV/Excel upload + dry-run + undo.
- **Phase 2:** Clinical-notes history — freeform imported/approved visit records, with
  doctor-name → staff mapping (staff created first). Skip raw appointment slots.
- **Phase 3:** Anything a specific clinic genuinely needs beyond the above.

---

## 8. Open risks / notes

- **Doctor mapping (Phase 2):** imported notes reference old doctors; create staff first,
  then map names → users; unmapped → no doctor (name kept in the note).
- **Opening-balance settlement** touches the receivables/statement core — small, contained
  addition, but must reconcile with the existing derived outstanding.
- **`xlsx` dependency** — pin a current version; parse read-only; never trust the sheet
  (validate every cell through zod like CSV).
- Timezone: `created_at`/dates use the server-local convention already documented for the app.

## 9. Doctors in bulk (owner, 2026-12-11)

A fourth record pass, **Doctors**, on the same page (`/admin/clinics/[id]/import`,
`import:create`, `managesClinic` — super admin, full admins and the clinic's account
manager). One row per doctor, held to Add team member's rules
(`core/admin/import/doctor-rows.ts`, pure): name, mobile, at least one specialty
(`;`-separated) and the CNIC are required; title defaults to Dr; fee, daily limit and
visiting hours (`days` "Mon-Sat" + `start_time` + `end_time`) optional — a doctor
without hours is imported with a warning and cannot be booked until they are set.
Duplicates: a CNIC already at the clinic or twice in the file. **Login (owner,
2026-12-12):** a username AND password in the sheet are saved (hashed, never logged) and
the doctor sets their own password at first sign-in. With BOTH blank the doctor is added
with **no login yet** — a username made from the name ("dr.ayesha.khan", then "…2") and
the `NO_LOGIN_HASH` marker as password (`core/auth/no-login.ts`; no password matches
it) — and the clinic admin sets the login on Team: "No login yet" on the list, a **Set
up login** card (username + temporary password, `setUpClinicStaffLogin`, refused once a
login exists) on the staff record. A password without a username is refused; a username
alone is saved with no login. **A username already in use** (anywhere, or earlier in the
file) no longer loses the doctor: they are added with no login and a username made from
their name, with a warning naming the taken one (owner, 2026-12-12). A CNIC repeated in
the file is skipped saying "also in row N of the file"; one already at the clinic says so. Nothing is generated and no password is ever shown back;
the result lists each doctor's username and whether they can sign in. Accounts get the doctor's default permissions and are
not listed in the patient app. `users.import_batch_id` (`0169`) makes Undo trash the
batch and end its sessions. Not imported: the patient-facing profile (degree,
practising since…), treatments, photo — added on each staff record.
`scripts/test-doctor-import.ts` (in `npm run test:import`).

## 10. Prepare files with AI (owner, 2026-12-13)

A card at the top of the same page: upload what the clinic handed over — PDFs, CSV,
`.xlsx` (every sheet), JPG/PNG/WebP photos; up to 10 files, 25 MB in one upload — and
get back one CSV per kind of record found (patients, doctors, procedures, clinical
notes, old invoices / payments / expenses / doctor payouts), **in the Import template**,
numbered in the order to import them (`01-patients.csv` …). Each prepared file on the card says "Total N rows", then each kind on its own line
WITH its row numbers in the downloaded file (header = row 1, as Excel shows): to check,
need their doctor added first, would be skipped, already in the clinic (skipped) — a row
already in the clinic is counted only there, not also "to check" (owner, 2026-12-13;
`outputs.rowNumbers`, first 12 shown then "and N more"; runs before then show counts only). **Show the rows** under each file lists every row with a warning — its row number,
what it is ("Dr Erum Shah · ECHO") and each note, red where it will be skipped — read
back from the prepared file itself (`aiOutputRowsToCheck`), so older runs show it too
and nothing more is stored. **What it costs** (owner, 2026-12-13): every Claude call is metered into `ai_usage`
tied to its run (`import_run_id`), and it is the COMPANY's onboarding cost — left out
of the clinic's serving cost and margin, counted in the P&L with operating expenses.
Each run shows "cost Rs …" (with bank charges), Serving cost has an "AI file
preparation" card by clinic, and the P&L breaks it out — all only for the admin grant
`ai_import_cost:view` (full admins by default, grantable on Team). Before **Prepare files**, the chosen
files are listed with their sizes: "Add more files" adds to the list (from another
folder too; a file picked twice is kept once), each has a remove (×), and "Remove all"
clears it; Prepare stays off past 10 files or 25 MB (owner, 2026-12-13). Each row has two extra
columns: `ai_warnings` (what to check — the cleaning's notes and the Import page's own
validation, run on the file, with "Will be skipped:" before anything the import would
refuse) and `ai_source` (file, sheet and row, or PDF page). The Import steps below then
take the file as usual; the extra columns are ignored. **Nothing is written to the
clinic by the AI.**

How it reads: a spreadsheet's first 20 rows go to Claude, which says which row is the
header and which column is which field (a sheet may hold two kinds — bills with the
amount paid); code then copies EVERY row (a header repeated down the sheet is skipped).
A PDF goes 10 pages at a time (at most 200 pages an upload) and Claude copies the rows
verbatim with their page; a photo the same. Values are never guessed: dates are turned
into YYYY-MM-DD in code — the reading order of a column is settled by any value over 12
(13/04 → day first); a column that never settles is read day/month and each date that
could be either says so — and money into plain rupees ("Rs 1,500/-" → 1500, "(500)" →
−500). A value that cannot be read stays as written, with a warning. **An old system's
password is never copied** (the row says so; the doctor gets no login until one is set).
A visit or payment whose patient is in the prepared patients file is not reported as
"not found" — import patients first. The clinic's own details, if printed (letterhead),
are shown on the run, never applied.

Privacy and cost: the files go to Anthropic (ADR-040, privacy page). Sources are deleted
when the run ends, prepared files after 30 days or on Delete; every download and delete is
in the activity log. Each call is metered into `ai_usage`. 10 uploads an hour per person.
A background job (202 + `after()`, the page polls every 5 s); a run stuck 30 minutes is
marked failed. Old `.xls` cannot be read — save it as `.xlsx`.

**Doctors' shares in a price list** (owner, 2026-12-13) become the Doctor procedure
shares file (§11): a share column per doctor (each cell → that doctor's row for the
procedure, empty cells skipped), a doctor column, or one share column naming no doctor
(given to every doctor in the doctors file and already at the clinic, each row warned
"for all doctors — check"). "Dr X gets 30% of all treatments" goes to Doctor shares.
A row refused only because its doctor is not at the clinic (nor in a doctors file) says
"add the doctor first", and the card counts these apart ("N need their doctor added
first") from rows that would be skipped for anything else. Shares are copied as written; the share and procedure checks are run here as well,
because the validator stops at a doctor who is not at the clinic yet. Import order:
patients, procedures, doctors, doctor shares, doctor procedure shares, visits, old money.

`core/admin/import/ai-prepare.ts` (job, prompts, schemas), `ai-prepare-rules.ts` (pure
cleaning), `core/ai/prompt-runner#runStructuredPrompt`, `POST
/api/admin/clinics/[id]/import-ai`, `GET …/import-ai/[runId]/[entity]`, `import_ai_runs`
(`0171`). `scripts/test-import-ai-prepare.ts` (AI stubbed — nothing is sent or paid).

## 11. Doctor shares (owner, 2026-12-13)

How a doctor is paid, in the same storage as the staff record's share editor
(docs/doctor-shares-plan.md): a consultation fee, a **consultation share %**, an
**all-procedures share %**, and **per-procedure shares** that replace it on one procedure.

- **Doctors file**: two more columns, `consultation_share` and `procedure_share` (%,
  blank = 0, as on Add team member).
- **Doctor shares** (`doctor_shares`): `doctor, cnic, phone, consultation_fee,
  consultation_share, procedure_share` — for doctors ALREADY at the clinic. A blank cell
  leaves that value as it is; a changed non-zero value is warned "old → new"; the same
  values are a duplicate; nothing to change is an error.
- **Doctor procedure shares** (`doctor_procedure_shares`): `doctor, cnic, phone,
  procedure, share, price` — one row per doctor and procedure. The procedure is found by
  name in the clinic's list (import Procedures first). A pair already at that share is a
  duplicate; a different one is replaced and warned.
- **Reading a share** (`share-rows.ts#parseSharePct`, pure, shared with the AI): "40",
  "40%" → 40, and the words old systems print for % ("70.0percentage", "50 percent",
  "40 %age", "25 pct" — a clinic's PDF, 2026-12-13); "33.3%" → 33, warned; "60/40" → 60 for the doctor, warned to check;
  "Rs 1,500" (or a plain number over 100) → a percent of `price`, else of the
  procedure's list price ("Worked out from Rs 1500 of Rs 5000 = 30%"); no price, more
  than the price, over 100%, or words → refused.
- **Which doctor**: CNIC (never echoed back), else mobile, else exact name ignoring
  "Dr." and spacing; two doctors with one name → add the CNIC.
- **Undo**: these batches change rows rather than add them, so each keeps what it
  changed (`import_batches.undo_data`, `0172`). Undo puts the old value back only where
  the value is still what the import wrote — a share edited by hand since stays — and
  removes an override the import added.

`core/admin/import/doctor-shares.ts`, `share-rows.ts`. `scripts/test-doctor-shares-import.ts`
(in `npm run test:import`).
