# Career plan findings: the screens (O5, O6, O15, screen side of O10-O13)

Raw findings, not a design. Code paths are in this worktree (HEAD 28d8f39). Drawing paths are in
`/pantheon/code/worktrees/sosia/one-drawing/.pHive/design/real-twin/` (HEAD d1a9d69), written `D:`.

## 1. What the drawing draws

`D:brief.md` calls itself "Status: proposed; it waits for the owner" (l.5); the career request says approved (O15).
Data lives in `D:source/timeline.html:69-100`; shots in `D:source/shots.json`. Each in light and dark.

### Timeline, 1440 (brief part 1)
- Title "Your life, and what keeps coming back"; one sentence that tells the life, with a link to undated pieces.
- One fixed control row: Chart/List, Years/Months/Days, Earlier/year/Later.
- One row per employer (plus Freelance): name, years, "N projects/clients"; role bars; still-going first, then newest start.
- Row opened (`?row=`): projects, or freelance clients, as thin bars (picture `v2-timeline-open-*`).
- "School and certificates" row: square, filled diamond, open diamond (ran out), dashed year box, "? Not yet".
- "What came up in your recordings and files": ribbons with dots, per theme. Key under the chart.
- Date shapes: whole, still going, runs out of view, end not on file (fixed 44 px), year only.
- Source opens under its row (`?pick=`): title, employer, When, Where it is written (ONE link), Your yes, Close.
- Months, Days, "before the job began" and "later" states; "3 employers not in this view".
- List view (tables), and a theme opened in it.
- Empty (no dated job), school only, few (1 employer), many (14 rows, 40 projects).

### Tray and "Say when" (part 2)
- "On file, but not on the timeline": three closed trays with counts: jobs and certificates without dates;
  projects known only from a repository; moments without a date. Each piece says why; Open.
- Say when (own twin only): began year + month; ended (year / still going / don't know); "Put it on the timeline",
  "I don't know when it was", Cancel. A certificate asks only when earned. On a copy: a line of text, no button.

### Timeline, 390 (part 3; also every window under 1100)
- A list, not a chart: employer block, a thin line in the years, roles with dates; "3 projects" opens beside the name;
  school and certificates; "What came up" with counts; the trays; no zoom, no Chart/List.

### Record (parts 6, 7; `D:source/record.html`)
- ONLY the Certificates tab: columns Certificate, Given by, Earned, Runs out, Proof, Your yes; one opened
  (320 px panel from 1280, under it below). Under 1100 each certificate is a block. Widths 390, 1000, 1440.
- Search, ten tabs, "Only not yet" stay as today. No job, project, skill, employer or technology view.

### Work and friends (part 5; `D:source/cards.html`)
- "Optional. This version is good: For work / For friends" under each version; hand, both, one, marks, long,
  not saved, Earlier answers. These are the VOICE cards. rt-07's screen side; not O10-O13.

### Home (part 6; `home.html`)
- Two columns from 1100: Try a question, First steps, How you sound, In it | What is missing, Waiting for your yes
  (Yes/No only on an own twin; copy banner "Make it my own").

### Settings (part 6; `settings.html`)
- Five groups (Who thinks; You; Who may see it; Your records; This app). Only "Who thinks" and "Your records" are
  drawn (brief "Open points" 3). Own button: before, running, stopped, after. Phone: groups are the first page.

### Movement and words
- New moments `row-open`, `timeline-step`, `card-mark`, `note-saved`, `show-all`, `own-records`; changed `source-open`,
  `timeline-zoom`, `card-later`, `card-swap` (brief "Movement"). Words table and keyboard/reader rules follow it.

## 2. Today's `web/src` against it

| Screen | Exists | Must change |
| --- | --- | --- |
| Timeline `screens/Timeline.tsx` (881 l.) | SVG chart of role/project/education/certification bars (l.23, l.134); 5 most frequent theme ribbons (l.22, l.188); Chart/List; phone list; moment words (l.741); undated moments list (l.857); a table for readers | No employer rows or lanes by employer (l.134: lanes by free space); no life sentence; undated work is a sentence of names (l.347-350); certificate is a circle; no diamonds, key, trays, open rows, Freelance row; bars are SVG with `<title>` hover only (l.499) and cannot be pressed; source is a side panel, not under its row; SVG, not HTML buttons |
| Record `screens/Record.tsx` (594 l.) | 10 tabs (l.13); Facts table Name, When, Proof, Your yes; certificates add Giver, Number (l.468-500); search | Certificates columns (Earned, Runs out mark); 320 px piece panel; "? Not yet" mark instead of words (l.326); rows carry no employer, client, project, technology or source count |
| SourcePanel `parts/SourcePanel.tsx` (577 l.) | Fact: kind, name, summary, passages with "sourceKind: source" (l.168-200), disputed note, who may see, side, forget, work/outside, since when | No "When" for non-certificates; no related job/client/project/technology; no count of sources; sources are plain strings, not links; not the drawing's three columns under the row |
| Settings `screens/Settings.tsx` (1011 l.) | One column, ~11 sections (l.140-195) | Five groups; own button (rt-12); old anchors still land. No route for own button seen in the screen |
| Home `screens/Home.tsx` | Same parts exist (l.151-475) | Two-column order of the drawing; `main` max-width 980px (`app.css:154`) must go |
| Waiting `screens/Waiting.tsx` | Suggestions, employer headings (l.341), two-sided `Dispute` with "This one is right" (l.540-575) | No career-card UI: nothing in `web/src` calls `/api/career-cards` (server l.2251 exists, rt-25) |
| Tokens/motion | `web/src/tokens.css` is generated from `.pHive/brand/tokens.json`; `.pHive/brand/motion.yaml`, `motion.css` | New motion names above must be checked/added; no new tokens named in the brief |

## Missing API answers
- A job with its clients, projects, technologies, results and every source: none. `/api/facts` returns only
  `employers` (names, not links) and `certificates` (`src/owner.ts:50-102`); `employersOf` follows only direct
  `role_at`/`part_of` to an employer (l.90), so a project under a client (`part_of` client, `client_of` employer) has none.
- `/api/open` on a fact: node, evidence, certificates only; no edges at all (`src/owner.ts:596-622`). The graph already
  has the relations (`src/graph/schema.ts:36-68`: client_of, part_of, uses_skill, achieved, learned_in, practiced_in).
- The same from a skill or a project (reverse edges, years used): none. `/api/connections` is map pairs, not this.
- Skill time "from your time at …": no field; skills have their own validFrom or nothing.
- Came-up-in-talks vs used-in-work: themes carry `moments` only; role/project are not ribbons (Timeline l.153).
- Count of distinct sources per fact: only `evidence` (pieces) and `held`. Career lines have `sources` (career-cards.ts:26-42), facts do not.
- How sure: `proof` 0-3, `proofMeans`, `answer`, `confirmed` exist. "Automatic" state: none yet (rt-27, PANT-4792).
- Undated work for the tray: derivable from `/api/facts`, but not the reason ("two employers"), nor "only from a
  repository" (rt-05 plans it in `src/owner.ts`), nor moments' reason.
- Say when: no write route. `/api/facts/` accepts only yes, no, life (`server.ts:1016`); life takes free-text `since`.
- Conflicts as questions with both sides: `/api/waiting` has `against`; nothing lists conflicts between two sources' DATES
  (career lines have `from[]/to[]` with counts, no screen).
- Layers as on/off: no route; `sosia meaning` is CLI only (`src/cli.ts:37-38,151`); search answer has `meaning {on, reason}` (`api.ts:235`).
- Auto: `/api/auto*` routes are only in the ticket (not in this tree).
- "Some documents are not in your twin yet" line: no source for it seen in the status answer.

## 3. What the drawing lacks (feed to /plugin-hive:design)

1. Hover and focus that explain (what, when, how sure, how many sources): none. Hover only underlines or thickens
   (`D:source/timeline.html:14,27`; `D:source/shared.css:17`). No tooltip. motion.yaml wants hover visible, ≤160 ms, 0 px.
2. How sure: only "Your yes" and "? Not yet". No proof words, no disputed, no source count, one source link only.
3. Motion that shows where things come from: only row-open and source-open fades; nothing links a claim to its sources
   or a skill to its job. Brand idea "your side is still, proof comes from the right" (motion.yaml l.1-8) vs drawing "under its row".
   Reduced motion is specified per moment; anything new needs a reduced form.
4. A job opened into its parts: an opened row shows project bars only (freelance: clients). No clients under an
   employer, no technologies, no results, no "what was underneath", no sources list, no job page (O6, O2, O4).
5. Skills over the years used: absent. Only "what came up" ribbons for two themes. No skill/platform rows, no
   "from your time at …", no quieter talk-only look, no picking a skill to see its jobs (O1, O2).
6. Record beyond certificates: no Employers/Roles/Projects/Skills view with projects, technologies, sources (O6).
7. Projects without a date that are NOT from a repository have no place: trays are jobs/certificates, repo projects,
   moments (brief part 2). This is the real twin's "wall of names".
8. Certificates: nothing for "no paper found", version, or unsure version (O3). Columns have no version; "Proof" says
   "In a document"/"On a profile". Vendor grouping none. Later vendor work tied to the work it belongs to: none (O4).
9. Empty places that say what is missing: chart-level empty, trays and "Not on file" exist. Missing: empty job
   (no projects, no technology, no source), a skill tied to no job, years with nothing, papers not read yet.
10. Auto accept (PANT-4793 asks): switch, two levels, look-first counts and examples, log with a mark not only colour,
    filter "taken in automatically", undo one/round/all, judging hand of cards (right/wrong/not sure + reason,
    skip, come back), "18 of 20 right", mark on timeline, Record and chat. NONE drawn. A fourth shape beside "? Not yet" is needed.
11. "One source so far" quiet listing (PANT-4792 point 2): not drawn; where it lives is open.
12. Conflicts with both sides and their sources: not drawn anywhere. Only "It belongs to two employers, and its dates
    may mix two jobs" as a text line in the tray. `Waiting.tsx` Dispute exists for stance, not for dates/titles.
    Home "What is missing" has no line for conflicts.
13. Layers in Settings shown as on (O9): no group or part. "Your records" holds only own button and backups.
14. Voice model (O14): Settings shows "Claude, on this computer" as thinker; nothing says whose voice words the reply,
    or blind cards judging it. (Voice research likely covers this.)
15. Loading and error states, a mirror vs own version of Record, Say-when saved/failed/undo: not drawn.
16. Sources not yet used (LinkedIn export, website, resume): no screen says which sources are in and which are not (O7, O16),
    beyond one sentence about GigRadar.
17. Talk, Map, Add, Waiting, Neighbours, Public: not drawn, though PANT-4635 names Talk, Record, Waiting, Neighbours.

## 4. Stories and ticket that cover parts

- rt-05 tray (pending): stays valid for the tray, repo projects out and counted, "role at two employers says why",
  nothing disappears uncounted. Lacks: non-repo undated projects; says "Work without dates" (drawing title differs);
  depends on rt-04; `files_to_modify` is only owner.ts and Timeline.tsx.
- rt-07 switches (pending): unrelated to the career screens; valid as is. brief part 5 adds: Both-mode keys and
  throws flip, keys only inside the card (WCAG 2.1.4); the story text says neither.
- rt-12 own button (pending): valid; it is the "Your records" group. Its text does not ask for the five groups.
- rt-18 career cards (pending; data half rt-25 merged): valid: one card per employer, distinct-source counts, both
  dates, undo. To recheck: ticking/yes model against auto accept ("not 1000 yes", O10); the card is NOT drawn
  (brief "Open points" 2). Its `files_to_modify` still says src/review.ts.
- rt-16 certificates: Record columns, diamonds, tray; no version field in the story.
- PANT-4635 (in_progress, blocked by PANT-4667): use the width at 1280/1920, phone no worse, Ariadne three passes,
  no section over about two screens, start with Settings groups. All still valid; the drawing's part 6 is its rule.
- PANT-4793 (backlog, "rt-28"): screen list above. Waits for rt-27 and the owner's yes to its drawing.
- No story found for: the job-with-parts view, skills over years, hover explanations, conflict screen, layers in Settings.

## 5. Tools and made-up data

- `web/e2e/serve.ts <scenario>` real server on a temp made-up twin: desktop, demo, mirror, first, none, empty, newer,
  html, models, forty, chat, waiting, waiting-mirror, voice, voice-none, journey. No career scenario.
- `web/e2e/audit-serve.ts [code] [--faults] [--way]`; `audit-contrast.ts` (axe contrast, every route, light/dark,
  1440/390); `audit-motion.ts` (measures every motion.yaml moment, full/reduced). `playwright.config.ts`: 2 workers, no GPU.
- e2e: `timeline.spec.ts` (roles and themes by year, undated count, reader table, reduced motion, axe, 390),
  `record.spec.ts`, `window.spec.ts`, `phone-menu.spec.ts`, `waiting.spec.ts`. Many will need new assertions.
- Unit: `web/src/__tests__/timeline.test.tsx`, `record.test.tsx`, `certificates.test.tsx`, `look.test.ts`.
- Ariadne: `.pHive/audits/real-twin-before/` (run-pass.sh, configs, look.ts, findings.md, pictures, on `--faults`);
  `.pHive/audits/ui-audit/`. run-pass needs KIT, KIT_SCRATCH, ARIADNE_REPO.
- The drawing's `source/build.mjs` + `shoot.mjs` also check cut names, small targets, sideways scroll, faint text.

### Is the demo twin rich enough? No (`src/demo.ts`)
| Needed | Plain demo | `faults: true` |
| --- | --- | --- |
| jobs over 20 years | 1 role from 2018 | 10 roles, 2009-now; 9 employers |
| clients | 0 | 0 |
| projects under jobs | 1 (Jig planner) | 1 + 12 repo-only with no employer |
| technologies tied to work | TypeScript, SQL on 1 project | same |
| results/outcomes | 0 | 0 |
| certificates | 0 | 0 |
| education | 0 | 0 |
| undated work | none | 3 roles, 5 repo projects; no undated non-repo project |
| conflicts | 1 disputed skill (Terraform), 1 denied | same + one title at two employers; no two sources that disagree on a date |
| talks | 4 recordings 2024-2025 (2 held) | same; no skill that only came up in talks against one used at a job long ago |
| Freelance, same platform at two early jobs, auto-taken lines, one-source lines, many (40 projects) | none | none |

The drawing's made-up career is in `D:source/timeline.html` only, not in the demo twin. `src/first-run.ts:133`
makes the plain demo for "Look at a made-up one first", so that is what a new user sees. demo.ts:180-181 says tests
and the answer check count on the plain demo, so new content likely goes behind a flag.

## 6. inconsistency_risk_signals

1. Auto accept default: PANT-4793 "switch (off at first)"; PANT-4792, career request and O12 say ON by default.
2. Drawing status: brief l.5 "proposed; waits for the owner" vs career request "approved". CLAUDE/branch: it is not merged here.
3. "Source" means: a place a fact is written (drawing), an evidence row, a whole file/recording that can be forgotten
   (SourcePanel `sourceOf`), a distinct content counted in career cards, a link `sosia:recording`. Counts will differ.
4. "Card": voice card, career card, judge "hand of cards" (PANT-4793), GigRadar card. CONTEXT.md l.31 warns for two.
5. "Work": a side, a skill's life mark (work/outside), a voice audience (for work), "Work without dates" (rt-05), employment.
6. "Yes": owner yes, "GigRadar says you confirmed this" (`Record.tsx:326`, not in the drawing's words), automatic acceptance.
7. "Not yet" (drawing: waits for yes) vs "not proven yet" (answer) vs "Not on file". Auto-taken is none of these.
8. Undated: "Work without dates" (rt-05), "Jobs and certificates without dates" (drawing), "has no date, so it is not
   drawn" (code), "Moments without a date".
9. "Project": drawing puts repo-only ones out; data also has non-repo undated ones; freelance uses "clients" instead.
10. Source opening: under its row (drawing, timeline), side panel (app, `SourcePanel` header), "comes from the right"
    (motion.yaml brand idea). Two panel patterns would coexist (Record panel 320 px).
11. Timeline scope: drawing's ribbons are "recordings and files"; O1 says talk-only claims must be quieter; the code
    titles it "Your life, and what keeps coming back" and today's years span includes talk dates (Timeline.tsx Drawn span).
12. Name matching for employers: rows are "one per employer"; data gives employer NAMES, spellings vary (career cards
    group spellings; `/api/facts` does not).
13. Targets: brief allows 24 px on wide for bars; PANT-4635/axe rules elsewhere use 44. Fine only for chart items.
14. O5 asks for "hover that explains itself"; a hover-only answer fails touch and keyboard; the drawing says press only.
15. Certificates "version" (O3) has no field in graph attributes seen (issuer, credentialId only, `owner.ts:613-621`).
16. rt-18 ticks vs auto accept: rt-18 starts one-source lines unticked; PANT-4792 `wide` takes some of them.
