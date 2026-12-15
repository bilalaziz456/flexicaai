# Conventions & security — FlexicaAI

> Coding style and the healthcare-data rules. Imported by root `CLAUDE.md` §9/§10,
> which keeps the short non-negotiable list; this file is the working detail.
>
> Structural rules (layers, dependency direction, decisions) live in
> `.claude/architecture.md`. Schema rules live in `.claude/database.md`.

---

## 1. TypeScript

- **Strict mode.** No `any` unless genuinely unavoidable — and then with a comment
  saying why. `unknown` + a narrowing check is almost always the honest alternative.
- **Small, single-purpose functions.** Name them for what they do in domain terms:
  `generateDentalNote`, not `genNote`; `recordSaleForAppointment`, not `save`.
- **Composition over inheritance.** There are no class hierarchies here and there
  should be none.
- **Derive types, don't restate them.** Row shapes come from `@/core/db/schema`
  (`Clinic`, `Patient`, `Appointment`…). A hand-written interface mirroring a table
  is a bug waiting for the next migration.
- **Const-array + union over enums** for app-level sets (`USER_ROLES`,
  `PERM_ACTIONS`), so the values and the type stay in one declaration.

## 2. Comments — the WHY, never the what

This is the convention that has kept a 67k-line codebase tractable, and it is worth
protecting. A comment explains **why the code is like this**: the constraint, the
alternative rejected, the bug it prevents.

```ts
// WHY: ... in dev, opening a dynamic-segment route makes Next fork a separate
// child process ... On Windows that cold fork is fragile and dies under memory
// pressure. Running the worker as a THREAD removes the crash.
```

That comment saves the next person a day. `// set the status` saves nobody anything.

Comment density should match the surrounding file. Non-obvious logic gets a brief
note above it; obvious logic gets none.

## 3. Server / client boundary

- **`import "server-only"`** at the top of anything that must never reach the browser
  — every module touching the DB, secrets, or the filesystem. It turns a leak into a
  build error.
- **Server Components by default.** `"use client"` only for genuine interactivity.
- **Mutations go through Server Actions or Route Handlers.** The browser never talks
  to Postgres.
- **Keep shared logic PURE.** `core/appointments/fee.ts` and `core/auth/permissions.ts`
  have no DB and no `server-only` import, so the server guard and the client form use
  one implementation. That is why the booking form and the ledger can't disagree.
  When logic must be shared with the client, this is the pattern — not duplication.

## 4. Validation

- **zod at every boundary** — Server Actions and Route Handlers both. Parse the raw
  `FormData`/JSON into a typed object; never read untyped fields straight into a query.
- `core/lib/zod-error.ts#zodErrorMessage` renders the first issue for the user.
- **jsonb is not an exemption.** Anything written into a `jsonb` column from client
  input is validated and BOUNDED first — shape where the app reads it, plus size and
  depth always (`core/clinical/note-schema.ts`). An unbounded object from a browser is
  both a storage-abuse vector and arbitrary structure in a medical record.
- Validation failure returns a user-facing message; it is **not** an incident and is
  not reported to the observability sink.

## 5. Actions and return shapes

- A Server Action returns `{ error: string }` or `{ ok: true, … }` — never throws for
  an expected outcome. Throwing is for genuine faults.
- Authorization is the **first** statement, via `core/auth` (`requireWorkspace` /
  `apiRequireWorkspace`). Never hand-roll a check.
- The action owns `revalidatePath`; core domain functions never call it.
- **A Server Action form is an `<ActionForm action={formAction} state={state}>`**
  (`core/ui/action-form.tsx`), never `<form action={formAction}>`. React 19 resets a
  form's uncontrolled fields after its action finishes — on ERROR as well as success —
  so a save rejected for one field wiped everything else the user had typed (owner's
  report, 2026-10-11; 60 forms converted). `ActionForm` submits through `onSubmit`,
  which React does not reset, and resets only when the state reports `saved: true` /
  `ok: true` (`resetWhen` to change that). A form holding only a button (sign out,
  suspend) has nothing to lose and may keep a plain `action`.
- **A printable page names its PDF.** Browsers save a print under `document.title`,
  which is "FlexicaAI" everywhere, so a print page passes `fileName` to
  `InvoicePrintFrame` or renders `<PrintFileName name="…" />` (`core/ui/print-file-name.tsx`):
  the title becomes "Invoice INV-… - 11 Oct 2026 03-58 PM" on `beforeprint` (so Ctrl+P
  too) and is restored on `afterprint`. The shell names any other page after its
  section at a lower priority. A specialty names its own chart (`chartName`).
- **A Print link is one button per paper size the clinic uses** (`PrintLinks` +
  `offeredPapers(clinic.invoicePapersEnabled)` from the pure `core/lib/print-papers.ts`, so a server page may call it): "Print A4", "Print thermal", or a single
  "Print" when only one size is on. It prints without opening the print page — the page
  loads in a hidden frame with `?print=<size>`, draws at that size and opens the dialog
  itself. The browser's dialog cannot be skipped from a website; reception PCs can skip
  it with Chrome's kiosk printing (`docs/front-desk-printing.md`).
  **Printing from an open invoice or appointment returns to its list** once the dialog
  closes (`afterPrintHref` on `PrintLinks` / `PrintOnArrival` / `PaymentPanel`; owner's
  call, 2026-11-06). The browser does not say whether the person printed or cancelled,
  so either one returns.
  **An invoice prints before React starts** (`core/ui/early-print.tsx`, 2026-11-06): in
  the hidden frame the server draws the sheet at the `?print=` size, and a nonce'd inline
  script opens the dialog once it is in place, instead of waiting ~2s for hydration.
  `printInFrame` stands down when it has (`__flexicaPrintStarted`). It nudges React's
  streamed-content reveal (`$RV`), which is internal — if that is ever renamed it is
  skipped, and printing is simply slower again.
  **Except a patient's own documents** — statement, clinical chart, treatment estimate —
  which are A4 only (`PATIENT_DOCUMENT_PAPERS`, owner's call 2026-10-18): pass it as
  both the buttons' `papers` and the print frame's `allowed`, so neither offers another size.
- **Every Print LINK has a Download beside it** (`DownloadLink`), which saves the
  PDF without opening the print page: it loads the page in a hidden frame with
  `?pdf=1`, the page's `InvoicePrintFrame` / `PrintButton` makes its own PDF and posts
  the bytes back, and the opener saves them. A new print page must be added to
  `PRINT_PAGES` in BOTH `src/proxy.ts` and `next.config.ts`, or its Download is
  refused by the browser. Pages in a frame do not touch the tab bar or auto-print.
  **In that frame the clinic layout renders the page alone** — no sidebar, search, tabs
  or notices: the proxy marks a print page requested with `?print=` or `?pdf=1`
  (`PRINT_FRAME_HEADER`). Starting the whole workspace just to print one sheet was
  most of a Save & print's wait (2026-10-18). A print page must therefore not rely on
  anything the shell provides; providers it needs live in the root layout.
- **Every Print has a Download PDF beside it** (owner's call, 2026-10-15). Use
  `InvoicePrintFrame` or `PrintButton`, which both carry one; a hand-rolled print
  button gets a `DownloadPdfButton` (`core/ui/download-pdf-button.tsx`) next to it. The
  PDF is made in the BROWSER from the element that prints (`html-to-image` → pdf-lib,
  `core/ui/download-pdf.ts`), so it cannot drift from the printout and costs the
  server nothing; its pages are pictures, so their text is not selectable — the
  accepted trade. Anything marked `.no-print` or `data-no-pdf` is left out of the
  file, exactly as it is left off paper. The file takes the page's `PrintFileName`.
  `html2canvas` is the wrong tool here: it cannot parse the app's oklch colours.
- **Every report downloads as a PDF, and has no Print button** (owner's call,
  2026-11-06): `PageDownloadPdf` (`core/ui/page-download-pdf.tsx`) beside the CSV, on
  each page the Reports hub lists. The page marks its screen controls `.no-print` —
  header buttons, filter bar, add/record forms — and says its period with
  `<ReportPeriod>` (`core/ui/report-period.tsx`, `data-pdf-only`: hidden on screen, in
  the file), because the filter bar that says it on screen is left off. A DataTable
  column with id `actions` (or `screenOnly: true`) and the pager's controls are left
  off by the primitives themselves. The PDF builder opens scroll boxes out and breaks
  pages between cards and rows, never through them, so a report needs nothing else.
  Exception (2026-11-10): a table or list card taller than half a page may continue on
  the next page between two rows, rather than move whole and leave a half-blank page.
- **A controlled checkbox in a Server Action form needs `ref={syncChecked(v)}`**
  (`core/ui/checkbox-sync.ts`). React RESETS the form once the action completes, and a
  reset restores each checkbox to its `defaultChecked` — which React writes on the first
  render only. A box the user has toggled since has an unchanged `checked` prop across
  the post-action re-render, so React writes nothing and the reset value wins: the tick
  reverts to how it first painted while React state and the hidden input keep the new
  value, and the form starts contradicting itself. Hidden inputs do NOT need this
  (React keeps `defaultValue` in step) and neither does a form that redirects on submit.
- **A form announces its result with `useActionToast(state, { saved, error })`**
  (`core/ui/toast.tsx`), and **what a submission DOES belongs inside the action** —
  not in an effect watching `state.saved` for it to have happened. `useActionState`
  hands back a new state object per submission carrying the same message, so
  `{state.saved ? <Toast …/> : null}` fires once and is silent on every save after
  it; twenty-one forms had each answered that with a nonce bumped from an effect,
  which is a second render per submit and the whole of
  `react-hooks/set-state-in-effect`. The hook keys on the state object's IDENTITY and
  pushes to the toast store, which is an external store — exactly what an effect is
  for — so there is no React state left to update. Each outcome is opted into,
  because several forms print their error beside the field instead.
  **Clearing the form, closing the dialog, refreshing a preview: all of it goes in
  the action**, awaited after the server call. An effect on `state.saved` also
  LATCHES — the flag stays true, so a second identical save changes nothing and the
  dialog stays open.

## 6. Database access

- **`byClinic()` on every tenant query, `notDeleted()` on every read** of a
  soft-deletable table. Both, always. (`.claude/database.md` §1)
- Cross-tenant work (super admin, crons) wraps in `unscoped("reason", …)` — explicit
  and greppable, never silent.
- **A route group is not a library** (ADR-019). If two groups need the same file, it
  belongs in `core/ui` (presentation) or `core/<domain>` (logic) — never imported
  across `src/app/<group>` boundaries. **A Server Action several panels share counts:**
  it goes in `core/<domain>/actions.ts`, like `core/auth/actions.ts` and
  `core/account/actions.ts`. Calling `revalidatePath` there is fine — the "core never
  revalidates" rule below is about DOMAIN modules, not the action layer.
- **Core may not import `app/`, `config/` or `modules/`** (architecture §3). Core
  cannot know a specialty exists, so a module's contribution is INJECTED: the registry
  aggregates it and the app hands it down (`config/module-scribe.ts`,
  `config/module-trash.ts`, `moduleVocabularies()`).
- **Both of the above are lint-enforced** (ADR-029), with type-only imports exempt.
  The counts are zero; a violation fails the build rather than waiting to be noticed —
  which is how the two that ADR-029 fixed survived as long as they did.
- **Charts come from `core/ui/charts`, and the TYPE is chosen by what the data
  says**, not by what the last chart on the page used:
  `TrendChart` for a flow over time (revenue, expenses, usage) · `ProfitLossChart`
  where the series crosses zero and the crossing is the point · `DonutChart` for
  parts of ONE whole, few enough to tell apart · `HBarChart` for a ranking across
  named things · `WaterfallChart` for how one total became another · `ColumnChart`
  for one measure per discrete period (`multicolor` = a colour per column, carrying no
  meaning, so no legend — the owner's call for "Invoiced over time", 2026-11-17) · `Sparkline`
  inside a `StatCard`. Three rules hold the set together:
  1. **A card shows a shape only when a shape exists.** No series, no sparkline; no
     baseline, no delta. Most figures here have no history (a day book is one day, a
     receivable is a balance) and a flat line drawn to tidy a grid is a lie. Where a
     series DOES exist it is nearly always already on the page — check the report's
     buckets before adding a query.
     **And when it does exist, it must ARRIVE at the figure it sits under.** A series
     that ends somewhere other than the number above it, or sums to something else, is
     worse than no series: it is two contradictory claims in one card. Build it so
     that holds by construction rather than by care — `getSalesSummary` totals the
     very rows it buckets, and `getPayableTrend` takes the lifetime balances as its
     anchor and subtracts in-window movement to find the opening, instead of re-summing
     the balance formula from scratch (which would be a second copy of a money rule,
     ADR-015). `scripts/test-dashboard-trends.ts` asserts both relationships against
     every clinic in the database.
  2. **A colour means the same thing everywhere on the page, so a sparkline is
     coloured by WHICH MEASURE it is — never by whether the news is good.** Two
     judgement-based colourings were tried and both failed, each at a wider scale than
     the last. The series' own direction put a red trace under a still-profitable
     figure. Replacing that with the DELTA's judgement fixed the card and broke the
     PAGE: the dashboard's four money KPIs reappear in the money-flow chart below,
     coloured there by their role in the sum, so Collected was red on top and teal
     underneath and Expenses green on top and orange underneath — all four pairs
     disagreed. And red is also the loss colour, so a red trace under a healthy
     "Collected Rs 72,743" reads as "this money is bad".
     A card whose measure appears in a chart elsewhere passes `trendColor` to match
     it; everything else takes the neutral measure hue. **Nothing is lost**, because
     the good/bad judgement is already in the delta badge three times over — its
     colour, its arrow and its `sr-only` text — and the trace was the only copy that
     could contradict a neighbour.
     **A figure with no good direction says so** (`higherIsBetter="neutral"`): the
     doctor share bill rises WITH revenue, and scoring it left a rising share bill
     green beside a rising expense line red, both printed as money out — while the
     dashboard, scoring the same figure the other way, called a FALLING share bill
     good. The same number was green on two screens for opposite reasons. Neutral
     still SHOWS the movement; it just does not applaud it.
  3. **If colour carries meaning, the chart carries a key.** One `ChartLegend`
     (`chart-kit.tsx`) — a swatch per encoding, `dash: true` where the series itself is
     dashed, because a solid dot standing for a dashed line is a small lie the reader
     has to find by squinting. **It renders nothing below two entries**, which is the
     same rule as the sparkline: a key with one entry can only repeat the card's own
     heading. So a single-series chart is meant to have no legend, and that is not an
     omission.
     **A legend is redundant where every mark is already labelled** — `LollipopChart`
     names each row, `WaterfallChart` prints the value on each bar, `StatCard` pairs
     its delta colour with an arrow and `sr-only` text. Adding one there is noise.
     Where it is NOT redundant, it is load-bearing: `DonutChart` and `SegmentedBar`
     keep their own richer keys (they carry each slice's share and value), and
     `ScatterPlot` keeps its own row because two of its entries are not plain swatches
     — the axis orientation, and a reference line carrying a value.
     The failure this exists to stop is a colour that means something only on HOVER:
     the P&L's green-above/red-below-zero was explained solely by a tooltip label, and
     a scatter's good/bad dot colour and its dot SIZE by nothing at all.
  4. **An insight must be legible in the chart it sits under** (`insights.ts`). Each
     detector returns null unless the data supports the sentence, including a
     materiality floor — a −126 rupee month on a 40,000 axis is a true loss and an
     invisible one, and a line that appears to contradict its own chart costs more
     trust than it adds. They are computed, so they are never labelled AI.
- **Shared UI primitives live in `core/ui`, and there is exactly one of each.** The
  set is `Button` · `Input` / `Textarea` / `SelectField` / `RadioGroup` / `Checkbox` /
  `Switch` / `DatePicker`, all wrapped by **`Field`** (label + hint + error, with the a11y wiring
  done for you) · `Dialog` · `Tooltip` · `Tabs` · `DataTable` · `EmptyState` ·
  `Card` · the `charts/` set. Reach for the primitive; if it does not fit, change the
  primitive.
  **Every UI / UX change matches the owner's two design artifacts** (2026-12-11) —
  Screen Rules (https://claude.ai/artifact/X2YCXgoJynz9CojnVatrNr) and Screens
  (https://claude.ai/artifact/RePhtzYP1kTXikQieWAX1M), with `docs/responsive-ui-rules.md`:
  check phone, tablet and computer before calling it done.
  **Moving to another page animates** (2026-12-11) — `PageTransition` in `PanelShell`,
  for every page; see `docs/responsive-ui-rules.md` §2 rule 6. Don't add another.
  **On a phone or tablet the pop-ups are bottom sheets** (2026-12-03): `Dialog` becomes a
  Base UI Drawer and the anchored pop-ups take `core/ui/sheet-classes.tsx` — so a new
  pop-up built from these primitives is a sheet for free, and one hand-rolled is not.
  Styles that should apply to one layout only use the `desk:` / `touch:` variants
  (globals.css), never `md:` / `lg:`, which cannot tell a tablet from a small window;
  logic uses `useIsDesk()`. **A list page's filters sit in `<FilterBar>`**
  (`core/ui/filter-bar.tsx`): the period stays on the page, the rest go in a Filters
  sheet on touch. **A `DataTable` column may say where it goes on the phone card**
  (`card: primary | secondary | amount | status | hidden`). A `Dialog` sheet closes on the phone's
  Back (`back-closes.ts`); a hand-made overlay does not. **Pull down to refresh** is the shell's
  (`core/ui/pull-to-refresh.tsx`, owner 2026-12-16) — never add another per page.
  **Every sheet closes when swiped
  down** (owner, 2026-12-16): `Dialog` by Base UI Drawer, the anchored pop-ups by
  `SheetHeader` (`core/ui/sheet-header.tsx`) — so a pop-up on touch must render
  `SheetHeader` first inside its Popup, and never be hand-made. Every Download gets a Share
  beside it on touch for free (`share-pdf.tsx`); a hand-rolled download button does not. A record's main actions go in a `StickyActionBar` (bottom bar on touch); a page of
  separate settings sections goes in a `SectionsView`; something else fixed to the bottom
  clears `--bottom-bar-h` + `--action-bar-h`.
  **A part of a long form most people leave alone folds to one line** — a
  `FoldSection` (`core/ui/fold-section.tsx`): title + a summary of what is set ("Mon –
  Fri: 9:00 AM – 5:00 PM · fee Rs 3,000"). It is a native `<details>`, so its fields
  still post while closed, and it opens itself when a field inside is invalid. Never
  fold a required field someone must fill in (owner, 2026-12-09: the doctor form).
  **A text field that suggests as you type is a `SuggestInput`** (`core/ui/suggest-input.tsx`,
  Base UI Autocomplete), never a `<datalist>`: the browser draws a datalist in its own
  style, which cannot be themed and looked like part of another program (owner's report,
  2026-10-20). Any text is still accepted; a suggestion's `label` is shown and searched.
  **Picking several from a long list is a `MultiSearchPicker`** (`core/ui/multi-search-picker.tsx`,
  owner 2026-12-14): a search box on a computer (type, ↑/↓, Enter adds and clears the
  box), an "Add …" button opening a full-height search sheet on touch. What is picked is
  shown by the caller with its own remove. Used for procedures and services on New
  appointment / New invoice, where a chip per item became a wall of 200. Each person
  may switch any of the four (procedures / services × appointment / invoice) back to
  tick boxes in their own Settings ("Procedures & services", `users.item_pickers`).
  **`Checkbox` vs `Switch` is not cosmetic**: a checkbox is a value you are about to
  SUBMIT, a switch is a state you are CHANGING now. Twenty raw `<input type="checkbox">`
  elements were styled with `accent-color`, which cannot carry a focus ring, an
  indeterminate mark, or a border that reads on a dark ground — and they did not agree
  with each other (`--primary` in eight, `--color-primary` in twelve, two sizes). One
  toggle had gone the other way and hand-rolled a copy of the Switch markup.
  **The failure mode this exists to stop is copying markup.** Seven files had grown
  their own copy of the Base UI `Select` trigger/popup, five their own dialog backdrop,
  and the two components meant to be canonical had two consumers between them — so a
  dropdown opened inside a dialog rendered *behind* it in five places and correctly in
  two, and nobody could tell which was the bug.
  **An `EmptyState` is for a region that would otherwise be blank** — a list, a table,
  a card's whole body — and it says what is missing and what goes there, not just that
  there is nothing (§15 of the redesign brief). A muted inline `—` in a table CELL, or
  a one-line note inside a field group, is not an empty state and should stay inline;
  the two are different things and converting every one of them would be churn.
- **A bordered box nested inside something else gets `well`, never a hardcoded
  `bg-*`.** The surface ladder is `--surface-sunken` < the page ground < `--card` <
  `--elevated`, and which way a nested box should move depends on what is BEHIND it:
  on the page ground it rises to `--card`, inside a card it recedes to
  `--surface-sunken`. Going the wrong way is worse than no fill — a card on a card is
  two identical planes with a line between them.
  **So the surface publishes and the box reads.** `.app-root` sets `--nested-surface`
  / `--nested-shadow`; `[data-slot="card"]` and `[data-slot="dialog-popup"]` flip
  them; the `well` utility (globals.css) just reads them. A component cannot decide
  this for itself — `note-editor`, `data-table`, `trash-table` and `activity-log` each
  render both ways, so anything they hardcode is wrong half the time. A static pass
  over the JSX guessed 57 of these were on the ground; rendering showed almost all
  were inside a card.
  **`well` must never also publish a value for its own children**: a custom property
  set on an element is visible to that element's own declarations, so the publish
  would be what `background-color` picked up and every well in the app would come out
  one colour.
  **This was invisible until the ground got a tint.** While the page and `--card` were
  both pure white, `rounded-lg border p-3` with no fill looked exactly like a card;
  69 containers had been written that way. Controls are the exception and keep no
  fill — an outline button, a switch track, a checkbox square, a count chip and a
  dashed drop-slot are all *supposed* to be transparent.
  **A box sitting ON a recessed panel takes `raised`, not `well`.** `well` recedes
  from what is behind it, so a well inside a well reads the same `--nested-surface`
  as its parent and paints the identical colour — two flat planes with a hairline
  between them, which is the mistake the ladder exists to prevent (the doctor's
  schedule panel and its seven weekday rows were exactly that). `raised` paints at
  card level and publishes the recess for its own children, the same relationship a
  card has with the page, so panel → rows → anything inside a row keeps alternating.
  Only on a recessed ground: on the page ground a plain `well` is already a card.
- **A list someone watches refreshes itself with `<AutoRefresh />`**
  (`core/ui/auto-refresh.tsx`, PA-CL-7): `router.refresh()` every 30 s while the tab
  is visible, skipped while a field has focus or a menu / dialog / listbox is open, and
  at once when the tab comes back. On the appointments list today; put it only on
  pages whose data others change while you look — every tick is a full server render.
- **A table row shows its ONE next step; the rest go behind "⋯"** (`core/ui/action-menu.tsx`,
  `ActionMenu` — links and/or a single-choice list such as "Change status"). The
  appointments list's actions column (next step + status dropdown + Open) was clipped off
  the right edge once the table gained a column (owner's report, 2026-10-12). A row that
  is itself a `RowLink` needs no Open button — the menu carries one for keyboard and
  discoverability. Menu clicks don't trigger the row: `RowLink` ignores `[role="menu"]`.
- **Every data table sits in a `TableCard`** (`core/ui/table-card.tsx`) — one surface,
  app-wide, at the owner's direction. It had previously been split: a table that WAS
  the page sat on the page ground, a table that was one section among several took a
  card. That is defensible in the abstract and it loses to the comparison people
  actually make, which is opening two pages and seeing two designs.
  `title` is for a table that needs naming because something else shares the page
  ("24 payments" under a row of KPIs). A list page whose header already carries the
  count passes none, rather than printing it twice.
  **A table's own empty state must not draw its own box.** Inside a card, a second
  bordered container reads as a mistake — `TrashTable` and `ActivityLogList` each had
  one and now render a bare `EmptyState`.
  Also fixed: a sortable column header renders its
  label inside a `<button>` — and a button does not inherit `text-transform`, because
  browsers reset it on form elements. So the sortable columns came out Title Case
  while the non-sortable ones beside them were uppercase, in the same table. Any
  header treatment applied to a `<th>` has to be repeated on the button inside it.
- **A shared component must not know your routes.** Nav lives in each panel's
  `nav.ts` and is passed to `PanelShell` as data, with gating declared on the item
  (`resource` / `cap` / `feature` / `gate`). Adding a page never edits `core/ui`.
  **Keyboard shortcuts are declared the same way** — `shortcut: "p"` on the item gives
  Alt+P (`core/ui/nav-shortcuts.tsx`), shown on hover and in `aria-keyshortcuts`, and
  works only when that item is visible to the person. One letter per panel. **S and C
  are taken**: Alt+S focuses the top search box (`data-shortcut="search"`) and Alt+C
  presses the page's own create button — a page marks it `data-shortcut="create"`
  (the shared `FloatingCreateButton` already is), and renders it only for someone
  allowed to create, so the shortcut inherits that permission.
- **Queries belong in `core/<domain>`**, not in pages or actions (ADR-014) — enforced
  by lint: `src/app/**` may not import `@/core/db` or `@/core/db/schema` (type-only
  imports are fine). The legacy allowlist reached zero on 2026-08-22 and was removed,
  so the rule now has NO exemptions. Don't reintroduce one — if a new page needs data,
  the query goes in `core`.
- **Reading the clinic row? Use `getClinic(clinicId)`.** It is request-cached, so
  repeated reads in one render collapse to a single query — an inline
  `select … from clinics` is both a lint violation and a duplicate round trip.
- **Derived state writes in ONE transaction, and joins its source's where the source
  is the triggering event** (ADR-016). A function handed a `Tx` must READ through it
  too — on the pool it cannot see the caller's uncommitted row, so it derives from
  stale data (`core/db/tx.ts`).
- **Never catch inside a transaction and carry on.** Postgres aborts the whole
  transaction on the first error, so a swallowed failure makes the *next* statement
  fail for an unrelated-looking reason. Let inner steps throw and keep ONE
  best-effort boundary, outermost.
- Drizzle by default; raw SQL on the same pool for heavy aggregation. Never a second
  `Pool`.
- **Never hard-delete.** A delete UPDATEs the soft-delete columns.
- **Money arithmetic in SQL runs in `numeric`, then casts back to `int`** (ADR-021).
  An amount column is `int4`; a percentage multiply on it overflows and Postgres
  *throws* where the TS equivalent would clamp. Cast before multiplying.
- **SQL that mirrors a TS calculation needs a test binding the two**, not a comment
  claiming it mirrors. See `scripts/test-bill-parity.ts` for the pattern: build
  randomised rows, compute both ways, assert equality.

## 7. Error handling

- **Handle errors explicitly** where they are expected: AI calls, WhatsApp, payments,
  and email all fail routinely.
- **A swallowed failure is `report()`ed, never silent** (ADR-017):

  ```ts
  } catch (e) {
    report(e, { op: "sales.recordSale", clinicId, ids: { appointmentId } });
  }
  ```

  Keep the swallow where it is correct — a WhatsApp send must not break the booking —
  but never keep the blindness.
- `op` is a **stable dotted name**; it is the grouping key for alerts, so don't
  reword it casually.
- Pass **ids, never names** (see §10 below).
- Genuinely expected outcomes stay silent: invalid form JSON, an invalid signed-link
  token, a client-side `localStorage` guard. Reporting those is noise, and noise gets
  the whole sink ignored.

## 8. Configuration

- Every env var goes through `core/lib/env.ts` (zod-validated, one place).
- **Secrets are never in client code** and never committed. `.env*` is gitignored.
- Production-required secrets are enforced at the **request boundary**, not in the
  schema: `env.ts` is imported during `next build`, which runs with
  `NODE_ENV=production`, so a required var would fail the build on any machine
  without production secrets. Fail the request instead — loud, and it can't brick a
  deploy.

---

# Security & compliance (healthcare data)

Patient data is the reason most of these rules exist. Treat a clinical record the way
you would want yours treated.

## 9. Tenant isolation

The **query layer is the boundary**: every tenant query filters `clinic_id`
(`byClinic()`), with `core/db/tenant-guard.ts` inspecting every statement as a
backstop (ADR-005). Native Postgres RLS remains a possible future defence-in-depth.

**The guard's output must stay at zero.** A recurring known violation trains people
to ignore it. Fix the query; never mute the guard. `TENANT_GUARD_STRICT=1` makes it
throw — use it in tests.

## 10. Logging and PII

- **Never log patient PII in plain text** — not to console, not to an error tracker.
- Everything goes through `core/observability`, which redacts by key (`phone`,
  `fullName`, `transcript`, `note`, …) and by pattern (numbers, emails in free text),
  and drops Postgres `detail`/`where`, which embed row values.
- **Report ids, not names.** A `patientId` identifies a row and makes a report
  actionable; a patient's name identifies a person and buys nothing.
- UUIDs are deliberately preserved through redaction — they are the debugging handle.
- Redaction is the one part of observability that does not fail safe, which is why it
  is unit-tested (`scripts/test-observability.ts`).

## 11. Access control

- Two-tier: **clinic capability ∩ user permission** (ADR-008). Both are checked by
  `can()`.
- **A team member's access grid offers only what the clinic has**
  (`grantableResourcesForClinic`): a module the super admin removed entirely is not
  listed, and an action removed on its own shows "—". Ticks already stored for a hidden
  module are kept, so turning it back on restores them. The super admin's capability
  editor keeps `resourcesForClinic`, which shows everything.
- A receptionist must not see clinical notes unless the clinic grants it. Defaults
  live in `core/auth/permissions.ts#ROLE_DEFAULTS`.
- Super-admin impersonation is **read-only** — capabilities are intersected down to
  `:view`, and the real admin's identity stays on the audit trail.
- Authorization is decided in **one** predicate (ADR-013). If you are writing an
  access check outside `core/auth`, stop.

### Searching and paging a list

- **"Which patient is this?" is ONE predicate** (`core/patients/search-sql.ts`) — name,
  phone, the clinic's imported `external_ref`, and the printable MRN. Receivables, the
  payments ledger and the invoice register each had their own copy and had already
  drifted, so the same search found a patient on one screen and missed them on another.
  A screen's own DOCUMENT number (invoice #, RCP #) is ORed on by that screen; it is
  not folded into the shared predicate.
- **A typed document number is matched EXACTLY, never as a substring**
  (`core/billing/doc-number.ts#parseDocNumber`, shared by the top search, the invoice
  register and the payments ledger). The label is zero-padded, so "0000002" as a
  substring also hit 0000020–0000029, 0000120… — a page of invoices for one number. On a
  document screen a bare number is the DOCUMENT, so the patient predicate is called with
  `{ mrn: false }`: otherwise "0000023" also lists every invoice of the patient with MRN
  23. Elsewhere a bare short number matches the MRN's number exactly, not as a substring.
- **A phone is matched through `patientPhoneMatchSql`, never a bare `ilike(phone)`.**
  Phones are stored E.164 ("+923450186120") and the desk types the card ("0345…"), so a
  plain substring search found nobody. The helper places the typed digits where they
  sit in an E.164 number (`core/lib/phone.ts#phoneSearchTerm`): after a trunk `0` they
  are the START of the national number (so "0345" finds "+92 345…" and not every number
  with 345 in the middle), after `+`/`00` the start of the E.164 number, otherwise a
  substring. At least four digits must be TYPED — counted before the `0` is dropped,
  or "0345" (the most natural partial) shrinks to "345" and finds nobody. Seven
  searches had their own `ilike(phone)` and every one of them had the bug.
- **A condition set reused by two queries must only name tables BOTH join.** The
  receivables search sat in conditions shared with the per-visit query, which joins
  `users` but not `patients` — every matching search 500'd with `missing FROM-clause
  entry for table "patients"`, and it hid because that query only runs once the page
  has rows. If a filter belongs to one query, build it for that query.
- **A paged list's summary is aggregated over the whole filtered set, never folded
  from the rows.** `count`/`total` computed from a page describe the page, so the
  header silently starts contradicting its own filter the moment paging is added
  (ADR-024). And an aggregate over a money expression still needs every join that
  expression reads — `appointmentNetSql` reads `users.consultation_fee`, so a summary
  selecting no user column still joins `users` or fails at runtime.

- **Invoices, Appointments and Sales open on TODAY and remember the period picked,
  until sign-out** (owner's call, 2026-11-06). The clinic Dashboard remembers its
  period the same way but opens on This month (2026-11-11). The proxy does it (`src/proxy.ts`
  `REMEMBERED_FILTER_PAGES`, mechanism in `core/lib/remembered-filters.ts`): a request
  carrying the page's date params saves them to a `flx_rf_*` cookie, a request carrying
  none is redirected to them. Only the DATE filter is remembered, never a search or
  status. Cleared in `createSession` and `destroySession`. A prefetch never saves. Two
  consequences for anyone editing these pages: a filter bar must ALWAYS write its
  period into the URL ("All" included — a missing period now means "nothing chosen"),
  and a relative window is remembered as a preset (`period=7d&dir=upcoming`, resolved
  against today by `core/appointments/period-window.ts`), never as two dates that go
  stale overnight. To add a page, add a row to `REMEMBERED_FILTER_PAGES`.
  **Every Finance page opens on Today** (owner's call, 2026-11-06) — Payments,
  Receivables, Discounts, Revenue shares, Expenses, Petty cash and P&L too, though only
  the three above remember a change. Except History: it is imported records, all of
  them older than today, so it opens on All. A link meaning "everything owed" says
  `?period=all` (the P&L's Receivables link).

### Phone numbers

- **Every phone / WhatsApp field is a `PhoneInput`** (`core/ui/phone-input.tsx`) and
  every server check goes through `toE164(...).valid` — one rule, one placeholder
  (`PHONE_PLACEHOLDER`, "03450186111"), one message (`PHONE_ERROR`), all in
  `core/lib/phone.ts` (owner's call, 2026-10-13). A Pakistani number must be a MOBILE
  of exactly the right length: `03XXXXXXXXX`, `+923XXXXXXXXX` or `00923XXXXXXXXX`
  (`923…` pasted from a chat too). Another country's number is written with its code.
- The browser checks first (`PHONE_PATTERN` on the input, with the plain-words message
  instead of "match the requested format") and the server re-checks, because a form is
  not a guarantee. `scripts/test-phone.ts` asserts the two agree, case by case — a
  pattern that accepted what the save refuses would let a form submit and then fail.
- A form that keeps its fields in React state (the admin clinic contact form) can't use
  the uncontrolled `PhoneInput`; it applies the same four props and `sanitisePhoneInput`.
- Numbers saved before the rule are not rewritten: they keep working, and the form asks
  for a correct one the next time that record is edited.

### Sessions

- **Two expiries, and they answer different questions.** `sessions.expires_at` is an
  absolute seven-day ceiling that nothing relaxes; `last_seen_at` drives the optional
  idle timeout (`company_settings.session_idle_minutes`, 0 = never, the default). Read
  the window through `getSessionIdleMinutes()`, which is TTL-cached for 60s — it sits
  on the authentication path, so a plain query would add a round trip to **every**
  request in the product to answer "no timeout" almost every time.
- **An idle session is DELETED, never just refused.** Refusing alone leaves a row that
  becomes valid again when the window is lengthened or switched off, which resurrects
  exactly the abandoned terminal the timeout exists to close.
- **Both session writes go through `after()`.** The touch and the idle delete are work
  the response does not depend on, so they belong off the render path (ADR-020's
  mechanism, same reasoning).
- **Ending sessions re-authenticates.** "Sign out other devices" asks for the password,
  because otherwise whoever is sitting at an unattended terminal can lock the real
  owner out of every other device from inside the session that should not be trusted.
  It keeps the CURRENT session deliberately — the person is using it to do the thing.

## 12. Audit trail

- **Every action touching patient data is logged** — plus logins and record views.
- Actor name and role are **snapshotted** onto the row, so it survives the user being
  renamed or deleted.
- A failed audit write is a compliance gap, so it is reported even though it is
  swallowed.
- Clinic visibility is permission-based (`clinics.log_access`); the super admin always
  sees everything.

## 13. Consent

- `patients.data_consent` and photo consent are tracked, and **photo attachments are
  withheld server-side** when photo consent is absent — enforced at the serving route,
  not merely hidden in the UI.

## 14. Encryption and residency

- **In transit:** HTTPS everywhere; TLS terminates at nginx, with HSTS set.
- **Framing:** every response is unframeable (`X-Frame-Options: DENY` +
  `frame-ancestors 'none'`) EXCEPT what our own pages may frame (`SAMEORIGIN` /
  `'self'`): `/api/clinical/attachment/:id` (a PDF in the file viewer),
  `/api/admin/clinics/:id/letterhead-preview` (the letterhead preview), and the
  PRINT PAGES (statement, chart, estimate, invoice, doctor statement, appointment list,
  subscription invoice — `PRINT_PAGES`), which a "Download" link loads in a hidden
  frame to make their PDF (`core/ui/download-link.tsx`, 2026-10-15). The two headers
  are set in two places (`next.config.ts`, `src/proxy.ts#isFrameableByUs`) and must
  agree — the browser obeys the stricter. Never widen it to another origin, and add a
  path only for a document our own page shows inline.
- **Uploaded files are served as what they ARE, not what the browser claimed.** A
  clinical attachment must be JPG, PNG, WebP or PDF (`ATTACHMENT_MIME_EXT`), refused
  otherwise at upload; the serve route renders only those types and sends anything
  older as a download. The type comes from the uploader, so trusting it would let an
  uploaded HTML page run script on our own origin.
- **In the browser:** the CSP is **enforced** (ADR-026), set per-request in
  `src/proxy.ts` — never in `next.config.ts`, because its `script-src` depends on
  whether the response is server-rendered. Panels get a strict nonce +
  `'strict-dynamic'` policy; public pages, which may be prerendered, get
  `'self' 'unsafe-inline'`. **Never add a nonce or a hash to the public policy** —
  under CSP3 either one disables `'unsafe-inline'` and blanks every prerendered page.
  A page that needs an inline script inside a panel takes the request's `x-nonce`.
- **At rest:** enable disk/volume encryption on the server, or `pgcrypto` for specific
  fields.
- **Residency:** architected so Pakistan data can stay in a Pakistan/nearby region and
  GCC data in-region later. Nothing may assume a single global database.

## 15. Public and unauthenticated surfaces

These get extra care — they are reachable by anyone:

- **Webhooks** verify a signature or shared token, in **constant time**, and **fail
  closed in production**. An unsigned payload that drives patient self-service
  booking is an unauthenticated write path.
- **Cron endpoints** require `CRON_SECRET`, compared in constant time, and refuse to
  run unprotected in production.
- **Signed public links** (prescription PDFs) are HMAC-signed and expiring; an invalid
  token is an ordinary 404, not an incident.
- **Inbound payloads are untrusted data** — validate, and never interpolate into SQL
  (Drizzle parameterises; `sql` templates do too).
