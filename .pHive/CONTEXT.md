# Project CONTEXT

Sosia is a digital twin of one person that can prove what it says. This page only defines words; the design is in [ARCHITECTURE](../docs/ARCHITECTURE.md).

## Terminology

- **Owner** — the one person a twin is about. Only the owner's yes makes something true.
- **Twin** — everything kept about one owner, in `SOSIA_HOME`, outside this repo.
- **Side** — a part of the owner's life, such as work or a hobby, with its own tone rules and its own limit on what may come out. Skills cross; a piece crosses only with the owner's yes. Kept in `choices.db`, by link. Never a second twin.
- **Record** — the database tables that hold the truth. Anything sent, printed or decided is read from here.
- **Index** — says where something is, never what is true. It can be deleted and rebuilt.
- **Mirror / own** — the two modes of a twin. A mirror is a copy that import replaces; a twin that owns its records refuses import.
- **The door** — the reads others may call: `find`, `open`, `prove`, `status`.
- **Link** — an address such as `sosia:fact/12` or `sosia:recording/7#turn=3`. It survives an import.
- **Fact** — one node of the career graph: a skill, a role, a project and so on.
- **Join** — merging two facts of the same joinable kind (`keep` and `drop`) into one in `twin.db` (format 11, `joins` table): `drop`'s edges, evidence, versions and facets move onto `keep`, `drop` is withdrawn without deletion, later papers and links follow `drop` to `keep`, and `undoJoin` puts every moved row back unless a later change rests on it.
- **Evidence** — a passage from a source that backs or denies a fact.
- **Level** — how good the owner is: entry, intermediate, advanced or expert, or not set.
- **Proof** — how well a skill is backed, 0 (only mentioned) to 3 (there is something to show). Separate from level.
- **Fresh** — how recently a skill was used, or unknown.
- **Confirmed** — the owner said yes to it.
- **Unknown** — not on file. It never means "no"; the answer is "let me check".
- **Recording** — a transcribed conversation, or a career interview typed in Sosia. Only the owner's own words in it are searchable.
- **Turn / passage** — one piece of a recording, spoken, or typed in an interview. "Turn" in links, `passages` in the database.
- **Held** — kept out of search or training until the owner decides.
- **How sure** — the words for the state of a piece on every screen, kept in one module (`SURE` in `web/src/parts/states.ts`): **Yes** (the owner said it), **Taken in automatically** (a pass took it in, because the papers say so or with an answer of the owner's; the owner has not said yes; a pill reads "Taken in"), **Not yet** (it waits for the owner), **Which one?** (sources give different values), **Sources disagree** (one says yes, one says no), **Says no** (one source), **You said no** (the owner), **Held**, and **One source so far** (soft words, no task). Where nobody can answer, a waiting line says "not yet, you have not said yes".
- **Pass** — one automatic acceptance run over waiting suggestions (`runAuto` in `src/auto-accept.ts`), kept with its time, level, and every line it took in. Always called a **pass**, never a "round" (which is for voice cards).
- **Taken in automatically** — the state of a line taken in by a pass, because the owner's papers say so or with the owner's answer to a question about it, without the owner's yes yet. Marked with the half-square (`SureMark state="auto"`), never with a tick, and undoable at any time.
- **The log** — the **Taken in automatically** tab in Waiting (`#/waiting?tab=auto`, `web/src/parts/AutoLog.tsx`), showing every pass grouped by pass and by job, 50 lines per page, with source opening and per-line, per-job, per-pass, and all-pass undo and take-in-again.
- **Judging** — the owner saying **right**, **wrong** or **not sure** of a line a pass took in (`web/src/parts/Judge.tsx`, rt-86). It judges the pass, never the owner. Right counts as their yes; wrong takes the line out, with what came in under it and rests only on it. Undo of wrong puts it all back, with the owner's own marks, and held where it was held. What is said is a **rating**; the up to 20 cards dealt at once are a **hand**; **Later** is no rating. **Lessons** are the ratings without any name (`sosia auto lessons`).
- **Suggest** — a program, a model or an answer in an interview offers something for the record, and it waits for the owner's yes or no.
- **Facet** — one side of a thing on the record, in the owner's words: its outcomes, its scale, the owner's role in it.
- **Writing states** — `own`, `ask`, `held`, `left out`: whether a piece of the owner's writing may train the voice model.
- **Voice** — one trained add-on (a small model trained on the owner's words); it replaces "personal model". It gives voice, never facts. The 0 to 1 number in `src/check.ts` is the **voice score**.
- **Recipe** — which writing a voice learns from: years, kinds, sources.
- **Card** — one plain draft and two rewrites of it by two voices, in random order. The owner answers first, second, neither or later, or writes a fix. Kept in `voice.db`.
- **Career card / job card** — what waits about one employer, certificate giver, or "No employer named", as lines: the employer, roles, projects, outcomes, clients, certificates, and skills used there. Each line says how many distinct sources name it; on Waiting (`web/src/parts/JobCard.tsx`), up to three cards stand at a time with undisputed lines pre-ticked, disputed lines asking inline (`web/src/parts/Question.tsx`), and one Yes / Undo per card. Not a **Card**, which is about the voice.
- **Your sources disagree** — the block on Home that asks up to three open questions at a time (`web/src/parts/AskedQuestions.tsx`); the same questions stand under the head of the page they are about and on their card in Waiting. **Receipt**: what stands in a question's place after the answer, with Undo.
- **Page with a margin** — `web/src/parts/Page.tsx`, the reusable layout shared by job cards (and opened pages later): claims on the left, numbered sources in the right margin above 47 rem and below on narrow windows, with slots for ticks and inline questions.
- **Audience** — work or friends: who a version sounds right for.
- **Mark** — the owner's yes that a displayed version fits an audience, independent of the pick. Both audiences may be marked. No mark, including a taken-back mark, means “not said”. Marks are append-only in `voice.db`; they never finish a card or change pick counts. Marked versions teach only for their audiences; test cards never teach.
- **Round** — five cards dealt together. Which voice wrote which version is said only once the round has ended.
- **Pick** — an answer that prefers one version. ("Choices" keeps its old meaning, `choices.db`.)
- **Fix** — the owner's own words for a card instead of either version.
- **Lesson** — anything the next training learns from: a fix or a pick. They are counted apart: "3 fixes and 40 picks".
- **Later** — puts a card back further in the deck. It counts for nobody.
- **Test piece** — writing kept from training (`held_back` in `writing.db`); a test card is one that does not teach. "Held" stays the word for private.
- **Writing kit / training kit** — the two downloads: one to use a voice, one to make one.
- **The switch** — the day Sosia owns the records instead of GigRadar. `switch now --solid` skips the two quiet weeks explicitly, makes and verifies its own backup under the folder lock and checks GigRadar’s collecting capability, and keeps fourteen days to go back.
- **GigRadar says you confirmed this** — an imported confirmation, kept as provenance rather than the owner’s yes in Sosia. It waits for one confirmation here.
- **Piece origin** — the program a copied piece came from, retained in format 8 after ownership so its source side still applies.
- **The app** — the planned download: the owner's own twin with a chat and every record in view.
- **Chat** — the owner talking to their twin through a model they chose. Kept in `chats.db`, on their computer.
- **Choices** — what only Sosia knows about a piece: its side and, later, who may see it. Kept in `choices.db`, so an import does not wipe it.
- **Neighbour** — a program that asks Sosia or gives to it through an adapter: GigRadar, Cardea, Suada.
- **Feed** — a folder GigRadar writes and Sosia reads. Nothing in it is confirmed. The folder is emptied after the read.
- **Document** — an original file kept with its extracted lines and links. Add and Intake read PDF, Word (.doc/.docx), slides (.pptx/.odp, with speaker's notes and `#slide=<n>` links), OpenDocument, RTF, HTML and text locally, and Add can fetch one owner-typed public `https://` page at a time (no local/private addresses, no followed links) or list pages on the owner's own website from its sitemap or one step of same-host links (strictly bounded, owner ticks each page before it is added, including PDFs up to 10 MB; changed versions are kept beside the old one and count as one source). A scan with images and no readable words says **Pictures only**, and stays on file.
- **Moment** — one source at one time where something came up. Ten mentions in one call are one moment. Different document files with the same extracted words count as one source on the map and in frequent-word suggestions; both originals and their links stay.
- **The certificate itself** — the paper the giver made out, not a resume or list that names the certificate (`paperOf`). "Not on file" when there is none; "held, not shown" when it is held.
- **Giver's group** — three certificates or more by one giver, together in Record under the giver's name (`web/src/parts/CertificateRow.tsx`).
- **Theme** — a skill, subject or project and its moments over the years.
- **Connection** — two things that belong together, with the reasons why.
- **Strong** — proof 2 or more, confirmed, and moments in at least 3 sources. A rule, not a score.
- **Hardly shown** — strong, and missing from the owner's public sources.
- **Public copy** — `public.db`, a new file with only what the owner made public.
- **Ask my twin** — the page on the owner's website that reads the public copy.
- **Talk / Work together** — the two chat rooms: asking the twin, and writing something with it.
- **Panel** — fifty made-up personas that try to make the twin overclaim or leak.

## Key paths

- `src/twin.ts` — the door.
- `src/mcp.ts`, `src/cli.ts` — the door for agents and for people.
- `src/home.ts` — opens a twin and refuses any other database.
- `src/import-gigradar.ts` — the only code that opens another program's database.
- `src/recordings.ts` — turns, speakers and what is held.
- `src/material/sound-worker.ts` — serialized local FFmpeg/whisper.cpp, private resumable work, process cancellation and setup checks. `sound.ts` publishes timed passages and content-confirmed Circleback matches; the recording page owns passage choices.
- `src/writing.ts` — the owner's writing, in its own `writing.db`.
- `src/voice/store.ts`, `src/voice/cards.ts` — the cards, rounds and answers, in their own `voice.db`.
- `src/graph/` — the career graph, shared with GigRadar until the switch.
- `.pHive/epics/twin-of-its-own/`, `.pHive/epics/sosia-app/`, `.pHive/epics/voice-training/` — the plan.

## Conventions

- Tests, docs and Hive files use made-up people only.
- Every door answer is marked private until evidence says who may see it (story so-03).
- Other rules: [CLAUDE.md](../CLAUDE.md).

## Canonical references

- [ARCHITECTURE](../docs/ARCHITECTURE.md) — design, neighbours and the move out of GigRadar.
- [README](../README.md) — use and promises.

- rt-16: Certificates import from LinkedIn and documents as separate owner-approved facts, with giver, number, earned date and expiry. Compatible missing fields and coarse dates merge only an unambiguous certificate identity, gathering sources; conflicting credentials stay distinct. Accepted evidence links show certificate details and count as proof without changing skill freshness. Numbers and their source-passage occurrences stay owner-only. Record has Certificates; Timeline uses earned-date points with the same precision in chart, table and list.

New voice decks name the reader in both voice prompts and carry an intended `audience` (`work`, `friends`, or unknown). Explicit work recipients get both versions without smileys; friends keep theirs. This is an application rule, not learned style or an owner mark. Old decks and upgraded stores keep an unknown audience, and adding cards never changes cards already waiting. The owner runs `training/voice.py cards` on their own computer: generation prints aggregate counts only, without voice names, paths or writing. The audience-aware generator uses a new card-ID prefix so its cards do not collide with legacy decks of the same seed.

Training pairs and singles carry the intended `audience` independently of owner `audiences` marks; a legacy or unspecified reader is null. Work smiley cleanup only removes standalone ASCII faces and whole face emoji sequences, tidying at removal sites without rewriting other text.

- rt-16: Certificates import from LinkedIn and documents as separate owner-approved facts, with giver, number, earned date and expiry. Compatible missing fields and coarse dates merge only an unambiguous certificate identity, gathering sources; conflicting credentials stay distinct. Accepted evidence links show certificate details and count as proof without changing skill freshness. LinkedIn's number is taken out before the text is kept; it lives only with the certificate, for the owner. Record has Certificates; Timeline uses earned-date points with the same precision in chart, table and list.
New voice decks name the reader in both voice prompts and carry an intended `audience` (`work`, `friends`, or unknown). Explicit work recipients get both versions without smileys; friends keep theirs. This is an application rule, not learned style or an owner mark. Old decks and upgraded stores keep an unknown audience, and adding cards never changes cards already waiting. The owner runs `training/voice.py cards` on their own computer: generation prints aggregate counts only, without voice names, paths or writing. The audience-aware generator uses a new card-ID prefix so its cards do not collide with legacy decks of the same seed.

Training pairs and singles carry the intended `audience` independently of owner `audiences` marks; a legacy or unspecified reader is null. Work smiley cleanup only removes standalone ASCII faces and whole face emoji sequences, tidying at removal sites without rewriting other text.

rt-13 review: the feed holds one lock through preflight and cleanup and uses one write transaction. Existing fact words/dates/origin survive ordinary acceptance; explicit owner edits replace them. Refusals now cover all adapters and withdrawn facts. Real document-line evidence retains program origin, removed on undo/forget. Employer names/ranges remain visible; scoped projects and separate role periods do not collapse. Waiting has Show more. `scripts/measure-gigradar-feed.ts` measures only synthetic data, separately from normal tests; full verify remains operator-owned for this review.

## Automatic backups (rt-14)

Own twins are backed up daily while the app is open; an attempt starts once the owner has changed nothing for three minutes (after two hours without such a pause, anyway), the app's own requests wait while a backup holds the folder instead of answering busy, and shutdown aborts an attempt without awaiting stalled I/O. Verification compares a real throwaway restore with live twin table counts captured under the copy lock. Normal automatic verification and all scratch cleanup run outside that lock; the switch keeps it through verification and ownership change. Settings selects an existing external parent; Sosia creates its own private `Sosia backups` child without changing the parent’s rights. A filesystem that cannot keep private rights remains usable with a plain Settings warning. Busy folder changes and changes in the made-up twin answer 409 without saved changes. Per folder, keep existing copies from the last seven distinct local days and the first existing copy each local month; never prune manual copies. Future saved dates do not postpone due work or consume retention slots, and the newest published copy is always kept. Lock contention and concurrent owner writes retry at the next tick without a disk error; three source-change retries make the fourth attempt retain its lock through capture, restore checking, destination transfer and publication, then release it before retention and cleanup. Managed backup paths reject symlink redirection while allowing a real home beneath a linked ancestor. Forget refuses linked backups and backups/automatic, including dangling links, before changing the source; the switch refuses linked backups too. PID-named backup scratch and part leftovers are removed at startup, before backups and before forget when dead or older than a day; links and unrelated names are untouched. Live young or unknown legacy leftovers prevent forget with busy. Publication rechecks the destination and whether another process already backed up, then syncs file/renamed directory before pruning. Transient retries retain any saved disk error until a good backup. Cancellation preserves the last good copy and state; it remains cooperative across synchronous filesystem calls. Local schedule state is excluded from portable backups.

- rt-21: a skill or project mark is work, outside work or both. No mark means not said, never guessed. Years come from dates on what was done or the owner's own word, never a job title. Talk's outside topic asks from code about doing. Work sides, resumes and job answers leave out an outside-only mark unless the owner let it cross.
- rt-22: `twin_skills` is the named-neighbour exception to D6, with separate default-off Skills permission and `sosia.skills/1` complete/delta pages. Explicit private skills stay out of every neighbour read; life stays null pending rt-21. Opaque marks persist as bounded fingerprint snapshots in neighbours.db, complete only after all pages, and current visibility is rechecked on each page. Changed snapshots require a full restart; no cached names leave after revocation. See docs/neighbours.md for the executable adapter example.
rt-13 second review: suggestion identity is separate from display names (kind/key, employer for scoped work, role start). Existing unscoped work is reused when unambiguous. A refusal covers its question: a fact across sources, a level/test at that value, other operations only themselves; later owner confirmation wins and set-aside denials do not count. Accepted facts can receive new Waiting source cards. Explicit dates, including cleared legacy certificate dates, are kept exactly. Forget retains surviving accepted-source context but removes the old undo snapshot. Validation and the separate prerequisite repair PR are recorded in `.pHive/review-artifacts/real-twin/rt-13-feed/validation.md`.

rt-13 third review supersedes earlier identity/refusal shortcuts: roles keep their titles intact, match employer nodes through role_at/part_of and aliases, and compare starts at shared precision. Ambiguity waits for an explicit owner choice. suggestion-identity.ts and suggestion-refusals.ts own those rules; table regressions are in suggestion-rules.test.ts. Refusing another source on a confirmed fact only refuses that claim/source. Edits keep the node ID; unconfirmed details are shown before confirming. Grouped-source forget preserves surviving owner evidence. app-gigradar-feed.test.ts covers the actual HTTP decisions. Format-1 writer gaps are closed in neighbours.md; its complete made-up export fixture is imported by gigradar-feed.test.ts.

- rt-20: `src/material/notes.ts` uses one dev/ino walker with opaque IDs and `O_NOFOLLOW` to read a folder of Markdown notes (default program Mnemosyne, owner-editable) read-only, lists only opaque IDs, titles and dates without storing anything, leaves zero trace of never-read folders, keeps owner-ticked notes as documents in one atomic transaction with program origin (`piece_origin`, including certificates), suggests facts and corrections (`denies` evidence standing beside the piece it corrects) anchored to their exact line, and suggests only what is new on re-read or edits. Exposed via `POST /api/notes/list` and `POST /api/notes/read` and `web/src/parts/NotesFolder.tsx` on Add.
- rt-23 (PR 1, CLI): `src/load.ts` and `sosia load` provide bulk folder preview (`--look`), resumable loading via `intake-seen.json` and `addFile`, loose LinkedIn CSV grouping via `addLinkedInLoose`, `--copies` relative-path+stem deduplication, `--corrections` with origin `"notes of your corrections"` (date shown, `denies` suggestions via `parseNote`, never in `writing.db`, `correctionsToLookAt` count), content/text deduplication (including against `sosia feed`), leave-out lists (`--leave-out`, `--leave-out-file`) and default exclusions (mail, transcripts, health papers, hidden files, links), exact report accounting (`cameIn + sameAs + leftOut + couldNotRead === filesFound`), and counts-only `--share` output. Never confirms facts.
- rt-74: `src/app/routes/reading.ts` (`GET /api/reading`, `POST /api/reading/start`, `POST /api/reading/stop`) and `web/src/parts/ReadPapers.tsx` (`<ReadPapers>` on Add, `<HomeReadingLine>` on Home) surface server-side batch reading (`rt-59`) with dynamic model labels, grouped source counts, `paperOf` certificate paper gaps, `familiesOf` close-version offers, `PaperHold` integration without leaking held paper names or words (`marker-everywhere.test.ts`), sticky mobile Stop bar above `.bar`, and `PASSES_OPEN`-gated receipts.
- rt-28b: Automatic acceptance is on by default at `careful` (2+ distinct sources agree, none disagrees; `wide` adds undisputed single-source lines naming employer and item), never counts as the owner's yes, and keeps an explicit `off` (`"0"`) forever across upgrades (legacy `"on"`/`"off"` while shut read as not chosen). A pass runs when reading finishes (only when on), when turned on (`POST /api/auto/set`, `sosia auto on`), or on explicit `run`, and never on upgrade or app start. `web/src/parts/AutoSwitch.tsx` adds `#automatic` to Settings (`#/settings#automatic`), `web/src/parts/AutoNotice.tsx` adds the one-time Home notice persisted via `POST /api/auto/notice`, and `PASSES_OPEN = true` opens passes in the final commit.

- rt-81 words: an opened piece that is not a job says "Used in N jobs, ..." (only what has a yes or was taken in counts; "Perhaps used in ..." where every place waits), "Where you used it", "From your time there" (a tie to the employer itself), "What was built is not shown." (a project's summary that only a held paper may have given; "What it is about is not shown." for other kinds), "What it says" (a certificate's own lines), "Also came up in N talks" (a mention, never proof), "Not tied to any work."

- rt-85 words: "Say where" / "Say another place" (the owner names the job or project; their word is the source and the yes, in one write), "These two are one" (two names joined; "Which name stays?"), "You said so." (a receipt of the owner's own word), "Undo refused." (why, and that the twin did not change). `src/pieces-shown.ts` alone decides what these forms may show; a later common rule for held papers goes in there.

- rt-87 words: "Make it my own" (a copy of GigRadar becomes the owner's own twin; the press is the owner calling Sosia solid), "holds its own records" / "owns its records since ..." (an own twin after the switch), "Go back to the copy" (`switchBack`, 14 days; never the way back after an update), "What to do:" (the one next step of a refusal). `OWN_WORDS` and `OWN_REFUSALS` in `web/src/parts/states.ts` hold them all. Scenarios `own` and `own-asked` of `web/e2e/serve.ts` and `src/__tests__/made-gigradar.ts` make the GigRadar for tests.
