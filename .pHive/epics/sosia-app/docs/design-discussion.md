# Design discussion: the rest of Sosia

Covers the app (`sosia-app`) and how the open stories of `twin-of-its-own` fit around it. Fourth draft: reviewed against the code, [grilled](grill-record.md), and with the owner's answers of 2026-12-28 (section 6). The detail is in [the outline](structured-outline.md).

**North star.** Goal: a working model of one person, their data, knowledge and voice, that can prove what it says. Audience: the one owner, and programs that ask on their behalf. Scale: one owner and one twin per install. Pain: GigRadar still owns the records; search misses meaning; a review backlog.

## 1. What are we doing?

Turning Sosia from a command-line tool into a program anybody can download: install it, make your twin, talk to it. The chat is the owner, a model the owner picks, and the twin. Everything the twin holds can be seen. It runs without GigRadar, Pantheon or an account. GigRadar, Cardea and Suada can connect, and none is needed.

Done means: on a clean computer without Node, somebody installs Sosia, puts in a document, confirms a few skills, asks "what do I know about Python, and what shows it?", gets an answer whose every claim opens its source, has a work message checked for tone, and can back it all up.

It is open source under MIT, built in the open with its plans in the repo.

Not here: accounts, hosting, a second twin, a phone app, **and making resumes. That stays with GigRadar.**

## 2. What I found

- **The door leaks today** ([sosia issue](https://github.com/mdostal/sosia/issues/4)). Evidence can carry words from a held recording, and a withdrawn skill still says "proven". This is fixed before anything is built on it.
- **The door answers questions but cannot list.** The app needs lists, whole recordings, held items and what waits. None exist.
- **There is no way to write.** The graph has the writes (`src/graph/store.ts`), but search does not follow them, and used as they are they would let a suggestion turn into proof.
- **An empty twin is half made.** Opening a recording link in one throws, because only the import creates that table.
- **The first plan forgot the filling.** ap-02 makes an empty twin and no story puts anything in it without GigRadar. Nor did any story let the owner say yes in the app.
- **A mirror cannot remember an answer.** Each import replaces the file, and GigRadar owns the records until so-15.
- Suada gives us the shell, the packaging for Linux and macOS, and the "stop with the parent" guard. Its model code has no tools and no local models, and its page check covers only some routes, so those two are patterns, not parts.

## 3. Approach

Each step leaves a working product.

**Step 0. Keep the promises.** so-18 fixes the leaks above. In progress.

**Step 1. See it.** ap-14 open-source checks, ap-15 a made-up twin, ap-01 look and screens, ap-11 owner's reads, ap-03 local server, ap-16 the window, ap-06 every record in view.
- Works on the mirror, so it is useful on day one. No model, no writing.
- A made-up twin comes early, because agents never open a real one and strangers need something to try.

**Step 2. Talk to it.** ap-04 whatever model the owner has, ap-24 a signed-in `claude`, ap-25 Heimdall, ap-05 the chat behind the screen, ap-17 the chat screen, ap-18 chats kept.
- Frontier models are the normal case, and they may read what the twin holds. Held pieces stay out, as they do for every search.
- Everything a model gets passes through one function, `forModel()`. Today it is generous. Locking down later (so-19) changes that one place.
- The model only reads. An order hidden in a record has nothing to use.
- Code checks links: a link counts only when its text was sent in this conversation. A claim without one is shown as "not from your twin".
- Chats stay on this computer. The owner's own typed words go to the writing store, to train the owner's own model later. Old chats are never sent to a model; only the open one is.

**Step 3. Fill it and say yes.** ap-10 back up and upgrade, ap-02 a twin of your own, so-06 one writer, ap-23 say yes, ap-09 documents and recordings, ap-21 the model reads them, ap-22 LinkedIn, so-05 review by talking.
- Backup and upgrade come first, because an own twin is the only copy and this step changes the format.
- Suggestions live in their own table, outside facts and search, until the yes. Then one function, `src/record.ts`, writes the fact and the index together.
- A yes also stores "the owner said it" (proof 2). Otherwise a new owner confirms everything and still hears "not proven yet".
- Material: a resume or paper (PDF, Word, text), a LinkedIn export, a transcript, pasted text. Code pulls the text out; the owner's model turns it into suggestions.
- In a mirror this step is off, and the app says "GigRadar owns this; change it there".

**Step 4. Sides and drafts.** so-17 sides, ap-12 drafts and the tone check.
- A side is a limit and a tone. Skills cross; a piece crosses with the owner's yes. Sides are given to a whole source at once.
- What Sosia alone knows (side, later who may see) lives in `choices.db`, by link, so an import does not wipe it.
- Names, numbers and claims in a draft need a link. A joke or a goblin does not.
- "I mean it" switches off the tone check for that draft. The checks on facts and on pieces from other sides stay on.

**Step 5. Hand it out.** so-16 forget, ap-13 answer check, so-14 releases, ap-08 Linux and macOS, ap-20 updates that install themselves, ap-19 Windows.
- Unsigned, with a plain page on how to open it anyway. Paid signing waits until somebody needs it.

**Step 6. Neighbours.** so-03 who may see, ap-07 neighbours, so-13 what Cardea and Suada need, so-21 and so-22 their side.
- Who may see what matters once somebody other than the owner asks, so so-03 moves here.

**Step 7. Ask my twin.** ap-30 a public copy, ap-31 the page on the owner's website, ap-32 an attack on it first.
- Visitors get the owner's voice and public pieces, no code or other tasks, and a way to work together.
- The website reads a separate file. It cannot reach the twin.

**Added to step 2 on 2026-12-28, by the owner's wish:** ap-27 what comes up and what belongs together, ap-26 the timeline of a life, ap-28 the map of skills and knowledge. ap-29, in step 3, says what is strong and hardly shown. so-04 search by meaning moves up beside them.

**The look** is chosen: one design with a room for each job. Talk is a printed text with its sources in the margin. Work together has the owner on one side and the twin on the other. Timeline and Map show the whole. The drawings are in `.pHive/design/app-look/`.

**Beside this, on its own track:** so-07 (GigRadar asks; done, behind a setting), so-09 intake, so-15 the switch, so-10 to so-12 checks and the first voice-model trial. GigRadar keeps its own twin and memory until Sosia is solid enough to take over.

**Later, on purpose:** so-19 lock down (what may leave, per piece or side, and models that run here), and so-20 the owner's own model from the twin, their writing, papers and chats.

### Who may call the server

The twin is more private than a learning log, and a computer can have other users.
- The server picks its own port on this computer and tells only the program that started it.
- One guard on every route: right Host, right Origin, and a key made at each start. The key is never in a command line or a cookie. Until there is a desktop shell, `sosia app` writes a small page only the owner can read and opens that; it passes a code that works once. Jupyter opens its notebook the same way.
- Strict page rules: no outside scripts, pictures or fonts. Record and model text is shown as text. An outside link opens only after a click that shows the address.
- What this cannot stop: a program running as the owner can read `twin.db` itself. Switching a neighbour off is a setting, not a wall, and the app says so.

### Words I would settle now

- **Private** means not for outsiders. Whether a piece may go to an online model is a second, separate answer.
- **"Let me check"** is what an outsider hears. The owner hears "not on file", with a way to add it. `prove` returns the fact, and the caller picks the words. Neither ever hears "no".

## 4. What could go wrong

- **Accepted for now: private things go to an online model.** That includes what other people said in the owner's recordings. The owner allowed it. Held pieces stay out, and a test plants a marker to prove it.
- **High: the model sounds right and is wrong.** A valid link does not prove the sentence. The app shows the passage next to the claim, and so-10 measures how often they disagree. I cannot promise zero.
- **High: an empty twin is boring.** If the first ten minutes give nothing back, nobody returns. ap-09 and ap-21 decide this, and it is the least known part.
- **High: an update breaks the only copy.** Snapshot, upgrade, check, or go back.
- **Medium: a choice outlives its piece.** If GigRadar changes what is behind a link, the choice still applies. The stricter reading wins, and the piece is shown for another look.
- **Medium: reading resumes.** PDF text is messy. A bad reading must come out as a suggestion to fix, never as a fact.
- **Medium: import, restore and switch at the same time.** One lock for all three, checked again right before the file is replaced. A mirror never uses a write-ahead log, which could be applied to the new file.
- **Medium: chats become a second copy of private things.** A chat keeps links and the words said in it, not the records, and each piece is checked again before it is sent again.
- **Low: `node:sqlite` is a release candidate.** The package ships its own Node, so the version is ours to pick.

## 5. Dependencies and constraints

- Pull requests 3 and 2 merge first, in that order. Then so-18.
- so-14 follows vulcan#64, which has no plan yet. Suada's `scripts/update` is the fallback.
- so-13 needs changes in Cardea and Suada. so-04 waits for mnemosyne#101.
- Somebody who starts with the app and adds GigRadar later gets its records as suggestions. That is a later story, not in the first download.
- Nothing about usage leaves the owner's computer, so product numbers come from tests and from the owner, not from tracking.
- One pull request per story, tests first, made-up people only.

## 6. The owner's answers, 2026-12-28

1. **Order:** yes: see, talk, fill, sides and drafts, hand out, neighbours.
2. **Online models:** fine for now, and expected to do much of the reading. The data itself is kept locally. A way to lock down comes later.
3. **Facts and levels before the switch:** confirmed in GigRadar, which keeps running until Sosia is solid. Sosia must also run elsewhere, without it. Later, a model of the owner's own.
4. **Chats:** kept, used to train the owner's own model, not handed to Claude or others beyond the conversation itself.
5. **Computers:** Linux and macOS, then Windows. Unpaid and unsigned everywhere until it matters.
6. **Resumes:** not Sosia's job. GigRadar makes them.
7. **Version:** `minor`.
8. **Sign-in and keys** (added on sign-off): people use what is on their computer, or bring a key. Heimdall may handle plans and keys.
9. **Plans in the repo:** committed, HTML copies too. Prepare for open source under MIT as we go.

## 7. Verification

- **vitest:** the model view with a marker planted in every field, the index following writes, upgrades, an import while the app is open, the guard (wrong Host, wrong Origin, no key, another address), links the model made up, planted orders. A fake model stands in for the real one.
- **Playwright** (new here): open a link, ask and open a source, by keyboard only, with an accessibility check on each screen.
- **States each screen must have:** no twin, empty, nothing found, import running or done, newer format, session ended, no model, wrong key, offline, too many requests, local model not running, held.
- **Screen readers:** a finished answer is announced once, not word by word; focus follows a source when it opens and closes; proof and held are never shown by colour alone.
- **Packages:** install on a clean Linux machine without Node and reach the first screen; the same on a Mac, by hand.
- **By the owner:** pick a direction in ap-01; try each step on their own twin. No agent opens a real one.
- **Not checked:** real model quality before so-10; Windows before its story.

## 8. Scale assessment

    Files affected: ~100, mostly new
    Subsystems: record and door, local server, screens, model, packaging, neighbours
    Migration required: yes (twin format 2, in step 3, after backup)
    Cross-team coordination: yes (GigRadar, Cardea, Suada, Vulcan)
    Unknowns: 2 (how well papers and resumes are read; Windows)

    RECOMMENDATION: Needs structured outline
    RATIONALE: large as a whole. The outline covers steps 1 to 3 in full. Steps 4 to 6 are planned to the story and looked at again when step 2 is in use.

## 9. What the grill found, and the answer

| Finding | Answer |
| --- | --- |
| H1 `sosia mcp` goes around the model view | It answers through `forModel()` too |
| H2 a confirmed resume stays "not proven" | A yes stores "the owner said it", proof 2 |
| H3 a browser cannot read the key file | `sosia app` opens a page only the owner can read, with a code that works once |
| H4 who reads the resume | Code pulls the text; the owner's model suggests; by hand without a model |
| H5 nothing measures answers before the download | ap-13, with a result that stops the release |
| U1 "done" needed sides | Sides move ahead of the download |
| U2 a mirror loses every choice | `choices.db` survives imports; only facts and levels wait, and GigRadar keeps those |
| U3 drafts had no writer and tone no method | ap-12 |
| U4 everything starts "not sorted" | A side for a whole source, with one yes |
| U5 upgrade came after the format change | ap-10 opens step 3 |
| U6 GigRadar after the app | As suggestions, in a later story |
| V1 a side as a label or a limit | Both |
| P1 the app makes no resume | Right: resumes are GigRadar's |
| P2 no recordings without GigRadar | ap-09 takes a transcript file |

<figure data-placeholder="concept illustration: image generation unavailable">
</figure>
