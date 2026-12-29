# Structured outline: Sosia as an app

Built on [the design](design-discussion.md), [the layers](horizontal-plan.md) and [the slices](vertical-plan.md). Slices 1 to 3 are planned in full. Slices 4 to 6 are planned to the story and looked at again once slice 2 is in use. Each story file holds its own criteria; this page holds what several stories share.

## Part 1: Summary

We turn a command-line tool into a program anybody can download, fill with their own material and talk to, with the source behind every claim. It is built in the open under MIT.

### What the owner's answers changed

| Answer | Effect |
| --- | --- |
| Order is right | Slices stay: see, talk, fill, sides and drafts, hand out, neighbours |
| Online models are fine for now | No permission layer now. One function, `forModel()`, is the only way to a model, so so-19 can tighten it later |
| Facts are confirmed in GigRadar until Sosia is solid | Writing is refused on a mirror. Slice 3 is built for a twin that owns its records |
| Chats train the owner's own model | ap-18 keeps them here and puts only the owner's typed words in `writing.db` |
| Unsigned for now | ap-08 and ap-19 ship a page about the warnings |
| Resumes are GigRadar's | so-08 is parked; a resume is only something to read facts from |
| Open source as we go | ap-14 comes first and checks every later change |

### Strategy

The server is a thin layer over plain functions that already work from the command line. The window only calls the server. The model only calls the door. The owner's yes goes through one writer. Each slice can be used before the next one starts.

### Goals

- **Success:** first answer about one's own document within 10 minutes of the download; no made-up link accepted; no held piece out; no row lost in a restore.
- **Not goals:** resumes, accounts, hosting, a second twin, phones, voice, usage tracking.
- **Who says yes:** the owner, on the look (ap-01), on going public (before ap-08), and on each slice on their own twin.

## Part 2: The approach

### Slice 1: see it

**Goal:** a window on a twin, reading only. **Needs:** so-18.

1. **`scripts/check-public`** (ap-14): looks through tracked files for home folders, private network names, key shapes and private keys. `--history` looks through the past. Runs inside `scripts/verify`. It cannot know people's names; `SOSIA_PRIVATE_WORDS` may point to a list outside the repo.
2. **`src/home.ts`** (ap-15): the recording and waiting tables are made with the twin. Today only an import makes them, and opening a recording in an empty twin throws. An import keeps using GigRadar's own table definitions.
3. **`src/demo.ts`** (ap-15): a made-up twin with every kind of answer in it, in a folder of its own, as a mirror or its own. Always the same, so tests can count on it.
4. **`src/owner.ts`** (ap-11): the lists.
5. **`src/app/`** (ap-03): server, guard, start page.
6. **`web/`** (ap-16, ap-06): the frame, then the record screens, in the look accepted in ap-01.

#### Interfaces

```ts
// src/owner.ts: for the owner's eyes only; never in src/mcp.ts
type Page<T> = { items: T[]; next: string | null }
listFacts(db, { kind?, waiting?, text?, after?, limit? }): Page<FactRow>
listEvidence(db, { fact?, after?, limit? }): Page<EvidenceRow>
listRecordings(db, { held?, after?, limit? }): Page<RecordingRow>   // held: link, date, reason
readRecording(db, id, { show?: boolean }): Recording                // show: true gives held words
listWaiting(db, { after?, limit? }): Page<WaitingRow>
```

The routes of slices 1 to 3. A story adds its own and no other:

| Route | Answer | Story |
| --- | --- | --- |
| `GET /`, `/assets/*` | the window's files; no key, nothing private | ap-03, ap-16 |
| `POST /api/start` | `{ code }` once, for `{ key }`; no key yet | ap-03 |
| `GET /api/status` | mode, counts, last import, or `{ twin: null }` | ap-03 |
| `GET /api/find?q=`, `/api/open?link=`, `/api/prove?skill=` | as the door | ap-03 |
| `GET /api/search?q=&kind=&limit=` | `{ hits, meaning: { on, reason } }`: words first, then by meaning through Sosia's own instance; each hit has `found: "words" \| "meaning"` | so-04 |
| `GET /api/facts`, `/evidence`, `/recordings`, `/waiting` | a page | ap-03 |
| `GET /api/recordings/:id?show=1` | a whole recording; `show` for a held one | ap-03 |
| `GET, PUT /api/model`; `POST /api/model/try` | the setting, never the key; one test call | ap-04 |
| `POST /api/chat` | one `ChatEvent` as JSON per line | ap-05 |
| `GET /api/chats`, `GET, DELETE /api/chats/:id` | kept chats | ap-18 |
| `POST /api/backup`, `/api/restore` | the file, or what was restored | ap-10 |
| `POST /api/twin`; `POST, DELETE /api/demo` | make the twin; look at the demo and leave it | ap-02 |
| `POST /api/suggestions/{accept,refuse,take-back}` | what changed | ap-23 |
| `POST /api/documents`; `GET /api/documents/:id` | text and link of a document | ap-09 |
| `GET`, `PUT /api/intake`; `POST /api/intake/sync` | the folders read and never read; what one read took | so-09 |
| `POST /api/recordings/:id/{speaker,release,hold}` | what became searchable | ap-09 |
| `POST /api/documents/:id/read` | suggestions by the model | ap-21 |
| `GET /api/themes`, `GET /api/connections?of=&until=` | moments per theme; pairs with their reasons | ap-27 |
| `GET /api/hardly-shown` | strong and not shown; often said and not on file | ap-29 |
| `GET, POST /api/review` | the next questions; the read-back | so-05 |
| `GET, POST /api/interview`; `POST /api/interview/:id/{answer,pause,resume,take-back}` | the interview going or paused and past ones, read-only for GigRadar's; start at a depth; an answer or keep going, skip chapter, wrap up, with the next question and what waits; pause keeps the question now, resume asks it again; take-back undoes the last answer and asks its question again | so-24 |
| `GET, POST /api/sides`; `PUT, DELETE /api/sides/:id` | the sides view; add, change or remove a side | so-17 |
| `PUT /api/sides/sources`, `/api/sides/pieces`; `POST /api/sides/cross` | a side for a whole source or one piece; the owner's yes for another side; each answers with the sides view | so-17 |
| `POST /api/chat { side? }` | a chat in one side; it stays there | so-17 |

Every route but the first two needs the key in a header. Every route checks Host and Origin; a `GET` may come without an Origin, never with a foreign one. Errors are `{ error: { code, message } }`, with codes the window knows: `no_twin`, `newer_format`, `session_ended`, `held`, `not_found`, `mirror`, `busy`.

**How the window gets the key.** `sosia app` writes a page in a folder only the owner can read, with a code that works once, and opens it. The page sends the browser to `http://127.0.0.1:<port>/#<code>`. The window trades the code for the key and removes it from the address. The key stays in the tab's `sessionStorage`: a reload works, and closing the tab forgets it. In the desktop app the shell hands over the code. Some packaged browsers may not be able to read the page (not tried yet), so the command line also shows a code to type in.

#### Before going on

- Tests: guard (wrong Host, wrong Origin, no key, used code), paging without gaps, an import while the window is open.
- By hand: the owner opens their own twin and finds three things they remember.
- Could break unseen: a database handle that still points at the file an import replaced. So a request opens and closes the twin itself.

### Slice 2: talk to it

**Goal:** a question, an answer, and a source for each claim. **Needs:** slice 1.

1. **`src/model/config.ts`, `client.ts`, `fake.ts`** (ap-04): one model at a time: what is on this computer first (a signed-in `claude` in ap-24, Ollama, Heimdall in ap-25), then the owner's own key or address. A key sits in `model.json`.
2. **`src/model/for-model.ts`** (ap-05): takes what the door returned and keeps its answer (proven, unknown, level, counts), with passages that each have their own link. To do that, `open` gives every turn of a recording its link. Held pieces never get here. `src/mcp.ts` uses it too, or an agent would go around it.
3. **`src/model/chat.ts`** (ap-05): question, tools, stream, link check.
4. **`web/src/screens/Chat.tsx`** (ap-17): the answer, with passages beside claims.
5. **`src/app/chats.ts`** (ap-18): `chats.db`.

#### Interfaces

```ts
type Passage = { link: string; text: string; date: string | null; who: 'owner' | 'other' | 'document' }
type DoorResult = ReturnType<typeof find | typeof open | typeof prove | typeof status>
forModel(result: DoorResult): { answer?: ProveAnswer; status?: Status; passages: Passage[] }

type ChatEvent =
  | { kind: 'text'; text: string }
  | { kind: 'looked'; tool: 'find' | 'open' | 'prove' | 'status'; passages: Passage[] }
  | { kind: 'model'; model: string }  // which model answered, when the answer said so (ap-25)
  | { kind: 'claims'; claims: { text: string; links: string[]; good: boolean; why?: string }[] }
  | { kind: 'done' } | { kind: 'stopped' }
  | { kind: 'error'; code: 'no_model' | 'bad_key' | 'offline' | 'too_many' | 'model_not_running' }

type Conversation = { id: string; said: { by: 'owner' | 'model'; text: string; pasted?: boolean }[]; sent: string[] }  // sent: links
ask(db, client, conversation, { signal }): AsyncIterable<ChatEvent>
// POST /api/chat { id?, text, pasted }: the server keeps the conversation and its sent links
```

**How a claim is checked.** The model writes its links in the text. When the answer ends, also by a stop or an error, code splits it into sentences and looks at each link. A link is good when its passage was sent in this conversation. Every sentence without a good link is marked "not from your twin", because telling whether a sentence is about the owner is guesswork. The marking is quiet, so an answer that explains something stays readable. The app's own "not on file, you can add it" is not marked. While an answer is coming, it says "not checked yet".

**Going on with an old chat:** its passages are read again from the record. One that is held by now stays out.

**The model's key** belongs to one provider and address. Changing either drops it. An address on another computer must use https.

**What this does not check:** whether the passage says what the sentence says. The passage is shown beside it, and ap-13 counts how often it does not.

#### Before going on

- Tests, all with the scripted model: made-up links, an order hidden in a record, a planted held marker, stop in the middle, each failure code.
- By hand: the owner asks ten real questions, with the model they have.
- Could break unseen: a provider that words its failures differently. An unknown failure shows its own message, without the key.

### Slice 2, second row: the timeline and the map

**Goal:** the owner sees what keeps coming back in their life, what belongs together, and what has no proof yet. **Needs:** ap-11 and ap-06. It does not wait for the chat.

- **ap-27:** a moment is one source at one time. Pairs carry their reasons, each with a link. "Strong" is one written rule: proof 2 or more, confirmed, moments in at least 3 sources. Level, proof, last used and the yes stay four values.
- **ap-26, ap-28:** the timeline and the word map, each with a list that holds the same.
- **so-04:** search by meaning adds a fourth reason, "close in meaning", and is marked as such. The map works without it.

### Slice 3: fill it

**Goal:** somebody without GigRadar has a twin with proven skills. **Needs:** slice 2 for reading documents.

1. **`src/lock.ts`, `src/backup.ts`, `src/upgrade.ts`** (ap-10), before any change of format. A backup takes the whole folder but a short named list, so a new kind of file cannot be forgotten.
2. **First run** (ap-02): name, twin, next step.
3. **`src/record.ts`, with the `suggestions` and `documents` tables** (so-06): the only writer. Its buttons and `twin_suggest` come in ap-23.
4. **`src/material/`**: files to text, transcripts, and marking by hand (ap-09); suggestions by the owner's model (ap-21); a LinkedIn export (ap-22).
5. **`src/review.ts`** (so-05): the waiting list as short talks.

#### Interfaces

```sql
-- format 2
CREATE TABLE suggestions (
  id INTEGER PRIMARY KEY,
  from_source TEXT NOT NULL,      -- file, neighbour or chat
  what TEXT NOT NULL,             -- JSON, see Change
  passage TEXT NOT NULL,          -- the exact words it rests on
  place TEXT,                     -- page, line or turn
  fingerprint TEXT NOT NULL UNIQUE,
  state TEXT NOT NULL DEFAULT 'waiting',  -- waiting | yes | no
  undo TEXT,                      -- JSON: the rows as they were before the yes
  made_at TEXT NOT NULL, decided_at TEXT
);
CREATE TABLE documents (
  id INTEGER PRIMARY KEY, name TEXT NOT NULL, hash TEXT NOT NULL UNIQUE,
  file TEXT,                      -- under SOSIA_HOME/files; null for pasted text
  text TEXT NOT NULL, added_at TEXT NOT NULL
);                                -- opened by sosia:document/<id>#line=<n>
```

```ts
type Change =
  | { do: 'fact'; kind: CareerNodeKind; name: string; summary?: string; from?: string; to?: string }
  | { do: 'level'; kind: CareerNodeKind; name: string; level: Level }
  | { do: 'evidence'; kind: CareerNodeKind; name: string; stance: 'affirms' | 'denies' }
type NewSuggestion = { source: string; change: Change; passage: string; place?: string }
// fingerprint = sha256(source, change.do, careerNodeKey(kind, name), and for a level its value).
// The passage is left out, so other words for the same thing are still the same thing.

suggest(db, s: NewSuggestion): 'added' | 'seen' | 'refused'
accept(db, ids: number[], { change? }): { id: number; link: string }[]   // one transaction: fact, passage, "the owner said it", index
refuse(db, ids: number[]): void
takeBack(db, id: number): void
```

- `accept` refuses a mirror and takes the lock, so a yes cannot go into a file that a restore is replacing.
- The graph's own writes never clear a withdrawal. `record.ts` sets those columns itself and keeps the old rows in `undo`. So "yes again" after a withdrawal works, and so does taking a yes back.
- A yes on a disputed skill picks one source. The other still opens and no longer counts.
- A yes writes two pieces of evidence: the passage (proof 1) and the owner's own word with the date (proof 2). So a confirmed skill is proven.
- A "no" keeps its fingerprint, so the same thing does not come back.
- The passage must be in the document word for word, apart from spaces and line breaks. If not, the suggestion is dropped.

**Upgrade:** lock, copy the file, upgrade the copy, check it (`integrity_check`, row counts, the four reads), rename. The old file stays as a snapshot. If anything fails, the old one was never touched.

#### Before going on

- Tests: the index after a yes, a no and a take-back; an upgrade stopped at every step; ten made-up documents.
- By hand: the owner adds one paper of their own to a fresh second folder, not their mirror, and counts how many suggestions they keep. Below 70%, ap-21 is looked at again before slice 5.
- Could break unseen: PDF text in the wrong reading order. Two-column papers are in the test set.

### Slice 4: sides and drafts

- **so-17:** `choices.db`, keyed by link. A side belongs to a source; a piece may differ from its source. `forModel()` takes a side and leaves out pieces from others. A mirror can use it, because an import does not touch it.
- **ap-12:** a draft is written for a side. Two checks: claims (names, numbers and statements need a link) and tone (plain rules, then the owner's model against the side's own rules). "I mean it" switches off the second only.
- **To decide in slice 4:** whether a side's rules are written by the owner or first suggested from their writing.

### Slice 5: hand it out

- **so-16:** forget reaches every file, chats and training included, and leaves a fingerprint so that it stays out.
- **ap-13:** forty questions, a real model, and three results that stop a release.
- **so-14** (done): a manifest on the GitHub release, our own update key, looking and checking.
- **ap-08, ap-19:** Tauri shell and Node inside. The repo must be public by then.
- **ap-20:** installing an update: a snapshot first, back if it does not start. It comes after ap-08, because before that there is nothing to install.

### Slice 6: neighbours

- **so-03:** private, may be described, or public, per piece or source.
- **ap-07:** a name, a token, a switch.
- **so-13:** what the two need from the door, and test results as a new kind of evidence (format 3).
- **so-21, so-22:** the Cardea and the Suada side, each in its own repo, behind a setting that is off.

### Slice 7: ask my twin

- **ap-30:** a new file, `public.db`, with only what the owner marked public. A mistake in the website cannot reach what is not in the file.
- **ap-31:** the page and its server. First person, the owner's voice, labelled as a digital twin. Questions about the owner only. What is not on file waits for the owner. An API key, a Heimdall API lane or a local model, never the owner's signed-in `claude`.
- **ap-32:** sixty conversations try to break it. No passed run, no website.
- **ap-29** (slice 3) comes from the same wish: what the owner is strong in and does not show. GigRadar may ask for it.

## Part 3: How it is checked

| Slice | By code | By a person |
| --- | --- | --- |
| 1 | vitest: reads, guard, import while open. Playwright and axe: every screen, keyboard only, light and dark | The owner picks the look, then uses it on their own twin |
| 2 | vitest with a scripted model. Playwright: from claim to passage | The owner asks ten questions with the model they have |
| 3 | vitest: upgrade, restore, writer, ten documents. Playwright: first run to a proven skill | The owner adds one real document |
| 4 | vitest: twenty drafts, a marker from another side | The owner sends one real draft and one goblin |
| 5 | A good, a broken and a tampered release; `scripts/check-answers` | Installs on clean Linux, macOS and later Windows machines |
| 6 | Contract tests with two made-up neighbours | One real call through Cardea |

| Promise | Test | Story |
| --- | --- | --- |
| Held words stay in | A marker in every field, every way out | so-18, ap-05, so-16 |
| Nothing is true without a yes | Every read before and after a suggestion | so-06 |
| A yes is never lost | A yes during a restore | so-06, ap-10 |
| Unknown is never "no" | Ask for something not on file, in the window and the chat | ap-06, ap-05 |
| Only this computer | Wrong Host, Origin, key, other address | ap-03 |
| Works by keyboard and screen reader | Playwright and axe, then once by hand with a screen reader per slice | ap-16 and later screens |
| Nothing private in the repo | `scripts/check-public` | ap-14 |

**Not checked, and why:**
- Whether a real model tells the truth, in every pull request: it costs money and varies. ap-13 does it before a release.
- Load: one owner, one twin.
- Safari on a Mac before slice 5: the shell uses the Mac's own web engine, so ap-08 checks it there.

## Part 3b: Across all slices

- **Errors:** functions throw errors with a code; the server turns them into answers; the window has one text per code. No key, path or record text in an error.
- **Formats:** `twin.db` goes to 2 in slice 3. `choices.db` and `chats.db` carry their own number. An app that meets a newer format says so and changes nothing.
- **Going back:** slices 1 and 2 change no record, so going back means the older version. From slice 3 the snapshot is the way back.
- **Speed:** lists come in pages of 50. A search on a twin of 100,000 passages should stay under 200 ms; ap-06 measures it on a made-up one.
- **Docs:** each story names its docs. README pictures come from the made-up twin.
- **New ways in:** a server on this computer (guard), a model's answer (no writing tools, shown as text), a file somebody else made (read by code, suggestions only), an update (signed). Each has a test.
- **Dependencies:** new ones are named in the story that adds them, with a licence that fits MIT. Tools used only for development may also be MPL-2.0.

## Part 4: Files

**New**

| Where | What | Story |
| --- | --- | --- |
| `scripts/check-public`, `CONTRIBUTING.md`, `SECURITY.md`, `docs/going-public.md` | Ready for the public | ap-14 |
| `src/demo.ts` | The made-up twin | ap-15 |
| `.pHive/brand/`, `.pHive/design/`, `web/src/tokens.css` | The look | ap-01 |
| `src/owner.ts` | The owner's reads | ap-11 |
| `src/app/{server,guard,launch,parent}.ts` | The local server | ap-03 |
| `web/` | The window | ap-16, ap-06 |
| `src/model/{config,client,fake}.ts` | The model setting | ap-04 |
| `src/model/{for-model,chat}.ts` | The chat | ap-05 |
| `src/model/{on-this-computer,claude-here}.ts` | Models that need no key | ap-04, ap-24 |
| `src/app/chats.ts` | Kept chats | ap-18 |
| `src/{lock,backup,upgrade}.ts` | Safety for the only copy | ap-10 |
| `src/record.ts` | The only writer | so-06 |
| `src/material/{read,suggest,linkedin}.ts` | Reading documents | ap-09, ap-21, ap-22 |
| `src/index-recordings.ts` | Turns, holds and index, shared by import and ap-09 | ap-09 |
| `src/review.ts` | Review by talking | so-05 |
| `src/{choices,sides}.ts`, `src/draft/{tone,claims}.ts` | Sides and drafts | so-17, ap-12 |
| `src/forget.ts`, `src/app/update.ts`, `scripts/{check-answers,release,package}`, `desktop/` | Handing it out | slice 5 |
| `src/{neighbours,for-others}.ts` | Neighbours | slice 6 |

**Changed**

| File | Change | Story |
| --- | --- | --- |
| `src/home.ts` | All tables from the start; later formats 2 and 3 | ap-15, so-06, so-13 |
| `src/import-gigradar.ts` | Uses the lock and the shared index code | ap-10, ap-09 |
| `src/twin.ts` | `prove` leaves the wording to the caller; every turn has its link; documents and any recording open | ap-05, ap-09 |
| `src/mcp.ts` | Answers through `forModel()`; `twin_suggest`; names | ap-05, ap-23, ap-07 |
| `src/app/server.ts` | The routes in the table above | each screen's story |
| `src/writing.ts` | Takes words typed in Sosia as the owner's own | ap-18 |
| `src/recordings.ts` | Takes a transcript file | ap-09 |
| `src/cli.ts` | `demo`, `app`, `backup`, `restore`, `forget` | several |
| `scripts/verify`, `package.json` | Window build and tests, public check | ap-14, ap-16 |

**Used, not changed:** `src/graph/`. A bug found there is fixed in GigRadar too.

## Part 5: Risks

| # | Risk | How bad | How likely | What we do | Where |
| --- | --- | --- | --- | --- | --- |
| 1 | A fluent answer its source does not back | high | high | Passage beside the claim; counted before each release | ap-17, ap-13 |
| 2 | Suggestions so weak that nobody goes on | high | medium | Word-for-word passage, repeats grouped, best first; measured on a real paper | ap-21, so-05 |
| 3 | An upgrade harms the only copy | high | low | Work on a copy, check, rename, keep the old one | ap-10 |
| 4 | Private words in the public repo or its past | high | low | The check, a look through the history, the owner's own look | ap-14 |
| 5 | A web page reaches the server | high | low | One guard on every route, tested per route | ap-03 |
| 6 | People stop at the "unknown developer" warning | medium | high | A page with pictures; pay for signing when it matters | ap-08 |
| 7 | Two screens' stories change the same files | medium | medium | Shared parts are made once in ap-16; one story at a time per screen | slices 1 to 4 |
| 8 | vulcan#64 is late | medium | medium | Suada's update script | so-14 |

**Risk 1 in detail.** The first defence is that the model only sees passages with links. The second is that code, not the model, decides which links are good. The third is the reader, who has the passage next to the sentence. The fourth is ap-13. What stays: a true passage read wrongly. We say so in the README.

**Risk 3 in detail.** The old file is never opened for writing during an upgrade. A test stops the upgrade after every step and checks that the old twin still answers.

**Risk 4 in detail.** Once public, always public. So the history is looked through in ap-14, long before the day, while it can still be fixed quietly.

## Part 6: What needs what

```mermaid
graph TD
  accTitle: Stories and what they need
  accDescr: Arrows point from a story to the stories that wait for it, from the fixed door to the download and the neighbours
  so18[so-18 door fixed] --> ap15[ap-15 made-up twin] --> ap11[ap-11 owner's reads] --> ap03[ap-03 server] --> ap16[ap-16 window]
  ap01[ap-01 look] --> ap16 --> ap06[ap-06 every record]
  ap16 --> ap04[ap-04 model] --> ap05[ap-05 engine] --> ap24[ap-24 claude here]
  ap05 --> ap25[ap-25 Heimdall]
  ap05 --> ap17[ap-17 chat] --> ap18[ap-18 chats kept]
  ap06 --> ap17
  ap18 --> ap10[ap-10 backup] --> ap02[ap-02 first run] --> so06[so-06 one writer] --> ap23[ap-23 say yes] --> ap09[ap-09 documents] --> ap21[ap-21 model reads] --> so05[so-05 review]
  ap06 --> ap23
  ap04 --> ap21
  ap09 --> ap22[ap-22 LinkedIn]
  ap17 --> so05
  ap17 --> so17[so-17 sides] --> ap12[ap-12 drafts] --> ap13[ap-13 answer check]
  ap10 --> so14[so-14 updates]
  ap14[ap-14 public checks] --> so14
  ap09 --> so16[so-16 forget]
  ap18 --> so16
  so17 --> so16
  so14 --> ap08[ap-08 Linux and macOS] --> ap19[ap-19 Windows]
  ap08 --> ap20[ap-20 updates install]
  so05 --> ap08
  so16 --> ap08
  ap13 --> ap08
  ap02 --> ap08
  so17 --> so03[so-03 who may see] --> ap07[ap-07 neighbours] --> so13[so-13 what they need] --> so21[so-21 Cardea]
  so13 --> so22[so-22 Suada]
  ap23 --> so13
  ap11 --> ap27[ap-27 connections] --> ap26[ap-26 timeline]
  ap27 --> ap28[ap-28 map] --> ap29[ap-29 hardly shown]
  ap06 --> ap26
  ap06 --> ap28
  ap22 --> ap29
  ap23 --> ap29
  so03 --> ap30[ap-30 public copy] --> ap31[ap-31 ask my twin] --> ap32[ap-32 attack it]
  so16 --> ap30
  ap12 --> ap31
  ap13 --> ap31
```

**From outside:** React and Vite; the `ai` package with its Anthropic, OpenAI, Google and OpenAI-compatible providers; `pdfjs-dist` for PDF and `mammoth` for Word; Playwright and axe for tests; Tauri 2 in slice 5. If a model provider is down, the chat says so and the rest works.

**Waiting for the owner:** making the repo public (before ap-08); what is public and what they offer (before ap-31 goes online).

## Part 7: Testing this plan

### Why won't this work?

1. **The chat is no better than asking Claude with the files attached.** *Sign:* the owner stops opening it after a week. *Our answer:* what it adds is the source beside each claim, and "not on file" instead of a guess. If that is not worth it after slice 2, we stop and think again before slice 3.
2. **Nobody gets past filling it.** *Sign:* less than 70% of suggestions kept, or a review left half way. *Our answer:* so-05 asks about eight things at once. If it still fails, recordings come first, because they are useful without a yes.
3. **The owner has two places to confirm things.** *Sign:* facts said yes to in a Sosia that is only a mirror. *Our answer:* the mirror refuses, and says where to go. It stays a nuisance until the switch.
4. **The screens get built before the look is settled.** *Sign:* ap-16 waits, or gets redone. *Our answer:* ap-01 starts first and next to the server work, which needs no look.
5. **Many small stories by agents fit badly together.** *Sign:* the same button made twice. *Our answer:* shared parts in ap-16, contracts on this page, one owner try-out per slice.

### What do we assume?

| Assumption | State |
| --- | --- |
| Reading works on the mirror, so slice 1 is useful at once | **Checked** in the code |
| Online models may read what the twin holds | **Checked**: the owner's answer 2 |
| The owner's signed-in `claude` can answer for the twin | **Checked** by trying it, and in Anthropic's terms: an app may not offer a Claude sign-in, but the owner may use their own unchanged command. Their advice to products is to use keys, so keys stay a full choice |
| Suada's shell and packaging can be reused | **Checked** in its code; Windows is not |
| `node:sqlite` is stable enough | **Assumed**: the app ships its own Node |
| A browser opens the start page in the same profile the owner uses | **Assumed**: ap-03 tries it on Linux and macOS |
| Models find good facts in papers and resumes | **Risky**: if wrong, marking by hand (ap-09) stays, and ap-21 goes |
| Strangers will open an unsigned app | **Risky**: if wrong, signing moves up |

### What is the simplest version?

- **Must have:** slices 1 and 2. That is the twin the owner already has, with a chat and sources.
- **Should have:** slice 3, or nobody without GigRadar can use it. Then so-16, so-14 and ap-08, so that somebody can.
- **Could go:** ap-19 Windows, ap-12's model reading (plain rules stay), ap-22 LinkedIn, so-21 and so-22.

### What will we wish we had thought of?

- **Adding GigRadar to a twin already filled by hand.** Not planned as a story. Its records would come in as suggestions.
- **Two computers.** Backup and restore move a twin; they do not keep two alike.
- **Other people's words.** They go to an online model today when a recording is opened in the chat. The owner accepted that; a stranger may not know. The settings screen says it, and so-19 changes it.
- **Languages.** The word lists for held recordings and tone are English.

### Where do we do too much?

- **Four kinds of model:** three would do, but the fourth (any address) is what makes local models possible, and it is one more line in the same package.
- **Two stories for the chat, two for the window:** kept, because one pull request per story has to stay readable.
- **`choices.db` as its own file:** kept. In `twin.db`, each import would wipe it.
- **No plugin system, no themes, no settings nobody asked for.**

## Part 8: What needs a yes

The owner said yes to all on 2026-12-28, with number 5 changed.

1. **[Approach]** The server is a thin layer on this computer, with a browser window first and a desktop shell in slice 5. *Instead of* starting with the shell. Reason: usable sooner, same parts later.
2. **[Scope]** Slices 1 to 3 are built from this page. 4 to 6 are looked at again after slice 2.
3. **[Risk]** Everything not held may go to the online model the owner picks, other people's words included, until so-19.
4. **[Risk]** A link proves where a claim comes from, not that it is right. The app shows both and counts the misses before each release.
5. **[Changed by the owner]** The chat uses whatever the owner has: a signed-in `claude`, Ollama, Heimdall, or their own key. Nobody has to get a key.
6. **[Trade]** Unsigned downloads, with a warning on each system.

## Part 9: The two epics

| Slice | `sosia-app` | `twin-of-its-own` |
| --- | --- | --- |
| 0 | | so-18 |
| 1 | ap-14, ap-15, ap-01, ap-11, ap-03, ap-16, ap-06 | |
| 2 | ap-04, ap-05, ap-24, ap-25, ap-17, ap-18 | |
| 3 | ap-10, ap-02, ap-23, ap-09, ap-21, ap-22 | so-06, so-05 |
| 4 | ap-12 | so-17 |
| 5 | ap-13, ap-08, ap-20, ap-19 | so-16, so-14 |
| 6 | ap-07 | so-03, so-13, so-21, so-22 |
| Beside | | so-07 (done, setting off), so-04, so-09, so-10, so-11, so-12, so-15 |
| Later | | so-19, so-20 |
| Parked | | so-08 |

- **Shared:** `twin.db` is written by the import and by `src/record.ts`, and by nothing else. `choices.db` by `src/choices.ts`. `writing.db` by `src/writing.ts`.
- **Handed over:** so-18 before slice 1, but for ap-14 and ap-01, which need nothing; pull request 2 (`writing.db`) before so-18; ap-10 before so-06; ap-09's document reader before so-09; ap-10's lock and upgrade before so-15.

## What the review found

An independent review read this plan against the code and found 20 things. All are worked in. The ones that changed the plan:

- **Screens could not have loaded:** the guard asked a key for the window's own files.
- **A yes after a withdrawal did nothing:** the graph never clears it. The writer now does.
- **Added documents had no record and no link.** They have a table and a `sosia:document` link.
- **A held recording could never be released** without GigRadar. ap-09 lets the owner name the speaker or release it.
- **A short paste would have trained the owner's voice.** The window now says when something was pasted.
- **Four stories were too big.** They were split: ap-20 to ap-23, so-21 and so-22.
