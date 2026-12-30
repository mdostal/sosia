# Grill Record — voice-training

**Source draft:** `.pHive/epics/voice-training/docs/design-discussion.md` (uncommitted, read at `fdc4545`)
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** present (research-brief.md section 9)
**round_number:** 1
**unresolved_count:** 28
**Generated:** 2026-12-29T20:30:00Z

Draft lines are cited as "line N". Code was read, nothing was run. No real twin or its state was opened. "Computed" marks my own arithmetic.

## Summary

- Vocabulary mismatches: 4 findings
- Hidden assumptions: 9 findings
- Unresolved tensions: 9 findings
- Convention violations: 3 findings
- Posture mismatches: 3 findings

Seen through the security eye: H1, H2, H3, H9, U8, U9, P1, P3. Through the owner's eye: H4, H8, U1, U2, U3, U6, U7, C1, P2. Touching slice 1: V2, H4, H8, U1, U2, U3, U6, U7, U9, C1, C2, P2.

## Vocabulary mismatches

- **V1** — "choice" has a fixed meaning already.
  - Draft location: line 5 ("made from one choice of the owner's writing"), line 46 ("Training on choices"), lines 72 and 84 ("the choice itself", "exact choice")
  - Reference: `.pHive/CONTEXT.md:31`, Choices are a piece's side and who may see it, kept in `choices.db`. The draft adds two more meanings: a selection of writing, and a preference between two versions.
  - Question for planner: which words will the store, the routes and the window use for the selection and for the preference?

- **V2** — "lesson" is narrower here than in the requirement.
  - Draft location: line 46 ("A 'Fix it' text becomes a lesson"; a swipe does "humbler jobs"), line 104 ("12 new lessons")
  - Reference: `requirement.md`, decision 6: "'Fix it' edits **and swipes** become lessons for the next training". The trial section also calls the plain/own pairs lessons.
  - Question for planner: is a swipe counted in "12 new lessons"? If not, where is the owner told that most of their throws teach nothing yet?

- **V3** — "voice" is redefined without touching the terms it replaces.
  - Draft location: line 5; line 150 only says CONTEXT "changes with the slices"
  - Reference: `.pHive/CONTEXT.md:27` "Personal model"; `docs/ARCHITECTURE.md:364`, where "voice" is a 0 to 1 score. "Held" (private, `CONTEXT.md:24`) and "kept back" (test piece, column `held_back`, `src/writing.ts:135`) also differ by one word and mean opposite risks.
  - Question for planner: which term wins, and does CONTEXT change before slice 1 fixes the store's column names?

- **V4** — "kit" shifts meaning inside the draft.
  - Draft location: line 5 (the kit is what "train **or use** it") against line 132 ("using a voice needs only the small server and one model, **not the training kit**")
  - Question for planner: is it one download or two, each with its own size and its own yes?

## Hidden assumptions

- **H1** — The draft assumes a trained voice gives away only style. Word-for-word leaking of private writing is not mentioned anywhere.
  - Draft location: lines 94 to 98, and section 4 (lines 124 to 138), which lists no such risk; line 30 does say later rounds "learned pieces by heart"
  - Evidence: `mask()` replaces only web and mail addresses, long numbers and greeting names (`src/writing.ts:74-80`). `docs/ARCHITECTURE.md` says "other names stay, so the store is as private as the mail itself". The planned check compares names, numbers and dates with the draft, so a memorised private sentence made of common words passes. No step compares output with the training text.
  - Why this matters: `twin_rewrite` lets a program send any text, as often as it likes, and read what comes back. That is a way to fish for private sentences. The best-round rule limits learning by heart but does not measure it.
  - Question for planner: what measures copying before a voice may be used, what stops a copied run of words at rewrite time, and does a program get the voice before both exist? Is there a limit on how often it may ask?

- **H2** — The draft assumes `checkDraftClaims` can judge a rewrite.
  - Draft location: line 94 ("and claims through `checkDraftClaims`. A paragraph that fails keeps its plain words")
  - Evidence: that function asks whether a sentence has a link to the twin, not whether it matches its draft. A sentence with a number, a name or an owner's claim and no link is `good: false, why: "no link"` (`src/draft/claims.ts:89-91`).
  - Why this matters: a program's own draft normally has no `sosia:` links, so nearly every sentence with a name or number fails and the voice changes little. For the owner it blames the rewrite for faults the plain draft already had. Its reasons can also tell a program what the twin holds or not.
  - Question for planner: is this a comparison of before and after, and what may a program learn from a failure?

- **H3** — The draft assumes a program's request can reach the voice.
  - Draft location: line 94 (`llama-server` started by the window's server; tool `twin_rewrite`), line 40 (nothing runs after the window closes)
  - Evidence: a neighbour starts its own `sosia mcp --as NAME` process over stdio (`src/mcp.ts:1,7,53-56`). It is not the window's server and does not know its child's port or key.
  - Why this matters: either every program starts its own multi-GB model, or the key is shared through a file, or the tool works only while the window is open. Each has a different risk.
  - Question for planner: which process owns `llama-server`, how does the MCP process find it, and what does the program get when the window is closed or training holds the graphics memory?

- **H4** — `cards add` assumes the ids in the trial's file belong to the `writing.db` beside it, and that "test" never changes.
  - Draft location: line 58 ("looks up each piece in `writing.db`, sets 'test' itself")
  - Evidence: the file holds a bare row number (`training/voice.py:37,170`), and the trial read whatever path `--writing` named. With another or rebuilt store the number points at a different piece and "test" is silently wrong. A later import may also change `held_back` (`src/writing.ts:163`), so a trained piece can become a test piece, or the reverse.
  - Question for planner: what proves that the piece is the same one (the file holds its text, the store its fingerprint), what happens on no match, and is "test" frozen per piece once used?

- **H5** — The draft assumes there are enough test pieces.
  - Draft location: line 82 ("twenty new cards"), line 74 (refuse under 50, warn under 300), line 108 ("fresh test cards"), line 136
  - Evidence: about 10% is kept back (`src/writing.ts:121`), about 70% of pairs are usable, and drafts must be 25 to 180 words (`training/voice.py:159`). Computed: 20 cards need about 280 pieces before the length rule. 50 pieces give 3 or 4. The same few pieces also choose the best round and stop training (line 82).
  - Why this matters: a small voice, which decision 2 invites, can be neither stopped at the right round nor judged. A second training has no fresh cards. "Counts what is left" does not say what happens at zero.
  - Question for planner: what is the rule for small voices, and what is judged when the test cards run out?

- **H6** — "About 18 GB" leaves out the model that is used.
  - Draft location: lines 11 and 132 (18 GB) against line 42 (start with the 4.3 GB Q8 base)
  - Evidence: 10 GB of software plus an 8 GB model is the trial (`requirement.md`). The trial never used GGUF, so serving adds 4.3 GB: about 22 GB (computed). Space for saved points and the step that turns the add-on into GGUF, which needs a llama.cpp script (research-brief section 5), are not counted either.
  - Question for planner: what are the real sizes for "train and use" and for "use only", and who supplies and updates the converter?

- **H7** — The draft assumes the voice the owner judges is the voice they will get.
  - Draft location: line 82 (slice 3 makes the cards at the end of training), line 94 (`llama-server` first appears in slice 4), line 42 (only the 2.5 GB base has to pass cards)
  - Evidence: the trial's drafts come from transformers at 16 bits (`training/voice.py:46,164-167`). Use would be Q8 in another program with a converted add-on. The brief says the loss at lower precision was "not found".
  - Question for planner: which program writes the cards in slice 3, and what shows that the converted voice is the same before anybody relies on the owner's answers?

- **H8** — "Fix it is worth far more than a swipe" leans on more than the study says, and forgets the original.
  - Draft location: line 30 ("4 texts corrected by a person"), line 46, line 106
  - Evidence: the brief says "written **or** corrected", for DITTO's own training method, one person, 20 comparisons. The draft plans plain training on fixes. Also, a teaching card is made from a piece the owner wrote, so their true words are already on file. A fix of a model's version is a weaker copy of a text Sosia could learn from directly.
  - Why this matters: it asks the owner to retype something they already wrote.
  - Question for planner: what does a fix on such a card add to the original, and should cards that teach come from texts that have no original?

- **H9** — The draft assumes the owner's words sit only in `voice.db`.
  - Draft location: line 50, line 58 ("does not store the original"), line 84 (saved points), line 128 ("all of it sits in one store")
  - Evidence: the trial leaves `pairs-*.jsonl`, `drafts-*.json` with the original text, and `blind-*.html` as plain files (`training/voice.py:97,170,179`). `cards add` reads one of them and nothing says it is removed. The place of saved points, of the hand-over of pairs to Python, and of `llama-server`'s logs is not named. Its key must not be an argument: "Nothing in the process list" (`docs/ARCHITECTURE.md:114`). Backups hold `voice.db` unencrypted, while the slice 6 file is encrypted.
  - Question for planner: which files outside `voice.db` ever hold the owner's words, with what mode, and who deletes them, the trial's leftovers and points from a crashed run included?

## Unresolved tensions

- **U1** — Slice 1 has "no trainer work beside it", yet its teaching cards need the trainer.
  - Draft location: line 130 against line 58 ("`drafts` also learns to use the owner's pieces that were neither trained on nor kept back"); line 28 (every draft today is a test card)
  - Tension: teaching cards need a changed script, plain versions for the new pieces, and a run on the graphics card. In the trial every usable piece that was not kept back was trained on (`training/voice.py:116`), so what is left is only what `prepare` never reached, which with `--limit` is the longest pieces (`:99`).
  - Without it, slice 1 is twenty test cards: four rounds that teach nothing, an end of round that can never say what the twin learned, then an empty deck.
  - Question for planner: do teaching cards ship in slice 1, and if so, who makes them and from which pieces?

- **U2** — Slice 1 must be in the owner's hands first and fast, and it is a "medium" slice.
  - Draft location: lines 54 to 64, 130, 180
  - Tension: it holds a new store, routes, a command, a script change, three card faces, "Mix it up", 40-step undo, changing earlier answers, cards put off, a Settings section, a Home card, five movements, and browser proofs of every style by mouse, keys, touch and with less motion. Section 7 adds a design review and a visual check in two themes. That does not look like one day.
  - Question for planner: what is the smallest part that keeps every answer and shows the default hand of two, and what follows on day two?

- **U3** — Five a round against the number of answers the plan needs.
  - Draft location: line 58 (one test and four teaching cards), line 46 (100 teaching pairs), line 82 (twenty test cards)
  - Tension: computed, twenty test cards at one a round are 20 rounds before a new voice is judged, and 100 pairs are 25 rounds. In the one-card style a pair takes two cards, so about double. The new voice stands idle meanwhile.
  - Question for planner: how many rounds until "Use this voice" can be answered, and does the mix change when a new voice waits for a verdict?

- **U4** — "Wins", "prefers" and "a tie" decide everything and have no rule.
  - Draft location: line 48, line 46 ("only if it wins on test cards"), line 108
  - Tension: line 48 says a new voice replaces the old "only when the owner prefers it", and also that "the owner still decides". With few cards, chance alone gives a winner.
  - Question for planner: how many answers and what margin make a win, what do Later, Neither, "both" and Fix it count as, and may the owner overrule the score?

- **U5** — The proof demands what the check does not do.
  - Draft location: line 100 (a lost "not" "must fail") against line 94 (names, numbers, dates, addresses, marks, claims)
  - Tension: nothing in the list sees a lost "not", nor "might" turned into "will". `checkDraftClaims` has no such rule either (`src/draft/claims.ts:45-59`). Line 98 names only **added** claims as the gap, and the model that could help is optional. The requirement says a claim not in the draft fails the draft.
  - Question for planner: which rule catches changed meaning with no model chosen, and if none, what does the owner see before such a text is used?

- **U6** — One-card answers, pairs, rounds and "Mix it up" do not fit together yet.
  - Draft location: line 60 ("one version preferred gives a pair"), line 58
  - Tension: in the one-card style the two versions are two cards (brief, "What you can do"). Five a round cannot hold whole pairs, and one test card is half a comparison. When the style changes between rounds, the second half may come back as a hand of two, or never.
  - Question for planner: is a round five cards or five messages, and what happens to a half-answered message when the style changes?

- **U7** — Test cards must stay secret, and the owner's typed words must not be wasted.
  - Draft location: lines 58 and 60 (the end says "these only checked your twin"; "test" stays on the server until then)
  - Tension: someone who uses Fix it on a test card writes a careful text that will never teach, and hears so only afterwards. With today's file that is every card (line 28). Decision 6 promises that fixes become lessons.
  - Question for planner: is Fix it offered on test cards at all, and can the window say so without giving the test away?

- **U8** — A job with its own lock can run under a restore or a forget.
  - Draft location: line 82 ("its own lock, so backups and the owner's yes are not blocked")
  - Tension: every change to the folder shares one lock so that two never meet (`src/lock.ts:1-6`). A restore renames the whole folder. A running trainer would then write its voice into the wrong twin, or bring back a voice whose source was forgotten a minute ago.
  - Question for planner: which actions stop the job, which wait for it, and what is checked again before a finished voice is saved?

- **U9** — Slice 1 ships before forgetting reaches its cards, though one kind of forgetting already works.
  - Draft location: line 142 ("Slice 1 does not wait")
  - Tension: deleting a chat already deletes its writing (`src/app/server.ts:751`, `src/writing.ts:174`). From slice 1 on, card texts and fixes made from it would stay in `voice.db`. The draft offers a "drop this piece" call for so-16 but does not connect this path, and does not ask for `secure_delete`.
  - Question for planner: does slice 1 connect chat deletion itself, or keep chat pieces out of cards until it can?

## Convention violations

- **C1** — Slice 1 would show the owner the test they already refused.
  - Draft location: line 58 (reads `drafts-<kind>.json`), line 64 ("Then the owner throws five")
  - Convention: the owner's standing feedback is not to ask them to redo the first blind test. `blind` built its page from that same file (`training/voice.py:175-179`). Section 4 itself says "cards seen twice measure memory" (line 136), so the answers would not be a fair measure either.
  - Question for planner: which unseen drafts fill the first deck, and is making them part of slice 1?

- **C2** — The motion rules forbid what slice 1 does, and the draft only adds entries.
  - Draft location: line 56 ("the five moments in `motion.yaml`")
  - Convention: `.pHive/brand/motion.yaml:28` ("There are no exit animations") and `:312` (swipe is on the `leave` list). The card brief, line 173, lists the rules that must change with the new moments.
  - Question for planner: does slice 1 change those rules too, so that the design review does not fail it?

- **C3** — The bar for a voice was lowered without saying so.
  - Draft location: line 48 ("compared with the same model shown a few samples")
  - Convention: `docs/ARCHITECTURE.md`, "What it is measured against": a **large** model with a few of the owner's samples. The research brief says that comparison was never made. The draft replaces the tie rule openly, but not this one.
  - Question for planner: is the large-model comparison dropped, or offered when the owner has chosen such a model?

## Posture mismatches

- **P1** — A voice crosses the owner's sides, and a program limited to one side may use it.
  - Draft location: line 94 (permission "per program and per voice"), line 96 ("which voice each side uses")
  - Posture reference: `docs/ARCHITECTURE.md:175` (a neighbour answers from one side only) and `:141` (client names are taken out of a neighbour's answers). Writing has no side at all (`src/writing.ts:131-137`), so a voice trained on all mail holds words from every side, and `twin_rewrite` output passes neither filter.
  - Question for planner: may a program with one side use a voice that learned from others, and do the client-name rule and `forOthers()` apply to its answers?

- **P2** — "The owner can" is not true at the end of slice 1.
  - Draft location: line 58 ("We run that command for this owner"), line 150 ("the window as it runs today")
  - Posture reference: decision 1 (a feature for **every** owner); section 1 (someone who never opened a terminal)
  - Until slice 3 every other owner sees an empty screen. For this owner, no step puts the new version into the copy they really open, says who runs the command, or takes a backup first.
  - Question for planner: what are the steps from merged to "it is in your window", and is the screen hidden for owners without cards?

- **P3** — Posing as the owner is rated Low.
  - Draft location: line 138
  - Posture reference: `docs/ARCHITECTURE.md:173-176`: neighbours include a receptionist that talks to other people. A convincing owner's voice in its hands is the feature's most direct misuse. "Off by default" lowers the chance, not the harm. The draft plans no record beyond "a program's draft is not kept" (line 96), so the owner could not see afterwards what was written as them.
  - Question for planner: why Low, and what can the owner look up later: which program, when, how often?

## Notes

- Claims checked against the code that hold: `ownerSays` also releases `held` pieces (`src/writing.ts:209`); no format check or upgrade in `openWriting` (`:142-147`); backups read each file whole into one blob (`src/backup.ts:172,222,233`); `train` cannot resume (`training/voice.py:144-153`); drafts use kept-back pieces only (`:160`); the `claude` chat stops at tools beyond the four reads (`src/model/claude-here.ts:66`).
- `choices.db` and `chats.db` share one application id (`src/choices.ts:10`, `src/app/chats.ts:14`). The draft's "free application id" for `voice.db` is right; `0x534f5356` ("SOSV") is not used in `src/`.
- Two gaps marked `[data not provided]` sit on the critical path: how Python reaches a computer without it (line 132) blocks slice 3 for "every owner"; the export formats of other assistants (line 70) block part of slice 2.
- The strongest parts of the draft: every answer adds a row before anything moves, plain words stay when a check fails, and no trained voice ships before forgetting can turn it off.

## Out of scope (this pass)

No solutions, scores, gates or order of importance. This is not a security review; the security findings above are where the draft's own words leave a hole.
