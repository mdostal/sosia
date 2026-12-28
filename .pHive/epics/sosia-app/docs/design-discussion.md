# Design discussion: the rest of Sosia

Covers the app (`sosia-app`) and how the open stories of `twin-of-its-own` fit around it. Third draft: after a review against the code and a [grill](grill-record.md). Section 9 answers each grill finding.

**North star.** Goal: a twin that can prove what it says. Audience: the one owner, and programs that ask on their behalf. Scale: one owner and one twin per install. Pain: GigRadar still owns the records; search misses meaning; a review backlog.

## 1. What are we doing?

Turning Sosia from a command-line tool into a program anybody can download: install it, make your twin, talk to it. The chat is the owner, a model the owner picks, and the twin. Everything the twin holds can be seen. It runs without GigRadar, Pantheon or an account. GigRadar, Cardea and Suada can connect, and none is needed.

Done means: on a clean computer without Node, somebody installs Sosia, puts in a resume, confirms a few skills, asks "what do I know about Python, and what shows it?", gets an answer whose every claim opens its source, has a work message checked for tone, and can back it all up.

Not here: accounts, hosting, a second twin, a phone app.

## 2. What I found

- **The door leaks today** ([sosia issue](https://github.com/mdostal/sosia/issues/4)). Evidence can carry words from a held recording, and a withdrawn skill still says "proven". This is fixed before anything is built on it.
- **The door answers questions but cannot list.** The app needs lists, whole recordings, held items and what waits. None exist.
- **There is no way to write.** The graph has the writes (`src/graph/store.ts`), but search does not follow them, and used as they are they would let a suggestion turn into proof.
- **An empty twin is half made.** Opening a recording link in one throws, because only the import creates that table.
- **The first plan forgot the filling.** ap-02 makes an empty twin and no story puts anything in it without GigRadar. Nor did any story let the owner say yes in the app.
- **A mirror cannot remember an answer.** Each import replaces the file, and GigRadar owns the records until so-15.
- Suada gives us the shell, the packaging for Linux and macOS, and the "stop with the parent" guard. Its model code has no tools and no local models, and its page check covers only some routes, so those two are patterns, not parts.

## 3. Proposed approach

Seven steps. After each one the product works.

**Step 0. Keep the promises.** so-18 *(new)* fixes the leaks above.

**Step 1. See it.** The owner opens a window on the twin that exists today.
- ap-01 look and first screens, ap-11 owner's reads *(new)*, ap-03 local app, ap-06 every record in view.
- Works on the mirror, so it is useful on day one. No model, no writing.
- `src/app/` holds the server: Node's own `http`, a few routes. `web/` holds the screens: React and Vite, built to plain files.
- `src/owner.ts` holds the reads for the owner's own eyes: lists, a whole recording, a held piece after a deliberate "show". They are never offered to a model or a neighbour.
- The twin is opened per request, as the MCP server does, so an import is seen at once. The window says when it happened.

**Step 2. Talk to it.**
- so-03 who may see, ap-04 the owner's model, ap-05 chat.
- **Choices only Sosia knows live in their own file**, `choices.db`, by link: who may see a piece, local only, its side, forgotten. An import does not touch it, and links survive an import, so these work before the switch.
- A model sees the twin through one function, `forModel()`: a fixed list of fields, each passage with its own link. What is not on the list does not go. Held pieces, titles of held recordings, web addresses and other people's words are not on it.
- Providers: Anthropic, OpenAI, Google with the owner's key, or a local server (Ollama, LM Studio). The key sits in a file outside the twin, never in backups or logs.
- **"Local" is proven, not assumed.** A model counts as online unless its address is this computer and the owner says it runs here. The yes belongs to one provider, address and model; change any and it is asked again.
- No "sign in with Claude": Anthropic does not allow it in other people's apps. Owners with a Claude plan connect Claude's own app to `sosia mcp`; one screen shows how. `sosia mcp` then answers through the same `forModel()`, after its own yes. Today it returns everything.
- The model has read tools only. An order hidden in a record has nothing to use.
- Code, not the model, checks links: a link counts only when its text was sent in this conversation. A claim without one is shown as "not from your twin".
- Under each answer: what was sent, and to whom.

**Step 3. Fill it and say yes.**
- ap-10 back up, move and upgrade *(new)*, ap-02 a twin of your own, so-06 suggest, ap-09 bring your material *(new)*, so-05 review by talking.
- Backup and upgrade come first, because an own twin is the only copy and this step brings format 2.
- Suggestions live in **their own table**, outside the facts and the search, until the yes. Then one function, `src/record.ts`, writes the fact and the index together.
- **A yes is also proof.** Saying yes to "Python, from your resume" stores "the owner said it" (proof 2) with the date. Without that, a new owner would confirm everything and still hear "not proven yet".
- Material to start with: a resume (PDF, Word, text), a LinkedIn export, a transcript file, pasted text, and answers typed in the app.
- Code pulls the text out. The owner's model turns it into suggestions, after a yes that says the whole document goes to it. Without a model, the LinkedIn export still works, and the owner picks lines from the rest by hand.
- In a mirror this step is off, and the app says "GigRadar owns this; change it there".

**Step 4. Sides and drafts.**
- so-17 sides, ap-12 drafts and the tone check *(new)*.
- A side is a limit and a tone. Skills cross. A piece crosses only with the owner's yes. When the only proof of a skill sits in another side, the answer says "shown in another side" and does not name the piece.
- Sides are given to a whole source at once: "everything from GigRadar is work", one yes. Single pieces can be moved. What has no side stays out of drafts.
- The owner asks for a draft in the chat and picks the side. Names, numbers and claims about the owner need a link. A joke or a goblin does not.
- The tone check has two halves: plain rules (length, words this side avoids) and the owner's model reading the draft against the side's own written rules. It says what and why, and changes nothing. A set of made-up drafts, good and bad, tests it.
- **"I mean it"** switches off the tone check for that draft. The checks on facts and private pieces stay on.

**Step 5. Hand it out.**
- so-16 forget, ap-13 answer check *(new)*, so-14 updates, ap-08 packages.
- The answer check asks a made-up twin 40 questions. The download does not go out when a held piece gets out, when a made-up link is accepted, or when more than 2 answers claim something their source does not say.
- Linux and macOS first with a Tauri shell like Suada's, then Windows.

**Step 6. Neighbours.**
- ap-07 links, so-13 Cardea and Suada. GigRadar comes through so-07.

**Beside this, on its own track:** so-04 search by meaning, so-07 to so-09 and so-15 (moving out of GigRadar), so-10 to so-12 (checks and the voice model). They share `twin.ts` and `home.ts` with the app, so one story at a time touches those files. so-16 waited for so-09 on this track; it now waits for ap-09.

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

- **High: private things go to an online model.** One function decides what goes, and a test plants a marker in every other field.
- **High: the model sounds right and is wrong.** A valid link does not prove the sentence. The app shows the passage next to the claim, and so-10 measures how often they disagree. I cannot promise zero.
- **High: an empty twin is boring.** If the first ten minutes give nothing back, nobody returns. ap-09 decides this, and it is the least known part.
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

## 6. Open questions

1. **Order: see it, talk, fill, sides and drafts, hand out, neighbours?** It serves you first, on the twin you have. The other way is to fill first, for strangers. *I recommend this order.*
2. **What may go to an online model?** (a) Everything the model view allows, after one yes per provider, with a "local only" mark for single pieces. (b) Ask for each piece. (c) Local models only. *I recommend (a).*
3. **Confirming facts and levels before the switch.** GigRadar owns them, so a yes given in Sosia would be lost at the next import. Sides, local only and who may see are Sosia's own and work now. *I recommend leaving facts and levels in GigRadar until so-15.* The other way is a file of answers replayed after each import, which means two places decide.
4. **Is the chat kept?** *I recommend yes, on your computer, in its own file, with a delete button, left out of backups unless you add it, and never searched or trained on.*
5. **Which computers first?** *I recommend Linux and macOS, then Windows.* A download without warnings needs a paid Apple account, and signing for Windows.
6. **Does the app make resumes by itself?** It is the first use Sosia is for, and today it depends on moving GigRadar's builder (so-08). *I recommend yes, right after the first download.* The first download then answers and drafts, but makes no resume.
7. **Version for the app?** `major`, `minor`, `patch` or `none`. *I recommend `minor`: 0.1 to 0.2.*
8. **Keep the generated HTML copies of the plan in the repo?** `committed`, `transient` or `commit-docs-only`. *I recommend `transient`.*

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
    Unknowns: 8

    RECOMMENDATION: Needs structured outline
    RATIONALE: large as a whole. Outline steps 0 to 2 in full now; steps 3 to 6 get their detail when step 2 is in use.

## 9. What the grill found, and the answer

| Finding | Answer |
| --- | --- |
| H1 `sosia mcp` goes around the model view | It answers through `forModel()` too, after its own yes |
| H2 a confirmed resume stays "not proven" | A yes stores "the owner said it", proof 2 |
| H3 a browser cannot read the key file | `sosia app` opens a page only the owner can read, with a code that works once |
| H4 who reads the resume | Code pulls the text; the owner's model suggests, after a yes; by hand without a model |
| H5 nothing measures answers before the download | ap-13, with a result that stops the release |
| U1 "done" needed sides | Sides move ahead of the download |
| U2 a mirror loses every choice | `choices.db` survives imports; only facts and levels wait |
| U3 drafts had no writer and tone no method | ap-12 |
| U4 everything starts "not sorted" | A side for a whole source, with one yes |
| U5 upgrade came after the format change | ap-10 opens step 3 |
| U6 GigRadar after the app | As suggestions, in a later story |
| V1 a side as a label or a limit | Both |
| P1 the app makes no resume | Question 6 |
| P2 no recordings without GigRadar | ap-09 takes a transcript file |
