# Brief H — Forms, judging, and Settings (`career-forms`)

- **Story:** `rt-38-brief-h-forms-judging-settings` (`PANT-4827`)
- **Topic:** `career-forms` · **Rendition:** `v2`
- **Downstream stories:** `rt-85` (Say where & These two are one), `rt-86` (Judging what was taken in), `rt-87` (Home & Settings as drawn), `rt-93` (Search by meaning), `rt-97` (Voice file & base model), `rt-99` (Forget turns voice off), `rt-103` (Certificate typed by the owner)
- **Pictures:** 173 PNGs — all 43 states rendered at `1440` and `390` in both `light` and `dark` (`172` state PNGs + `v2.png` hero; `0` missing dark PNGs), listed in `.pHive/design/index.yaml`.
- **Drawings:**
  - [settings.html](settings.html) — Settings five groups, Voice + base model (`Who thinks`), Search block (`This app`), old-address landing, Copy of GigRadar, Paired device
  - [home.html](home.html) — Home quiet line while Search by meaning is being built (absent once built)
  - [forms.html](forms.html) — Small forms under a piece (`Say where`, `These two are one`, `Type a certificate`)
  - [judge.html](judge.html) — Judging what was taken in (hand of cards in Waiting → `Taken in automatically`)

> Built strictly on `web/src/tokens.css`, `.pHive/brand/brand-system.yaml`, `.pHive/brand/motion.yaml`, and Brief A's marks (`career-marks/source/shell.mjs`). Zero bespoke hex colours. Made-up people, firms, and products only.

---

## 1. Surfaces and states

### 1.1 Voice in `Who thinks` & base model (`settings.html?group=who`) — drawn first (`rt-97`, `rt-99`)
- **Voice file states:**
  - `none` (`?group=who&voice=none&base=ready`): plain Sosia wording, `Choose a file`.
  - `checking` (`?group=who&voice=checking&base=ready`): step-by-step local check (`voice-file-check` moment) before any program opens the file, with `Cancel`.
  - `refused` (`?group=who&voice=refused&base=ready`) and `refused-old` (`?voice=refused-old`): `role="alert"` explaining why (`"This file was trained for another model."` or `"This file was made before you forgot something. Train it again."`), nothing kept, `Choose another file`.
  - `in-use` (`?group=who&voice=in-use&base=ready`) and `in-use-unknown`: file name, size, `In use` badge, what it was trained on (`"Learned from 1,200 pieces, made 3 January."`), `Choose another file` and `Take it out`.
  - `forgotten` (`?group=who&voice=forgotten&base=ready`): `"Turned off on 3 January, because you forgot something it had learned from."` Notice in `--you-pale` + `--ink`, old file deleted, files made on or before 3 January refused, `Choose a newly trained file`.
- **Base model states (inside `Your own voice`):**
  - `absent` (`?base=absent`): exact size `4.3 GB` (`Qwen3-4B`, 8-bit GGUF, Apache-2.0), nothing fetched until pressed, `Get it (4.3 GB)` and `I have it already`.
  - `fetching` (`?base=fetching`): live progress (`1.9 GB of 4.3 GB`), accessible `<progress>`, visual bar using `--twin-text` fill on `--lift` (`8.89:1` light / `9.11:1` dark), `Stop`.
  - `stopped` (`?base=stopped`): paused at `1.9 GB of 4.3 GB`, partial file kept, `Go on` and `I have it already`.
  - `wrong` (`?base=wrong`): checksum mismatch alert, broken file deleted, `Try again` and `I have it already`.
  - `ready` (`?base=ready`): verified `Ready` badge.

### 1.2 Search block (`settings.html?group=app`) & Home quiet line (`home.html`) — drawn first (`rt-93`)
- **Settings → `This app` → `Search`:**
  - `on` (`?group=app&search=on`): search by meaning active alongside word search (`8,400` pieces indexed, held papers out); `Turn search by meaning off`.
  - `building` (`?group=app&search=building`): live count `"Being built, 1,200 of 8,400."`, progress bar (`--twin-text` on `--lift`), reassures `"Search by words works meanwhile. Held papers and unread files stay out."`, `Turn search by meaning off`.
  - `off` / `off-user` / `off-space` (`?group=app&search=off`): clearly explains why it is off (helper stopped four times, turned off by owner, or low disk space) while word search stays on, with `Try again` (on error) or `Turn search by meaning on` (when turned off by owner).
- **Home (`home.html`):**
  - `search=building`: one quiet single-line strip above the main cards (`"Search by meaning is being built (1,200 of 8,400). Search by words works meanwhile."` + `See Search in Settings`).
  - `search=on`: strip is completely absent (zero clutter once built).

### 1.3 Small forms under a piece (`forms.html`) — `rt-85`, `rt-103`
Styled like `Say when` (`.srcbox` directly beneath the piece card):
- **`Say where` (`?form=say-where`):**
  - `open`: jobs newest-first (`Hollowbrook Millwork`, `Bramblewick Cycles`, `Larkspur Maps`, `Thistledown Tools`, `Corrigan & Vale Print`), then projects (`Print orders`, `Frame jig tracker`, `Map tile service`). **Nothing preselected**; `Save` stays disabled (dashed border on `--paper`) until a choice is picked.
  - `open-many`: when 10 or more jobs and projects exist, a live filter input appears above the list.
  - `saved`: receipt focused (`#sw-rcpt`): `"Press tools was used at Larkspur Maps, 2012 to 2018. You said so."` + `Undo` + `Say another place`.
  - `not-saved`: inline `role="alert"` (`"Could not save that. Your twin did not change."`), chosen work (`Larkspur Maps`) preserved, `Try again`.
  - `undone`: receipt focused (`#sw-undone`): `"Removed. Press tools is no longer tied to Larkspur Maps."`
- **`These two are one` (`?form=join`):**
  - Offered on skills, employers, roles, clients, and projects — **never on certificates**.
  - `choose`: search for the other piece before comparing.
  - `compare`: **both lists side by side** (`.join-grid`, stacking to 1 column at `<= 760px` or container `<= 38rem`) showing `Ties`, `Sources`, `Dates`, and `Your yes` for both `Press tools` and `PressTools`, followed by `Which name stays?` radios with **nothing preselected**; `Join` stays disabled until a kept name is picked.
  - `joined`: receipt focused (`#join-rcpt`) with `Undo`.
  - `not-joined`: form stays open with both lists visible, `role="alert"` refusal sentence, nothing changed.
  - `undone`: receipt focused (`#join-undone`), two pages restored.
  - `undo-refused`: `role="alert"` explaining why undo was refused because of a later edit on `31 December 2026`, nothing changed.
- **`Type a certificate` (`?form=cert`):**
  - Opened via `Type one in` on Record's `Certificates` tab (and `"I have no paper of it"` at Add).
  - Fields: `Name` (needed), `Given by`, `Version` (explains appended to name: `"Orderbase Basics"` + `4` → `"Orderbase Basics 4"`), `From` (Year / Month / Day — year enough), `Until` (Year / Month / Day), `Number` (private, never shown in lists, messages, or logs). Every optional field says `"if you know it"`.
  - `empty`, `year-only` (`2011`), `saved` (`"your own word"` badge, blank fields show `"not on file"`), `exists` (`409` alert `"This one is on file already"` with `Open it` and `Change date or number`), `not-saved` (e.g. `"20111"` inline field error, all typed values preserved, credential number never echoed).

### 1.4 Judging what was taken in (`judge.html`) — `rt-86`
Opened from Waiting's `Taken in automatically` tab:
- `line`: hand of up to 20 cards, Brief A `"Taken in automatically"` mark, claim, job/pass detail, expandable source quotes, 4 answers (`Right`, `Wrong`, `Not sure`, `Later`), `"Right. It counts as your yes from now on."`, right-hand summary rail (`This hand`, `Recently judged`, `What is kept`).
- `wrong`: `"Taken out."` with `Undo`, `Next card`, and 6 optional reasons (`Wrong date`, `Wrong employer`, `Not me`, `Doubled`, `Says too much`, `Other`) in a `role="radiogroup"`.
- `changed`: `"Kept as you changed it."` in `--you-pale` when pressing `Wrong` on `"Print orders"` edited by the owner on `31 December 2026`.
- `tally`: `"18 of 20 right"` — explicit receipt stating `"That is how well automatic acceptance did on these 20 lines — not a score of you."` Level stays unchanged (never auto-raised/changed).
- `few`: fewer than 5 open lines → no hand, `"Too few to judge yet"`.
- `not-saved`: inline `role="alert"` with `Try again`, nothing changed.
- `copy=1`: read-only Copy of GigRadar top banner with `Make it my own`.

### 1.5 Settings five groups & old-address mapping (`settings.html`) — `rt-87`
- **Desktop (`1440px` / `>= 1100px`):** `220px` left group rail (`.groups`), one group shown at a time; cards inside a group arrange in two columns when space allows (`>= 400px` per column).
- **Phone (`390px` / `<= 760px`):** top-level menu listing all 5 groups; selecting a group opens its view with `← Settings` back link returning focus to the group just left.
- **Copy of GigRadar (`?mode=copy`):** single calm top banner with `"Make it my own"` link (`#own-records`); zero repeated copy notices on individual cards.
- **Paired device (`?mode=paired`):** single top banner explaining local-only file actions + quiet `.cf-local-only` notes where local actions are omitted.

#### Exact mapping from all 12 old Settings addresses (`rt-38` AC3 & `rt-87`)
Every old `#<id>` URL lands directly on its group, highlights the target section (`.is-target`), and moves focus to its `<h2>`:

| Old address (`#<id>`) | Group | Section heading |
| --- | --- | --- |
| `#who` | `Who thinks` | Who thinks with your twin |
| `#your-sides` | `You` | Your sides |
| `#cards-shown` | `You` | How cards are shown |
| `#who-may-see` | `Who may see it` | Who may see it |
| `#public-copy` | `Who may see it` | Public copy |
| `#neighbours` | `Who may see it` | Neighbours |
| `#automatic` | `Your records` | Take in automatically |
| `#back-up` | `Your records` | Back up and move |
| `#automatic-backups` | `Your records` | Automatic backups |
| `#updates` | `This app` | Updates |
| `#opening-again` | `This app` | The opening film |
| `#light-and-dark` | `This app` | Light and dark |

New section anchors also resolve the same way: `#voice` → `Who thinks`, `#other-devices` → `Who may see it`, `#own-records` & `#way-back` → `Your records`, `#search` & `#desktop` → `This app`.

---

## 2. Focus order & Escape behaviour

- **Settings (`settings.html`):** Skip link → sidebar nav → `h1` → top banner (if Copy/Paired) → 5-group rail (`.groups a`) → cards in DOM order. Selecting a group on phone moves focus to `h1`; pressing `← Settings` returns focus to the previously opened group link. Landing on `#<old-id>` moves focus to the section `<h2>`.
- **Small forms (`forms.html`):** Opening `Say where` / `These two are one` / `Type a certificate` moves focus to the form heading (`h3[tabindex="-1"]`). Submitting moves focus to the receipt heading (`#sw-rcpt`, `#join-rcpt`, `#cert-rcpt`); `Undo` moves focus to the undone receipt. `Escape` closes the open form layer and returns focus to its opener button (`#open-say-where`, `#open-join`, `#open-cert`).
- **Judging (`judge.html`):** Waiting tabs → `h1` → card (`#jg-card`, `tabindex="0"`) → source quote toggles → 4 answer buttons → feedback/undo → wrong/reasons box → right-hand rail.
  - Arrow keys (`→` Right, `←` Wrong, `↑` Not sure, `↓` Later) act **only when focus is inside `#jg-card`**.
  - When focus is inside `.jg-reasons`, arrow keys move strictly between the 6 reason radio buttons and **never throw a card**.
  - `Ctrl Z` / `Cmd Z` undoes the last rating.
  - `Escape` closes any open source quote first; pressing `Escape` again dismisses the wrong/reasons box back to `#jg-card`.

---

## 3. Measured contrast (computed DOM via `source/measure.mjs`)

Every pair below was measured directly from computed DOM colours in Chromium across `settings.html`, `home.html`, `forms.html`, and `judge.html` in both `light` and `dark` schemes, with every token name auto-resolved against `web/src/tokens.css` (52/52 PASS, 0 bespoke hexes):

| Element | FG token | BG token | Light | Dark | Min | Result |
| --- | --- | --- | ---: | ---: | ---: | --- |
| Body heading on page paper | `--ink` | `--paper` | 15.08:1 | 15.20:1 | 4.5:1 | PASS |
| Soft lead text on card surface | `--soft` | `--lift` | 7.27:1 | 7.57:1 | 4.5:1 | PASS |
| Card heading on card surface | `--ink` | `--lift` | 16.54:1 | 13.39:1 | 4.5:1 | PASS |
| Active group rail link on lift | `--ink` | `--lift` | 16.54:1 | 13.39:1 | 4.5:1 | PASS |
| Inactive group rail link on paper | `--ink` | `--paper` | 15.08:1 | 15.20:1 | 4.5:1 | PASS |
| Done status text on done-pale | `--done` | `--done-pale` | 5.86:1 | 7.99:1 | 4.5:1 | PASS |
| Ready badge text on done-pale | `--done` | `--done-pale` | 5.86:1 | 7.99:1 | 4.5:1 | PASS |
| Checking step active text on lift | `--ink` | `--lift` | 16.54:1 | 13.39:1 | 4.5:1 | PASS |
| Twin progress bar fill on lift | `--twin-text` | `--lift` | 8.89:1 | 9.11:1 | 3.0:1 | PASS |
| Refused alert text on stopped-pale | `--stopped` | `--stopped-pale` | 6.11:1 | 7.86:1 | 4.5:1 | PASS |
| Forgotten note text on you-pale | `--ink` | `--you-pale` | 14.37:1 | 11.52:1 | 4.5:1 | PASS |
| Twin primary button text on twin | `--on-twin` | `--twin` | 8.46:1 | 6.06:1 | 4.5:1 | PASS |
| Owner primary button text on you | `--on-you` | `--you` | 9.45:1 | 9.01:1 | 4.5:1 | PASS |
| Copy banner link on lift | `--twin-text` | `--lift` | 8.89:1 | 9.11:1 | 4.5:1 | PASS |
| Local-only note text on paper | `--soft` | `--paper` | 6.62:1 | 8.59:1 | 4.5:1 | PASS |
| Search building line on lift (Home) | `--ink` | `--lift` | 16.54:1 | 13.39:1 | 4.5:1 | PASS |
| Search building link on lift (Home) | `--twin-text` | `--lift` | 8.89:1 | 9.11:1 | 4.5:1 | PASS |
| Untied badge text on you-pale | `--ink` | `--you-pale` | 14.37:1 | 11.52:1 | 4.5:1 | PASS |
| Input border on lift | `--edge` | `--lift` | 4.33:1 | 4.52:1 | 3.0:1 | PASS |
| Field error text on lift | `--stopped` | `--lift` | 7.53:1 | 8.56:1 | 4.5:1 | PASS |
| Your own word badge on paper | `--ink` | `--paper` | 15.08:1 | 15.20:1 | 4.5:1 | PASS |
| Join side card heading on paper | `--ink` | `--paper` | 15.08:1 | 15.20:1 | 4.5:1 | PASS |
| Taken-in-auto badge on twin-field | `--twin-text` | `--twin-field` | 6.95:1 | 8.11:1 | 4.5:1 | PASS |
| Source link on judge card | `--source` | `--lift` | 7.94:1 | 7.51:1 | 4.5:1 | PASS |
| Reason chip text on lift | `--ink` | `--lift` | 16.54:1 | 13.39:1 | 4.5:1 | PASS |
| Kept-as-changed notice on you-pale | `--ink` | `--you-pale` | 14.37:1 | 11.52:1 | 4.5:1 | PASS |
