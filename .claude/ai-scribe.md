# The AI scribe — FlexicaAI

> The product's flagship feature and its highest-risk surface: it puts machine-written
> text into a medical record. Imported by root `CLAUDE.md` §8, which keeps the
> non-negotiables; this file is the full contract and implementation reference.
>
> Source of truth is the code — `core/ai/*`, `app/api/ai/scribe/route.ts`,
> `app/doctor/actions.ts`, `modules/*/prompts`. If this file disagrees, the code wins;
> fix this file in the same commit.

---

## 1. The rules that never bend

1. **Every AI output is a DRAFT.** A clinician reviews and approves before it becomes
   the record. Nothing auto-finalizes a note or a prescription — ever.
2. **Recording and approval are gated on the `scribe:create` PERMISSION, not the
   `doctor` role.** In this market the clinic owner is usually the practising dentist.
   A role check here locks out the primary persona; that was a real bug, fixed
   2026-08-21. (It was `clinical:create` until 2026-11-14, when the scribe got its own
   grant and `clinical:create` became writing a note by hand — §2c.)
3. **A draft belongs to whoever dictated it.** Only its author reopens, approves or
   discards it — not another doctor, not the clinic admin. Enforced in the WHERE
   clause of all three, through ONE shared predicate
   (`core/clinical/drafts.ts#draftAccessCondition`), not just hidden in the UI.
   Guarded by `scripts/test-draft-ownership.ts`.
   **The single exception (ADR-022):** a holder of the opt-in `handover` grant may
   also act on a draft whose author can no longer authenticate — deleted, suspended
   or purged. Without it such a draft is unreachable by everyone and its clinical
   content is lost in silence (D-18). It does NOT reach an active colleague's draft,
   and the record keeps both names: `doctor_id` dictated, `approved_by` signed.
   Guarded by `scripts/test-orphaned-drafts.ts`.
4. **The engine is generic.** `core/ai/*` receives a prompt string. It must never
   know dental from derma; the specialty lives in `modules/<id>/prompts`.
5. **Drug names are validated against the module formulary** before being shown, and
   cross-checked against the patient's recorded allergies.
6. **Unclear transcription is flagged, never guessed.**
7. **Every interaction is logged** — transcript, the model's original output, and the
   clinician's edits — for the accuracy flywheel.
8. **The note is validated before it is stored** — on the AI's output AND on the
   clinician's edited version, since both are untrusted producers writing `jsonb`.
   Core bounds it; the module declares the shape (`noteSchema` / `chartSchema`).
   Permissive by design — see `core/clinical/note-schema.ts` for why.
9. **No patient PII in logs or error reports.** Transcripts and notes are the most
   sensitive text in the system (`core/observability/redact.ts` masks them by key).

---

## 2. The flow

```
Doctor records (MediaRecorder, client)
        │  multipart: audio + patientId
        ▼
POST /api/ai/scribe                          app/api/ai/scribe/route.ts
   ├─ apiRequireWorkspace("scribe","create")     permission, not role (rule 2)
   ├─ the clinic's `voice_scribe` feature is on    403 otherwise (switched off per clinic)
   ├─ throttle: 20 runs / 10 min per user        bounds PAID spend on a loop
   ├─ reject > 25 MB (Content-Length, then size) before buffering the body
   ├─ verify the patient belongs to THIS clinic  tenant boundary
   ├─ resolve the module prompt                  getClinicWorkspace(modules_enabled)
   ├─ saveClinicFile(audio)                      kept for the flywheel / re-runs
   ├─ INSERT visits: status='transcribing', audio_key
   └─ 202 { visitId }  ◄── THE REQUEST ENDS HERE (ADR-020)
        │
        │  after(() => runScribeJob(visitId))     Next 16, post-response
        ▼
core/ai/scribe-job.ts
   ├─ CLAIM the row (transcribing → started)     idempotent; paid work runs once
   ├─ runScribe()  ──► Whisper  (transcript + duration)
   │                └► Claude   (module prompt + transcript → JSON note)
   ├─ parseClinicalNote(note, module.noteSchema)  bounds + shape, before storing
   ├─ UPDATE visits: status='draft', note, ai_draft (frozen), transcript
   ├─ recordScribeUsage()                        ai_usage rows → serving cost
   └─ on ANY failure → status='failed' + a doctor-facing reason; audio kept
        │
        │  client polls getScribeStatus() until it leaves `transcribing`
        │  GET /api/cron/scribe-recover fails runs the process died inside
        ▼
        ▼
Doctor reviews / edits in the workspace       app/doctor/scribe-workspace.tsx
        │
        ▼
approveVisit()                                app/doctor/actions.ts
   ├─ can(scribe:create) + author-only              re-checked server-side
   ├─ parseClinicalNote / parseClinicalChart        the EDITED note is untrusted too
   ├─ UPDATE visits SET status='approved', approved_by, note = the EDITED note
   ├─ module.saveRecord()                      specialty chart — changed ONLY if the doctor
   │                                           edited it in the review (2026-10-24); the
   │                                           note's suggestions are a one-click offer
   └─ scheduleRecall() from note.nextVisit     { reason, afterDays }
```

`ai_draft` keeps the model's original forever while `note` holds the clinician's
approved version. The diff between them **is** the accuracy flywheel — never
overwrite `ai_draft` on edit.

---

## 2b. Switched off per clinic (2026-11-14)

The scribe is a clinic FEATURE, `voice_scribe` (`core/lib/features.ts`), on for every
clinic by default (migration `0148`, `DEFAULT_CLINIC_FEATURES` for new ones). The super
admin or the clinic's account manager can untick it — a subscription decision, separate
from `scribe:create`, the per-person "who may dictate" the clinic admin grants. Off: the route
answers 403 before anything is stored or paid for, and loading, approving, discarding or
re-running a draft is refused; the page and its menu item become "Clinical notes" (the
doctor's queue and recent notes stay); drafts already made wait, untouched, until it is
turned back on.

## 2c. A typed note (2026-11-14)

`clinical:create` writes a note by HAND — "Type the note" beside "Start recording", or
"Write note" on the patient's page (`saveTypedNote` → `core/clinical/scribe.ts#createTypedNote`).
The same form as the draft review and the same validation (module note + chart shape).
It opens on the module's empty note (`ModuleDefinition.blankNote`, else core's
`GENERIC_BLANK_NOTE` in `core/clinical/note-template.ts`) — the editor shows only the keys
a note has, so a note started as `{}` had nothing to type into (fixed 2026-11-18); empty
rows are dropped on save (`pruneEmptyNote`), `scripts/test-note-template.ts`.
Its fields (owner, 2026-11-18): chief complaint, findings, diagnosis, **clinical notes**
(free text) and next visit — no treatment performed / plan. Its medicines are entered
in the SAME rows as the patient's Prescriptions card (`MedicineRow`); the server writes
each into the note as `{ drug, dosage, duration, item }` (`itemToNoteDrug` — every
reader keeps its three fields) and the patient's prescription is made from `item`, so
type, frequency, meal instruction and note carry through (`noteDrugToItem`).
It is NOT AI output, so rule 1 does not apply: it is inserted `approved`, with
`doctor_id` = `approved_by` = its author and no `ai_draft`, transcript or audio (which
is how the flywheel tells it apart). The formulary and allergy checks still run; a note
that trips one comes back with them and saves only on a second, confirming press. It is
finished exactly like an approved draft (`finishApprovedNote`: chart, prescription,
recall) and audit-logged. It works whether the clinic's scribe is on or off.

## 2c-bis. Editing a SAVED note (2026-11-19)

An APPROVED note — dictated or typed, anyone's in the clinic — can be changed afterwards
by a holder of **`clinical:edit`** (+ `clinical:view`), from "Edit" on the patient's
clinical history (`saveEditedNote` → `core/clinical/note-edit.ts`). This does not relax
rule 1: the note was already approved by a clinician; the edit is a CORRECTION of the
signed record, so it is never silent — the replaced text goes to
`clinical_note_versions`, `visits.edited_at/edited_by` mark it, and the activity log names
the changed fields (names only, §10). `ai_draft` is untouched, so the flywheel still
compares the model with what was first approved. Validation and the allergy/formulary
checks run as for a typed note. The form adds the module's empty fields the note lacks
(so a dictated note gets a Clinical notes box) and moves its medicines into prescription
rows (`noteForEditing`, pure, `note-edit-rules.ts`). Medicines changed → the prescription
made from the note follows (deleted stays deleted; none → made); next visit changed →
the pending recall moves (from the visit's approval time) or is cancelled. Drafts,
waiting/returned notes and imported notes are not edited this way; neither is the chart.
**Deleting** a saved note (2026-11-20) is `clinical:delete` (clinic admin by default),
with the password step-up every delete has: `trashSavedNote` soft-deletes the note, the
prescription made from it and its PENDING recall under one delete group, so Trash restores
them together; a sent recall and the tooth chart are left as they are.
`scripts/test-note-edit.ts`.

## 2d. A note for another doctor's patient (2026-11-14, ADR-038)

Every note has a **treating doctor** — whose patient it is — besides its author
(`doctor_id`) and signer (`approved_by`). Started from an appointment on the Clinical
notes list or a row of "Your queue today" (`/clinic/scribe?appointment=<id>`, recorded or typed), it is that
appointment's doctor and the note is linked to the appointment; typed without one, the
writer picks "Whose patient" (default: their own). When that doctor is not the writer and
their `notes_need_approval` is on (per doctor, ON by default, the clinic admin's switch on
the staff record), the note is stored **`pending_approval`** instead of `approved` — for a
dictation, after its author has approved the AI draft (rule 1 still holds first). The
doctor is notified and finds it under "Notes for you to look at" (`?review=<id>`):
**Approve & save** (editing allowed; the note is then signed by them, and only now are the
chart change — held in `pending_chart` — the prescription and the recall made) or **Send
back** with a reason (`returned`); the writer corrects and sends again, or discards it.
Row transitions are in `core/clinical/note-approval.ts`, each WHERE-guarded by who may make
it; `scripts/test-note-approval.ts`. A waiting note shows in the patient's history, marked;
it never reaches a prescription or printout, which read `approved` only.

## 3. Module boundary

Core resolves the prompt through the registry and never names a specialty:

```ts
const workspace = getClinicWorkspace(clinic.modulesEnabled);
const scribePrompt = workspace.scribePrompts[moduleId];   // core stays agnostic
```

A clinic with no enabled module that ships a scribe prompt gets a clean 400, not a
crash. The dental prompt lives in `modules/dental/prompts/scribe.ts`; the formulary
it is validated against in `modules/dental/drug-formulary.ts`.

---

## 3b. Getting a good transcript (2026-10-20)

A test recording came back as "Hola, hola, hola" and nonsense. The model was fine; the
audio and the setup were not. Four things now hold that up:

- **The recorder asks for dictation, not a call** (`scribe-workspace.tsx`): echo
  cancellation and noise suppression OFF (they stripped everything above 3.4 kHz —
  the consonants words are told apart by), gain control on, mono, 128 kbps opus.
- **The language is AUTOMATIC** (owner's call, 2026-10-24 — there is no picker; doctors
  dictate Urdu, English or both in one sentence). Whisper detects; the result is kept
  only if it came back in the fallback language (Urdu) or confidently in English —
  length-weighted average log-probability ≥ -0.5 and no segment with compression ratio
  > 2.4. Otherwise it is transcribed again in Urdu. Measured: clean English scored
  -0.03, every failure (invented English for Urdu speech, loops) -0.78 or lower. One
  time budget covers both requests. `visits.scribe_language` remains for a fixed
  language if one is ever offered again (`core/ai/scribe-language.ts`).
- **The recording display names the microphone.** A headset on the headphone socket
  (and Bluetooth in call mode) delivers nothing above ~4 kHz; Urdu from it came back as
  loops or "music music". The laptop's own microphone array captured up to ~12 kHz.
- **A vocabulary hint** (Whisper's `prompt`) — for ENGLISH dictations only: the words
  are English, and an Urdu dictation given them drifted into invented English
  ("…the state of New York City…", 2026-10-24). LAYERED and specialty-agnostic in core:
  core's general clinical words, then the module's `scribeVocabulary`, then medicine
  names — the clinic's MOST PRESCRIBED first (from its own prescriptions), then its
  own list and its specialty's. Each layer has its own share of the budget, because
  Whisper reads only ~224 tokens and drops the START of a longer hint; measured with
  its tokenizer, the hint is ~200 tokens. Building it is best-effort — a failure is
  reported and the recording is transcribed without it.
- **The recording can be played back** (`/api/clinical/visit-audio/[id]`, Range-aware,
  `no-store`, each listen logged as a view): on the draft review beside the transcript,
  and on each visit in the clinical history. Same rule as reading the note — approved
  for anyone with `clinical:view`, a draft only for its author.

Where speech-to-text goes is a setting: `WHISPER_BASE_URL` (+ `WHISPER_MODEL`,
`WHISPER_TIMEOUT_MS` ≤ 12 min, inside the 15-minute stall sweep). Unset = OpenAI.

## 4. Providers, models, and cost

Two **different vendors**, deliberately: OpenAI Whisper transcribes, Anthropic Claude
structures. They fail independently and are keyed independently.

- **Scribe model: `claude-sonnet-5-5`** (since 2026-12-06; was `claude-sonnet-4-6`) —
  quality matters on a clinical note. Pinned in ONE place
  (`core/ai/prompt-runner/index.ts`), so changing it is a one-line decision, not a
  search-and-replace. It always thinks: effort `medium`, `max_tokens` 16,000 (the
  thinking counts toward it). If its safety classifiers decline, the API re-runs the
  call on `claude-sonnet-5` (server-side fallback); a decline of the whole chain is an
  `AiParseError`, never an empty note. Chosen on a side-by-side with made-up
  dictations: equal or better notes, ~2x faster (4 s vs 8 s), ~25% cheaper.
- **The prompt pins three things the models got wrong** (2026-12-06): every field in
  ENGLISH whatever the dictation's language; ONE finding per tooth (`tooth` is one FDI
  number or null — "31, 32, 33" failed the note schema's 8-character limit and failed
  the run); `drug` is the generic name only, and a drug dictated without a name ("the
  usual") is a flag, not a prescription row.
- **Cheap model (Haiku) for simple WhatsApp auto-replies** — not for clinical text.
- The prompt (not `output_config.format`) constrains the
  shape and `extractJson()` parses defensively: it scans for the first *balanced*
  JSON object, tolerating a model that wraps it in prose or code fences. A genuinely
  unparseable response raises `AiParseError`, never a silent empty note.
- **Both calls are metered** into `ai_usage` (Whisper by audio-second, Claude by
  token) so the company P&L reflects real serving cost rather than an estimate.
  Best-effort — but reported, because unrecorded usage understates cost and makes
  margins look better than they are.

**API keys are optional.** With none set the app boots and the route answers a clear
400 (`MissingApiKeyError`), so the rest of the product is usable and testable.

---

## 5. The time budget (and why it is fragile)

Two slow paid calls run back to back. Real dictation is minutes of audio.

| Stage | Budget | Where |
|---|---|---|
| Whisper | 120s | `WHISPER_TIMEOUT_MS`, `core/ai/scribe-engine` |
| Claude | 90s × 2 attempts | `CLAUDE_TIMEOUT_MS` + `maxRetries: 1`, `core/ai/prompt-runner` |
| **Stall cutoff** | **15 min** | `SCRIBE_STALL_MINUTES`, `core/ai/scribe-job` |
| **Route ceiling** | 60s | `maxDuration` — now only bounds storing the upload |

**The provider budget must stay INSIDE the stall cutoff.** Whisper 120s + Claude 90s×2
is ~5 minutes worst case; the sweep gives up at 15. Raise a provider timeout past that
and the recovery cron will mark live runs as failed while they are still working.

**nginx no longer needs `proxy_read_timeout` raised for this route** — nothing here
holds a connection across the provider calls (ADR-020). **`client_max_body_size 25m`
is still required**, matching the upload cap, or a normal dictation is rejected at the
proxy before the app ever sees it.

Without an explicit timeout the Anthropic SDK defaults to **10 minutes with 2
retries** — a hung provider could hold a request ~30 minutes. That is why the client
is constructed with both values.

### Failure taxonomy

| Condition | Status | Meaning |
|---|---|---|
| `MissingApiKeyError` | 400 | Not configured — fix the environment |
| `AiParseError` | 502 | Model returned unusable JSON — retry is reasonable |
| note fails validation | 502 + `retryable: true` (AI path) / error string (approve path) | The shape can't be stored; nothing is written |
| `AiTimeoutError` | 504 + `retryable: true` | Provider too slow; **audio is saved**, so the client offers retry without re-recording |
| over 25 MB | 413 | Rejected before buffering |
| over 20 runs / 10 min | 429 + `Retry-After` | Bounds paid spend |

`AiTimeoutError` is declared in `prompt-runner` and the SDK's own timeout type is
translated into it there, so no caller ever imports the Anthropic SDK. That module is
the single place the vendor is known.

---

## 6. The run is a JOB, not a request (ADR-020, 2026-08-22)

`POST` stores the audio, creates the visit as **`transcribing`** and returns **202**.
`core/ai/scribe-job.ts` does the Whisper + Claude work from Next's `after()` and lands
the result on the visit; the client polls `getScribeStatus` until it leaves that state.

**The four states:** `transcribing` → `draft` (the doctor reviews) → `approved`. A run
that cannot finish goes to **`failed`**, carrying a doctor-facing reason, and keeps its
recording so **Try again** costs a click rather than another dictation. Both new states
are invisible to every clinical surface by construction — they all filter `= 'draft'`
or `= 'approved'`.

**What the doctor sees:** an in-flight or failed run appears in *"Recordings being
written up"* on the scribe workspace, which self-refreshes while anything is in flight.
That card is not decoration — a background failure is no longer something the doctor
watches happen, so it has to be somewhere they will find it.

**Three rules hold this up:**

1. **Claim before you call.** The job leaves `transcribing` in its first statement, so
   a retry racing the recovery sweep does the PAID work once.
2. **Something must go looking.** Work not tied to a request has nothing to retry it,
   so `GET /api/cron/scribe-recover` marks stalled runs `failed`. It does **not**
   re-run them: billing a provider unasked, on a loop, is worse than waiting for a human.
3. **`coalesce(transcribe_started_at, created_at)`** in that sweep — a run whose
   `after()` never fired has a NULL start time, and `null < cutoff` is NULL, so the
   obvious comparison misses forever exactly the case it exists for.

**Not yet proven end to end:** with no Whisper/Claude keys, the state machine is tested
(`scripts/test-scribe-async.ts`; e2e asserts a run settles to `failed` with the audio
kept) but no real transcription has gone through this path. Do one live dictation when
the keys land.

---

## 7. When adding a specialty

Only these change:

1. `modules/<id>/prompts/scribe.ts` — the system prompt. Ask for JSON only, and for a
   `nextVisit: { reason, afterDays }` if that specialty has recalls.
2. `modules/<id>/drug-formulary.ts` — what prescriptions validate against.
3. `modules/<id>/config.ts` — register the prompt, formulary, and any clinical record.
4. `config/modules.ts` — add it to `MODULES`.

**Zero changes in `core/ai`.** If the engine needs to change to add a specialty, the
prompt contract is wrong — fix the contract, not the engine.
