# Patient app → changes in the clinic app (tracker)

> Every change the **FlexicaAI patient app** needs on THIS side: the clinic app, its
> database and the patient API, which lives in this repo. One list, so we know what is
> done and what is left.
>
> - **The design** is in the patient app's plan:
>   `D:\allFlexicaAiApps\flexicaAiPatientApplication\PATIENT_APP_PLAN.md`.
>   "Plan §x" below points into it. This file does not repeat the design; it tracks the work.
> - **The UI design canvas:** https://claude.ai/artifact/RHVdMXHEcC1dKqQQJn6CBT
> - Started 2026-12-06. Statuses were checked against the code that day.

## How to use this file

1. **When you start an item,** set it to **In progress** and write the date.
2. **When you finish one,** set it to **Done**, fill in **Where** (files, migration
   number) and add a line to the log at the bottom. If only part is done, set it to
   **Partly** and say what is left.
3. **A new need from the patient app** gets a new row in the right area, with the next
   free id (`PA-<area>-<n>`). Ids never change and are never reused, so a commit or a
   chat can say "PA-APT-2" and stay true.
4. **A decision that changes an item** (the owner's call) is written into the item with
   its date, the way `CLAUDE.md` records decisions.
5. Everything here still follows `CLAUDE.md`: core vs module, `clinic_id` on every query,
   soft delete, `report()` on swallowed failures, no patient details in logs or push text.

**Status:** **Done** · **Partly** (some of it exists) · **In progress** · **To do** ·
**Not needed** (decided against; kept so nobody re-opens it without knowing)

## Summary

| Area | Done | Partly | To do |
|---|---|---|---|
| A. Identity & sign-in | 1 | 0 | 4 |
| B. Clinics & doctors (find and book) | 6 | 2 | 2 |
| C. Appointments: book, reschedule, cancel | 1 | 1 | 5 |
| D. Push notifications | 0 | 0 | 3 |
| E. Records the patient may see | 0 | 0 | 2 |
| F. Live queue | 1 | 0 | 2 |
| G. Ask Flexica (patient AI) | 1 | 0 | 2 |
| H. The patient API itself | 0 | 0 | 2 |
| I. Ratings & reviews | 0 | 0 | 8 |

Update this table when a status changes.

---

## A. Identity & sign-in

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-ID-1 | Done | **Find a number's patients across clinics.** The app lists every clinic profile whose `patients.phone` matches the verified number (Plan §2.2, §7.1). | `patients_clinic_phone_idx` (clinic_id, phone) and a trigram index exist. **Left:** an index on `phone` alone for the cross-clinic lookup, and a clean-up of numbers saved before the E.164 rule (`core/lib/phone.ts#toE164`). | **Built 2026-12-08** (`0163`): `patients_phone_idx` on `phone` (live rows); `scripts/normalize-patient-phones.ts` (`npm run db:normalize-phones -- --apply`, once per environment after the migration) rewrites older numbers through `toE164`, leaves invalid ones and lists them by patient id. All patient-phone writers already use `toE164`. The look-up itself is the patient API's (PA-API). |
| PA-ID-2 | To do | **WhatsApp-only sign-in** (decided 2026-12-06: no SMS, no QR). The patient SENDS `LOGIN <code>` to the central FlexicaAI number; the webhook marks the challenge verified and sends no reply (Plan §2.1, §7.1b). | The inbound webhook handles patient replies today, not login codes. **Left:** the `LOGIN` handler, `LoginChallenge` (sender must equal the entered number, 5-minute expiry, rate limits). |
| PA-ID-3 | To do | **Patient app switch per clinic** + reception can **unlink a number** from a patient (a reused SIM) (Plan §7.1a). | A clinic feature in `core/lib/features.ts` (super admin / account manager), and an unlink action on the patient page. |
| PA-ID-4 | To do | **First-time record check by MRN** (decided 2026-12-06: MRN only, never the date of birth, because the clinic stores an estimated age) (Plan §2.2, §2.8). | Reads the stored `patients.mrn_label`. **No clinic-app change**; the work is in the patient API (H). Listed so nobody adds a date-of-birth check. |
| PA-ID-5 | To do | **One phone rule for both apps** (decided 2026-12-06, Plan §2.1). The patient app accepts `3451234567`, `03451234567`, spaces, dashes and a pasted `+92…`, and converts them with the clinic's own rule, so the number always matches `patients.phone` and the WhatsApp sender. | Move `toE164`, `isValidMobile` and `phoneDigits` from `core/lib/phone.ts` into a pure shared file both apps import (no copy); the clinic keeps importing them from the same place. Keep `scripts/test-phone.ts` passing and add the bare `3451234567` case. The clinic's own `PHONE_PATTERN` stays as it is. |

## B. Clinics & doctors (find and book)

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-CL-1 | Done | **Clinic map location** (Plan §7.2). | `clinics.latitude/longitude` + `public_address`, migration `0159` (2026-12-04), "Get directions" in `core/clinics/location.ts`. |
| PA-CL-2 | Partly | **Doctor schedule as bookable slots** (Plan §7.3). | Per-weekday hours, flexible hours, daily cap and leave exist (`users.availability`, `doctor_leaves`, `core/appointments/availability.ts#checkDoctorSlot`). **Left:** a slot length per doctor, and a function that lists FREE slots for a day (the app shows times, not a form). |
| PA-CL-3 | To do | **Online booking settings** per clinic and doctor: online booking on/off, how far ahead (e.g. 14 days), advance fee (Plan §7.4). Cancel and reschedule rules are PA-APT-4. | Clinic settings (clinic admin) + a per-doctor switch on the staff record. |
| PA-CL-4 | Done | **Doctor public profile** (Plan §2.11, decided 2026-12-08). A "Profile for patients" section on **Add team member** (role Doctor; `src/app/clinic/staff/add-staff-form.tsx`, saved in `src/app/clinic/actions.ts`) and on the staff record's Edit (`staff/[id]/staff-admin.tsx`): qualifications (degree, subject, institution, year; up to 8), **practising since** (year, month optional), registration (body + number, OPTIONAL), about (300 chars), languages, and **Show in the patient app**. **Decided 2026-12-08 (owner):** (1) the photo patients see is the doctor's own account picture (`users.avatar_key`), not a separate photo; (2) specialty, one degree and practising since are required on Edit too, like the map pin — a doctor added before this change cannot be saved until they are filled in; (3) a doctor edits their own profile fields and picture on their **Account page** (never fee, hours or permissions); the clinic admin edits all of it on the staff record; managers cannot; (4) the registration number is optional and shown to patients exactly as typed — **no "Registration checked" badge** (PA-CL-10 not needed); a doctor without one is marked **"Registration number not added"** on the staff list, the staff record and the doctor's Account page, so the clinic adds it when the doctor gets it. | **Built 2026-12-08** (`0160`): `users.qualifications` (jsonb, bounded), `practising_since_year/month`, `registration_body/number`, `about`, `languages`, `show_in_patient_app`; rules in `core/users/doctor-profile.ts` (pure; `scripts/test-doctor-profile.ts`); section `app/clinic/doctor-profile-fields.tsx` on Add / Edit team member and the doctor's own Settings (`app/clinic/settings/doctor-profile-form.tsx`, `updateMyDoctorProfile`); the clinic admin uploads the doctor's picture on the staff record (`uploadStaffAvatar`, served by `/api/staff/[id]/avatar`); degree suggestions = `ModuleDefinition.doctorQualifications` + core's list; "Profile incomplete" / "Registration number not added" on the team list and staff page. **Not yet:** the national identity number (PA-CL-11) as a further requirement for Show in the patient app; serving the profile and picture to the patient API (PA-API-1). |
| PA-CL-5 | Done | **Specialties list** for search (Plan §2.3, §7.8). | Core's general list + the module's `doctorSpecialties` + the clinic's own names (`core/users/doctor-specialties.ts`). **Decided 2026-12-06:** search needs a FIXED list — each specialty with a plain-language name, synonyms (English and Urdu: heart, dil, دل) and common problems (chest pain → Cardiologist). **Left:** that list, and mapping each doctor's free-text labels onto it (a clinic's own name that matches nothing stays on the profile but is not searchable until mapped). | **Built 2026-12-08:** fixed list `core/users/specialty-catalog.ts` (general) + `ModuleDefinition.doctorSpecialties` as entries (dental: `modules/dental/doctor-specialties.ts`), each with synonyms (English / Roman Urdu / Urdu) and problems; `specialtyCatalogFor`, `specialtyIdsFor` (labels → ids on read), `searchSpecialties`; staff form marks a label that matches nothing "not searched". The search in the API: PA-API. |
| PA-CL-6 | To do | **Clinic public page details**: photos, opening hours, services shown in the app. | Not designed in detail yet; confirm with Plan §2.3 before building. |
| PA-CL-7 | Done | **New bookings show up at reception without a refresh** (Plan §7.9). | Not checked on 2026-12-06 whether the appointments list refreshes on its own. **Left:** confirm, then poll (or push) if it does not. | **Checked 2026-12-08:** it did NOT refresh. Now `core/ui/auto-refresh.tsx` on `/clinic/appointments` re-reads it every 30 s while visible (paused while typing or a menu/dialog is open); verified 0 → 1 appointment on an open page. |
| PA-CL-8 | Done | **Every clinic has a city**, so search can show the patient's city (decided 2026-12-06: search by city, not a fixed radius; Plan §2.3). **Decided 2026-12-06 (owner):** smaller than first written — `city_id` was optional; it is now REQUIRED on New clinic and on the clinic page, like the map pin; existing clinics with no city are filled in once; the "nearest city" step is the search rule in Plan §2.3, not a clinic-app function. | Province + city required on New clinic and the clinic page's Owner & contact card (can be corrected, never cleared): `src/app/admin/clinics/city-input.tsx`, `core/clinics/cities.ts#resolveClinicCity`, `app/admin/actions.ts` (`createClinicWithAdmin`, `updateClinicContact`). Older clinics: "No city set — required" on their card, and a **No city yet** filter on the clinics list (`/admin?city=none`). No migration (a city cannot be guessed; `city_id` stays nullable). **Left (data, not code):** fill in each existing clinic's city, on local, test and production. **Open:** `PROVINCES` is Pakistan only, so a clinic in the GCC cannot be saved now that province is required — GCC places must be added before the first GCC clinic. |
| PA-CL-9 | Done | **Treatments a doctor offers** (Plan §2.11): chips on the doctor's profile, searchable in the patient app ("RCT" finds Root canal). | A module provides the list (`ModuleDefinition.doctorTreatments`: name + synonyms; dental now, derma and hair bring their own), so core names no treatment. Stored on the doctor as list ids, plus free-text extras that show on the profile but are not searched until mapped. Later: link to the clinic's procedures for "from Rs …". | **Built 2026-12-08** (`0162`): `users.treatments` (module-prefixed ids) + `users.treatment_extras`; `core/users/doctor-treatments.ts` (parse, `findTreatment`, `searchTreatments` for the patient API); dental list `modules/dental/doctor-treatments.ts` (21, English / Roman Urdu / Urdu synonyms); chips on Add / Edit team member and the doctor's Settings; carried by Copy profile. **Still later:** "from Rs …" linked to the clinic's procedures; the API search itself (PA-API-1). |
| PA-CL-10 | Not needed | **Registration check** by FlexicaAI's team before the app shows "Registration checked" (Plan §2.11). **Decided 2026-12-08 (owner):** no team check and no badge; the clinic owns its doctors' details, and the number is shown as the clinic typed it (PA-CL-4). Linking a doctor across clinics is PA-CL-11. | — |
| PA-CL-11 | Partly | **One doctor across clinics** (Plan §2.11, decided 2026-12-08, owner). A doctor who works at several clinics has one account per clinic (`users.clinic_id`), each with that clinic's own fee and hours; the patient app shows them as ONE doctor, listing each clinic with its own fee. The link is the doctor's **national identity number**, REQUIRED on Add doctor and on Edit (like PA-CL-4's fields): a country + the number — Pakistan CNIC (13 digits), UAE Emirates ID (15, starts 784), Saudi National ID / Iqama (10), Qatar QID (11), Kuwait Civil ID (12), Oman Civil ID, Bahrain CPR (9); the form defaults to the clinic's country and checks the length. | **Never readable:** stored as a keyed hash (HMAC with a server secret, new env var) of country + digits for matching, plus a masked form for display (`35202-*****67-1`); never shown in full again, not even to the clinic; never sent to the patient app; never logged (add to `core/observability/redact.ts`). The same number twice in one clinic is refused. **Linking:** same hash = same doctor; where both accounts have a registration number they must agree, and the names must match — otherwise they are NOT linked and go on a super-admin list to sort out (admin ACL resource, account managers on their own clinics only). A clinic never sees another clinic's doctors through this; only FlexicaAI uses the link, to group the doctor in the patient app. **When a doctor moves clinic (owner, 2026-12-08):** only ACTIVE accounts (not suspended, not in Trash) link or show in the app, so leaving clinic A hides him there at once and a Trash restore links him again; the one-per-clinic rule ignores trashed accounts, so clinic A can add him back later. **Copy profile:** when a new clinic types an ID number that matches, the form offers "This doctor already has a profile on FlexicaAI — copy it?": it fills in only the fields patients can already see (qualifications, practising since, registration, About, languages, treatments), never fee, hours, shares, permissions or patients; everything stays editable before and after saving, and after the copy each clinic's profile is its own. **Favourites** (Plan §3, when built): a favourite doctor who has left the clinic says "Dr. … has left <clinic>", then "Available at <clinic>" for each clinic he is active at now, or "Not available at any clinic right now". | **Built 2026-12-08** (`0161`): the field on Add / Edit (`app/clinic/national-id-field.tsx`, rules `core/users/national-id.ts`, hash `core/users/national-id-hash.ts`, env `NATIONAL_ID_SECRET`), one-per-clinic unique index, redaction, Copy profile (`findProfileToCopy` → `findDoctorProfileElsewhere`, throttled), and "Show in the patient app" needing it. **Built 2026-12-10 (owner):** a doctor's PERSON facts (name, practising since, qualifications, registration, About, languages) are compared across his clinics — a save that differs from his newest copy elsewhere is held back with the differences (use the other clinic's / keep these), and `/admin/doctors` (`doctors:view`, `0165`, account managers on their own clinics) lists copies that still disagree; specialties and treatments may differ per clinic. The patient app shows each person fact from the most recently saved copy that has it, and every clinic's specialties and treatments together (`core/users/doctor-profile-match.ts#combineDoctorCopies`). **Not yet:** grouping one doctor's clinics in the patient app (PA-API-1) — it will call that rule; favourites' "has left" lines (Plan §3). |

## C. Appointments: book, reschedule, cancel

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-APT-1 | Partly | **Appointment source "mobile app"** (Plan §7.5). | The source vocabulary exists (`APPOINTMENT_SOURCE_ROWS` in `core/db/vocabulary-seed.ts`: `staff`, `whatsapp`). **Left:** a `mobile_app` row (vocabulary migration). |
| PA-APT-2 | To do | **One shared cancel and reschedule** (Plan §2.9, §7.13). The rules live inside the WhatsApp reply handlers today (`core/appointments/cancel.ts`, `reschedule.ts`). Move them into one core function each, used by WhatsApp, the patient API and reception, so the rules cannot differ. | Cancel must go through `applyAppointmentStatus` (log, sales ledger, notice); reschedule through `checkDoctorSlot`. A moved visit takes the next free appointment number on its new day. |
| PA-APT-3 | To do | **Booking from the app** with a 5-minute slot hold, so two patients cannot take one slot (Plan §2.4). | Uses PA-CL-2's free-slot list and the existing booking path (`core/appointments/booking.ts`). A new patient at a clinic is created with an **age** worked out from the app's date of birth (Plan §2.8). |
| PA-APT-4 | To do | **Online cancel / reschedule settings** per clinic, set by the clinic admin (Plan §2.9, §7.14): cancel on/off, reschedule on/off, cutoff hours (default 2), max reschedules (default 2). | `/clinic/settings`. The existing `whatsapp_cancel` feature stays the WhatsApp switch. Needs `appointments.reschedule_count`. |
| PA-APT-5 | To do | **Tell reception when a patient changes a visit** (Plan §2.9, §7.15). | The activity log names the patient app as the actor ("Changed by the patient in the app"); a notice for reception ("Ahmed Khan cancelled tomorrow 10:30 (from the app)"); a small "from app" mark on the appointment. Report ids, never names, in errors. |
| PA-APT-6 | Done | **Patient self-service already over WhatsApp:** booking, reschedule, cancel. | `core/appointments/booking.ts`, `reschedule.ts`, `cancel.ts`, wired in the inbound webhook. PA-APT-2 builds on this. |
| PA-APT-7 | To do | **A doctor's upcoming appointments when he is suspended or deleted** (owner, 2026-12-08). Today `setStaffActive` and `deleteStaff` (`src/app/clinic/actions.ts`) leave them booked with a doctor who has gone, and nobody is told. Before the suspend or delete goes ahead, the clinic admin sees "N upcoming appointments" and chooses: **move them to another doctor**, **cancel them**, or **leave them** (a short suspension). | Move: each must pass `checkDoctorSlot` for the new doctor; a refused one is listed to handle by hand; the patient is told the doctor changed. Cancel: the same cancel path as doctor leave (`doctor_leaves`), and in the patient app "Cancelled – doctor no longer available". **Decided 2026-12-08 (owner): both are told by PUSH NOTIFICATION only — no WhatsApp message** (PA-PUSH-2), unlike doctor leave, which still sends the WhatsApp cancellation. So this needs PA-PUSH-1 first. **A patient without the app gets no message**, so the screen ends with a **"Call these patients"** list for reception: name, phone and the appointment, for each moved or cancelled patient who has no app (decided 2026-12-08). **Build it WITH the patient app, not now** (owner, 2026-12-08): until then suspend and delete stay as they are today. One transaction per batch, audit-logged; a failed message is `report()`ed, never blocks the cancel. |

## D. Push notifications

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-PUSH-1 | To do | **`sendPushToPatient`** in core, beside `sendWhatsAppToPatient` (Plan §2.9, §7.12). Sends through Expo's push service to the patient's registered phones and stores each send as a `Notification` row. | Same "clinic must be usable" check as WhatsApp (trial ended / suspended → nothing). **No medical detail in the text:** clinic, time, family member only. Failures `report()`ed. |
| PA-PUSH-2 | To do | **Push on appointment events:** confirmed, moved, cancelled by the clinic, checked in, "you're next". | Called from `applyAppointmentStatus` and the reschedule path, best-effort (a failed push never blocks the change). |
| PA-PUSH-3 | To do | **24-hour and 1-hour reminders by push** (decided 2026-12-06: push, no SMS). | Extend `/api/cron/reminders` (`core/notifications/appointment.ts#sendDueAppointmentReminders`); the 1-hour one needs the cron every 15 minutes. **Proposed, waiting on the owner (Plan open question 14):** a patient with the app and push on gets the push INSTEAD of the WhatsApp reminder. |

## E. Records the patient may see

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-REC-1 | To do | **What the patient may see** (Plan §7.6): only APPROVED notes, and only fields marked for the patient; prescriptions; plans; reports the clinic marked visible; bills. | A per-record "visible to patient" flag where none exists (reports, attachments), and a clinic default. Photos still need `photo_consent`. |
| PA-REC-2 | To do | **Specialty records through the module** (Plan §3b): the dental Teeth tab reads the chart through the dental module, never from core. | Reuse the clinic's tooth drawing and dentition logic (`modules/dental/components/tooth-glyph.tsx`, `modules/dental/tooth-status.ts#autoDentition`) from a pure shared file, so the patient app draws teeth exactly as the clinic does. |

## F. Live queue

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-Q-1 | Done | **Check-in comes from reception** (decided 2026-12-06: no QR codes). | `arrived` status + `appointments.arrived_at`, set by `applyAppointmentStatus`. Nothing new to build. |
| PA-Q-2 | To do | **Queue position for the app:** "3rd in line", token number. **Rules (owner, 2026-12-08):** the line is only patients who have ARRIVED; the app shows "Now serving #N" (lowest token in progress, as `getDayQueue#nowServing`), the next token, and the patient's own place ("You're next" / "You're 2nd in line"). Tokens not arrived, completed, cancelled or no-show are not counted, so #15 can be in the room while #12 and #13 have not come; a patient not yet checked in sees "You haven't checked in — please go to reception" and no place in the line. Only token numbers are shown, never another patient's name. The order is the clinic's late-arrival rule (PA-Q-3), the same order the doctor's list uses, so the app and the clinic never disagree. | The patient API reads the day's appointment numbers and statuses (`core/appointments/queue.ts`, `queue-number.ts`); the line order is one shared pure function used by the doctor's queue and the API. |
| PA-Q-3 | To do | **Late-arrival rule per clinic** (owner, 2026-12-08). A clinic setting: **"Late patients go next"** (default — token order, what the doctor's list does today: a late #12 goes after the patient in the room, ahead of #16) or **"Late patients go to the back"** (arrival order: after everyone already waiting, by `arrived_at`). Clinic admin sets it in `/clinic/settings`. | A column on `clinics` + the shared line-order function (PA-Q-2), applied to the doctor's queue (`src/app/clinic/scribe/doctor-queue.tsx`) and the patient API. A late patient is one who arrives after a higher token was called in. |

## G. Ask Flexica (patient AI)

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-AI-1 | Done | **Models moved to Claude Haiku 5.5 / Sonnet 5.5.** | Commit `b638907`, pinned in `core/ai/prompt-runner`. |
| PA-AI-2 | To do | **Patient AI usage and oversight** (Plan §3a, §7.11): `ai_usage` rows tagged with the patient account and family member; super-admin view of heavy users and flagged accounts; AI off per account; patient-AI cost per clinic (and platform cost for questions with no clinic) on the P&L. | Limits: 20 messages a day per login and per phone, shared by the family. |
| PA-AI-3 | To do | **The patient prompts** (symptom → specialist, prescription explainer), in `modules/<id>/prompts` for specialty parts. | Doctor review of test answers before launch (Plan §3a). |

## H. The patient API itself

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-API-1 | To do | **Route handlers** at `src/app/api/patient/v1/*`, logic in `src/core/patient-portal/` (Plan §5, §6). | Every call: the patient belongs to the signed-in number, the clinic has the app on, the profile is unlocked (MRN) for records. Rate limits. Audit log for record reads. |
| PA-API-2 | To do | **Patient-side tables** (Plan §8): `PatientAccount`, `PatientSession`, `LoginChallenge`, `AccountMember`, `ProfileUnlock`, `DeviceToken`, `Notification`, `AiConversation`, `AiMessage`, `AiStrike`, `AiAccountControl`. | Migrations; `.claude/database.md` updated with them. |

## I. Ratings & reviews

Design: Plan §2.10. Decided 2026-12-06 (owner): the doctor AND the clinic are rated,
separately; patients see a doctor's reviews on the doctor's profile in the app; only the
super admin or the clinic's account manager can switch reviews off for a clinic.

| Id | Status | What | Where / what's left |
|---|---|---|---|
| PA-REV-1 | To do | **`reviews` clinic feature**, on by default, set by the super admin or the clinic's account manager only — NOT the clinic admin, so a clinic cannot hide its own reviews. Off: no requests, and the clinic's reviews are hidden in the app (kept, shown again when it is back on). | `core/lib/features.ts` + `DEFAULT_CLINIC_FEATURES`; migration turning it on for existing clinics. Checked in the request cron and every review read. |
| PA-REV-2 | To do | **Review tables** (core, specialty-agnostic): `reviews` (one per completed appointment; doctor stars, clinic stars + waiting/cleanliness/staff, chips as text, comment, name shown, contact-me, status), `review_requests`, `review_replies`, `review_reports`. | `clinic_id` on each, `softDeleteColumns()`, chips are free text (never an enum). `.claude/database.md` updated. |
| PA-REV-3 | To do | **The review request** after the clinic marks a visit `completed`: a push 2–3 hours later and a card in the app; lasts 14 days; Not now asks once more; Don't ask stops it. Never for cancelled / no-show. | Created from `applyAppointmentStatus` (best-effort, `report()` on failure); sent by a cron through `sendPushToPatient` (PA-PUSH-1). Push text names the doctor and clinic only. **Several waiting (2026-12-06, Plan §2.10):** at most one review push a day per account; one open request per doctor (a newer visit replaces it) and none for 30 days after a review; treatment-plan sessions asked after the last session or monthly; one request per visit even with several doctors (one rating per doctor); the clinic part at most once per clinic every 30 days. |
| PA-REV-4 | To do | **Chips: core + module.** Core's general chips; each module adds its own (`reviewChips` on `ModuleDefinition`; dental: *Painless injection*, *Careful with children*), split by star band (praise for 4–5, problems for 1–3). | `config/modules.ts` aggregates them; core never names a specialty. |
| PA-REV-5 | To do | **Check before publishing** (Haiku): abusive words, phone numbers / links, health details. A failed comment goes back to the patient with the reason. Replies get the same check. | Through `core/ai/prompt-runner`; metered in `ai_usage`; the comment is never logged or reported (redaction key added). |
| PA-REV-6 | To do | **Clinic and admin side:** a **Reviews** page in `/clinic` (averages per doctor and clinic, chip counts, trend, reviews; a doctor sees their own) with **Reply** (once per review; doctor replies on/off is the clinic admin's setting) and **Report**; a **low-rating notice** (1–2 stars) to the clinic admin, with the patient's number only when they ticked "contact me"; a **reported reviews** list in `/admin` where the super admin keeps or hides. Nobody at the clinic can delete or hide a review. | New `reviews` ACL (view / edit = reply / create = report). Activity log for reply, report and decision. |
| PA-REV-7 | To do | **Ratings in search** (Plan §2.3): each doctor's average, review count and top chip on search results, and sort by Top rated / Recommended. | A per-doctor (and per-clinic) summary kept up to date when a review is published or hidden, so search does not average every review on each query. Top rated ranks only doctors with 5+ reviews; no stars where the clinic's `reviews` feature is off. |
| PA-REV-8 | To do | **A doctor's rating follows the person** (owner, 2026-12-08). Doctor stars and reviews belong to the DOCTOR, linked across clinics by the national identity number (PA-CL-11): a doctor who moves keeps them, and one who works at two clinics shows one combined rating. CLINIC stars stay with the clinic. | The per-doctor summary (PA-REV-7) groups by the PA-CL-11 link, not by `users.id`. Each review still records the clinic and the account it was given at. A clinic's Reviews page (PA-REV-6) shows only reviews given at that clinic. |

**Open (Plan question 15):** a doctor at two clinics has two staff records; one overall
rating needs them linked as one person. Until decided, each clinic's profile has its own.

---

## Decided — no clinic-app change needed

Kept so nobody builds these by mistake.

- **No QR codes** (sign-in or check-in), 2026-12-06. Reception checks patients in as today.
- **No SMS** for sign-in or reminders, 2026-12-06. WhatsApp sign-in, push reminders.
- **No rewards for reviews** (no discounts or points), 2026-12-06. Paid reviews are fake reviews.
- **A clinic admin cannot delete, hide or switch off reviews**, 2026-12-06. They can reply and report; the super admin decides on reports, and only the super admin or account manager can switch reviews off.
- **Age stays an age.** The clinic keeps the estimated age reception types; the app keeps
  the patient's date of birth; they may differ and are never synced (Plan §2.8),
  2026-12-06.

## Log

Newest first. One line per change: date · ids · what happened.

- 2026-12-08 · PA-CL-5, PA-ID-1, PA-CL-7 · Done: fixed specialty list with synonyms and problems; phones index + clean-up script (migration 0163); appointments list refreshes itself.
- 2026-12-08 · PA-CL-9 · Done: treatments a doctor offers, picked from the module's list (with synonyms) or typed; migration 0162.
- 2026-12-08 · PA-CL-11 · Partly: national identity number required on Add / Edit doctor, stored hashed + masked; Copy profile from the same doctor at another clinic; migration 0161. The mismatch list and the patient-app grouping wait for the patient API.
- 2026-12-08 · PA-CL-4 · Done: doctor's profile for patients on Add / Edit team member and the doctor's own Settings; clinic admin can upload the doctor's photo; migration 0160.
- 2026-12-08 · PA-Q-2, PA-Q-3 · Live queue rules: only arrived patients are in line, absent tokens skipped (#15 can be in the room before #12); late-arrival rule per clinic, default token order.
- 2026-12-08 · PA-CL-11, PA-APT-7, PA-REV-8 · A doctor who moves clinic: only active accounts link; Copy profile (editable) for the new clinic; favourites say where else he is available; his doctor rating follows him; his upcoming appointments are moved, cancelled or left when he is suspended or deleted, and patients are told by push notification only, no WhatsApp; patients without the app go on a "Call these patients" list. Built with the patient app, not now.
- 2026-12-08 · PA-CL-4, PA-CL-10, PA-CL-11 · Owner's calls: photo = the doctor's account picture; profile fields required on Edit too; a doctor edits their own on the Account page; registration optional, shown as typed, "Registration number not added" until entered; no FlexicaAI check (PA-CL-10 not needed); new PA-CL-11: national identity number required, hashed, links one doctor across clinics.
- 2026-12-08 · PA-CL-4, PA-CL-9, PA-CL-10 · Doctor's profile designed: qualifications, practising since (experience worked out), registration with a FlexicaAI check, treatments offered from the module's list; required on Add team member: specialty, one degree, practising since.
- 2026-12-06 · PA-REV-3 · Added the rules for several reviews waiting (one push a day, one request per doctor, sessions, several doctors, clinic every 30 days).
- 2026-12-06 · PA-CL-8 · Checked: type check and lint pass. Open: the province list is Pakistan only, so a GCC clinic cannot be saved.
- 2026-12-06 · PA-CL-8 · Done: province + city required on New clinic and the clinic page; "No city yet" filter to fill in older clinics once; no nearest-city function (owner: it is the search rule).
- 2026-12-06 · PA-CL-8 · Added: search is by the patient's city (from location), not a 10 km radius; name search also lists other cities.
- 2026-12-06 · PA-REV-7, PA-CL-5 · Added: ratings in search results; decided specialty search needs a fixed list with synonyms.
- 2026-12-06 · PA-REV-1…6 · Added: ratings & reviews (doctor and clinic rated separately; super admin / account manager switch).
- 2026-12-06 · PA-ID-5 · Added: one shared phone rule, so `3451234567` and `03451234567` both work in the patient app.
- 2026-12-06 · all · Tracker created; statuses checked against the code.
- 2026-12-10 · PA-CL-11 · Owner's call: person facts must match across clinics (warn on save, admin list, newest wins in the app); specialties and treatments are per clinic and combined for the heading and search. Built the warning, `/admin/doctors` and the combining rule.
