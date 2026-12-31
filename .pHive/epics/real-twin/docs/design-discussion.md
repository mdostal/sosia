# Design discussion: real-twin

Second draft, 2026-12-30, after the [grill](grill-record.md) and the [architect's review](architect-review.md). Read [research-brief.md](research-brief.md) first. "F1" to "F8" are sections of [research-findings.md](research-findings.md). Nothing here is decided until the owner has answered section 6.

## 1. What Are We Doing?

The owner installed Sosia and used it on their own life for the first time. It opened, and then it disappointed. This epic makes the twin feel like theirs. They asked for five things:

1. **Voice cards.** Too many smileys. A version should be markable as good for work or good for friends, because often both sound right, for different people.
2. **Everything from GigRadar.** The timeline, the skills and the experience should show all that GigRadar has gathered, resumes too.
3. **Real data layers.** An archive, the files, search by words and by meaning (Mnemosyne), and the record, each doing its own job.
4. **A timeline that is right.** Today it shows junk, misses things and is hard to read.
5. **More Ariadne passes, now.** Judging the look is part of this work, not a later epic.

They also said how: one place to open, small releases the app picks up by itself, and few questions.

It is done when the owner opens the app, sees their working life in order with employers and dates, finds any old document by a word in it, and can mark a voice version for work or friends with one extra tap. It should have cost them a few minutes of answers, not an evening.

It is not a resume maker. so-08 stays deferred: GigRadar makes resumes. Reading old resumes in as sources is a different thing, and I take "resumes too" as the owner's yes to that.

## 2. What I Found

**The dates were there all along.** Each role carries its dates as LinkedIn writes them, "Mar 2019". The date fields take only `2019`, `2019-05` or `2019-05-04` (`src/graph/store.ts:257`), so they stay empty and the timeline calls the role undated (F1). This one gap causes most of what looks broken. It also means that asking the owner for dates first would be wrong: we would ask for things we already hold.

**The graph was filled too early.** It was built from LinkedIn alone. GigRadar read the documents later and never ran the graph step again (F1). So "it misses things" is true. But running that step again as it stands would do harm. A fact's key is its kind and its name, so the same title at two employers becomes one role with mixed dates. That can already be the case for a role on file today.

**The timeline does what its code says, not what its drawing says.** The accepted drawing has "Title, Employer" on the bars. The code shows the title only (F5). Undated things are printed as one sentence of names (`Timeline.tsx:336`). Project bars are mostly names of code folders. A role without an end date runs to the right edge, as if it were still going.

**The voice cards know who a message is for and do not use it.** Each card has a `to`, such as a client or a close friend, but the model never sees it (F6). An answer can only say which version is better. When both are right for different people, the training pair made from it is false. So is the line at the end of a round that says what the owner turned down (`lessonOf`).

**The layers exist, half filled.** The archive keeps originals by hash, but GigRadar's originals are not in it. A document can be opened but not found by a word in it. Search by meaning is built, but the installed app has no way to get Mnemosyne (F7).

**The mirror is the wall.** Today's twin is a read-only copy that each import replaces. It takes no answers and no documents. Everything beyond reading better needs a twin that owns its records. `src/switch.ts` can do that, but it waits for two quiet weeks that have not started (F3).

**GigRadar's half of the switch would cut the feed.** so-25 freezes GigRadar's career tables as soon as it sees that Sosia owns the records. That includes the tables it collects into: recordings and the list of sources. A GigRadar that keeps feeding Sosia is the opposite plan (F3).

**Two limits.** The switch check compares every row with GigRadar by fingerprint (`readForSwitch`), so a date that Sosia writes into a copied row would stop the switch. And GigRadar's "confirmed" marks do not show who set them: an agent can set every one through its tools (architect, 2). The import copies those marks, so the app shows them as the owner's yes today.

## 3. My Proposed Approach

Five parts, each useful alone. A needs no answer from the owner. Its new marks and part B wait for one look at a set of pictures. C needs a yes. D builds on C, and so does most of E.

### The layers, and what flows between them

```mermaid
flowchart TD
  GR[GigRadar: collects] -->|export folder, read by an adapter| AR
  GR -->|roles and dates, as suggestions| SG
  OW[Owner's own files, recordings, mail] -->|intake| AR
  AR[Archive: originals by hash, and their text] -->|passages with a link| SG[Suggestions]
  SG -->|the owner's yes| RE[Record and graph: twin.db]
  SG -->|the owner's no| CH[Choices: sides, refusals, forgotten]
  CH -->|kept out, by link| AR
  CH -->|limits what may be told| DOOR
  AR -->|document passages| DI[Word index for documents]
  RE -->|facts, evidence, recordings| WI[Word index]
  WI -.->|same pieces, optional| VE[Vectors: Mnemosyne]
  WI -->|links| DOOR[The door: timeline, chat, search]
  DI -->|links, owner's own search only| DOOR
  VE -.->|links only| DOOR
  RE -->|what is true| DOOR
  OW -->|the owner's own words| VO[Voice: writing.db, voice.db]
  DOOR -->|draft with fixed facts| VO
  VO -->|how it sounds, never a fact| OUT[What the owner reads or sends]
```

Two layers hold what must never be lost: the archive and the record. Choices and voice hold what only the owner can say, so they are backed up too. The word indexes and the vectors can be deleted and rebuilt. A hit from any of them is read again from the record or the archive before it is shown.

### Release A: right on today's copy

The stories, in order. A1 and A3 ship first, together, as **0.7.3**. The rest follows in small releases.

**A0, the "before" picture.** The demo twin first gets the faults the owner met, all made up. Then Ariadne passes over the timeline and the cards as they are now. Without this we cannot show that anything got better.

**A1, dates.** Dates are **read on the way out and never stored** (architect, 1). A new file, `src/graph/dates.ts`, reads "Mar 2019", "03/2019", seasons (the year only) and "Present". The body of `linkedInDate` moves there. `toNode` in `src/graph/store.ts` uses it, and so do the two places that read the columns directly (`src/owner.ts`, `src/twin.ts`). No row changes, so the mirror stays an exact copy, the switch check stays as it is, no new import is needed, and GigRadar needs nothing. A stored date always wins. Reading a date confirms nothing.

Two guards. Only roles, employers, clients, projects and education get read dates, so a certificate that ran out cannot make a skill look old. And a role linked to two or more employers gets none, because its text may mix two jobs. A read date that would make a role end before it starts is dropped.

An empty end stays "end not on file", drawn as a plain bar. "Still going" appears only when the source says so. The record page calls such a fact "now" today (`Record.tsx:458`); that changes too.

**A3, "Title, Employer".** This is in the accepted drawing already. The server adds the employers to each fact. Without a link, the title stands alone. A withdrawn link is ignored. A title that already names the company does not get it twice. The table for screen readers and the phone's list change with the chart.

**A4, the tray and repository projects.** "Work without dates" takes the place of the sentence of names. On a mirror it shows and opens; placing a piece comes with C. It says when a role is there because it belongs to two employers. The list the timeline has already becomes "Moments without a date". Projects known only from a repository are left out, with their number and a way to list them. One line says what has not come over from GigRadar yet, such as documents and resumes.

**A5, one drawing for all of it.** One `/plugin-hive:design` run, then `/plugin-hive:design-review`, draws the tray, the two switches and B's timeline together, so A builds nothing that B throws away. It starts from `3-timeline.html` and the three voice-card drawings. A4 and A7 wait for it, and are checked against it with `/plugin-hive:visual-qa`.

**A6 and A7, marks for work and friends.** Under each version: "For work" and "For friends". Both may be on. The owner still picks one winner as today; marks are extra and never finish a card. When versions come one at a time, the switches stand under the one shown. They are kept in a new table, `fits`, in `voice.db` (architect, 4). No mark means "not said", never "no".

| Marks | What the pick gives |
|---|---|
| neither version marked (all earlier answers) | a pair, as today |
| only the picked version marked | a pair, for those audiences |
| the other version marked, or both | no pair |

A marked version is a good example for its audiences, whatever was picked. It is never the losing one, so it also leaves the "you turned down" line. The count of picks per voice stays as it is. Test cards never teach.

**A8, a new deck.** Marks do not make today's cards better; new cards do. `training/voice.py` tells the voices who each message is for, and writes both versions of a work card without smileys. The deck carries the audience, and old decks still load. The planner runs it on the owner's computer and sees counts only, never a word. Cards already waiting are not changed. The app says that no smileys at work is a rule here, not something the voice has learned.

### Release B: Ariadne, on the timeline and the desktop

B builds the rest of that drawing: one row per employer, roles on it, projects inside, and names that stay readable on a phone (PANT-4404). It also takes the desktop layout (PANT-4635). A movement that is new goes into `.pHive/brand/motion.yaml` first. The owner sees the pictures once and says yes or what to change; screens wait for that. Then Ariadne runs again and is compared with A0, in light, dark and with less motion.

### Release C: the twin becomes own *(needs the owner's yes)*

The code ships as an ordinary release that changes nothing. A screen explains the step, and **one button** does it. A breaking release would hold up every later one.

The twin starts from a last import with its ids kept, so links, choices and sides still work. Under one lock, the button checks the owner's word, a fresh backup and GigRadar's sign that it keeps collecting. It imports once more, checks every link, takes a snapshot, and only then makes the twin own. The two quiet weeks are skipped, by name. The way back stays open for 14 days.

GigRadar **keeps collecting and stops deciding**. so-25 changes: it freezes the career tables, the proposals and the interviews, and leaves recordings and the list of sources open. It never empties what collects, and an application answer is saved even when the graph refuses it. This must be live before the button works, and the hourly job must have stopped importing into an own twin.

GigRadar then feeds Sosia through a small export: the profile by employer, dates with their sources, the originals by hash, and the resumes opened with GigRadar's own key (F2). An adapter, `src/material/gigradar-profile.ts`, reads that folder and makes suggestions. Each piece keeps the program it came from, so its side goes on working.

**Whose yes counts.** I first proposed that a yes in GigRadar counts here. The architect showed that this is not safe, because the mark may be an agent's. So at the change those facts go back to waiting, and by default say "GigRadar says you confirmed this" until the owner taps yes (question 2). In A they keep showing as they do today. That is a known fault we live with until C: a mirror cannot change it, and hiding them would empty the app.

### Release D: keep everything, ask little

Every document and recording goes into the archive and becomes searchable, with line links. Documents get **their own index**, with each distinct passage once and their own share of the results (architect, 5). In the shared index they would push facts out of the newest 4,000. Until documents have a hold rule, only the owner's own search sees them. Nothing in there claims to be true.

Then one card per employer (F4). It shows the employer, the titles used, the projects as lines, and the dates with their votes: "most sources say 2019 to 2022, one says 2018". Votes count **distinct contents**. The same text about a job counts once, however many files hold it, and all resumes tailored from one base count as one voice. LinkedIn and the owner's own words weigh more. The winner is offered, never written. The same card takes the owner's yes to what GigRadar had marked, line by line.

A job is its employer plus its dates; a title is a label on it. Employers named by several distinct sources are asked about first, a few cards at a time. The rest stays findable and unasked.

### Release E: meaning and audience

The installed app gets its own Mnemosyne: on this computer only, started and stopped with the app, on a free port it picks itself, and optional. Settings has one line that says on or off, and why. Search by words works the same without it. When enough versions are marked, voice training learns "for work" and "for friends", and the deck's smiley rule can go once a blind test shows the voice no longer needs it.

### What I decided against

- **Ask the owner for dates first.** We already hold most of them.
- **Store the read dates.** The mirror would stop being a copy, and the check that guards the switch would have to be loosened.
- **Take smileys out of drafts in the app.** The tone check speaks up and never changes a text, and a draft has a side, not an audience.
- **Run GigRadar's graph step again and import the result.** It merges different jobs, and an import still replaces everything.
- **Stay a mirror until the two weeks have passed.** Safest, but they have not started, and wish 2 and most of wish 3 would wait.
- **Let Sosia read GigRadar's database for the feed.** It breaks the adapter rule and ties both programs to one table layout.
- **Point intake at the folders and skip the export.** It works for originals, but loses GigRadar's reading, and a model would read every document again. Good for files GigRadar never saw.
- **Use sides for work and friends.** A side decides what may be told. An audience decides how it sounds.
- **Mnemosyne first.** Meaning search over half-filled layers finds half the life. Fill them first.

## 4. What Could Go Wrong

- **High: GigRadar freezes on the day of the change.** It asks Sosia who owns the records before each draft and on each daily intake. If the old so-25 is live by then, collecting stops. That is why the button looks for GigRadar's sign first.
- **High: resumes built from old facts.** GigRadar's tailored resume still reads GigRadar's whole graph (so-25, D4). Once Sosia decides, that graph stands still while the owner corrects things in Sosia. `sosia resume` exists, but moving the tailored resume to it must be a story in C, or the owner's corrections never reach a resume.
- **High: two jobs become one.** The employer must be part of a role's identity before the first card is written. A1's guard sees a mixed role only when both employers are linked. One with a single link can still show a wrong range; the source is one click away, and D settles it.
- **High: an own twin is the only copy.** Backup must run by itself from the first day of C, and one restore must have been tried.
- **Medium: the twin seems to forget on the first day of C.** "Strong" needs a confirmed fact, so lists built on it shrink until the owner has tapped. The screen before the button must say so. Sides need each piece's origin, or answers get thinner as well.
- **Medium: many taps.** Asking again about GigRadar's marks goes against "few questions". The cards in D carry most of it. Nothing nags before that.
- **Medium: role dates reach others.** Answers through the door will now carry them. A test must fix who may see them.
- **Medium: a no comes back.** Refusals are remembered per source, so the next resume asks again. One rule across sources comes before the first feed.
- **Medium: opened resumes on the disk.** The export writes readable copies of what GigRadar keeps encrypted. The folder is for the owner's user only and is emptied after Sosia has read it. The archive keeps the originals readable, as it does for any added document.
- **Medium: cards drift toward "yes to everything".** A card with thirty ticked lines is close to what ap-23 forbids. Every line can be opened and unticked, lines found in only one source start unticked, and a card counts only for itself.
- **Medium: documents slow the search.** The target is 200 ms at 100,000 passages. Measure the second index with made-up documents before D ships.
- **Medium: A does not bring "everything".** Wish 2 waits for C. The line in A4 says so, or the owner will think the fix failed.
- **Low: answers already given.** Old picks were made without an audience. They stay as they are; the owner can mark them under Earlier answers.

## 5. Dependencies and Constraints

**Between the releases.** A0 comes before any change. A1 and A3 need nothing else. A4 and A7 need the drawing; A7 needs A6. A8 needs a trained voice and the owner's computer. B needs A1, or it draws an empty chart. C needs the answers in section 6, the new so-25, piece origins, refusals across sources, automatic backups and one restore that was tried. D needs C. E's search needs D's passages; E's training needs marks from A and touches vt-07, vt-08, vt-09, vt-15 and vt-16.

**Store steps.** `voice.db` takes one in A6, and backup and restore must learn it. `twin.db` goes to format 6 in C, for the origin of each piece.

**In GigRadar.** Nothing for A. For C: the changed so-25 (PANT-4191), its sign, and the export. `src/graph/dates.ts` and its test table are copied over so both graph codes stay the same; no release waits for that.

**Rules that hold in every release.**

- Nothing becomes true without the owner's yes. A date chosen by votes is a suggestion.
- Unknown is never "no". A missing end is "not known", never "still going" and never "left".
- Programs plug in through an adapter.
- Look and motion are picked and written down before a screen is built.
- No button says yes to everything (ap-23).
- No agent opens the owner's twin. Tests and pictures use made-up people.
- The repo is public: no names, counts or text from the owner's data.

**Words.** Add "audience", "mark", "career card" and "feed" to `.pHive/CONTEXT.md` in the story that brings each one. "Mirror / own" and "the switch" need a new line in C. `docs/ARCHITECTURE.md` changes with C: "Moving out of GigRadar" describes the old plan.

## 6. Open Questions

Three for the owner. A goes ahead without them.

1. **May your twin own its records now, before the two quiet weeks?** GigRadar would keep collecting for it but no longer decide what is true about you. For 14 days you can go back. *Recommended: yes. Without it, documents, answers and the full history cannot get in.*
2. **GigRadar cannot tell your yes from an agent's. Shall these say "GigRadar says you confirmed this" until you tap yes?** *Recommended: yes. If no, they wait like any other suggestion, without that line.*
3. **May GigRadar give Sosia readable copies of your resumes?** GigRadar keeps them encrypted. In Sosia they would be plain files in your twin's folder, open only to your user on this computer. *Recommended: yes. They hold much of the history that is missing now.*

What I will do without asking, unless the owner says otherwise:

- No smileys at all in new cards for work.
- Ask only about employers that several distinct sources name. The rest waits until looked for.
- Leave repository projects off the timeline until the owner names them or ties them to a role.

One point for the planner. `CLAUDE.md` says no agent opens a real twin, and A8 reads files made from the owner's writing and adds cards to `voice.db`. Counts only keeps the words unseen, but it does not lift the rule. Either the owner has said yes to this run, or the owner starts the command.

Not known yet: how large an export gets; which local model Mnemosyne should use in the installed app; how many marks training needs. [data not provided: none of these were measured]

## 7. Verification Strategy

Tests come first (tdd), with the demo twin and made-up people. The demo twin needs new pieces: dates as text, one title at two employers, a tailored-resume family, a repository project, a role with no end.

- **Dates.** A table of written forms, including those that must stay unknown. `readForSwitch` still says "same". An own twin shows the same dates. A certificate's end does not age a skill. A role at two employers stays undated. What others are told is fixed by a test.
- **Timeline.** Browser tests for the label in each case, both wordings for an end, the tray, the hidden projects and their number, and the same words in the table and on the phone. No piece disappears without being counted.
- **Voice.** Each row of the table in A6, in all three ways of answering. A marked version never shows up as turned down. An older `voice.db` steps forward and an older backup still restores.
- **New deck.** With a made-up voice: the reader reaches the prompt, no work card has a smiley, and the run prints counts and nothing else.
- **Becoming own.** On a made-up GigRadar database: every link opens before and after, sides give the same answers, and the way back works. The button refuses without a backup or without GigRadar's sign. Then the feed runs twice and the second run adds nothing.
- **Truth.** After the change, nothing counts as confirmed on GigRadar's word alone. After a feed, nothing new is confirmed. A refused role does not return from another file. A forgotten piece does not come back.
- **Search.** The speed test again, with documents added. Mnemosyne off, slow and gone: words still answer.
- **Look.** Ariadne in A0 and again after B, desktop and phone, light and dark, with and without motion.

```
VERIFICATION PLAN:
  Tools: scripts/verify (typecheck, vitest, browser tests), scripts/check-public, Ariadne
  Platforms: Linux and macOS packages; desktop and 390 px; light, dark, less motion
  Automated: dates, timeline, marks and pairs, the button and way back, feed, refusals, search speed
  Manual: the owner looks at their own timeline after A, after C and after D; one restore from backup before C
  Not verifying: the owner's real data by any agent; Windows, which has no download yet
```

Only the owner can say whether the timeline is right. So A, C and D each end with one question to them: "What is still wrong here?"

## 8. Scale Assessment

The whole is large. It touches two repos, five stores and the most visible screen, and it changes who owns the truth. But A is small, and it removes most of what looks broken. So I would not plan all five to the same depth now.

- **A:** about 20 to 25 files, in small stories. One store step (`voice.db`). Low risk for the data; the dates can still show a mixed job.
- **B:** about 10 files. No data change. Medium, because layout work grows.
- **C:** about 25 files here and some in GigRadar. Changes who owns the data. High risk.
- **D:** about 20 files. A new kind of link and of suggestion. Medium to high.
- **E:** about 15 files and packaging on each system. Medium, with the most unknowns.

These are my estimates from the files the findings name, not counts.

A goes straight to stories. B goes to stories after the drawing in A5. C, D and E need a structured outline first, and C's waits for the answers in section 6. If the owner says no to question 1, C and D stop, and we stay with A, B, the voice half of E, and Mnemosyne over what the mirror holds.

```
SCALE ASSESSMENT:
  Files affected: ~90 to 110, in two repos (estimate)
  Subsystems: graph and import, record, voice, search, timeline and desktop layout, packaging, GigRadar's export
  Migration required: yes (voice.db in A6; twin format 6 and own in C)
  Cross-team coordination: yes (GigRadar, for C only: so-25, its sign, export)
  Unknowns: 3 (export size, search speed with documents, Mnemosyne in the package)

  RECOMMENDATION: A proceeds to stories; C, D and E need a structured outline
  RATIONALE: A and B change no copied row. C changes who owns the truth, and D and E depend on it.
```

SCOPE_CLASS: multi-epic

## 9. The Owner's Answers (2026-12-30)

1. **Yes**, the twin owns its records now, with 14 days to go back.
2. **Yes**, GigRadar's marks say "GigRadar says you confirmed this" until the owner taps yes.
3. **Yes**, readable copies of the resumes.

And more than was asked: everything the owner has is to go in, for the full history. A large folder of old resumes and job history beside GigRadar, recordings with their sound, video, documents, and old certificates. This adds to C and D:

- **The folder beside GigRadar is a source of its own.** An intake reads it directly, old Word and OpenDocument files too. The same content in two places counts once. Resumes that a program tailored are kept apart: they repeat a base and are no new source.
- **A certificate is its own dated thing**: its name, who gave it, when, and when it ran out. It backs a skill as evidence and never sets the skill's age. Today certificates are lost inside skills.
- **Sound and video** are kept in the archive and written out on this computer. Other people's words in them follow the rules for recordings.
- **The owner cleans up afterwards.** So D's cards come right after the intake, employers first.
