# Career plan: security and speed review

skill_invoked: skills/security-review/SKILL.md (`security:plan-audit`, `performance:audit`)

Reviewed: the career plan (`career-design-discussion.md`, called "plan" here), the request, the architect's review and PR 210's newest comment, against the code in this worktree. `4792:` marks files on `origin/pant-4792-auto-accept`, which I read but did not run.

- **Probed** means I ran it on a made-up twin. **Read** means I followed the code only.
- **Critical** blocks the plan. **Important** must be in a story's tests. Numbers are the rank.

## What the plan must change (critical)

**1. "Read all" sends private papers to the online model.** [auth] Read.
- Where: slice 1 step 4 (D27, one press reads all) and step 9; slice 3, documents searchable.
- Evidence: only recordings can be held (`src/held.ts:62`). A document always has `held: null` (`src/twin.ts:187`), and `sourceHeld` returns null for one (`src/owner.ts:588-593`). The load leaves out health papers by **file name** only (`src/load.ts:77`); I found no such rule for legal or tax papers. `toRead` takes every document except LinkedIn (`src/material/read-all.ts:49-68`), and the full text is sent (`src/material/suggest.ts:308`).
- What goes wrong: a medical letter, tax form, court paper or someone else's paper with a plain file name goes out, and its words then reach ties, cards, spans and the index. The request says these never go in.
- The story must say: a document can be held, by its contents and by the owner. The hold is checked in `toRead`, again before each part is sent, in `suggestTie`, and by every reader. Before the press, the owner sees what will be sent and what is left out, and can leave out more. When the check is unsure, the paper waits for the owner.
- Story: a new one **before step 4**. Slice 3 uses the same check before it makes passages.

**2. A tie whose only evidence is held still speaks.** [auth] Probed.
- Where: step 3 (readers), step 6 (card), spans.
- Evidence: with its one recording held, the edge showed no evidence, but the model was still given "Linked: the employer … uses the skill …". The edge stays and only its evidence is filtered (`src/twin.ts:153`, `src/model/for-model.ts:141-145`). By reading, the same holds in `src/owner.ts:89-101` and `:151-156`, `src/connections.ts:444-469`, `src/skills.ts:77-86` and `src/twin.ts:440-499`. Only `bears` drops it (`src/twin.ts:565-574`).
- What goes wrong: the held fact is the tie itself. The plan drops such ties from spans, not from the other readers.
- The story must say: one function answers "may this edge be shown", and every reader uses it. Test hold, then release, for each reader. An edge the owner said yes to by hand, with no evidence, stays.
- Story: step 3.

**3. Copied evidence loses the owner's choices.** [auth] Probed.
- Where: step 1 (format 10 copies passages onto employer edges), step 2 (`acceptTie`).
- Evidence: "who may see it", side and set-aside are stored by the link `sosia:evidence/N` (`src/for-others.ts:59-66`, `src/sides.ts:157-166`). I marked a piece private: others got nothing. A copy of it, under a new id, was given to a neighbour.
- What goes wrong: the upgrade itself can make private words public, with nobody pressing anything.
- The story must say: refer to the original piece instead of copying it. If it must be copied, the copy takes the strictest of the original's visibility, side, crossing, set-aside, held state and origin, and a later change to the original reaches it. Test as a neighbour, in the public copy, and per side.
- Story: steps 1 and 2.

**4. "Held" is decided in several places that disagree.** [auth] Read; the same fault as PR 210's findings 3 to 5.
- Where: every new table and screen.
- Evidence: `holdEvidence` looks only at `held_recordings` (`src/held.ts:62-86`). `acceptOne` asks `recordingHold` (`src/record.ts:736-738`), while `acceptFacet` writes without asking (`src/record.ts:554-569`). The waiting list matches only the recording form of a source (`src/owner.ts:419,484,575`).
- What goes wrong: format 10 uses `holdEvidence`, so words held for another reason would be copied and indexed.
- The story must say: one `sourceHeld` for all sources (4792 has a start in `src/recording-hold.ts`), used by the upgrade, `suggestTie`, `acceptTie` and all readers. One shared test puts a marker word in a source, walks it through **all ten held states**, and looks for the word in: tie rows, the log, "opened", card, questions, the switch's three examples, spans, `waitingSpans`, the index, the model's input and slice 3's layers.
- Story: step 1 makes the function and the test. Each later story adds its own place to the list.

**5. The automatic log keeps names after a hold or a forget.** [logging] Read.
- Where: step 7 (rt-27, rt-28).
- Evidence: `4792:src/home.ts` (`auto_accepts`, `auto_ratings`) stores `line_name`, `employer` and suggestion ids. `4792:src/forget-twin.ts` removes log rows only when the whole fact goes. Lessons can be written to a file (`4792:src/auto-accept.ts`).
- What goes wrong: a fact that stays on weaker evidence, an undone row or a tie keeps the forgotten name in the log, the examples and the exported lessons.
- The story must say: the log stores ids and reads names live through item 4's function. If a name must be stored, hold hides it and forget removes it, in snapshots, backups and lessons too.
- Story: rt-27, before it merges.

**6. What the owner undid comes back in the next pass.** [auth] Read.
- Where: step 7 (D35, undo and "take in again").
- Evidence: an undone line is `waiting` again. Only lines rated wrong are kept out, by a key that changes when a paper is added (`src/career-cards.ts:281`). Rating "wrong" sets the state to no and drops the undo record even if the owner has worked on the fact since. After a crash the round stays `running`, and that blocks all later passes (`4792:src/auto-accept.ts`, the `auto_rounds` check near line 260).
- What goes wrong: the owner's undo does not hold, which breaks "nothing becomes true without the owner's yes".
- The story must say: "undone by the owner" is remembered by what the line says, not by its key, until they press "take in again". That press checks again for held, forgotten, refused and enough sources, and restores only what still qualifies. "Wrong" never overwrites the owner's later work. Upgrades and passes do not count as owner edits. A stopped round is closed at the next start.
- Story: step 7.

**7. The upgrade checks counts, not contents, and has no way back in the app.** [misconfiguration] Read.
- Where: step 1, on the only copy of the record.
- Evidence: the check compares row counts (`src/upgrade.ts:172-188`). Correct counts can hide changed dates, names or yeses. A second employer edge can drop written dates (`src/graph/store.ts:208-228`). The copy is flushed to disk, the snapshot and folder are not (`src/upgrade.ts:203-208`). I found nothing in `src` that restores `twin.db.before-format-*`.
- Good today: work on a copy, checks, snapshot, then rename (`src/upgrade.ts:139-211`). Keep that order.
- The story must say, before the rename:
  - every old row is compared by content, except columns the step names; dates are also compared as the app reads them;
  - new edges and copied pieces match a number worked out beforehand from the old file;
  - free disk space is checked first, and snapshot and folder are flushed.
- It must also give a tested way back that says what is lost since the upgrade and does not bring back forgotten words. Test a stop at every step, from formats 8 and 9, with the old app still opening the old file.
- Story: step 1.

**8. A paper can talk the reader into a tie, and a pass can then take it in.** [injection] Fence probed; the rest read.
- Where: step 4 (ties), step 7 (passes), step 8 (web pages).
- Evidence: a paper can write the closing mark `>>>` itself (`src/material/suggest.ts:57-60`); my probe's prompt had two. An employer or date only has to stand **anywhere** in the document (`src/material/suggest.ts:239-253`). A fact's `summary` is not checked against the passage.
- What goes wrong: one line of hidden text can pair any two names in the paper. A copy of the paper, or its web page, can look like a second source.
- Good today: this reader has no tools, passages are checked, and answers must fit a schema.
- The story must say: code in `suggestTie`, not only the prompt, checks that both ends stand in the passage or its heading (D21). Each question gets a random fence. Hidden text on pages is dropped. A summary is never taken in automatically. A copy, or a page and its download, is one source. Pages by others never count as the owner's word. Test with a hostile paper at every pass setting: nothing it asks for may be taken in.
- Story: steps 4, 5, 7 and 8.

## What a story must test (important)

**9. A tie taken in automatically reads as a fact elsewhere.** [auth] Read.
- Where: step 3. The architect's list of readers lacks `for-others` `openFor`, the public copy, sides, "hardly shown" and the review.
- Evidence: `src/for-others.ts:276-304` opens edges with no "taken in" mark; `resumeFacts` returns edges with no state (`src/twin.ts:497-499`); "Linked:" says nothing of state (`src/model/for-model.ts:141-145`). An edge's passage is judged by its own source only (`src/for-others.ts:294-303`), so it can name a private other end.
- The story must say: for each door (neighbour, public copy, resume, model, MCP, command line), a taken-in tie is either absent or marked, and a waiting, denied or held tie never goes out. If either end may not be shown to a reader, the tie and its passage are not shown either.
- Story: step 3.

**10. Forget must reach every new place.** [auth] Read.
- Where: steps 1 to 9; slice 3; voice.
- Evidence: only facts lose a yes today (`src/forget-twin.ts:144`), and `src/forget.ts` has no mention of the search layer's files. Sent chats are found by link (`src/forget.ts:123-131`), but a "Linked:" line goes out under the other fact's link.
- The story must test these places: undo records of **other** rows, refused ties, copied employer evidence, chats, the reading's resume file, site page lists, source text kept in memory, snapshots and backups, `meaning-sent.json`, `layers/` with every instance folder, and both servers' logs and saved prompts.
- For slice 3: mark for rebuild, stop the servers, delete, then forget. If a delete fails, the app says so and claims no success. A hold does the same. `layers` goes in both leave-out lists (`src/backup.ts:43,71`).
- Story: each step for its own places; slice 3's first story for `layers/`.

**11. The two local servers.** [secrets] Existing code read; the servers' own behaviour **not verified**.
- Where: slice 3.
- Evidence: `src/meaning.ts:131-190` sends the token first and believes what the server says of itself (`:128,175-179`). `src/update.ts:242` and `src/tailnet-daemon.ts:4` pass on the whole environment; `smallEnv` (`src/claude-here.ts:50`) is the pattern to use.
- What goes wrong: another program that takes the port gets the token and the words. Keys on a command line are visible to other programs.
- The story must say:
  - bind to this computer only, never the tailnet; prove the server is ours before sending it a token or any text;
  - keys in owner-only files, with the Windows equivalent; a short allowed list for the environment, with no proxy settings;
  - web page, slots, metrics and prompt logs off; program checksum checked when packaged and at start;
  - orphans are stopped only when process id, start time and command all match; deleting `layers/` never follows a link; a `run.json` from a backup or another program is not trusted.
- Story: slice 3, first story.

**12. Fetching the owner's website.** [ssrf] Read.
- Where: step 8 (D32).
- Good today (`src/material/page.ts:71-273`): https only, private addresses refused, the looked-up address is the one used, at most 5 redirects each checked again, 2 MB and 15 seconds.
- Missing: a redirect may go to another site (`:230-236`); site maps and PDFs are refused (`:241`), so the story will loosen this check.
- The story must say: listed pages stay on the same site after every redirect, and the server checks the ticked addresses again. The 60 limit counts requests, site maps included. Set limits for total time and bytes, site map depth and unpacked size, and PDF size. Fetch one at a time; treat addresses that differ only in their query as one; show the list as plain text. Test an endless calendar, a site map that lists itself, and a redirect to an inside address.
- Story: step 8.

**13. The voice file.** [input-validation] Plan only; no code yet.
- Where: the voice slice.
- What goes wrong: native code parses a file from anywhere, and a bad one can crash it or worse.
- The story must say: our own code first checks type, version, size, tensor counts and offsets, and that it fits the base model. The file is copied into the twin by its hash; links are refused; any chat template inside is ignored. It runs only in the separate server process, and a crash falls back to plain replies. The base model has a fixed checksum. Forget turns the voice off, and the backup says whether the file is in it.
- Story: voice slice.

**14. New routes and paired devices.** [auth] Read.
- Where: passes, site, voice and layers routes. A paired device gets the twin (`src/app/server.ts:2034`), while Portunus key names stay at this computer (`:351`).
- The story must say: choosing a voice file and changing layers work at this computer only. Each new route is tested with no key, from a paired device, and from a removed one.
- Story: whichever story adds the route.

## Speed

Probed with made-up data: 600 papers, 5,000 edges with evidence, 100 jobs and projects, 300 skills. The machine was very busy (load about 86 on 32 cores), so read these as high-side figures, not a benchmark. SQLite calls here block the one server process, so each slow line freezes the whole app.

| What | 3,000 waiting | 30,000 waiting | Limit to test at 30,000 |
|---|---|---|---|
| Career cards (3) | 0.45 s | 1.8 s | 1 s |
| Answer a card, 5 lines | 2.0 s | **12.2 s** | 2 s for 20 lines |
| Next question (`/api/review`) | 0.9 s | **7.7 s** | 1 s |
| Waiting list, 50 rows | 0.26 s | 2.1 s | 0.5 s |
| Store one reading, 90 items, no batch | 1.0 s | 1.7 s | 0.5 s, ties included |
| The same, with a batch | 0.15 s | 0.22 s | |
| Forget one source | 3.3 s | 3.1 s | 5 s with ties, plus progress per backup |
| Connections map | 0.39 s | 0.30 s | 1 s; fine today |
| Resume facts for one skill | 0.17 s | 0.10 s | fine; see S5 for size |

**S1. Answering regroups everything for every line** (`src/career-cards.ts:376-378`; the pass does too, `4792:src/career-cards.ts:512-515`). At about 2.4 s a line, a pass of 1,000 lines would take about 40 minutes (worked out, not run). Must change: group once per card or pass, and write in small transactions so the app stays usable. Limit: 1,000 lines in 1 minute, and no freeze over 0.5 s. **Steps 6 and 7; blocks "wide".**

**S2. Grouping has steps that grow with the square of the rows** (`src/career-cards.ts:151,162`). PR 210's `slotsOf` is worse: 25 s at 1,000 overlapping date ranges. Test one job with 1,000 overlapping ranges: under 1 s. **Step 6.**

**S3. Reading stores items without a batch** (`src/material/suggest.ts:338`), so refusals and known names are rebuilt per item, and ties would add more. Use the batch for facts and ties. **Step 4.**

**S4. Undo reads all suggestions for each line** (`src/record.ts:571,1017`). Test undo of a 1,000-line pass: under 10 s, with progress, and safe to stop halfway. **Step 7.**

**S5. More ties make resumes wide.** One skill already returned 141 facts and 1,377 edges, because a matching job brings all its skills (`src/twin.ts:447-456`). Test that one tie does not pull in a job's unrelated skills, and cap what goes to the model. **Step 3.**

**S6. The waiting list and next question read every row** (`src/owner.ts:473-481`), and ties add rows. Read only the page shown. **Step 4, before ties are stored.**

**S7. Forget compares all evidence with all units** (`src/forget-twin.ts:77-108`), again for each snapshot and backup, and format 10 adds a snapshot. Index deletes by link scan the table (`src/record.ts:523-524`). Test with ties and three backups. **Step 1.**

**S8. New reads.** Limits: spans 0.2 s, timeline with `waitingSpans` 0.5 s, first count of distinct sources 1 s and not repeated per card. **Steps 2, 5 and 6.**

## Not verified

- Format 10, ties, spans and the layers have no code yet; those items are about the plan and the code it builds on.
- I did not run the 4792 branch, the test suite, Mnemosyne or `llama-server`. Port 0 support in the last is an assumption the story must check first.
- No real twin was opened.

## Verdict

Items 1 to 8 must go into the plan before stories are written; S1 must be in before step 7. The rest can be acceptance tests in the named stories. Release after step 3 needs items 2, 3, 4, 7 and 9 done; release after step 6 needs 1 and the step 4 and 5 parts of 8; release after step 9 needs 5, 6 and the rest of 8.

VERDICT: needs_revision
