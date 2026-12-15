# Responsive UI rules — mobile, tablet and web

> Owner's direction, 2026-12-03: every screen must work in three views — **mobile**,
> **tablet** and **web** — and on mobile and tablet FlexicaAI must feel like an
> **installed app**, not a website shrunk to fit. **On mobile and tablet there are no
> dialogs or pop-ups: anything that would pop up slides up from the bottom (a bottom
> sheet).**
>
> This is the **rulebook**. It changes nothing by itself; it is what every screen is
> built and reviewed against from now on. The audit at the end (§12) records where the
> app stands today, measured page by page.
>
> Companion pages (owner's Claude artifacts, the design source of truth with this file):
> **FlexicaAI Screen Rules** — https://claude.ai/artifact/X2YCXgoJynz9CojnVatrNr — and
> **FlexicaAI Screens**, every clinic screen drawn for phone and tablet —
> https://claude.ai/artifact/RePhtzYP1kTXikQieWAX1M.
>
> **Every UI / UX change is made to match them** (owner, 2026-12-11): before finishing
> one, check it at phone, tablet and computer against these rules and that screen's
> design (bottom sheets, fixed Save / action bar, 44 px targets, 16 px inputs, cards on a
> phone, one Back), and say in the report what was checked.

---

## 1. The three views

| View | Who | Width | Input | Feels like |
|---|---|---|---|---|
| **Mobile** | doctor between patients, owner checking the day, desk on a phone | **< 768 px** (phones, portrait and landscape) | touch | a phone app |
| **Tablet** | doctor at the chair (iPad), front desk tablet | **768 – 1279 px**, and **any touch-first device up to 1366 px** (iPad Pro landscape) | touch | a tablet app |
| **Web** | front desk PC, admin, accounts | **≥ 1280 px with a mouse or trackpad** | mouse + keyboard | the desktop app it is today |

- **Width decides the layout; the input decides the behaviour.** A touch-first device
  is one matching `(hover: none) and (pointer: coarse)`. A 1366 px iPad Pro in landscape
  gets the WEB layout (sidebar, multi-column) but the TABLET behaviour (bottom sheets,
  44 px targets, no hover).
- One codebase, one URL per screen. A view is never a separate page or a separate app.
- Test widths every change is checked at: **390** (iPhone 14/15), **360** (small
  Android), **820** (iPad Air portrait), **1180** (iPad Air landscape), **1440** (PC).

## 2. The app feeling (mobile + tablet)

1. **Installable.** A web app manifest (`display: standalone`, brand theme colour,
   192/512 px icons, maskable icon), so "Add to Home Screen" opens it full-screen
   without the browser's address bar. iOS `apple-mobile-web-app-*` tags to match.
2. **Edge to edge, safe areas respected.** `viewport-fit=cover`; the top bar pads by
   `env(safe-area-inset-top)`, the bottom bar and sheets by `env(safe-area-inset-bottom)`.
   Heights use `dvh`, never `vh` (the phone's toolbar would cut the bottom off).
3. **The shell never scrolls; the content does.** Top bar and bottom bar are fixed;
   `overscroll-behavior: none` on the shell so pulling past the end does not drag the
   whole app.
4. **No hover anywhere it matters.** Nothing is only reachable or only explained on
   hover. Tooltips do not exist on touch (§5.6).
5. **Tap feedback on everything tappable** — a pressed state within 50 ms. No 300 ms
   delay (`touch-action: manipulation`), no blue tap flash (`-webkit-tap-highlight-color:
   transparent` with our own pressed state).
6. **Screens slide, sheets rise.** Moving deeper (list → record) slides in from the
   right and Back slides it out; a sheet rises from the bottom. 200–250 ms, eased, and
   off under `prefers-reduced-motion`.
   **Built 2026-12-11, app-wide** (`core/ui/page-transition.tsx`, wrapped round every
   page by `PanelShell`, so a new page gets it without being edited): phone and tablet —
   the arriving screen slides 24 px in from the right going deeper, from the left going
   back (the phone's Back, the top bar's ←, or a link to a page above), 220 ms; a
   computer — a 180 ms fade as the page rises 6 px. Only a change of PAGE animates: a
   filter, period or search on the same page does not, and nothing on the first load.
   It moves the page with `left` / `top`, never a transform, so the fixed Save bar and
   + button stay put. Do not add a per-section `template.tsx` animation on top of it.
   A page OUTSIDE the panels' shell (Account settings, `/account`) wraps itself in
   `PageTransition`; moving between such a page and a panel animates too.
   A sub-screen a section opens with a QUERY PARAM (one doctor on Revenue shares, one
   note on Clinical notes) animates when the param is named in the nav item's
   `drillParams` — the same list that gives it the top bar's Back. A new sub-screen of
   that kind adds its param there; a filter param never goes there.
   A param that switches to another view at the SAME level (a tab, like admin
   Medicines' `view`) goes in `viewParams` instead: it animates, with no Back arrow.
   **The top bar's ← never leaves the section** (owner, 2026-12-12): with in-app tabs
   each section is a tab, so ← goes to the previous page only when it is in the same
   section, else to the section's main page (a team profile's ← is Team, never the
   Dashboard). On a phone (no tabs) it is plain Back.
   **Every screen change animates, and every Back too** (owner, 2026-12-11):
   - a new page or sub-screen — forward; the phone's Back, the top bar's ←, a "← All
     …" link or a link to a page above — back (phone/tablet: from the left; computer:
     the page settles down 6 px instead of rising);
   - a record's tabs on a phone or tablet (`SectionRail`'s tab strip — the patient
     record, the admin clinic page): the chosen tab's cards slide in, from the right
     for a tab further along, from the left for one before;
   - a settings section opening as its own screen on a phone (`SectionsView`), and
     "All sections" going back to the list; on a tablet, choosing another section.
   These all share `animateScreenChange` / `PageTransition` in
   `core/ui/page-transition.tsx` — a new kind of screen switch calls it rather than
   inventing its own motion. A filter, period, search, dialog or sheet is not a screen
   change and does not animate this way.
6b. **Pull down to refresh, everywhere** (owner, 2026-12-16): on a phone or tablet, at
   the top of any panel page, pulling down shows "Pull to refresh" → "Release to
   refresh" and fetches the page's data again in place (`router.refresh()` — what is
   typed and the filters stay). It is the app's own (`core/ui/pull-to-refresh.tsx`, in
   `PanelShell`), because installed full screen from Chrome or Safari neither Android
   nor iOS offers one; the browser's own is switched off in the panels on touch
   (`overscroll-behavior-y: none`), so it is the same gesture in a tab and installed,
   and never refreshes twice. It stays out of the way when the page is scrolled down,
   a sheet or menu is open, the pull starts in a box scrolled down, or the drag is
   sideways; a box that must never start it takes `data-no-pull-refresh`. Off on a
   computer.
6c. **An announcement is one line, however long** (owner, 2026-12-16): on a phone or
   tablet the bar a clinic sees for a company announcement never wraps. Text too long
   for the screen moves sideways in a loop, resting at the start of each round; text
   that fits stays still. A tap opens the whole text (scrolling inside the bar past 40%
   of the screen), another closes it. Under reduced motion it does not move: one line
   cut with "…", same tap. `core/ui/ticker-text.tsx`. A computer wraps as before.
7. **The system Back works.** Android back / iOS swipe-back closes the open sheet first,
   then goes back a screen. Opening a sheet pushes a history entry for this reason.
8. **No browser-isms.** No text selection on controls, no long-press image menu on icons,
   no pinch-zoom of the shell (the content may still zoom for accessibility — never set
   `user-scalable=no`).
9. **Offline is honest.** If the connection drops, a slim bar under the top bar says so
   (`connection-status.tsx` already exists); forms keep what was typed.

## 2a. One design for the browser and the future app — on iPhone and Android

The owner's direction (2026-12-03): the phone and tablet views in the **browser** and
the future **FlexicaAI mobile app** are the same design, so nobody has to relearn
anything when the app arrives. The designed screens are in the *FlexicaAI Screens*
artifact (every clinic screen, phone and tablet, iPhone and Android, with its sheet open).

1. **One set of screens.** Same bottom bar, rail, sheets, cards, words and order on the
   phone browser, the tablet browser and the app. A feature is designed once, for touch,
   and appears in both — never "app only" or "browser only" layouts.
2. **Recommended route to the app: package this same web app** for the stores (e.g.
   Capacitor), rather than writing a second app. One design, one codebase, one set of
   tests; native pieces (push notifications, share sheet, printing, microphone) are
   added through plugins. A recommendation, not a decision — the owner decides when the
   app is built.
3. **FlexicaAI's own screens are identical on iOS and Android.** Only what the phone owns
   differs, and the app leaves room for both:

   | Part | iPhone / iPad | Android | FlexicaAI does |
   |---|---|---|---|
   | Top | Notch / Dynamic Island | Camera hole | Top bar starts below the safe area; status bar takes the app's colour (`theme-color`) |
   | Bottom | Home bar | Gesture bar or 3 buttons | Tab bar and sheets sit above it (`env(safe-area-inset-bottom)`) |
   | Back | Swipe from the left edge | Back button / edge swipe | Closes the open sheet first, then goes back a screen; the ← in the top bar does the same |
   | Install | Safari → Share → Add to Home Screen | Chrome "Install app" | Full screen with its own icon (manifest + `apple-touch-icon`) |
   | Share a PDF | iOS share sheet | Android share sheet | "Share PDF" uses the Web Share API with the file; Download where it is missing |
   | Typing | Zooms into fields under 16 px | Resizes for the keyboard | Every field ≥ 16 px; the Save bar stays above the keyboard (`interactive-widget=resizes-content`, `visualViewport`) |
   | Printing | AirPrint | Android print service | Tablet offers Print; phone offers Share and Download |
   | Dates / times | — | — | Our own calendar and time sheets, not the OS picker, so both look the same |

4. **Supported:** iOS / iPadOS **16.4+** (Safari and the home-screen app — 16.4 is the
   first with web push and the badge API) and **Android 10+** (Chrome 110+ and the
   installed app). Tested on a real iPhone and a real Android phone before a screen is done.
5. **No OS-specific look.** No iOS-style or Material-style variants of our controls;
   the brand font (Plus Jakarta Sans) and components everywhere. The OS draws only its
   own bars, keyboard and share sheet.
6. **Tablet = the same app, wider.** The phone's five destinations become the rail
   (portrait) or the sidebar (landscape); sheets rise from the bottom, centred and at
   most 720 px wide; lists can show as a table; detail screens use two panes.

## 3. Navigation

### Mobile
- **Top app bar** (56 px + safe area): Back (inner screens) or the clinic logo mark
  (top-level screens) · the **screen title** · at most **two** icons (search, the
  screen's own action). The notification bell sits here.
- **Bottom tab bar** (64 px + safe area): **4 destinations + More**, chosen per role from
  what the person can open (ACL), e.g.
  - Desk: Today · Appointments · Patients · Invoices · More
  - Doctor: Today · Clinical notes · Patients · Schedule · More
  - Clinic admin: Dashboard · Appointments · Patients · Reports · More
- **More** opens a full-height sheet with the rest of the menu (grouped like the web
  sidebar), then a labelled **Settings** row (⚙ Settings, the person's picture and name, ›; it is
  the clinic's Settings page or the company panel's Account settings, shown only to someone who
  may open it and never repeated as a tile above) and **Sign out** (owner, 2026-12-16).
- What moves OFF the mobile top bar into More: sign out, the app-tabs strip (open tabs
  are a desktop idea and are hidden on mobile), the avatar.
- **Search** is an icon that opens a full-screen search sheet with the keyboard up.
- The **create button** (FAB) sits bottom-right **above** the tab bar, 56 px, one per
  screen, only for someone allowed to create.

### Tablet
- **Portrait (768–1023):** a **navigation rail** on the left — 80 px, icon + short label
  under it, the same destinations as the web sidebar's top level; groups open as a
  sheet. The content takes the rest of the width.
- **Landscape (≥ 1024):** the full sidebar, collapsible to the rail.
- Top bar like web (search field visible, bell, account menu), but every menu it opens
  is a sheet (§5).
- No bottom tab bar on tablet.

### Web
- Unchanged: the 256 px sidebar, top bar with search, app tabs, sign out, keyboard
  shortcuts (Alt+letter).

### Light / Dark / System — in Account settings, in every view (DONE 2026-12-03)
- The theme choice is **never on a top bar** — not on mobile, tablet or web. It is the
  **Appearance** card on the person's own settings — **Settings** in the clinic
  workspace (`/clinic/settings`, every clinic user), the standalone `/account`, and
  `/admin/account` for the company's team: System · Light · Dark as three labelled
  buttons, saved to the account and applied at once.
- Why: it is chosen once and rarely changed, so it does not earn a place on a bar that
  is on every screen — and it was the control that pushed the tablet top bar off the
  edge. It is personal, so it is not on the clinic's Settings page (admins only).

## 4. Layout and spacing

- Side gutter: **16 px** mobile · **24 px** tablet · **32 px** web.
- **One column on mobile.** Two columns on tablet only where both halves are readable
  at 360 px each (e.g. patient summary beside history in landscape). Web as today.
- **Nothing ever scrolls sideways** except a chart or a table *inside its own card*
  (§6), and never the page.
- Paired fields (From / To, Start / End, Amount / Method) **stack on mobile**. They sit
  side by side from tablet up.
- Cards keep a 12–16 px inner padding on mobile (24 px on web).
- Notices that are not the point of the page (Payment due, Free trial, offline) are a
  **slim bar under the top bar** on mobile and tablet — never a floating pill over the
  content, and never covering the FAB or the bottom bar. A nudge (payment due, a trial
  with more than a week left) can be closed for the browser session; an overdue
  payment, a trial's last week and being offline cannot. **DONE 2026-12-03**: one
  `Notice` component (`core/ui/notice.tsx`), a pill on a computer and a bar on touch.
- Toasts on mobile and tablet are a **full-width card** (max 560 px, centred on a
  tablet) at the bottom, above the safe area and above `--bottom-bar-h` (which the tab
  bar sets when it lands): 15 px semibold text, the icon in a coloured disc, a 40 px
  close target, **swipe sideways or down to dismiss**, and a finger resting on it pauses
  it. **DONE 2026-12-03** (`core/ui/toast.tsx`). The computer keeps its small card.
- The two layouts are the Tailwind variants **`touch:`** and **`desk:`** (globals.css;
  `desk` = ≥ 1280 px with a mouse, `touch` = its exact complement), and `useIsDesk()`
  (`core/ui/layout-mode.ts`) for the rare thing CSS cannot do. Use them for any
  touch-only look rather than `md:`/`lg:` breakpoints, which put an iPad on the
  desktop design.

## 5. No dialogs, no pop-ups: bottom sheets (mobile + tablet)

**The rule:** on mobile and tablet nothing appears in the middle of the screen. Every
element that is a pop-up on the web becomes a **bottom sheet**: a panel that rises from
the bottom edge, over a dimmed page.

### 5.1 The sheet

| | Mobile | Tablet |
|---|---|---|
| Width | full width | full width up to **720 px**, centred at the bottom |
| Height | content height, max **92 dvh**; long forms take the **full height** | content height, max **85 dvh** |
| Corners | top corners 20 px, bottom square | same |
| Handle | 36 × 4 px grab handle at the top | same |
| Close | drag down, tap the dimmed page, the system Back, or the × in its header | same |
| Header | title (and one line of description), × on the right — stays put while the body scrolls | same |
| Footer | the action buttons, **sticky**, full width, primary on the right/bottom, padded by the safe area | same |
| Keyboard | the sheet rises with the on-screen keyboard; the focused field scrolls into view; the footer stays above the keyboard | same |

- **Every sheet closes when swiped down** (owner, 2026-12-16 — a picker that only
  LOOKED like a sheet ignored the swipe). The sheet follows the finger; let go past
  90 px, or flick it down, and it slides away; a shorter drag springs back. The drag
  starts on the handle / header, or on the body when what is under the finger is
  scrolled to the top — so a long list still scrolls. `Dialog` gets this from Base UI
  Drawer; the anchored pop-ups (select, searchable picker, "⋯" menu, calendar,
  multi-picker) get it from `SheetHeader` (`core/ui/sheet-header.tsx`), which closes
  them with Escape. A new pop-up gets it only by being built from these — a hand-made
  overlay does not (the notification panel and the Overview follow-up were moved onto
  `Dialog` for this reason).
- **Must-answer sheets** (e.g. "Delete this invoice?" with a password) cannot be
  dragged away or closed by tapping outside — only by their buttons.
- One sheet at a time. A sheet that needs another choice (a date inside a form) **pushes
  a second level inside the same sheet** with a Back arrow, instead of stacking a second
  sheet over the first.
- Focus is trapped in the sheet and returns to what opened it.

### 5.2 What becomes what

| On the web today | Mobile + tablet |
|---|---|
| `Dialog` — confirmation (sm) | **short sheet**: sentence + two full-width buttons |
| `Dialog` — form (md/lg): new appointment panel, expense, leave, payment, offer, prescription, plan item… | **full-height sheet** with sticky Save footer |
| `Dialog` — viewer (xl): attachment, PDF, analytics | **full-screen sheet** (pinch-zoom inside the viewer) |
| `ActionMenu` "⋯" | **action sheet**: list of full-width rows (48 px), destructive one in red at the bottom, Cancel |
| `SelectField` (Base UI Select) | **option sheet**: list with a tick on the chosen row; ≥ 8 options get a search box at the top |
| `SearchableSelect` (patients, doctors, procedures) | **full-height search sheet**, keyboard up, results as rows |
| `SuggestInput` (medicines) | suggestions as a list **docked above the keyboard** inside the field's sheet/screen, not a floating dropdown |
| `DatePicker` popover | **calendar sheet** (month grid, big day cells, Today / Clear in the footer); From/To pick both in one sheet |
| `TimeSelect` | **time sheet** with the doctor's free slots as chips |
| Notification bell panel | **full-height sheet** |
| Global search results | **full-screen search sheet** |
| Tooltip | removed on touch — see 5.6 |
| Menu drawer (hamburger) | replaced by the bottom tab bar + **More** sheet |
| Browser `confirm()` | never used anywhere (already true) |

### 5.3 Built once

`core/ui/dialog.tsx` is the one modal shell (~40 screens use it). It decides its own
presentation by view — centred dialog on web, bottom sheet on mobile/tablet — so **no
screen changes** to follow this rule. The same for `ActionMenu`, `SelectField`,
`SearchableSelect`, `DatePicker`, `SuggestInput`. A screen must never hand-roll a popup
(the rule in `conventions.md` §6 "exactly one of each" already says so).

### 5.4 Web keeps dialogs

On the web (mouse, ≥ 1280 px) dialogs stay centred, menus stay as dropdowns, tooltips
stay on hover. The bottom-sheet rule is for touch.

### 5.5 Pages instead of sheets

A flow longer than one screen of fields on a phone (New appointment, New invoice, New
patient, Staff record) is a **full page** with a sticky Save bar on mobile, not a sheet —
it needs the system Back to work as "leave", and it may be opened from a link.

### 5.6 Tooltips on touch

A tooltip's text is either shown **inline** under the control (short hints), or behind an
**ⓘ button that opens a short sheet** (longer explanations). Icon-only buttons on mobile
get a visible label underneath or are replaced by labelled rows.

## 6. Tables and lists

- **Mobile: no tables.** Every `DataTable` renders each row as a **card**:
  - line 1: the main thing (patient name, invoice number) · the amount or status on the
    right;
  - line 2: the secondary facts (date, doctor, MRN) in muted text;
  - a status chip where the table had a status column;
  - the row's one next step as a button; the rest behind "⋯" (action sheet).
  Each column declares its card role once (`primary` / `secondary` / `amount` /
  `status` / `hidden-on-mobile`) in the column definition.
- **Tablet:** the table, with the columns marked `hidden-on-tablet` dropped and shown in
  the card's expanded detail instead. Rows ≥ 52 px tall.
- **Web:** as today.
- Paging: "Load more" at the end of the list on mobile (no page-number strip); page
  numbers stay on tablet/web.
- Totals and summaries sit **above** the list on mobile (they are the point) — never as
  a last table row the person has to scroll to.

## 7. Forms and inputs

- **Font size of every input ≥ 16 px on mobile and tablet.** Below that, iOS zooms the
  whole page when the field is focused and does not zoom back.
- **Touch targets ≥ 44 × 44 px** (buttons, checkboxes with their label, chips, icon
  buttons, the tooth cells). 8 px between neighbouring targets.
- The right keyboard for every field: `inputmode="tel"` for phones, `"numeric"` for
  money and counts, `"decimal"` for percentages, `type="email"`, `autocomplete` set
  (name, tel, one-time-code for 2FA).
- **One column.** Label above the field, hint under it, error under that in red.
- The **Save bar is sticky at the bottom** (above the safe area) on every form longer
  than the screen; "Save & print" / "Save & send WhatsApp" sit in it as secondary
  buttons, or in a "More save options" action sheet when there are more than two.
- Checkbox groups (the permission grid on a staff record) become **one row per item with
  a switch**, grouped under collapsible headings, on mobile.
  Built into `PermissionMatrix` (`core/ui/permission-matrix.tsx`, 2026-12-14), so every
  screen that grants access — Add team member (clinic and super admin), the staff record,
  a team member's page — gets it without doing anything.
- Period pickers (Today · 7d · 15d · 30d · Quarter · 6mo · Year): **one horizontally
  scrolling chip row**, never wrapping to a second line; the custom range opens the
  calendar sheet.
- Filters on a list: on mobile a **Filters button with a count badge** opens a filter
  sheet with Apply / Reset; the active filters show as removable chips under the title.

## 8. Specific screens

| Screen | Mobile | Tablet |
|---|---|---|
| **Dashboard** | KPI cards in a 2-up grid (figure + delta only; the sparkline goes on tap), charts one per row, full width | 2–3 up grid |
| **Appointments** | "Today's queue" first, as cards per doctor with the numbers as big chips; list as cards; filters in a sheet | queue beside list in landscape |
| **Appointment / invoice** | summary card, then lines as cards; actions (Print token, Send on WhatsApp, Record payment) in a sticky bottom bar; Print becomes **Download / Share PDF** | sticky action bar; Print allowed (AirPrint) |
| **Patient record** | header (name, MRN, allergies banner) then **sticky segmented tabs** (Overview · Visits · Chart · Plans · Rx · Billing), each tab its own scroll | two columns in landscape |
| **Odontogram** | one jaw at a time, swipe between upper/lower, cells ≥ 44 px, tooth detail in a sheet | both jaws, the chair-side view — the primary tablet screen |
| **Clinical notes / scribe** | a large **record button** bottom-centre (thumb reach), the draft review below it, Approve in the sticky bar | split: queue left, note right |
| **Reports** | the PDF/CSV download as an action-sheet; tables as cards; period as chips | as web |
| **Settings / staff** | sections as a list of rows → each opens its own screen | two-pane (sections left, form right) |
| **Print pages** (token, invoice, prescription, statement) | **Share** (the phone's share sheet with the PDF) and **Download**, no Print | Print (AirPrint), Download, Share |

## 9. Type, colour, theme

- Base text 16 px on mobile (15 px web is fine). Page titles 22 px mobile, 28 px web.
- Line length capped at ~70 characters on tablet/web reading surfaces.
- Light and dark both, as today; the top bar and bottom bar take the theme's surface,
  and `theme-color` follows the theme so the phone's status bar matches.

## 10. Performance on phones

- A screen is usable within **2.5 s on a mid-range Android over 4G**. The shell
  (top bar, bottom bar) appears first; content streams in behind skeletons.
- No layout shift when content arrives (reserve space).
- Images and the logo are sized for the screen; nothing over 200 KB on a first load
  that the screen does not need.

## 11. Definition of done (every screen, every change)

A screen is done only when, at 390, 820 and 1440 px:

1. The page never scrolls sideways; no text is cut off (the From/To date pair was cut
   off on 16 pages — §12).
2. On 390 and 820: no centred dialog or floating popup appears — every one is a bottom
   sheet that closes with the system Back.
3. Every input is ≥ 16 px; every target ≥ 44 px.
4. Tables are cards on 390.
5. The primary action is reachable with a thumb (bottom half) on 390.
6. Nothing floats over content it hides (notices, toasts, FAB).
7. Light and dark both checked.

## 12. Audit — where the app stands (2026-12-03)

Measured on the demo dental clinic (clinic admin, so every screen opens), 41 clinic
screens, headless Chrome at each view's width. "Small inputs" = fields under 16 px
(iOS zooms on focus); "small targets" = tappable controls under 24 × 24 px.

**What already holds:**
- No page scrolls sideways at 390 px. Tables already scroll inside their card.
- A mobile top bar and a hamburger drawer exist (`panel-shell.tsx`); dialogs' bodies
  already scroll with a fixed header/footer.
- One Dialog primitive and one of each popup primitive — the bottom-sheet rule can be
  met in `core/ui` without touching the screens.

**What breaks the rules today:**

| Finding | Where | Rule |
|---|---|---|
| The **From / To date pair is cut off** on the right (the "To" date runs past the screen) | 16 screens: Appointments, Cash, Discounts, Expenses, Invoices, No-shows, Payments, P&L, Receivables, Reports (appointments, overview, procedures), Sales, Clinical notes, Shares, Staff record | §4 stack paired fields |
| **Inputs under 16 px** — iOS zooms the page on focus | every screen (2 on the simplest — the search box — up to 184 on a staff record) | §7 |
| **Small tap targets** | worst: staff record (208), new staff (130), appointments list (38), procedures (33), patient record (14), settings (12) | §7 |
| ~~Payment due / Free trial pill floats over the content~~ — **fixed 2026-12-03**: a bar under the top bar on mobile and tablet; toasts redesigned for touch | every screen of a clinic with a notice | §4 |
| ~~Top bar carries a 3-way theme switch~~ — **fixed 2026-12-03**: moved to Account settings → Appearance. Still on the phone bar: menu, logo, bell, avatar, sign out, with the app-tabs strip above | every screen | §3 |
| Navigation is a **hamburger drawer** only — no bottom tab bar | every screen | §3 |
| **All popups are centred dialogs / dropdowns** on touch | ~40 screens use `Dialog`; every Select, DatePicker, "⋯" menu | §5 |
| Period chips **wrap to a second line** ("Year" alone on line two) | Dashboard, Appointments, every report | §7 |
| **Tables are tables** on a phone (scroll sideways inside their card) | every list | §6 |
| An **iPad (820 px) gets the desktop layout** — the 256 px sidebar takes a third of the screen, with desktop-sized targets | every screen | §1, §3 |
| ~~On a tablet the top bar runs off the right edge~~ — **fixed 2026-12-03**: the theme switch left the bar and the search box now gives up width, so the signed-in name fits at 820 px | was 40 of 41 screens | §3 |
| The **patient record is one very long page** on a phone — account and payments first, the clinical history thousands of pixels below | patient record | §8 |

The screen-by-screen screenshots (mobile / tablet / web) are in the companion page.

## 13. Order of work (when the owner says build)

1. `core/ui`: the bottom-sheet presentation inside `Dialog`, `ActionMenu`, `SelectField`,
   `SearchableSelect`, `DatePicker`, `TimeSelect`, `SuggestInput`; tooltips off on touch.
   (One place, every screen follows.)
2. Inputs ≥ 16 px and targets ≥ 44 px on touch (global CSS + the primitives).
3. Stack the From/To pair; period chips in one scrolling row; notices as a banner.
4. Shell: bottom tab bar + More sheet (mobile), rail (tablet portrait), manifest +
   safe areas + `dvh` (installable).
5. `DataTable` card mode (column roles) — every list follows.
6. Screen-specific work (§8): patient tabs, odontogram per jaw, scribe record button,
   Share/Download on print pages.

**Status (2026-12-03):** 1–6 **DONE**.
- 1 — `Dialog` → bottom sheet on touch (Base UI Drawer); `ActionMenu`, `SelectField`,
  `SearchableSelect`, `DatePicker` share `core/ui/sheet-classes.tsx`; `SuggestInput` stays
  anchored to its field (a sheet would cover what is being typed); `Tooltip` renders
  nothing on touch. `TimeSelect` is a `SelectField`, so it follows.
- 2 — the `touch` block at the end of `globals.css` (16 px inputs, 44 px targets).
- 3 — `FilterBar` (period chips on the page, the rest in a Filters sheet with a count),
  `DateRangeFields` stacks on a phone and splits in two on a tablet.
- 4 — `core/ui/touch-nav.tsx` (tab bar, rail, More sheet), `PanelNav.bottomTabs`,
  `--bottom-bar-h` for anything fixed to the bottom, `app/manifest.ts`, `viewport` export.
  System Back closes any sheet — full (`useBackCloses`) or anchored (`useSheetOpen`).
- 5 — `DataTable` cards with `Column.card` roles; "Show more" on a phone; totals above
  the cards. `hidden-on-tablet` is not built.
- 6 — patient tabs (`SectionRail` → `SectionTabs`, below 1024 px); odontogram one jaw at a
  time on a phone with full-width rows and the tooth editor in a sheet on touch; the
  scribe's record dock on a phone; Share beside every Download on touch, Print hidden on
  a phone; Approve / Send back in a fixed bar on the scribe review; the appointment /
  invoice actions in `StickyActionBar`; Settings via `SectionsView` (list → screen on a
  phone, two panes on a tablet); dashboard KPIs two to a row (`StatCard` compact).

---

## The public website on phone and tablet (2026-12-04)

The marketing site (`src/site`, `src/app/(marketing)`) is a different thing from the
app: a page people read, not a tool they use, so the app's rules above (`desk:` /
`touch:`, sheets, tab bar) do not apply to it. At the owner's choice the **computer
site is unchanged** (every desktop page keeps its exact height) and the **3D scenes
stay on every device**; only the layout under 1024 px changed. The approved design is
the "FlexicaAI Website on Phones" artifact.

- **Breakpoints:** phone `< sm` (640), tablet `md`–`lg` (768–1023), written
  `md:max-lg:` where a rule is tablet-only, so nothing leaks onto the computer layout.
  Tap-size rules use `pointer-coarse:`, not `touch:` — `touch:` also matches a small
  computer window, and the site promised the computer stays as it was.
- **Header:** logo, a one-line **Book a demo**, **Log in** and the menu on every width
  (owner: Log in stays in the top bar on phone and tablet too). Below 380 px the logo,
  pill and Log in shrink a step, and below 350 px the pill reads "Demo" so the menu
  button still fits. The menu lists each feature with its icon and one line, with Log in
  and Book a demo pinned at its foot.
- **Hero:** side by side on a tablet; on a phone full-width buttons and the module chips
  as one sideways row.
- **Scroll stories** (`scene-clinic`, `StoryStage`): the pinned 3D stage is
  `min(56vw,300px)` on a phone and `min(44vw,400px)` on a tablet, so it no longer covers
  half the screen; text and card side by side on a tablet. The clinic story has
  `StepTabs` (Arrival · Consultation · The note) — plain anchors, hidden on `lg`.
- **Lists of cards are a `SwipeRail`** (`components/site/swipe-rail.tsx`): a snap row
  with the next card peeking and "N of M" on a phone, a grid from `sm`. Every card stays
  in the HTML. It carries `min-w-0`, because a row's natural width is every card end to
  end and would widen its grid parent off the screen.
- **`DemoBar`**: phone-only "Book a demo on WhatsApp" at the bottom once the first screen
  has scrolled away; it hides over anything marked `data-demo-zone` (the book-a-demo
  section, the footer) and on `/contact`.
- **Footer:** on a phone the contact lines are full-width buttons and the four link
  groups are `<details>` rows (no script); every footer link and breadcrumb is 44 px tall
  under a coarse pointer.
- **Section padding** is `py-16 sm:py-24 lg:py-32`: the 96 px bands were a large share
  of the phone page's length (home: 24,300 → ~19,700 px).
- A grid holding a wide mock-up needs `*:min-w-0` / `grid-cols-[minmax(0,1fr)]`, or the
  mock-up's content width pushes the copy beside it past the screen edge (the WhatsApp
  inbox did).
