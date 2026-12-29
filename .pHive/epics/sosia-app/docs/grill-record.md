# Grill Record — sosia-app

**Source draft:** .pHive/epics/sosia-app/docs/design-discussion.md (second draft)
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** present
**round_number:** 1
**unresolved_count:** 14
**Generated:** 2026-12-28T16:05:15-06:00

## Summary

- Vocabulary mismatches: 1 finding
- Hidden assumptions: 5 findings
- Unresolved tensions: 6 findings
- Convention violations: clean
- Posture mismatches: 2 findings

The ones that change the plan most: H1, H2, U1, U2 and U3.

"The draft" is the design discussion. Line numbers are its lines.

## Vocabulary mismatches

- **V1** — "Side" is smaller in the draft than in the glossary.
  - Draft location: line 61 ("A side is a label on a piece and a tone for a draft")
  - Reference: `.pHive/CONTEXT.md` gives a side "its own limit on what may come out". `docs/ARCHITECTURE.md` says using a piece in another side needs the owner's yes, and the link shows where it came from.
  - Why this matters: the draft has a yes for sorting a piece, but none for letting it cross. It also does not say what happens when a skill crosses and its proof does not. If Python is proven only by a hobby project, work may hear about the skill, but the evidence behind it is hobby material.
  - Question for planner: is a side also a limit, and when a skill's only proof sits in another side, what does the answer show: the proof, "proven, from another side", or a request for a yes?

## Hidden assumptions

- **H1** — The draft assumes every model goes through `forModel()`, but it also sends owners to a path that does not.
  - Draft location: line 40 ("A model sees the twin through one function") and line 43 (owners with a Claude plan connect Claude's app to `sosia mcp`)
  - Why this matters: Claude's app uses an online model. `sosia mcp` returns the raw door answers: whole evidence rows, titles, web addresses, and two turns either side in a recording, including other people's words. All of that is on the draft's "does not go" list. This path also has no yes per provider and no "what was sent" line. so-18 fixes held material only.
  - Question for planner: does `sosia mcp` also answer through the model view, with its own yes, or is it a stated exception that the screen explains?

- **H2** — "Done" assumes that a resume plus the owner's yes makes a skill provable. Under today's rule it does not.
  - Draft location: line 11 ("puts in a resume, confirms a few skills, asks ... gets an answer whose every claim opens its source")
  - Why this matters: in `src/twin.ts` a document or LinkedIn export is proof 1, and "proven" needs proof 2 **and** the yes. `confirmCareerRows` records the yes but adds no evidence. So a new owner who does exactly what line 11 says is told "not proven yet" about everything. That is the first ten minutes the draft rates as a high risk.
  - Question for planner: does a yes in the app also store "the owner said it" as evidence (proof 2), or does the first run ask for something stronger, or does the app have a useful answer for confirmed but thinly backed skills?

- **H3** — Steps 1 to 3 assume a window that can receive the start key, but the shell arrives in step 4.
  - Draft location: line 71 (the key goes through a file only the owner can read, never a command line or a cookie), line 57 (Tauri shell in step 4)
  - Why this matters: until then the window is presumably a normal browser tab, and a web page cannot read that file. "Useful on day one" (line 33) depends on this, and so do the Playwright tests.
  - Question for planner: what opens the window in steps 1 to 3 and how does it get the key, or does the shell move to step 1?

- **H4** — The draft does not say who reads a resume or a spoken answer.
  - Draft location: line 51 (material to start with), line 86 ("reading resumes"), line 44 ("read tools only"), line 49 (so-05)
  - Why this matters: if a model reads them, the whole raw document leaves the machine before anything is in the twin, so neither `forModel()` nor "what was sent" covers it. A LinkedIn export can also hold other people's names and messages. If plain code reads them, the results are weaker, and so-05 (one spoken answer sets eight levels) looks out of reach. A model with read tools only cannot offer a suggestion either.
  - Question for planner: does code or a model turn material into suggestions, what is asked before a raw document is sent, and what does an owner without a model get?

- **H5** — so-10 is named as the check on a high risk, but nothing makes it happen before strangers get the app.
  - Draft location: line 83 ("so-10 measures how often they disagree"), line 118 ("real model quality before so-10"), line 65 (so-10 on its own track)
  - Why this matters: so-10 depends on so-04, which waits for mnemosyne#101. The download in step 4 could ship with nobody having measured how often the chat is wrong, and weak local models are among the choices. `docs/ARCHITECTURE.md` says a change that lowers a score is not released, which needs a first score.
  - Question for planner: is there a small check of chat answers on a made-up twin before step 4, free of so-04, and what result stops the release?

## Unresolved tensions

- **U1** — "Done" needs sides, and sides come after the download.
  - Draft location: line 11 ("can I show Python at work?"), lines 55 and 60
  - Tension: the test question is about a side, so step 4 hands out an app that cannot answer it as meant. Sides are also a core part of what the owner asked for, yet they are last.
  - Question for planner: do sides, at least the label and the choice in the chat, come before the hand-out, or does the definition of done change?

- **U2** — Most of what the owner decides cannot be kept in the owner's own twin until so-15.
  - Draft location: lines 22, 49 to 52, 60 to 63, 103 (question 2, "local only" mark), 104 (question 3), 117 ("try each step on their own twin")
  - Tension: line 22 says a mirror cannot remember an answer. Question 3 admits this for yes and no only. The same holds for the "local only" mark recommended in question 2, side labels, who-may-see choices and "forget, and stay forgotten". A lost "local only" mark means a piece goes online after the next import. so-15 waits for three GigRadar stories, and there can be no second twin to try on. So steps 3 and 5 are closed to the owner, and the review backlog in the north star stays.
  - Question for planner: which of the owner's choices are kept outside the replaced file from step 2 on, and is it accepted that steps 3 and 5 are first used by strangers, or does so-15 move forward?

- **U3** — Drafts are checked, but no story writes them, and the check itself is hardly planned.
  - Draft location: line 61 (the check, and "I mean it"), line 45 (a claim without a link is "not from your twin"), section 7 (nothing about tone)
  - Tension: the owner asked for a lot of validation of phrasing and professionalism, and for playful work on purpose. The app's chat only answers questions. so-17 checks a draft that no story produces. A sprint report told as goblins would have "not from your twin" on nearly every line, because the link rule is made for answers. The draft does not say whether "I mean it" switches off only tone, or facts and privacy as well.
  - Question for planner: which story writes drafts in the chat, what does the tone check (rules, the model, or both) and how is it tested, and does "I mean it" leave the fact and privacy checks on?

- **U4** — On the day sides arrive, everything is "not sorted", so every side is empty.
  - Draft location: line 62
  - Tension: keeping unsorted material out is safe, but all existing recordings, evidence and writing are unsorted at that moment. Drafts lose their material until the owner sorts it by hand, on top of the review backlog.
  - Question for planner: how does existing material get a side without a piece-by-piece job, for example a suggested side per source that the owner accepts once?

- **U5** — The way to upgrade comes after the changes that need it.
  - Draft location: line 55 (ap-10 "back up, move and upgrade", step 4), line 124 (format 2, in step 3), line 39 (so-03a, step 2)
  - Tension: format 2 is planned in step 3 and there is no upgrade path today. so-03a may need its own stored field a step earlier. Own twins made in step 3 also have no backup until step 4.
  - Question for planner: does the upgrade and snapshot part of ap-10 move ahead of the first format change, and which step makes that change?

- **U6** — A person who starts with the app cannot bring in GigRadar later.
  - Draft location: lines 9 ("GigRadar, Cardea and Suada can connect"), 49, 60
  - Tension: a twin that owns its records refuses import, and there is never a second twin. so-07 lets GigRadar ask, and so-15 turns a mirror into an own twin. Nothing covers an own twin plus a GigRadar that already holds records.
  - Question for planner: do GigRadar's records come in as suggestions, or is this left out and said on the links page?

## Convention violations

Clean. The older stories differ from the draft in places, but the draft settles those.

## Posture mismatches

- **P1** — The first use of the product is not in the app.
  - Draft location: lines 11, 65 (so-08 on its own track)
  - Posture reference: `docs/ARCHITECTURE.md`, "What Sosia is for": resumes with evidence come first, of three uses "in order"
  - Why this matters: so-08 depends on so-07 and on changes in GigRadar. Somebody who downloads Sosia alone puts a resume in and can never get one out, although the app is meant to need no other program.
  - Question for planner: does the app get a resume with sources of its own, and when, or is that use for GigRadar owners only and the architecture page corrected?

- **P2** — Without GigRadar there is no way to bring in a recording.
  - Draft location: line 51 (resume, LinkedIn export, pasted text, typed answers), line 65 (so-09 on the GigRadar track)
  - Posture reference: `README.md` ("down to the minute in a recording") and line 9 ("It runs without GigRadar")
  - Why this matters: the recordings view, the hold rules and minute links stay empty for every downloaded twin until so-09 or so-13.
  - Question for planner: does ap-09 take a transcript file, or does the first download say that recordings come later?

## Notes

- H1, H2 and U6 were checked against `src/mcp.ts`, `src/twin.ts`, `src/graph/store.ts` and `src/home.ts`. Nothing was run and no twin was opened.
- One owner and one twin per install, no accounts, and hosting as a separate product are consistent throughout the draft.

## Out of scope (this pass)

No solutions, scores or priorities. The code and security review was done separately and is not repeated here.
