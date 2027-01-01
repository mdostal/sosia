# Career record — Jobs, Projects, Technologies, and Certificates (Brief G)

*Story:* `rt-37-brief-g-record` (`PANT-4826`) · *Topic:* `career-record` · *Selected rendition:* `v2`
*Drawing:* `.pHive/design/career-record/record.html` (rebuilt via `node .pHive/design/career-record/source/build.mjs`)
*Implementation targets:* `rt-82` (Record career tabs) and `rt-104` (Certificates view and opened certificate states)

## What this brief covers

Brief G extends Record (`Everything on file`, previously sketched in `.pHive/design/real-twin/record.html`) into the four structured career views — **Jobs**, **Projects**, **Technologies**, and **Certificates** — paired directly with the opened page of **Brief E** (`.pHive/design/career-page/`) and the certainty marks of **Brief A** (`.pHive/design/career-marks/`).

- **No new top-level navigation item:** Jobs, Projects, Technologies, and Certificates live as the first four tabs inside Record, alongside the existing `Other`, `All facts`, `Evidence`, `Recordings`, and `Held` tabs.
- **Plain owner language only:** `"Not on file"`, `"end not on file"`, `"still going"`, `"Ran out"`, `"Not yet"`, `"Taken in"`, `"One source so far"`, `"Which one?"`, `"Sources disagree"`, `"Your own word"`, `"The certificate itself is not on file"`. Never `"missing"`, `"false"`, or `"null"`.
- **Distinct sources everywhere:** The `Sources` column counts **distinct sources** (documents, profiles, letters, recordings, notes), never individual claims or pieces.

## Exact column sets

| Tab | Columns (left to right) | Notes |
| --- | --- | --- |
| **Jobs** (6) | `Employer and title`, `Years`, `Projects`, `Technologies`, `Sources`, `Your yes` | `Sources` counts distinct sources; `Technologies` folds into a sub-line under `Employer and title` at `1100–1279 px`. |
| **Projects** (6) | `Project`, `For whom`, `Years`, `Technologies`, `Sources`, `Your yes` | `Technologies` folds under `Project` at `1100–1279 px`. |
| **Technologies** (5) | `Name`, `Years used`, `Where`, `Sources`, `Your yes` | Built from the 34 technologies of Brief B (`career-years`); `Sources` counts distinct sources across all uses. |
| **Certificates** (7) | `Certificate`, `Version`, `Given by`, `Earned`, `Runs out`, `Proof`, `Your yes` | One column more than the earlier Record sketch (`Version`). `Proof` and `Version` fold under `Certificate` at `1100–1279 px`. |

### Certificates rules (including D71 version identity)

- **Version column & D71:** A certificate's version is part of its identity (e.g. `Brazing level 2, Version 2` in the opened page heading) and also stands in its own scannable `Version` column (`Version 2`, `Version 1`, `Version 2.1`, `"Not on file"`, or `"Version 4 or 5: which one?"`).
- **Version unsure (`Workshop electrics`):** Row shows **`Version 4 or 5: which one?`** and `? Which one?`. Opening it mounts Brief E's conflict panel with both versions, their numbered quotes (`1` LinkedIn profile, `2` `cv-2022.pdf`), and `Answer on the card`, while keeping the certificate heading as `Workshop electrics` and marking only the `Version` line as conflicted.
- **Without its paper (`Wheel truing`, `Web accessibility`, `Map drafting`, `Lathe safety`, `Workshop electrics`):** Row Proof cell and opened page state **`The certificate itself is not on file`** (never `"missing"` or `"false"`). Inside the opened page, **`Add it`** sits beside that line (hidden on a copy of GigRadar).
- **Typed by the owner (`Annealing & temper`):** Row Proof cell shows **`Your own word`** + `"The certificate itself is not on file"`; opened page displays `"You said yes · only your own word"` and `"Only your own word. The certificate itself is not on file."` + **`Add it`**.
- **Ran out (`Brazing level 2`):** Shown calmly with an open diamond and `"Ran out"` (`--ink` on `--paper`, never red).
- **3+ of one giver grouped:** Givers with 3 or more certificates group under a collapsible giver header (`Guild of Small Forges — 4 certificates`). Givers with 1 or 2 certificates (`Ostler & Finch` with 2, `Red Lantern Training` with 1, `Saddler's Lane Bike Kitchen` with 1, `Not on file` with 1) remain ungrouped.

## Responsive layout & breakpoints

| Viewport / container | Behaviour |
| --- | --- |
| **`>= 1280 px`, no piece open** | Full multi-column table across the whole main width. |
| **`>= 1280 px`, piece open** | Two-column master-detail grid: **`280 px` compact list** on the left + **Brief E opened page** (`minmax(0, 1fr)`) beside it on the right, with a `24 px` gap. |
| **`1100 px – 1279 px`** | Full table with secondary columns folded cleanly into cell sub-lines (`Technologies` folded in Jobs/Projects; `Proof` and `Version` folded in Certificates) so 6- and 7-column tables fit with zero sideways scroll. Opening a row opens the Brief E page **inline directly under that row** (`colspan` row). |
| **`< 1100 px` (`390 px`, `320 px`) OR `@container rec (max-width: 50rem)`** | Stacked blocks (`<article class="rec-block">`) with a clean `<dl>` field list; opening a block opens the Brief E page **directly underneath that block**. The `50rem` container query ensures `200%` text size at `1440 px` (`37.25rem <= 50rem`) automatically switches from tables to blocks with zero sideways scroll (resolving `career-page/brief.md` Open Point 1). |

## Filters, pagination, search, copy, and error states

- **Filters:** Three independent toggle chips (`aria-pressed`): **`Only not yet`**, **`Only taken in automatically`**, **`One source so far`**, plus a `Clear filter` / `Clear filters` link when active.
- **60 rows (`jobs-60`, `projects-60`):** Shows 50 rows first with a summary line (`Showing 50 of 60 jobs`) and **`Show 10 more`**. Clicking reveals the remaining rows and moves focus to row 51.
- **Empty & empty filter:** Empty view says `"No <tab> on file yet. That does not mean there were none."` with `Add a paper` and `Tell your twin about it` (hidden in copy mode). Empty filter names the active filter(s) (`No jobs match “Only taken in automatically”.`) and offers `Clear filter`.
- **Search (`nothing-found`):** Preserves the `"Search the twin"` input + `"Only"` scope select (`Everything`, `Jobs`, `Projects`, `Technologies`, `Certificates`). Zero hits shows `"Nothing on file matches “...”."` + `"Back to everything"`.
- **Copy of GigRadar (`copy`, `copy-open`):** One calm top banner (`role="note"`) once at the top of Record with **`Make it my own`**. Zero repeated copy notices inside rows or inside the opened Brief E page; write links (`Add it`, `Add a paper`, `Tell your twin about it`) are omitted.
- **Error (`error`):** Inline `role="alert"` with cross icon, **`Could not be read`**, `"Sosia could not read this just now. Nothing was changed."`, and **`Try again`** (honours `--mo-patience: 240ms` before showing `"Trying again"`, then recovers cleanly).

## Contrast verification (`source/measure.mjs`)

All **34/34** foreground/background and border pairs pass WCAG 2.2 AA in both light and dark themes, and 100% of measured colours map directly to `web/src/tokens.css`:

| Pair | Light | Dark | Needed |
| --- | --- | --- | --- |
| Page heading (`--ink` on `--paper`) | 15.08 | 15.19 | 4.5 |
| Search input text (`--ink` on `--lift`) | 16.54 | 13.38 | 4.5 |
| Search input border (`--edge` on `--paper`) | 3.95 | 5.12 | 3 |
| Active tab text (`--ink` on `--lift`) | 16.54 | 13.38 | 4.5 |
| Active tab border (`--ink` on `--paper`) | 15.08 | 15.19 | 3 |
| Inactive tab text (`--ink` on `--lift`) | 16.54 | 13.38 | 4.5 |
| Inactive tab border (`--edge` on `--paper`) | 3.95 | 5.12 | 3 |
| Filter chip text (off) | 16.54 | 13.38 | 4.5 |
| Filter chip border (on) | 15.08 | 15.19 | 3 |
| Filter chip text (on) | 16.54 | 13.38 | 4.5 |
| Table column header (`--soft` on `--paper`) | 6.62 | 8.58 | 4.5 |
| Row name button text (`--ink` on `--paper`) | 15.08 | 15.19 | 4.5 |
| Row subtitle text (`--soft` on `--paper`) | 6.62 | 8.58 | 4.5 |
| Table cell body text (`--ink` on `--paper`) | 15.08 | 15.19 | 4.5 |
| Your yes: Taken in text (`--twin-text` on `--twin-field`) | 6.94 | 8.10 | 4.5 |
| Your yes: Taken in border (`--twin-text` on `--twin-field`) | 6.94 | 8.10 | 3 |
| Your yes: Yes text (`--ink` on `--paper`) | 15.08 | 15.19 | 4.5 |
| Your yes: Not yet / One source text (`--soft` on `--paper`) | 6.62 | 8.58 | 4.5 |
| Your yes: Which one? text (`--ink` on `--you-pale`) | 14.36 | 11.52 | 4.5 |
| Giver group header name (`--ink` on `--paper`) | 15.08 | 15.19 | 4.5 |
| Giver group count (`--soft` on `--paper`) | 6.62 | 8.58 | 4.5 |
| Certificate ran-out badge text (`--ink` on `--paper`) | 15.08 | 15.19 | 4.5 |
| Certificate ran-out open diamond (`--ink` on `--paper`) | 15.08 | 15.19 | 3 |
| Certificate version unsure text (`--ink` on `--paper`) | 15.08 | 15.19 | 4.5 |
| Certificate not-on-file note (`--soft` on `--paper`) | 6.62 | 8.58 | 4.5 |
| Split list selected row text (`--ink` on `--lift`) | 16.54 | 13.38 | 4.5 |
| Split list selected row bar (`--ink` on `--lift`) | 16.54 | 13.38 | 3 |
| Opened page source link (`--ink` on `--paper`) | 15.08 | 15.19 | 4.5 |
| Opened page maroon edge (`--source` on `--paper`) | 15.08 | 15.19 | 3 |
| Opened cert `Add it` link (`--twin-text` on `--paper`) | 8.10 | 10.34 | 4.5 |
| Copy of GigRadar banner text (`--ink` on `--lift`) | 16.54 | 13.38 | 4.5 |
| Copy of GigRadar `Make it my own` link (`--twin-text` on `--lift`) | 8.89 | 9.11 | 4.5 |
| Error alert heading (`--stopped` on `--stopped-pale`) | 6.11 | 7.86 | 4.5 |
| Error alert border (`--stopped` on `--paper`) | 6.86 | 9.71 | 3 |

## Rendered states (`v2`)

23 states rendered at `1440 px` and `390 px` in light & dark themes, plus `320 px`, `1100 px`, `1280 px`, `200%` text, and `forced-colors: active` (`110` PNGs total; `v2.png` aliases `v2-jobs-open-1440-light.png`):

- **Jobs:** `jobs-full`, `jobs-open`, `jobs-60`
- **Projects:** `projects-full`, `projects-open`, `projects-60`
- **Technologies:** `tech-full`, `tech-open`
- **Certificates:** `certs-full`, `certs-open-paper`, `certs-open-nopaper`, `certs-open-version`, `certs-open-own`
- **Filters:** `filter-not-yet`, `filter-auto`, `filter-one-source`
- **Edge & error states:** `few`, `empty`, `empty-filter`, `nothing-found`, `copy`, `copy-open`, `error`

## Notes for implementation (`rt-82`, `rt-104`)

1. Reuse Brief E's opened page component directly inside the right-hand slot (`>= 1280 px`), inline table row (`1100–1279 px`), or below the card (`< 1100 px` or container `<= 50rem`).
2. Keep the copy-of-GigRadar banner rendered once at the top of Record and suppress duplicate copy notes inside the opened page when mounted inside Record.
3. Compute `Sources` as the distinct set of source IDs backing the item's claims (never sum claim counts).
4. Group Certificates by giver strictly when `count >= 3` for a known giver (`giver !== "Not on file"`).
5. Preserve the `Escape` ladder: open paper drawer → unfolded source quote → followed nested page → opened Record piece (restoring focus to the originating row button).
