# ap-34: Ariadne goes through the whole app and judges it (PANT-3877)

Three measured passes over Sosia's window, on the made-up demo twin only (`web/e2e/audit-serve.ts`
makes its own home in a temp folder; no real twin, no `SOSIA_HOME`). Each pass:

- an Ariadne crawl at 1440 x 900 and 390 x 844, signed in as the owner (`app.config.json`),
- contrast in light and dark (Ariadne), complexity and steps per main path (`app.measure.json`),
- cut-off text (Ariadne's clipped regions, `*-clipped.json`),
- 30 made-up persona judges in 6 cohorts of 5, looking at the screenshots and the measures,
- motion, measured in the running window against every moment of `.pHive/brand/motion.yaml`
  (`web/e2e/audit-motion.ts`, `motion/`).

Findings of a pass were fixed before the next pass. Rerun with
`bash .pHive/audits/ui-audit/ap-34/run-pass.sh <label>`.

## Numbers per pass

| | pass 1 | pass 2 | pass 3 |
|---|---|---|---|
| States crawled, 1440 / 390 | 45 / 43 | 45 / 44 | 45 / 47 |
| Mean complexity, 1440 / 390 | 22.0 / 21.2 | 21.8 / 21.4 | 22.1 / 22.2 |
| Contrast failures light + dark, 1440 | 0 | 0 | 0 |
| Contrast failures light + dark, 390 | 0 | 0 | 0 |
| Dead ends, 1440 / 390 | 0 / 1 | 0 / 0 | 0 / 0 |
| Cut-off text, 1440 / 390 | 0 / 0 | 0 / 0 | 0 / 0 |
| Clipped regions (in a scroller, not cut), 390 | 3 | 49 | 5 |
| Motion checks failing | 0 of 192 | 0 of 192 | 0 of 192 |
| Judges, overall (30) | 5.34 | 5.67 | 5.84 |

Sources: `pass-N/metrics.json`, `pass-N/{desktop,mobile}-{contrast,measures,clipped,flows}.json`,
`pass-N/judges/scorecard.md`, `motion/passN-motion.md`.

**Contrast coverage.** Ariadne checks contrast only on states it can open again from a URL. It
skipped such states (`skipped.no-entry-url`: pass 3 skipped 26 of 45 at 1440 and 29 of 47 at 390),
and that left Add and Record (and the Map at 390) without a check (filed as PANT-4396 on Ariadne).
So pass 3 adds `web/e2e/audit-contrast.ts`. It runs axe-core's colour-contrast rule on every
route and every Record view, in light and dark, at 1440 and 390: 80 screens, **0 failures**
(`pass-3/axe-contrast.md`).

**Pass 1's dead end** at 390 was a state with no way on in the crawl (`445ca59323da14a8`). It was
gone from pass 2 on. Pass 2's 49 clipped regions were the phone nav's scrolling strip (no text cut);
pass 2's fix made the nav a grid, and pass 3 has 5, all inside the timeline chart and Waiting's
scrolled lists, none cutting text.

## Post-merge check (not a judged pass)

After pass 3, `dev` was merged in twice. It brought new work: the phone menu became one bar at
the bottom (PANT-4307), Waiting's document sources open at their line (PANT-4358), "How you sound"
on Home, "How cards are shown" in Settings, sorting and filtering on the record tables
(PANT-4404, PANT-4405), first steps on Home in place of pass 3's lead line (PANT-4409) and facts
to say yes to on Waiting (PANT-4410). So the tree after the second merge was measured again the
same way, without judges (the judges' numbers above stay pass 3's):

| | 1440 | 390 |
|---|---|---|
| States | 78 | 88 |
| Mean complexity | 23.1 | 22.2 |
| Contrast failures, light / dark | 0 / 0 | 0 / 0 |
| Dead ends | 0 | 0 |
| Cut-off text | 0 | 0 |
| Clipped regions (all in scrollers, no text cut) | 0 | 3 |
| Steps: source, add, yes, map, message | 1, 1, 1, 2, 2 | 1, 1, 1, 2, 2 |

There are more states because the new sort, filter and view controls each open one. The axe
check: 80 screens, 0 contrast failures. Motion: 136 animation checks and 56 token checks, 0
failing. Sources: `post-merge/`.

## Steps on the main paths

| Path | pass 1 | pass 2 | pass 3 (1440 and 390) |
|---|---|---|---|
| Ask and open a source | 1 | 1 | 1 |
| Add a document | 1 | 1 | 1 |
| Say yes | 1 | 1 | 1 |
| Find a skill on the map | 2 | 2 | 2 |
| Write a message | 2 | 2 | 2 |

The same at both widths in every pass. None takes more steps than in pass 1.

## The 30 judges

| Cohort (5 each) | P1 | P2 | P3 | P1 to P3 |
|---|---|---|---|---|
| 1. First-time evaluators | 5.20 | 5.67 | 5.57 | +0.37 |
| 2. Daily power users | 4.90 | 5.13 | 5.37 | +0.47 |
| 3. Accessibility and contrast | 6.13 | 6.03 | 6.40 | +0.27 |
| 4. Mobile and compact | 5.13 | 5.87 | 6.00 | +0.87 |
| 5. Design, motion and craft | 5.50 | 6.00 | 5.90 | +0.40 |
| 6. Decision makers | 5.20 | 5.30 | 5.83 | +0.63 |
| **Overall (30)** | **5.34** | **5.67** | **5.84** | **+0.50** |

Paired Wilcoxon signed-rank, pass 1 against pass 3 (30 personas): z = 4.62, p = 3.8e-06; 28
improved, 0 got worse, 2 unchanged. No cohort scores lower than in pass 1.

**The judges' prompt did not change between passes.** `judge-prompts/cohort-N.md` is the prompt
each cohort got, with the folder of that pass's evidence written as `<pack>`. Its SHA-256 is the
same in all three passes (`judge-prompts/SHA256.md`).

## Motion

`web/e2e/audit-motion.ts` plays each class of `.pHive/brand/motion.yaml` in the running window. It
reads the browser's own timing and samples how far each one travels or grows, frame by frame. It
checks 17 animation classes and 7 motion tokens at 1440 and 390, in four modes: full motion, the
computer asking for less, the Settings switch on "reduce", and "full" overriding the computer.

Each pass gives 136 animation checks and 56 token checks, with **0 failing** in all three. With
full motion, every moment keeps its time and distance. With less motion (computer or switch), no
row travels or grows, durations drop to 120 ms, and the twin's waiting sway does not play.

## What each pass fixed

- **After pass 1** (`f98ed87`):
  - On a narrow window, Record rows stack, and the timeline opens on the newest year with a hint.
  - Neighbours wraps, links take the twin colour, and a disabled twin button stays readable.
  - Waiting says its rule once, and Home leads to what waits.
  - Settings says when the chosen Ollama is not running.
- **After pass 2** (`5fb3433`):
  - Waiting is split into "Ready to decide" and "Needs a look at its source", with a count line
    that adds up to the title. (The third merge with `dev` brought PANT-4398's keyboard triage,
    which moves through one list with J and K, and a cards-or-rows view. Waiting is one list again
    for that; its rule is still said once, above every card. The post-merge numbers above were
    taken before that merge.)
  - Home says what the twin is for and opens Talk (since replaced by PANT-4409's first steps).
  - The phone nav is a three-column grid with nothing cut off, and the phone timeline keeps its
    row names pinned. (Since the merge with `dev`, the phone menu is PANT-4307's bar at the
    bottom instead; the post-merge check measured that.)
  - The website form's labels stack above their fields.

## Not fixed: tickets

Each ticket below says why it was not fixed. Most were found in pass 3, the last measured pass;
fixing them after it would have shipped unmeasured changes.

| Ticket | Finding |
|---|---|
| PANT-4398 | Waiting has no keyboard or several-at-once triage (done since) |
| PANT-4399 | Waiting's Yes and No buttons do not say which item they decide; no live count |
| PANT-4400 | Waiting shows a source as `sosia:document/1`, not the file's name (done since, with PANT-4358) |
| PANT-4401 | Home lists waiting things without Yes or No and hides the ready ones |
| PANT-4039 | (already filed) Home and Waiting count different numbers |
| PANT-4402 | Talk and Home do not say the chosen model is not running |
| PANT-4403 | Phone navigation is a 3 by 3 grid at the top with a wrapped label (replaced by PANT-4307's bottom bar) |
| PANT-4404 | At 390 the Timeline's bars lose their names and rows drift |
| PANT-4405 | Record's tables cannot be sorted or filtered; a reload loses the view |
| PANT-4406 | No Light or Dark setting; cards you can open have faint borders |
| PANT-4407 | Buttons underlined like links; two badge sizes |
| PANT-4408 | The Map's dashed outline reads as "not confirmed" |
| PANT-4409 | Home has no sample question or first-run checklist |
| PANT-4410 | Facts waiting for a yes cannot be decided in the window (no API) |
| PANT-4411 | One tab look, a styled file picker and a data-flow picture |

Ariadne itself (Ariadne project):

- PANT-4392: hash routes lose their fragment. All three passes ran with a local patch that keeps
  `#/` fragments.
- PANT-4393: result goals are not probed after a session-limit stop.
- PANT-4394: an explored state with no edges counts as a dead end.
- PANT-4395: a flow's final action is reported "not found".
- PANT-4396: contrast skips no-entry-url states without showing coverage.

Two judge findings got no ticket, because the window already does what they ask:

- A restore already asks before it overwrites (`web/src/screens/Settings.tsx`).
- A decision on Waiting can already be taken back ("Take it back", `web/src/screens/Waiting.tsx`).

## Skills

The `ariadne-ui-overhaul` steps ran here through Ariadne's CLI and its persona-panel kit: the crawl
at both widths, contrast in both themes, measures and flows, and the 30-judge panel with its
aggregate and Wilcoxon test. The judges ran through `with-claude-credential`.

plugin-hive is not installed in this harness, so these steps did not run as skills:

- `/plugin-hive:polish-audit`: replaced by `web/e2e/audit-motion.ts`, which measures motion against
  motion.yaml.
- `/plugin-hive:visual-qa`, `/plugin-hive:design-review` and `/plugin-hive:verify`: did not run.
  The evidence is this folder and `scripts/verify`.
