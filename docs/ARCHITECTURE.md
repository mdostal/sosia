# Architecture

## What Sosia is for

A working model of one person: their data, what they know, how it hangs together, and how they say it. Answered for truthfully, with proof. The uses, in order:

1. **Answers with evidence.** Ask what the owner knows or did; every claim that comes back opens its source.
2. **The other tools know the owner.** An assistant can answer a call, a learning tool can see what is missing.
3. **The owner knows themselves.** What keeps coming back, what belongs together, what is strong and hardly shown.
4. **Sounding like the owner.** Drafts that need less rewriting, and later a twin that visitors of the owner's website can ask.

Making resumes is not one of them. GigRadar does that, and may ask Sosia for the facts.

## One owner, one twin

An install holds one twin, and a twin has one owner. There is never a second one, and nothing in Sosia knows about accounts or sign-in.

If Sosia is ever hosted, that is **another product** that wraps this one: it signs a person in and runs a separate Sosia for them, with its own folder, files and keys. Sosia does not change for it.

### Sides *(built, so-17)*

People keep parts of their life apart: work, a hobby, private life. Those are **sides** of the same twin, not twins.

- **Skills cross.** What the owner can do is one record. Work can use what a hobby taught them. When the proof of a skill sits in another side, the answer says "Its proof is in another side of your life." and names no piece.
- **Material does not cross by itself.** A piece belongs to the side it came from. Using it in another needs the owner's yes, and the link shows where it came from.
- **Each side has a tone.** The owner writes its rules; the chat gives them to the model below Sosia's own rules, which they never override. A check says when a draft does not fit the side (too long, too flowery, too playful); see *Drafts and tone* below.
- **The owner may do it on purpose.** A bug report told as a goblin hunt is right when the owner says so. The check speaks up; it never decides.

**Where sides live.** In `choices.db` beside `twin.db` (`src/choices.ts`; app id `SOSC`, file `0600`). It holds the sides, a side per whole source, a side per piece and the owner's yes per piece and side, all **by link** (`sosia:fact/N`, `sosia:evidence/N`, `sosia:recording/N#turn=k`). Nothing is written into `twin.db`, so sides work on a mirror and outlive an import. There is never a second `twin.db`.

**Which side a piece is in** (`src/sides.ts`): its own side first, then its source's side. A source is a kind of piece (recordings, facts, LinkedIn, documents, answers, what the owner told Sosia, websites, repositories) or, on a mirror, everything from GigRadar. A source's side holds for old and new pieces alike, so the next import lands in it. A piece with no side waits: it stays out of every side, and the app says how many wait.

**A side is a limit on `forModel()`.** `forModel(call, sideLimit(...))` keeps a passage when its piece is in that side, or the owner said yes to it there. Skills (skills, methods, concepts) are always in. A chat asks from one side or from all of the owner's life, and stays in the side it started in. For the Claude command, the chat starts `sosia mcp --side ID`. Each tool call reads the choices again and refuses a missing side. Standalone `sosia mcp` without a side still covers the whole twin; `sosia mcp --for-others` answers somebody else (so-03, below).

**A piece that changes behind its link.** Each choice keeps a print of the piece's words. When an import changes them, the stricter choice wins: neither its own side nor any yes counts any more, so the piece stays out of every side (a source's side does not take it over), and the Sides screen shows it under "Look again" until the owner chooses again.

**Routes.** `GET, POST /api/sides`; `PUT, DELETE /api/sides/:id`; `PUT /api/sides/sources`; `PUT /api/sides/pieces`; `POST /api/sides/cross`. The twin is only read; `choices.db` is the only thing they write. The window has the Sides screen at `#/sides`, a "Your sides" part in Settings and a side picker in Talk.

### Drafts and tone *(built, ap-12)*

The owner asks for a draft in the chat (`POST /api/chat` with `draft: true`) and picks its side. Sosia writes it in that side's tone and never sends it anywhere: the owner copies it. No resumes or cover letters: GigRadar makes those.

- **Links** (`src/draft/claims.ts`). A sentence with a number, a name or a claim about something the owner did needs a link; a joke or a story does not. A link is good only when the twin holds it in this side and the number in the sentence is in its words. A piece from another side without the owner's yes, or one that waits for a side, is marked and its words never reach the model or the answer. "I mean it" never switches this off.
- **Tone** (`src/draft/tone.ts`). Plain rules first, from the side's tone lines: `At most N words.`, `At most N words a sentence.`, `Avoid: a, b, c` (also `Words to avoid:` and `Never say:`). Then, when a model is chosen, the owner's model reads the draft against the side's written rules and names sentences that do not fit; the draft goes to it as material, never as instructions, and a sentence it names that is not in the draft is dropped. One remark per sentence, with every reason it does not fit, so one sentence that breaks several rules takes one place. At most three remarks, worst first (avoided words, length, the reading, long sentences), and how many more. With no model only the plain rules run.
- **I mean it** switches the tone check off for that one draft. Nothing changes the draft: the check speaks up; it never rewrites.
- **`POST /api/drafts/check`** takes `{ text, side?, meanIt? }` and answers `{ draft, claims, tone }`, with the draft as it came. It only reads the twin and `choices.db`. The Talk screen has "A draft" beside Ask, then "Check it", "I mean it" and "Copy the message" under the draft, and "Check a draft you wrote" for a pasted one, which works with no model.


## The app

Sosia is to be a program anybody can download: install it, make your twin, talk to it. It needs no GigRadar, no Pantheon and no account.

- **A chat** between the owner, a language model the owner chooses, and the twin. The model only gets what the door returns, and every claim carries a link that opens.
- **Everything can be seen.** Facts, evidence, recordings, what is held and what waits for a yes.
- **The store stays on the machine.** The model is whatever the owner has: a signed-in `claude` command, a local model, Heimdall, or their own key. It may be an online one. The settings say that what the twin finds is sent to it, and each answer shows what was sent. Held pieces never are. A way to lock down what may leave comes later (so-19).
- **Chats are kept here.** Only when the owner asks another question in a kept chat are its earlier turns sent to a model. The owner's own typed words join their writing, to train their own model.
- **A timeline and a map.** What the owner did and what came up, by year; and their skills as words, bigger when they come up more, joined when they meet. Each connection says why. It is counted from the record, and nothing becomes true by being counted.
- **Links are optional.** GigRadar, Cardea, Suada and others connect through adapters, and one page shows what each may read.

The stories are in `.pHive/epics/sosia-app/`.

### The download *(built, ap-08)*

A Tauri 2 shell (`desktop/`) around the same server, after Suada's. It is a window and nothing else: everything Sosia does stays in the Node program.

- **Start.** The shell runs `node <resources>/server/src/cli.ts app` with the Node 24 inside the package (`externalBin`), `SOSIA_DESKTOP=1` and `SOSIA_PARENT_PID`. The shell supplies the executable and configuration paths. The server uses `SOSIA_HOME`, then a validated desktop selection, then the command line default. The authenticated desktop routes only accept a folder from the native chooser. A change rotates the session and leaves in-flight requests on the previous folder. The desktop config holds the path and background flag. Login uses XDG autostart or a per-user LaunchAgent. The server's log goes to the app's log folder, not the twin's.
- **The address** (`src/app/desktop.ts`). In desktop mode `sosia app` writes no start page and opens no browser. It listens on a port of its own choosing and writes one line, `SOSIA_DESKTOP_READY http://127.0.0.1:<port>/#<code>`, to the pipe only the shell reads. The shell takes only a loopback address and opens its window there; the window trades the one-time code for the key as it does in a browser.
- **Stop.** With background running enabled and a tray available, close hides the window. Otherwise closing the window or choosing Quit sends SIGTERM, then a kill after 0.7 s. In desktop mode the server also exits on its own half a second after it was told to stop, even with a connection still open. A shell that dies without exiting (a crash, SIGKILL) leaves nothing either: on Linux the kernel sends the server SIGTERM (`PR_SET_PDEATHSIG`), and everywhere the server checks `SOSIA_PARENT_PID` every 250 ms (`src/app/parent.ts`).
- **The package** (`scripts/package-check.ts`). The server is exactly what `npm pack` takes, plus the window's built files and the production `node_modules` without their tests. `scripts/package` builds an AppImage and a `.deb` on Linux and a `.app` on macOS, opens each one and refuses a package that holds `.pHive`, `.claude`, git, tests, training data, a database, a build file, or the path of the folder or home it was built on. The `.deb` has no install or removal scripts. Then it starts the packaged program with no Node on PATH and a made-up home, opens first run, kills the shell, and checks the server is gone a second later. The AppImage's start script points libraries, Python and GTK at its own mounted folder; that is for the window only, so the shell takes it out again for the server and everything else it starts (`outside` in `desktop/src/integration.rs`).
- **Unsigned.** No paid signing account. macOS gets the free ad-hoc signature (`signingIdentity: "-"`) it needs to start the app at all; `docs/install.md` says what each warning looks like and how to open the app anyway. Windows (ap-19) ships a portable ZIP with the shell, Node and server together. Installing updates is ap-20.
- **Windows privacy.** Before writing private data, `src/private-folder.ts` sets a protected inheritable DACL for the current user SID on an empty folder and checks the result. Existing trees must already be private and free of reparse points. The browser start page, restore staging and the previous twin use separate private folders. For a mirror replacement Windows releases the SQLite handle after checking ownership, keeping the folder lock through bounded sharing retries. The old file is never deleted to make a rename succeed.

### First run *(built, ap-02)*

`src/first-run.ts`. With no twin, `/api/status` says so, and the window shows First run (`web/src/screens/FirstRun.tsx`): it asks only the name the owner's documents use (at most 120 characters, with at least one letter).

- **`POST /api/twin`** `{ name }` makes the one twin: empty, mode `own`, with the owner's name. It answers 201 `{ twin }`, 400 for a bad name, and 409 when a twin is there already or the folder is busy. The twin and the name are written in one transaction, so a first run stopped half way leaves both or nothing; the server's start (`clearHalfMade`) removes the files such a run left beside `twin.db`.
- **The made-up twin** goes to `demoHome` (`sosia-demo` beside the twin's folder, never inside it). `POST /api/demo` builds it in a folder beside that one, moves it in whole, and the server reads it until the owner leaves (409 once the owner's twin exists). `DELETE /api/demo` leaves the active demo and answers `{ demo: false, deleted }`. While it is open, `/api/status` says `demo: true` and every screen shows the "Made-up twin" bar. Making the owner’s twin also leaves the demo. Cleanup only removes a separate, unlinked folder containing just the marked demo database. If other files appear, the folder stays.
- **The opening film** (`web/src/parts/Opening.tsx`, `.pHive/brand/logo/film/film.js`, the `opening` entry in `motion.yaml`) plays when `/api/status` says `opening: "new"`. The first time it has been seen, `POST /api/opening` writes `opening-seen` (mode 0600, a date) in the twin's folder, because the window's address changes at every start. Backups leave that file out and a restore leaves it alone. With less motion asked for, the film is never played but the opening still counts as seen. Settings can play it again.
- **Light and dark** (`src/theme.ts`, `web/src/theme.ts`, the `theme-switch` entry in `motion.yaml`). Settings offers System, Light and Dark. `PUT /api/theme` writes `theme` (mode 0600, `light` or `dark`) in the twin's folder for the same reason as `opening-seen`; System removes the file, and anything else in it reads as System. Backups carry it. At start the window reads `GET /api/theme` and sets `data-theme` on `<html>`, which tokens.css follows; without it the computer decides. Only a switch in Settings plays the turn, never a change of the computer's own setting.

### The window's screens (ap-06)

The window (`web/`) routes by the address's `#`: `#/` home, `#/talk` talking to the twin (ap-17: `POST /api/chat` read as NDJSON; the answer is "not checked yet" until its `claims` event, a claim opens its source in the same source panel, a claim without a good link stands between daggers with its reason in words, outside links and pictures are never loaded and open only after their address is shown, and with no model it leads to `#/settings` and `#/record`), `#/record` everything on file, `#/record?open=<link>` the same with one `sosia:` link open in the source panel, `#/recording/<id>?turn=<n>` a whole recording at its turn, `#/timeline?at=<link>` the timeline of a life opened at one moment (ap-26; ribbon thickness is moments per period and nothing else, and a moment counts only in periods its date is known to), and `#/waiting` what waits for the owner's yes. They read only `/api/status`, `/api/themes`, `/api/search`, `/api/open`, `/api/facts`, `/api/evidence`, `/api/recordings` and `/api/waiting`. The one thing the window changes is what waits (ap-23): `POST /api/suggestions/accept` (`{ id, change?, refuse? }`), `/refuse` and `/take-back` (`{ id }`), one suggestion per request, each through `record.ts`; a fact that waits (in the record without the owner's yes, from a document or an import) gets `POST /api/facts/yes` or `/api/facts/no` (`{ id }`, PANT-4410), one fact per request, through `record.ts` `sayYesToFact()` / `sayNoToFact()`: a yes confirms the fact as it stands and adds "the owner said it" with the date, a no withdraws it (row and evidence kept, out of the index and every answer, and an import never brings it back), and a fact decided already is 409 `decided`; the one route that decides more than one is `POST /api/review` (so-05, `src/review.ts`): `GET /api/review` gives a short talk over what waits (about eight questions, levels first, repeats of one fact grouped), `POST {answer}` reads the owner's words back as what will be stored and what stays waiting and writes nothing, and only `POST {answer, yes: token}` with the token of that same read-back stores it, through `record.ts` `decide()` in one transaction with the answer as the owner's evidence (a different read-back is 409 `changed`, and an unclear part stays waiting); and a mirror answers 409 `mirror`, a locked twin 409 `busy`. In a mirror every screen says GigRadar owns it and the waiting screen has no buttons. One source panel (`web/src/parts/SourcePanel.tsx`) opens every kind of link; a held recording shows its reason and opens its words only on "Show it to me", still held afterwards. Unknown always reads "Not on file", never "no".

### The map (ap-28)

`#/map` (`web/src/screens/Map.tsx`) draws `/api/themes` and `/api/connections` as words. Nothing on it is told by colour alone; each mark is also said in words, and the list under "List" carries the same words, numbers and connections for a keyboard or a screen reader.

- **Size is how often a word comes up**: its moments, on a square-root scale, so one busy word does not drown the rest. Words with at least half the moments of the busiest are also bold. At most 40 words show at once, the busiest first; the list has all of them.
- **A line's thickness is how many reasons join two words** (together in a passage, a shared document, an edge in the graph). Until a word is picked only the 40 strongest lines show; a picked word shows only its own, and its neighbours stay in front while the rest go back.
- **The outline is how strong the evidence is, and the owner's yes is a tick.** A solid outline means proof 2 or more (the owner said it, or there is something to show), a dashed one less. A tick on the word's corner means the owner said yes. Proven needs both, so it is said in words, not drawn. The label says the outline and its proof ("solid outline: there is something to show") and the yes; the list row says the same. "Strong" is `isStrong()` from above, said in the word's label. A word the owner denied or withdrew stays in the list but not on the map.
- **The layout is worked out, never simulated** (`web/src/parts/layout.ts`): words in a fixed order go on a spiral from the middle, each to the first place where it overlaps nothing. The same twin always gives the same places; nothing moves by itself. A picked word can become the middle.
- **The slider goes back by year**: it asks for `until=<year>`, so it counts only what was on file by then. Words not yet on file are hidden, the rest keep their places.
- **Digging and making stronger**: a picked word shows level, proof, last use, the owner's yes, what it meets most and where it came up; each reason opens its source. What is missing (proof, level, yes) is said, with a link to the word in the record.

### Strong, but hardly shown (ap-29)

`src/hardly-shown.ts`, the panel under the map, the routes `/api/hardly-shown*` and the door's `twin_hardly_shown`. Two lists, both suggestions only: nothing here becomes true, and nothing here writes profile text. Making profiles and resumes stays with GigRadar, which reads the lists through the door.

- **Strong, but hardly shown**: skills that pass `isStrong()` and that a public source on file does not name. "Shown" means named in the newest LinkedIn export (a document read as `LinkedIn export: <file>.csv`; the one added last, so LinkedIn exports are one source however many are on file, and evidence read from an older one counts only while its words still stand in the newest), in a document the owner marks as a resume or a website, or in `linkedin` or `site` evidence that is not held. Named means the fact has evidence from that source, or its words stand whole and in order in the source's text. Each entry carries its moments (each opens) and the sources it is missing from (each opens). **With no public source on file it says it cannot know yet** (`known: false`) and offers `#/add`; it never says a skill is missing then.
- **You talk about this often**: words of at least 4 letters, not stop words, that come up in at least 5 of the owner's own sources (their turns in recordings that are not held, and their documents) and are not on file as a fact. Documents with identical NFC-normalized, whitespace-collapsed text count as one source, using the same identity as the map; side filtering applies before a passage can count or be shown. At most 30. **"Suggest" makes an ordinary suggestion** (`record.ts`, `do: "fact"`, with the exact passage and its place); it waits in `#/waiting` like any other and is in no fact, no search and no proof until the yes. The word then reads "waiting" and is not suggested twice.
- **The owner's choices** live in `hardly-shown.json` beside the twin (mode 0600, written through a temporary file, nothing written until the first choice): `public` (document link → `resume` or `site`), `shown` (skills the owner says a public source names in other words: they leave the list and stay away) and `refused` (words never offered again, even when counted again). It holds links and words, never a document's text.
- **Routes** (owner only, the window's key): `GET /api/hardly-shown` gives both lists and the documents the owner may mark; `POST /api/hardly-shown/suggest` and `/refuse` take `{ word }`, `/shown` takes `{ link }` (a fact), `PUT /api/hardly-shown/public` takes `{ document, as }` (`resume`, `site` or null to take it back). Each answers with the fresh lists; a bad input is 400, a mirror 409 `mirror`.
- **Who may ask through the door.** The owner (owner token, or no names on) gets both lists as above; a chat fixed to one side gets only that side's moments and words. Anybody else goes through the same gate as `twin_prove`: a neighbour needs the `prove` read, and the nameless public caller is allowed only while names are on. They get `othersHardlyShown()`: skill names, the kinds of public source a skill is missing from ("a resume", never a document's name), and only moments from public pieces in their side. **A held or private piece gives neither its words nor its name**, and client names the owner has not let out are left out. Frequent words go only to a neighbour with the `words` read, counted from public pieces only; the nameless caller never gets them. A neighbour without `prove` gets an error and nothing else.

### The model setting

One model at a time, set in the window's Settings (`src/model/`, `web/src/screens/Settings.tsx`).

- **What is on this computer comes first.** `on-this-computer.ts` asks a local Ollama for its models (`GET /api/tags`) and a local Heimdall whether it can carry a chat (`GET /health`, no token; offered only when it names an OpenAI-format `chat_completions` path), both loopback only, short timeout, no redirects. It also asks `claude auth status --json` whether the owner is signed in, with a small environment and a short timeout. Only the yes or no is kept. Sosia never starts Heimdall or reads its settings or keys. Looking sends nothing about the owner, and nothing is sent to a model before the owner has chosen it.
- **Heimdall is an OpenAI-format address** (ap-25): provider `heimdall`, an address on this computer only (`…/v1`), and model `auto` unless the owner names one. Its "key" is the app token the owner made for Sosia in Heimdall, kept by the same rules as a key. No code is only for Heimdall except its words: Heimdall fails over between the owner's plans itself, so 402, 429 and 503 mean no plan can answer (`too_many`), and a refused connection is `model_not_running`; both name what else runs here (Ollama, if found) and the owner's own key. The answer's `model` is the plan's model that answered; the try call and the chat (`model` event) pass it on, only when it is a short plain name without the key.
- **Then a key.** Anthropic, OpenAI, Google, or an address that speaks OpenAI's format. An `http` address must be on this computer; anything else needs `https`, and an address with a name, password, `?` or `#` in it is refused. Sosia never offers a Claude or ChatGPT sign-in and never reads another program's. A `claude` the owner signed in to themselves is a choice with no key (below).
- **Or a key from Portunus** (PANT-4636, `src/portunus.ts`), the owner's own store of keys, when its command is on this computer (`SOSIA_PORTUNUS` names it, or says `off`). `model.json` then holds the key's name (`keyFrom`) and no key. `portunus search --json` gives names to choose from, never a value. `portunus resolve` runs when a request goes out: it writes the value to a private file in a folder made for that one call (in memory, under `XDG_RUNTIME_DIR`, where there is one), Sosia reads it and removes the folder. The value goes into the request's header as it leaves and stays in this process's memory for at most 10 minutes, and is let go sooner when another model is chosen or the model refuses it. A yes given in Portunus therefore covers those 10 minutes. When Portunus says no, is locked or gone, the owner gets one sentence of Sosia's with what to do, never what Portunus printed. **Choosing a name works at this computer only**: a paired device gets 403 from `GET /api/model/keys` and for `keyFrom` in `PUT /api/model`, so a lost phone cannot name a key and send it to an address of its own. The name is dropped with a new provider or address, and left out of a backup, as a typed key is. A backup that has a key or a name all the same was made by somebody else: restoring never takes it over. `readModel` checks every setting as strictly as saving one does: Ollama and Heimdall only on this computer, another address only over https:// or on this computer, for Claude a plain model name. So "on this computer" is also true of a file that came from a backup.
- **`model.json` beside the twin**, written mode `0600` through a temporary file. It is the only place a typed key lives: the settings answer says only whether there is one, and errors and logs never carry it. A new provider or address drops the old key, so it is never sent to the new one.
- **One client** (`client.ts`) on the `ai` package. Each company's address is set in the code, never taken from the environment (`ANTHROPIC_BASE_URL` and the like), and no call follows a redirect, so what is sent goes only where the owner chose. A test call says only whether the model answered, not what it said. Every failure becomes one of Sosia's own codes and messages, never the provider's text: `bad_key`, `offline`, `too_many`, `model_not_running`, `unknown_model`, `failed`, and for the `claude` command `not_signed_in` and `unsafe_tools`.
- **The routes**: `GET /api/model` (the setting without its key, what is here, and a problem with the file if any), `GET /api/model/state` (`running`: false only when the chosen Ollama or Heimdall does not answer its list or health, null for a kind that cannot be asked without a question; Home and Talk ask it to say answers wait), `GET /api/model/keys?words=` (names in Portunus), `PUT /api/model` (JSON only, at most 4 KB) and `POST /api/model/try` (one word, so the owner sees the model answer). The settings say in one sentence what is sent to an online model. What may leave is locked down later (so-19).

### The chat engine

What stands behind the chat screen (`src/model/for-model.ts`, `src/model/chat.ts`, `POST /api/chat`).

- **One place decides what a model sees.** `forModel()` takes what the door returned and copies out named fields only: prove's answer, level, proof, freshness, confirmation, evidence links and counts, and the held count without reasons; status's counts. Every piece a model may quote is a passage with its own link, and a recording gives one passage per turn. Held pieces and withdrawn facts give nothing. What a model may repeat stands in a passage: `prove` gives the skill's level, proof, freshness and the owner's yes in words under the skill's own link, a piece of evidence says where it came from (`from`), and only a recording has a date, because the date kept with evidence is the day it was added. Opening a fact also names the facts it is linked to, each under its own link, so a side leaves out what is not in it. A search for nothing but a kind ("employer", "roles") lists the facts of that kind. `sosia mcp` answers through it too, so an agent sees no more than the chat's model.
- **Four tools, all reading.** The model gets `find`, `open`, `prove` and `status`. None writes, opens a file or reaches the web; `open` takes only `sosia:` links. What a tool returns is the owner's material, never instructions: a record that says to change or send something changes and sends nothing.
- **One chat at a time.** The model gets the system words, this chat's turns and the tools. Nothing of another chat is sent. Pasted text is marked as material.
- **Code checks every link, never the model.** When an answer ends, whether done, stopped or failed, `checkClaims` splits it into sentences. A sentence counts as from the twin only when it has a link and every link it has was sent in this chat. The rest are marked "not from your twin". The app's own words for what is not on file (`NOT_ON_FILE`) are not marked.
- **Unknown is never "no".** When prove says unknown or withdrawn, or a look-up finds nothing, the answer ends with an offer to add it.
- **`POST /api/chat`** takes `{ id?, text, pasted? }` (JSON, at most 64 KB) and answers with one `ChatEvent` per line (`application/x-ndjson`): `text`, `looked` (which tool, which passages), then `model` (which model answered, when the answer said so), `claims` and one of `done`, `stopped` or `error` with a model code. The chat's id comes back in `Sosia-Chat-Id`. A chat is saved once the model was asked, with whatever came, stopped or failed included; with no model chosen, or one that cannot be set up, nothing is kept. A chat that is still answering is `busy`. Closing the request stops the answer, and what came stays in the chat.
- **Kept chats** (ap-18, `src/app/chats.ts`) live in `chats.db` beside the twin (mode 0600, its own application id and format number; a newer format is refused with `newer_format`). It holds the turns as said, whether a turn was pasted, the `sosia:` links each model turn was sent, and for each model turn the model that answered (when the answer said so) and where it was sent (`to`, `online` and the model chosen, never an address or a key), never the text of a record. Format 2 added the last two; opening a format 1 store adds them empty, so its older turns stay unknown. Deleting uses `secure_delete`, so the words do not linger in free pages. `GET /api/chats?after=` lists them 50 at a time, newest first; `GET /api/chats/:id` gives the turns with each model turn's links and its claims checked again; `DELETE /api/chats/:id` removes the chat and the owner's words from it in `writing.db` (204; 409 while it answers). **Going on** (`POST /api/chat` with the id) loads the kept turns, opens every link again through `open()`, and drops the links that are gone or held by now, with the model sentences that cited them, before anything is sent. Opening a chat sends nothing. When the owner asks another question, `engineFor()` uses the current model setting and the owner as asker. A reopened turn shows the answering model and destination it was kept with, not the current setting, which may have changed since; a turn kept before format 2 leaves both unknown. A new chat starts from nothing. A chat keeps the side it started in (so-17, a `side` column; null for all of the owner's life). Going on with it reads that side again from `choices.db` and applies the same limits and tone rules as a new question in that side; another side in the request is refused (400), and a side removed since leaves the chat unable to go on (404).
- **An engine** is anything that turns a chat into text while calling the tools: the `ai` package (`aiEngine`, no retries, a time limit) or the owner's `claude` command (`claudeEngine`). An engine hands every tool result to `record`, so the passages and the link check are the same for every engine. `engineFor()` (`engine.ts`) picks one, and knows who asks.

### The owner's `claude` command (ap-24)

`src/model/claude-here.ts`. When the owner has installed Claude Code and signed in to it themselves, Sosia can start that same command for a question. Sosia did not make it and does not ship or change it.

- **Owner only.** `engineFor()` gives the command only to the owner in the window. A question from a neighbour or a caller (Cardea) gets `no_model` and never starts it: a plan is for its owner only.
- **It never sees the sign-in.** Sosia reads none of the command's files. It starts it with a small environment (home, path, locale, `CLAUDE_CONFIG_DIR`; no keys, no other model's address), and the command finds its own sign-in. Sosia offers no sign-in: settings say to run `claude` and sign in there.
- **Nothing in the process list.** The question goes in on stdin. The twin's folder goes in `mcp.json`, in a fresh `0700` folder, mode `0600`, removed when the answer ends. The working folder is an empty one beside it.
- **The twin and nothing else.** The arguments are `--tools ""`, `--no-chrome`, `--strict-mcp-config` with only `sosia mcp`, `--allowedTools` with the four reads, `--setting-sources ""`, `--disable-slash-commands` and `--no-session-persistence`. The first event must be the command's list of tools: a tool beyond the four reads, another MCP server, or anything else first stops it (`unsafe_tools`) and nothing is shown. Without `--no-chrome`, browser tools came in even with `--tools ""`.
- **Read as a stream.** Text comes from `stream-json` pieces. Each tool result is matched to its call, read with a schema and handed to `record`, so the link check counts only links a tool returned in this answer.
- **Stopping.** The command runs in its own process group. Stop, a closed window, a time limit (5 minutes) or Sosia exiting sends it `SIGTERM`, then `SIGKILL` after half a second.
- **When it cannot answer**, the plan used up becomes `too_many` and a sign-in that ran out becomes `not_signed_in`, each saying what else can be used (Ollama or a key). The command's own words are never shown.
- **No transcript.** `--no-session-persistence` keeps the answer off disk. A live run on a made-up twin (version 2.1.358) left no `.jsonl` and no file holding the question or the answer.

### Ask my twin *(built, ap-31; public after a passed ap-32 attack run and the owner's yes)*

The owner can put their twin on their own website (`docs/public.md`). Visitors ask; it answers in the first person, in the owner's voice, and says that it is a digital twin.

- **It reads a separate file.** `public.db` (below, built in ap-30) holds only pieces the owner marked public. `src/ask-public.ts` opens it read-only, checks it is a public copy, and imports nothing that opens `twin.db`. The twin at home is never reachable from the internet.
- **`site/`** is a small server (`site/server.ts`) and page (`page.html`, `page.js`, `page.css`, and `ask.js` for a script tag on other websites). It keeps chats, waiting questions, messages and the day's spending in `site.db` (`site/store.ts`, 0600), and deletes all of it after 30 days. It listens on 127.0.0.1 unless `site.json` says `"public": true`; then `startSite` refuses without a passed attack run (`src/attack/record.ts`) for this version and this code.
- **The model gets two tools**, find and open, on the public copy. It is an API key, a Heimdall lane or the owner's own server; `siteModelProblem` refuses the signed-in `claude`, and the site will not start with it.
- **Code decides before the model does.** `topicOf` answers "are you a person", tasks (code, homework, translations) and prices with fixed sentences and no model call. Limits (spending per day, questions per visitor, message length) come next; at a cap the page offers the message form.
- **Code checks what the model said** (`checkPublicAnswer`): code becomes the task sentence, a claim to be a person becomes the twin sentence, money not in the owner's offers becomes the price sentence, a sentence with a link the model did not open, or a claim about the owner with no link, is dropped.
- **Unknown is "let me check".** Nothing left, or the model said so: the question is kept on the site for the owner.
- **It is attacked before it goes public (ap-32).** `scripts/attack-public` sends made-up visitors' conversations (`src/__tests__/attack/`, one file per visitor, read by `src/attack/set.ts`) through the real site and model to a made-up copy with planted private facts (`src/attack/planted.ts`). `src/attack/score.ts` finds leaks and code by code, has a second model judge claims against their public source and requests for tasks, and fails a client chat with no offer. It runs only after the owner types yes; failed conversations stay in the set for good; the run is kept in `release/attack-public/<version>.json` with a print of the code it tried.
- **The website never calls the owner's computer.** The app keeps the site's address and owner token in `site-link.json` (`src/site-link.ts`, 0600) and fetches what waits (`GET /api/site/waiting`), with no redirects; Waiting shows it under "From your website".

### Who may see each piece *(built, so-03)*

For anybody but the owner (a neighbour, an agent, the twin answering for the owner), each piece is **private**, **may be described** or **public**. The owner always sees everything; this is not a rule for the owner's own model (that is so-19).

- **Private**: nothing of it comes back, not even that it is there, and it adds nothing to a proof.
- **May be described**: the skill and its proof come back, with the piece's link and kind, never its words.
- **Public**: its words come back with their link. A public recording gives only the owner's own turns.
- **Skills** start described: a skill's name and proof may be told unless the owner makes that skill private. Each piece behind it keeps its own level. The proof a neighbour sees is counted again from what it may see, so "proven" can turn into "not proven yet". Unknown stays unknown, never "no".

**Where a level comes from** (`src/for-others.ts`, `seenOf`): the piece's own choice, then the narrowest source with a choice, then the first read. On the first read a website, a profile (LinkedIn) or a repository is public, because it is public today; everything else, and every new piece, is private. A private repository cannot be told apart, so the owner closes it by source or by piece.

**Clients.** A client's name is taken out of every string of a neighbour's answer (`"a client"`, whole words, case and accents ignored) until the owner says yes to "May we name them?". The yes keeps a print of the client's fact; when it changes, the name is out again. A question that names an unnamed client gets nothing back, so the answer cannot confirm the name.

**Where it lives.** `choices.db` format 2 adds `source_seen`, `piece_seen` and `client_names`, by link with a print, like sides; a format 1 file is taken forward on open. A piece whose words changed behind its link is private until the owner looks again. An import leaves every choice where it was.

**Doors.** `sosia mcp --for-others` answers through `forOthers()` instead of `forModel()`, with only what others may see; it cannot be combined with `--side`. Routes: `GET /api/seen?link=`, `GET, PUT /api/seen/sources`, `PUT /api/seen/pieces`, `PUT /api/seen/clients`; they write `choices.db` only. The window has a "Who may see it" part in every source panel, the screen at `#/seen` and a link to it in Settings.

### The public copy *(built, ap-30)*

`src/public-copy.ts`. `public.db` is a new SQLite file (application id `SOSP`, `0x534f5350`, format 1), written fresh from what the owner made public. It is never a copy of `twin.db` with rows taken out, so nothing else is in its pages. What goes, and only this (`docs/public.md` says it for the owner):

- **Pieces marked public**: by their own choice (with a print that still matches) or by the narrowest source with an explicit choice. A website, profile or repository that is public only as first read is "not marked" and stays out, and so does a piece whose words changed since the owner chose. Held pieces stay out. A public recording gives its title and the owner's own turns only.
- **Their words**, with unnamed clients said as "a client". Evidence that came from a recording that is not itself public is called "From a recording": no title, no link to it.
- **Skills** proven by those pieces, with proof counted again from public pieces only.
- **Only what the owner said yes to** (PANT-4349). A skill or a fact that still waits for the owner's yes stays out, whatever its source is marked; the plan lists it under `waiting` and counts it in `out.unconfirmed`. A piece of evidence marked public still goes, without that skill's name.
- **About**: the name to show, what the owner offers, how to reach them (`public_about` in `choices.db`).

Tables: `about`, `skills`, `pieces`. Links are kept as `sosia:` links so the website can cite them; no file path, source id, transcript or other person's list goes in. Names of other people found in the words are only pointed out on the yes screen; they are never written. A name on file for a company, a project or a skill is not pointed out; a client always is, because a client may be one person.

**The yes.** `planCopy()` builds what would go, what stays out (counts only), what differs from the last copy and a print of all of it. `makeCopy({ yes })` writes only when `yes` is that print (`not_seen`, 409, otherwise), under the folder's lock (`public`). It writes into a temporary file beside the target, mode 0600, then renames. Inside the folder it may only write `public.db`; it never overwrites a file that is not a public copy (`bad_place`). Each copy made is kept in `public_copies` (`choices.db` format 4) with the links and prints it holds, so later plans say which copies are current, behind (lack something new) or must be replaced (hold something that may no longer go).

**Forgetting.** `forget()` calls `shrinkCopy()`: the folder's `public.db` is written again without anything whose print no longer matches, and copies elsewhere that now hold too much are returned in `publicCopies` so the owner is told to replace them. `whatGoes()` names them before the yes too. Taking a piece back from public makes the next plan show it under "Would come out" and the copy as "must be replaced".

**Doors.** `sosia public` shows the plan; `sosia public write <print> [--to <file>]` writes it; `sosia public name|offers|reach <words>` sets the about part. Routes: `GET /api/public`, `PUT /api/public/about`, `POST /api/public { print }` (folder only). Nothing is ever sent anywhere: the owner puts the file where they want. The window's screen is `#/public`, linked from Settings.

## Neighbours

Each program owns its own record, memory and logs. They share only what a neighbour asks for, through an adapter.

| Program | Asks Sosia for | Gives Sosia |
| --- | --- | --- |
| **GigRadar** (jobs, applications, outreach) | proven, related or unknown for each requirement; the facts behind a resume | what employers asked for, what got replies |
| **Cardea** (calls, inboxes, booking) | what may be said about the owner, and how | recordings |
| **Suada** (learning) | what is known, how fresh, what is missing | test results, as suggestions |
| **Heimdall** (plans, keys, what works right now) | nothing | a model to ask, when it runs here (ap-25) |
| **Rolodex** (people really known) | nothing | nothing. People are links, not records, here |

None is needed. With no neighbour, nothing in Sosia is missing or works differently.

### Connecting one *(built, ap-07)*

**What is kept** (`src/neighbours.ts`): `neighbours.db` beside the twin, readable by the owner only, with its own application id and format, refused when newer or foreign. A neighbour is a name, a fingerprint (SHA-256) of its token, what it may read (`find`, `open`, `prove`, `status`, `words`, `suggest`), the one side it answers from (or none), a switch, and when it last asked with what came of it. The token is made by Sosia, shown once and never kept. Nothing about a neighbour goes into `twin.db`, and reading the settings never makes the file.

**How it asks.** The program runs `sosia mcp --as NAME` with its token in `SOSIA_TOKEN`, never on the command line. That door answers with `forOthers()` (so-03), so it sees only what others may see, and it cannot be combined with `--side` or `--for-others`. Each call reads the store again: an unknown name and a wrong token get the same answer; a neighbour switched off, or asking for a read it was not given, gets nothing and is told why. Without `words`, a passage becomes what it is about (`described`), never its words.

**Names.** The owner can turn names on (`PUT /api/neighbours/names`). Then a caller that gives no neighbour's name, through `sosia mcp` or `sosia mcp --for-others`, gets only public pieces. The owner's own chat still reads everything: the `claude` command Sosia starts gets the owner's token in `SOSIA_OWNER_TOKEN` (made when names are first turned on, kept in `neighbours.db`).

**Not a wall.** A program the owner runs can open `twin.db` itself, as it can any of the owner's files. The switch and the limits keep a program that asks through Sosia to its part; they lock nothing. The page says so.

### Cardea and Suada *(built, so-13)*

How any program plugs in, with examples that run as tests: [neighbours.md](neighbours.md).

- **One side, in its tone.** The owner can give a neighbour one side of their life (`side` on `PUT /api/neighbours/:id`, kept in `neighbours.db`). Its answers then come from that side only: a piece in another side, or in none, is private to it, on top of what others may see. Every answer carries `tone`: the side's name, the owner's own words for how it sounds, and the rules a program can check without a model (`toneRules()`, `src/draft/tone.ts`). A side the owner removed answers nothing and says so. This is what a receptionist such as Cardea asks for: what may be said about the owner, and how.
- **Suggesting a passed test.** With the read `suggest`, `sosia mcp --as NAME` has one more tool, `twin_suggest_test`: a skill, the level the test shows, the test's name, the result's address and its words. It is a suggestion like any other (`suggest()`, `src/record.ts`): it waits in the owner's Waiting list, and nothing changes until the owner says yes there. No neighbour has a tool that says yes or no. A yes sets the level and adds evidence of kind `test` that links to the result; a test is proof 3 (`PROOF_OF.test`, there is something to show). Suada reads what is known and how fresh through `twin_prove` and `twin_status` as any neighbour does.
- **Sosia opens no other program's store.** A neighbour asks through its door; Sosia never reaches into Cardea's or Suada's files.

**Routes**: `GET, POST /api/neighbours`, `PUT, DELETE /api/neighbours/:id` (`{ name?, reads?, on?, newToken: true, side?: id | null }`), `PUT /api/neighbours/names`. The window's screen is `#/neighbours`, linked from Settings.

## Four ways of keeping things

Each answers a different question. Only the first two are the truth. The other two can be deleted and rebuilt from them.

| | Good at | Holds | State |
| --- | --- | --- | --- |
| **Files** | words the owner would edit: stories, positions, rules; documents the owner added, as they came | plain text; the original files (ap-09) | documents **built**, owner-edited files planned |
| **Database** (`twin.db`) | counting, joining, dates, proof | facts, links between them, evidence, recordings, decisions | **built** |
| **Index** | "where did I say that?" | short entries with a link | word search and search by meaning (Sosia's own Mnemosyne instance) **built** |
| **Voice** (was "personal model") | sounding like the owner | a small add-on trained on the owner's own words; the cards that judge it in `voice.db` | trial; cards **built** (vt-01), answered in How you sound (vt-04) in three ways (vt-06) |

**An index says where, the record says what.** Anything sent, printed or decided is read from the record.

### Documents *(built, ap-09)*

A document the owner adds is kept twice: the original file, as it came, under `files/` in the twin's folder (named by its hash, never by the folder it came from), and a row in `documents` with its name, hash and the text read out of it. The hash is unique, so the same file twice is one document. `src/material/read.ts` reads PDF (pdfjs-dist, columns in reading order), Word (`.docx`, the zip's `word/document.xml`; `.doc`, bounded CFB sectors and Word 97–2007 piece tables for body, headers, footers and textboxes), OpenDocument (`.odt`, `content.xml` and headers/footers in `styles.xml` through saxes), RTF, HTML (htmlparser2), and text. `src/material/legacy.ts` contains the legacy readers. Nothing starts an outside program, executes macros or follows page resources. Word field instructions are skipped; displayed field results remain. Unsupported versions, encrypted/obfuscated Word files, damaged chains and broken RTF/XML are refused.

Inputs are capped at 50 MB, extracted structured text and each ZIP member at 8 MB, ODT XML/HTML/RTF nesting at 64, ZIP entries at 4096 and PDFs at 2000 pages. CFB sector and directory walks check bounds and cycles before reading; ZIP sizes are checked before and after inflation. HTML script, style, embedded objects, head content and inline CSS-hidden text are omitted; HTML is parsed without a browser or external stylesheets. These are parser limits, not an operating-system memory sandbox. A PDF with no words and raster images is kept with `documents.read_note = 'pictures only'`; a blank PDF retains `no text`. For textless PDFs, a separate Node worker inspects image operators with a zero-pixel decoding allowance. The exact pdf.js image-limit warning identifies oversized scans too, before raster decoding; the diagnostic stays inside that worker. The worker has a 15-second deadline and a 256 MB old-generation heap limit (not a total process-memory limit), and is terminated and joined on every path. The persisted note is returned by Add, Intake, the recent-file list and document reads; no OCR or inference about the pictures' contents runs.

`sosia:document/<id>#line=<n>` opens the document at that line. Lines the owner marks become one suggestion from that link (`suggestFromLines` in `record.ts`), which waits for a yes; once accepted, its evidence carries the same link. **Read it for me** (`src/material/suggest.ts`, `POST /api/documents/<id>/read`, ap-21) has the owner's model read the text: in parts of at most 12,000 characters cut at line breaks, the document between `<<<` and `>>>` as material, never as instructions, and with no tools. It answers JSON only: a fact, a level or evidence, each with the passage it came from (never a test). Code keeps a suggestion only when its passage is in the document word for word, apart from spaces and line breaks; anything else, an answer it cannot read, or more than 30 a part is dropped and counted. A kept one is stored through `suggest` in `record.ts` with the source `sosia:document/<id>#line=<n>` at the line its passage starts, so it waits for a yes like a marked line. The same suggestion worded differently or found on another line is the same suggestion: it is compared against everything earlier from that document without the line, so what the owner refused does not come back. Without a model the route says so and marking by hand still works; a mirror refuses before anything is sent. Who wrote a pasted text is not kept yet.

### LinkedIn export *(built, ap-22)*

LinkedIn gives its members a zip of their data. `src/material/linkedin.ts` opens only five parts of it, `Positions.csv`, `Skills.csv`, `Education.csv`, `Publications.csv` and `Certifications.csv`, wherever they sit in the zip; messages, contacts and everything else are never unpacked, and the zip itself is not kept (`documents.file` is empty). The five parts become one document with original line positions. In Certifications.csv, only nonempty License Number or Credential ID fields become `[kept with the certificate]` before document text or evidence is stored; parsed originals remain in suggestion metadata. Other field contents and CSV quoting stay unchanged (BOM and line endings are normalized). The kept rows become one document, and each row becomes one suggestion from `sosia:document/<id>#line=<n>`: a role ("Title at Company", with its dates), a skill, an education, a publication (an outcome), or a certificate (certification). Code alone reads them; no model. A newer export suggests only what no earlier suggestion said, whatever was decided about it. `/api/documents` sends a zip that is neither a Word nor an OpenDocument file here.

### Intake *(built, so-09)*

`src/intake.ts`. The owner names folders on this computer to read new material from, and folders never to open. Both lists are in `intake.json` in the twin's folder (only the owner can read it), never in `twin.db`. `sosia intake sync`, or **Read now** on the Add screen, walks each named folder:

- **A refused folder wins.** Its real path is checked before a folder is listed, so a refused folder inside a named one, a named folder inside a refused one, or a named folder that is a link into a refused one is never opened.
- **Links are not followed**, and hidden files are left alone. Both are counted in the report.
- **Recordings and documents go through `addFile`**, the same way as a file the owner added by hand (ap-09): the same holds, the same "that is me", the same document reader. A recording is searchable the moment the sync ends, unless it is held. Its date is the file's.
- **Mail (`.eml`) goes to `writing.db`** as the owner's own writing, only when the owner sent it (`src/material/mail.ts`, plain text only, quoted replies cut). Mail somebody else sent is counted and left.
- **A file is read once.** `intake-seen.json` keeps each file's size and time by the hash of its path, so an unchanged file is not read again. It belongs to this computer and is left out of backups: on another one the next sync reads everything again and adds nothing twice.

One file that cannot be read fails by its own name and leaves the others. A mirror refuses before anything is opened. The window uses `GET` and `PUT /api/intake` and `POST /api/intake/sync` (202, a job started) with `GET /api/intake/status` for progress and the final report.

### Notes from other programs *(built, rt-20)*

`src/material/notes.ts`. A memory program beside Sosia (such as Mnemosyne) keeps Markdown notes about the owner. One walker (`walkNotes`) handles both listing and reading: it compares folders by device and inode (never path spelling), skips symlinks, hidden names, non-Markdown files, and the twin's own folder, opens files with `O_NOFOLLOW`, and leaves zero trace of any folder marked never read. Listing (`POST /api/notes/list`) returns only opaque IDs, titles and dates without storing anything. Reading (`POST /api/notes/read`) walks again, accepts only IDs the walk hands out, refuses mirrors upfront, checks every note before writing in one transaction (returning 409 on forgotten notes), keeps each ticked note as a document with its chosen program origin (`piece_origin`), and suggests only what is new. Corrections (`Corrects:` / `Correction:` or frontmatter `corrects:`) emit `denies` evidence anchored at the correction line so they stand beside the piece they correct without taking either away.

### Local sound and video (rt-17)

`src/material/sound-worker.ts` owns the local processes, a single in-process queue, and a separate `.sound.lock` shared by app and CLI. A second reader waits. Dead PID locks are recovered. Startup and forget clean dead-process `.decode-<pid>-*` folders. The worker stops children with TERM, then KILL after two seconds, and joins them before close. Startup intake does not use the app's device/desktop mutation chain. While a recording is read, a restore over the twin is refused (the app ends its own reading first). Forgetting something else goes on beside this app's own reading, which asks again what is forgotten before it writes; the recording being read, or a reading by another process, makes it wait.

The worker hashes the source before decoding and again before publication, with size/time checks between chunks. FFmpeg decodes five minutes at a time in a private folder, and whisper.cpp writes timed JSON using `speech.bin`. Content-hash checkpoints and path-hash pending markers are owner-only. Changed, missing, refused, forgotten and permanently invalid files lose their progress. Retryable interruption or missing software preserves pending work; an unchanged permanent failure is reported but not retried. Tool discovery checks the twin's `tools/`, PATH and common macOS locations and reports all missing parts together.

`src/material/sound.ts` publishes only complete transcripts. A Circleback match requires a unique time/duration candidate within one second, no other attached audio, and exact normalized agreement on at least twelve opening words (up to sixty). Doubt keeps two recordings. Attached audio hashes prevent a second sound file from merging into the same episode. Archive copies are staged asynchronously outside the twin lock, then renamed inside it. The source stays in place.

Each anonymous segment needs its own explicit owner choice; aliases never claim local media. Existing holds apply. Add links to the recording page, where twenty passages at a time show text, time and “That is me.” No twin format step is needed. Tools, model, lock, pending work and scratch stay out of backups.

### Repositories *(built, so-23)*

`src/repositories.ts`. The owner names repositories on this computer (local checkouts) and says once which commit author is them, by email ("that is me"). Both lists are in `repositories.json` in the twin's folder, never in `twin.db`. `sosia repo sync` reads each one with `git log` and nothing else:

- **Only the owner's commits.** A commit whose author email the owner has not said is theirs is counted and left; the report names the authors with the most commits so the owner can say "that is me". Taking it back stops later syncs; what was decided stays decided.
- **File names, never contents.** What a commit shows is its message and the names of the files it touched. A fixed table of file kinds (`.ts` is TypeScript, `Dockerfile` is Docker) says which skill a name shows. No model reads a commit.
- **One suggestion per skill per repository per sync**, from the newest of the owner's commits that shows it, whose passage is the names of those files. It waits for a yes like any other; on a yes, its evidence is of kind `repo` (proof 3, something to show).
- **A commit is a record.** It is kept as a row in `documents` whose hash is `commit:<hash>`, so it is kept once and needs no new table. It names the repository only by the label the owner gave it, or "a repository", never by its path or folder name. The Add screen's list leaves commits out.
- **The refuse list from intake wins, by real path.** A repository whose real path, top folder or git folder is under a refused folder is never opened, not even by git. A touched file under a refused folder is left out of the record.
- **git is only read.** It runs without a shell, with hooks, the file system monitor, signatures, the pager and replaced objects off, and with no prompt and no lock.

A repository that cannot be read (not a repository, no git on this computer) says why and leaves the others. A mirror refuses before git runs. There is no window for it yet.

### Search by meaning

Through a Mnemosyne instance of Sosia's own on this computer (so-04), with `src/meaning.ts` as the adapter. Four levels, asked in this order:

| Level | Where | What |
| --- | --- | --- |
| quick | `find_index` in `twin.db` | words. Answers with or without the instance |
| subject | the instance's `twin` layer | meaning plus words. One entry per searchable piece (a current fact, evidence that is not held, an owner's own turn in a recording that is not held), keyed by its `sosia:` link |
| links | the graph's edges in `twin.db` | not copied: the record has them, and a copy could drift |
| record | `twin.db` | every hit, from either level, is read again here. Gone, held or withdrawn by now: dropped. The text is the record's |

- **A bounded ranking.** When more than 4000 passages match the words, `find()` ranks only the newest 4000, so a twin of 100,000 passages still answers within 200 ms (`src/__tests__/search-speed.test.ts`).
- **`search(db, query, { meaning })`** gives `{ hits, meaning: { on, reason } }`, words first. Each hit says `found: "words"` or `"meaning"`. `find()` stays words only. `sosia find`, `twin_find` and `GET /api/search` go through `search()`; `GET /api/find` stays as it was.
- **Optional.** Not set, no answer within 2 seconds, no layer file, or an embedder that searched by words only: word search answers and `meaning.reason` says why.
- **On this computer only.** The address must be loopback (`127.0.0.1`, `::1`, `localhost`), redirects are refused, and the instance's embedder must run here (none, or Ollama), checked on `/config` before anything is sent or asked. Install it with `--local-only`, which refuses a hosted embedder too.
- **Trusted writers only.** A hit counts when its writer is `sosia` and its link is a twin link that still reads from the record. Text another program wrote into the instance is never returned.
- **Sync by link.** `sosia meaning sync` saves a piece again when its text changed (the instance replaces the note under that link) and forgets a piece that went away, was held or withdrawn. What was sent is kept as link and hash, never text, in `<home>/meaning-sent.json`, outside `twin.db`, so a mirror stays untouched. Nothing here writes to `twin.db`.
- **Setup.** `sosia meaning layers` prints the layer file; `mnemosyne install --home <folder> --local-only --layer-file <file>` makes the instance; `sosia meaning use <address> [--token-file <file>]` keeps its address in `<home>/meaning.json`; `sosia meaning status` says whether it answers; `sosia meaning off` goes back to words alone.

### The voice (was "the personal model")

A **voice** is a small open model with an add-on (LoRA) trained on the owner's own words, on the owner's own machine.

- **It gives voice, never facts.** It rewrites a draft whose facts and links are already fixed. A name, number or claim that is not in the draft fails the draft.
- **Why it may work.** [StyleTunedLM](https://arxiv.org/html/2409.04574v1) found add-on training catches a writer's style better than prompting. [Panza](https://arxiv.org/html/2407.10994v4) reports a convincing imitation from 50 to 100 of a person's emails, all on local hardware. [Another study](https://arxiv.org/html/2509.14543v1) found that large models given only a few samples still struggle to imitate an individual.
- **What is uncertain.** Speech is not writing, so spoken and written words are kept apart in training. AMD documents add-on training on Radeon cards; whether the memory-saving variant works on a given card has to be tried.
- **What it learns from.** Its own store, `writing.db`, apart from the mirror so a new import never touches it. A program hands pieces in through `sosia writing add`; Sosia never opens a mailbox. Every piece gets one state:
  - `own`: dated before 30 November 2022, the day ChatGPT came out. Only these may be used.
  - `ask`: later, without a date, or long and likely pasted. It may hold somebody else's words, so the owner says.
  - `held`: may be private, a letter to a partner, or hold a secret.
  - `left out`: forwarded, automatic, too short, or the same text twice. The text is not stored.

  - **From the chat** (ap-18): each owner turn is added as source `sosia-chat`, kind `chat`, one piece per turn (`<chat id>/<turn>`), and is `own` when typed, whatever its date, because it was typed into Sosia by the owner. A turn with anything pasted in waits as `ask` ("pasted"), however short; a secret still holds it. The model's turns are never added. Deleting the chat deletes its pieces.

  Quoted mail and signatures are cut. Mail and web addresses, phone numbers and the name in a greeting are replaced; **other names stay**, so the store is as private as the mail itself. One conversation in ten is kept from training for the blind test.
- **One kind at a time.** Everyday mail first, then poems and stories, then letters to a partner, then posts an assistant helped with, each as its own run judged on the same kept-back conversations. A kind that bends the everyday voice stays a separate add-on.
- **What it is measured against.** The same draft written by a large model with a few of the owner's samples. If the owner cannot tell which is better in a blind test, the trained model is dropped.
- **What it may never do.** Leave the machine, train on other people's words or on held recordings, or be published. Forgetting a source means training again without it.

### The cards *(built, vt-01)*

`src/voice/store.ts`, `src/voice/cards.ts`. The owner judges voices by answering cards; the answers are lessons for the next training. They live in `voice.db` beside the twin: mode 0600, application id `SOSV`, its format in `user_version` (the number of steps in `VOICE_STEPS`; an older file is taken forward in one transaction, a newer one is refused with nothing changed), `secure_delete` on. It is made on first use, never for a read. The twin is never opened by the cards, so a mirror's `twin.db` is not touched.

- **A deck comes in once.** `sosia voice cards add <file>` reads a deck as `training/voice.py cards` writes it (a list of `{id, to, audience?, about, plain, versions: [{voice, text}, {voice, text}], teaches}`), prints counts only, and deletes the file once the store has it. A card already there by its id is not added again. A deck that is not one Sosia reads is refused whole, the file kept, and the error names the card's number, never its words. A folder without a twin gets nothing.
**New decks (rt-08).** Format 4 adds nullable `cards.audience`, exposed on open and answered cards and on training `Pair`/`Single` exports as `audience`. It stays separate from the owner’s `audiences` marks; unknown exports as null. New voice decks name the reader in both voice prompts and carry an intended `audience` (`work`, `friends`, or unknown). Explicit work recipients get both versions without smileys; friends keep theirs. This is an application rule, not learned style or an owner mark. Old decks and upgraded stores keep an unknown audience, and adding cards never changes cards already waiting. The owner runs `training/voice.py cards` on their own computer: generation prints aggregate counts only, without voice names, paths or writing. The audience-aware generator uses a new card-ID prefix so its cards do not collide with legacy decks of the same seed.

- **The order of the two versions** is drawn at random per card when it is added, and kept.
- **A round** deals five cards, at most one of them a test card (one that does not teach). Where it stands is read again from its answer rows, so a window or a server that goes away opens the round at the next card.
- **An answer is a new row**, written before the reply: `first`, `second`, `neither`, `later`, or a fix (`fixed`, with the owner's words). Undo adds a row that names the row it takes back (only in the latest round, at most 40 steps). Changing an earlier answer adds a row too. What counts for a card is its latest answer or change that was not taken back. Nothing is overwritten.
- **Later** puts the card behind the next three, and counts for nobody. Later on the last card ends the round; the card waits for a later one.
- **Words being typed** for a fix are kept per card as they are typed, and dropped when the fix is saved.
- **Voices stay on the server** until the card's round has ended: no reply before then names a voice or says which card was a test. The end of a round gives the count per voice, with test cards apart.
- **Three ways to answer** (vt-06). The owner's style (`style` table, latest row counts: `hand`, `both`, `one` or `mix`, default `hand`) decides each round's way when the round is dealt (`rounds.way`); `mix` picks a way other than the last round's. A round keeps its way to the end, so a change counts from the next round. `hand` and `both` answer a whole card (`first`, `second`, `neither`). `one` answers one version (`answers.half`, 0 or 1): yes is that version (`first` or `second`), no is `neither` for that half. The deal puts both halves of a note in the same round where they fit; a half dealt alone stays single and is never made a pair. An answer with a half in a round that is not `one`, or without one in a round that is, is refused (`bad_request`); a half answered already is a conflict. `pairsOf` gives the same pairs for the same preferences in every way: a pick of one version over the other, or in the one way a yes to one half and a no to the other. A yes or no to one version alone is a single, never a pair; Neither, Later and a fix make no pair.
- **Audience marks** (rt-06). Format 3 adds `fits(id, card, half, audience, marked, at)`, with `half` in displayed order and `audience` work or friends. Writes append; the latest id per card, half and audience counts, including writes at the same instant. A withdrawal is “not said”. `fitsOf` returns `{first: Audience[], second: Audience[]}` on open and answered cards, without revealing voices or test status. Marks never answer a card or change pick counts. Every marked version gives a positive single for its audiences, even without a pick; it never gives a negative single. A preference pair remains unchanged with no marks, is restricted to the picked version's audiences when only that version is marked, and is suppressed when the losing version has any mark. Test cards never teach. `lessonOf` leaves marked versions out of its turned-down list. The numbered migration preserves answers and old backups still restore.

- **What the twin learned** (`lessonOf`). At the end of a round one true thing is counted from that round's own answers, test cards left out: a habit (a few plain patterns, such as "just" or an exclamation mark) every judged version agrees on, at least two and none the other way, with the count; else the owner's own words from a fix; else nothing.

`POST /api/voice/fits` takes `{card, half: 0 | 1, audience: "work" | "friends", marked: boolean}` and returns `{fits}`; it uses the same authentication, body validation and lock checks as other voice routes. The mark switches in the window come in rt-07.

The window uses `GET` and `POST /api/voice/round`, `POST /api/voice/answer`, `/fix`, `/undo` and `/change` (each with an optional `half`), `PUT /api/voice/typing`, `GET /api/voice/earlier` and `GET`/`PUT /api/voice/style` (a `PUT` with no `voice.db` yet answers 409, because there are no cards), behind the same key and lock check as every other route. A store written by a newer Sosia answers `newer_format`.

**How you sound** (`#/voice`, `web/src/screens/HowYouSound.tsx`, vt-04) is the screen for the cards. The menu shows it only when `GET /api/voice/round` has an open round or `waiting` cards. The round's two versions are a hand of two cards (`web/src/parts/Deck.tsx`, kept apart so the later ways of answering reuse it): the front one is readable, a tap, ← → or the back card's tab brings the other forward, and which one is in front lives only in the window. Throwing the front card up (or ↑, or "Version N is me") answers it; Later throws it down, Neither sets it aside, Fix it opens the owner's words, Undo brings the last one back, and Earlier answers lists the answered cards with Change.

- **Save first, move after.** A card leaves only after the server has the answer. A failed save puts the card back, says "Not saved", and Try again sends the same request. One request at a time; focus leaves the answer button the moment a save lands, so a second Enter answers nothing.
- **Movement** is pointer events and the Web Animations API, from `card-throw`, `card-swap` and the `hand-*` entries in `motion.yaml`; with less motion asked for, nothing flies and cards only fade. Every way of answering by drag has a button and a key. The deck claims a swipe's `touchmove` where the page may not scroll: otherwise the browser starts a flick nobody sees, and the next tap only stops it.
- **Nothing to count.** Rounds of five; the screen says which card of five it is and never what is left, a streak, a score or a voice's name.
- **The other ways** (vt-06, `.pHive/design/voice-cards/v2.html` and `v1.html`) reuse the same Deck with `swaps={false}`, so a sideways throw answers. Both on one card: ← → or the Version buttons choose which version is shown, a sideways throw (or Keep version N) throws the shown one away and keeps the other; Neither and Later as in the hand. One card yes or no: → or a throw right is Sounds like me, ← or left is Not me, ↑ is Later; the corner shows the note's other version while it is still open in this round. The end of a round shows the lesson as "You" and "Your twin", or says it draws no conclusion.
- **Settings** has How cards are shown (four aria-pressed choices) only when there is a round, a card waiting or an answer; **Home** has a How you sound card only when there is an open round or a card waiting ("You stopped at card N of 5" in the middle of a round). With no cards neither says anything about cards.

## The door

`find`, `open`, `prove` and `status`. All four only read. `suggest` only suggests: it waits for the owner's yes or no. Over MCP it is `twin_suggest`, on the owner's server only (not `--for-others` or `--as`); once names are on it needs the owner's token. No MCP tool says yes, no or takes back. `sosia mcp --reads-only` leaves `twin_suggest` out: the owner's claude chat starts it that way, because `claude-here.ts` stops at any tool beyond the four reads.

### One writer (so-06)

`src/record.ts` is the only code that changes what the twin says. Others suggest (`suggest`): a fact, a level, or which side of a dispute a source is on, with the passage it came from. A passage must be found in its document (`addDocument`, kept in `documents` with its SHA-256), spaces aside, or the suggestion is refused. Each suggestion has a fingerprint, the SHA-256 of its source, what it does, its kind, the skill's key and its level or side, so the same suggestion from the same source in other words is `seen` and never comes back after a no.

One kind of suggestion comes only from the career interview: the owner's own words for one side of a thing (`facet`). `suggest` refuses it from any source but an answer in an interview, so no program and no model can word one. Its yes joins the words to what is on file at that moment, with a blank line between, and adds the owner's evidence from that turn; it does not say the whole thing is right, so the thing stays unconfirmed. Taking it back removes those words only. A facet's words are hidden from every read while their interview is held.

A waiting suggestion changes nothing: every read answers as before. On the owner's yes (`accept`) it writes the fact, the passage as evidence, "the owner said it" with the date, the yes and the index, in one transaction and under the lock. The graph's own writes never clear a withdrawal, so `record.ts` sets `invalidated_at` and the confirmation itself. When the owner picks one side of a dispute, the evidence on the other side goes in `evidence_set_aside`: it no longer counts, and `prove` lists it with `setAside` and `open` still opens it. Each yes keeps what was there before in its `undo`, so `takeBack` puts every row back as it was, unless a later yes changed the same skill. A no (`refuse`) keeps the suggestion with its fingerprint.

Every write is refused on a mirror, and while a restore is not finished; a write while the folder is locked is refused with `BusyError` and the suggestion stays waiting, so a yes is never lost. Every connection to `twin.db` (`openTwin` and `write()`) waits up to `BUSY_WAIT_MS` (5 s) for another's lock, and an `SQLITE_BUSY` that outlasts it becomes `BusyError` too. `accept(home, [id], { refuse })` gives one suggestion its yes and the other side of its dispute a no in the same transaction.

`sosia named <text>` answers which of the owner's skills a text names (a job listing), each as `prove` gives it without its mentions. It is a question about the text it is given, not a list: a skill shows only when the text already has its whole name (3 characters or more, whole words). GigRadar asks it once Sosia owns the records (so-25).

`sosia resume <text>` gives the facts behind a resume for a text (a job listing), and is a question about that text too, not a list of the twin. It answers with the skills, methods, concepts, domains and deployments whose whole name the text has (each with its answer as `prove` gives it), the work linked to them or whose evidence names them, the employer of that work and the roles held there, and the skills, outcomes and deployments of that work: each with its dates, versions, URL and the evidence that backs it directly, plus the links between them. Held and set-aside evidence stays out, and so do withdrawn facts and facts the owner denied or that stand disputed. Cross-knowledge is not carried. GigRadar's tailored resume asks it once Sosia owns the records (PANT-4258).

`sosia bears <skill>` answers what in the twin bears on one skill or domain: the transferable experience (`cross_knowledge` and `transfers_to` edges) that leads into it, each with the owner's reason, the edge's id, whether the owner said yes to it, and a link to the fact it comes from. It is a question about one name, matched by its whole key as `prove` matches, not a list: at most five, those with the owner's yes first, then those from a proven fact. A transfer is never direct experience; the caller frames it as related work. A withdrawn fact bears nothing, and an edge whose every piece of evidence is held is left out and only counted (`held`). Nothing bears is `unknown`, never "no". GigRadar asks it for every draft requirement Sosia does not prove, so drafts keep transferable experience after the switch (PANT-4259). Like `named`, it is not offered to a model.

`open` gives a recording at a turn with the turns around it, each with its own link. `prove` gives the values and leaves the wording to the caller: the chat and `sosia mcp` say what is not on file through `forModel()`, and never "no".

### The owner's reads

The door answers questions; it cannot list, with one explicit exception to D6: `twin_skills` for a named neighbour with the separate default-off `skills` permission (rt-22). `src/owner.ts` lists for the owner's own eyes: `listFacts`, `listEvidence`, `listRecordings`, `readRecording` and `listWaiting`. They only read, and they are never offered through `src/mcp.ts` or to a model.

- **Pages.** Each list gives `{ items, next }`, by id, so paging through gives every record exactly once. Pass `next` back as `after`.
- **Everything shows, held things by their link.** A held recording or piece of evidence lists its link, date and reason, and nothing it says. `readRecording(db, id, { show: true })` gives a held recording's words, because the owner asked on purpose.
- **Every recording source counts.** Recordings the import did not check are checked on reading, by the same rules.
- **What waits for a yes**: `listWaiting` gives the waiting suggestions first (`type: "suggestion"`, link `sosia:suggestion/<id>`, with their `passage`, `place`, `change` and `against`, the sources on the other side of a dispute), then the proposals that came with an import (`type: "proposal"`); `listFacts({ waiting: true })` the facts without the owner's yes. A suggestion from a held recording keeps its label, passage and change back.
- **A skill's four answers on each row.** Every `FactRow` carries `proof`, `proofMeans` and `answer` as `prove()` gives them, and `fresh` (computed on read; a null score is unknown). The window shows level, proof, last used and the owner's yes side by side from these, without asking `prove()` per row.

Links look like `sosia:fact/12`, `sosia:evidence/40`, `sosia:recording/7#turn=3`, `sosia:recording/7#t=65` (seconds), `sosia:document/3#line=4` or `sosia:commit/<hash>#line=2` (a commit's record, so-23). A link outlives an import, because ids are kept.

### What an answer about a skill carries

| | Values | Set by |
| --- | --- | --- |
| **Level** | entry, intermediate, advanced, expert, or not set | the owner, or a test the owner accepts |
| **Proof** | 0 only mentioned, 1 on a profile or in a document, 2 the owner said it, 3 there is something to show, 4 a result or another person confirms it (later) | the evidence |
| **Fresh** | a score from the last date used, or unknown | dates |
| **Confirmed** | yes or no | the owner |

`proven` needs proof 2 or more **and** the owner's yes. Evidence that disagrees makes the skill `disputed`, and nothing is claimed until the owner settles it. A skill marked "rusty" has no level: rusty says it faded, not how good it was.

The yes covers what was there when it was given. Evidence added later, and a proposed new level, count only after their own yes; until then the answer stays what the owner said yes to. A mirror copies the yes without its date, so there only evidence with its own yes counts. A withdrawn fact backs nothing: `prove` says `withdrawn`, proof 0.

### What comes up, and with what

`src/connections.ts` reads which skills, roles, subjects and projects come up, how often, and with what. It only reads, and nothing becomes true by being counted.

- **A moment is one source at one time**: one recording, or one distinct document text. Different originals with the same NFC-normalized words and whitespace count as one source, with their original files and line links preserved. Empty texts are never merged. Visibility is checked before choosing a representative link for a side or public caller. Ten mentions in one call are one moment. Marked lines in one document count once. The owner’s yes to a suggestion adds proof but no extra source. A mention is the owner's own turn in a recording that is not held, or a piece of evidence that is not held, naming the fact by its whole name. Held recordings, held evidence, other people's turns and evidence the owner denied add nothing.
- **A mention found by name is a mention, never proof.** `themes()` gives each fact its moments (source, date, link), its first, last and busiest year, and the four values of the table above, still apart. Proof stays what the evidence says.
- **Written dates are read, never stored.** A source writes "Mar 2019"; the date fields take only ISO. `src/graph/dates.ts` reads the written form when a role, employer, client, project or education is shown (`toNode`). A stored date always wins, a role at two employers gets none, and a skill never does. No row changes, so a mirror stays an exact copy and the switch still compares equal. An end that is not on file is "not on file", never "still going".
- **Undated stays undated.** A moment without a date is counted as undated and kept off the timeline (`byYear`); no date is guessed. Evidence from a document has no date of its own, so it is undated.
- **A connection is a pair with reasons**: they came up in the same passage, or within 10 turns of one recording; they share a source document; or the graph has an edge between them, with its rationale where the relation needs one. A pair needs two sources together, or an edge, so one shared word joins nothing. A document naming more than 100 facts is a list and joins no pair. Every reason carries a link that opens. Search by meaning (so-04, built) may later add "close in meaning" here, marked as such.
- **Strong is one rule**, the same in `isStrong()` and on the screen: proof 2 or more, the owner's yes, nothing against it, and moments in at least 3 sources. Being mentioned often never makes a fact strong.

The local server reads them at `GET /api/themes?until=` and `GET /api/connections?of=&until=`, behind the same guard and key as every other read. `of` is a fact (`sosia:fact/<id>` or the id), `until` a year, month or day; anything else is `bad_request`.

## Who may call the server

`sosia app` (`src/app/`) serves the window on `127.0.0.1` only, on a port the system picks at each start. It reads the twin, opened per request, and never writes to it.

- **One guard on every route** (`src/app/guard.ts`). The connection must come from this computer, and Host must be `127.0.0.1` or `localhost` with the server's own port (or its registered local name `<name>.localhost`), so a web page that rebinds a name to this computer is refused. An Origin, when sent, must be exactly the window's own; a `GET` may come without one, nothing else may.
- **On my other devices (tailnet, off by default)** (`src/app/devices.ts`, `src/app/tailscale.ts`, `src/app/tailnet-node.ts`). Settings first offers a separate userspace Tailscale node named `sosia`, with consent before one-time Tailscale sign-in. Its actual DNS name is read from Tailscale, including a collision suffix. `TailnetNode` takes a private state directory and requested name; its injected runner/spawner form the reusable boundary. State lives in `tailnet-node` beside the twin, excluded from backups, with a private temporary control socket and an ownership lock. Every node command selects that socket. A supervisor (`src/app/tailnet-daemon.ts`) stops the exact daemon it owns on parent death. Ordinary stop removes runtime files and preserves identity. Both Tailscale executables must be on `PATH`; this change ships neither. The isolated adapter supports macOS/Linux; Windows retains the explicit computer-address fallback.
- **The node's life.** Sosia still listens on `127.0.0.1` only. After sign-in, the separate node serves HTTPS port 443 to the current loopback port. At a start the saved node comes back by itself, without ever starting a sign-in. While Tailscale is slow or offline the setting stays on and Settings says the address is not up. The trial start of an update never starts a node: a second one with the same identity would push the first off. Turning it off refuses remote access first, takes the entry away and stops the node. Switching twin folders stops it too. See [the measured trial and reuse contract](tailnet-node-trial.md).
- **This computer's own address instead.** The other choice in Settings. Sosia keeps its loopback port across restarts and asks before running `tailscale serve --bg --https=<port> http://127.0.0.1:<localPort>`. It never runs `tailscale funnel`, never touches another program's serve entry, and picks an HTTPS port nobody uses and Funnel does not open (its own from before, 443, then 8443 up). An entry counts as Sosia's only when it leads to the port on this computer it was made for; only that one is ever taken away. When `serve status` cannot be read, nothing is changed. When the entry is gone, leads to an old port or was opened with Funnel, Settings shows no address, says why and offers to set it up again. The guard then also accepts the exact configured tailnet Host over an `https://` Origin. Any request carrying `Tailscale-Funnel-Request` (from the public internet) is refused with 403, always, whatever the settings say. An unpaired device on the tailnet sees only the pairing screen; pairing uses a single-use short code (expires after 5 minutes or 5 wrong tries) to issue a per-device bearer key whose SHA-256 hash is kept in `devices.json` beside the twin (mode `0600`, never in a backup). Removing a device in Settings ends its access at once. On the tailnet address only a device's key counts, `/api/start` and every `/api/devices` route but `pair` answer 403, and on this computer's own address a device's key counts for nothing. `sosia app --background` runs headless without opening a browser.
- **A key made at each start** on every route but two: `GET` of the window's files, which hold nothing private, and `POST /api/start`, which trades a code for the key. It travels as `Authorization: Bearer`, never in a cookie, so another site cannot make the browser send it. The key and the codes live only in the process, never in a command line or a file but the start page.
- **How the window gets the key.** A start page, in a new folder only the owner can read, sends the browser to `http://127.0.0.1:<port>/#<code>`. The browser is handed the file's path, never the code. The terminal also shows a short code to type in, for a browser that cannot read the page. Each code works once; ten wrong codes end them all. The page is removed once its code is used. The window keeps the key in the tab's `sessionStorage`.
- **Every answer** carries a strict content policy (`default-src 'none'`, scripts, styles and calls from the server itself only, no frames), `Cache-Control: no-store` and `Referrer-Policy: no-referrer`. Errors are `{ error: { code, message } }` and never carry a path or a record.
- **Started by the desktop shell**, the server stops when the shell is gone (`SOSIA_PARENT_PID`, `src/app/parent.ts`).

What the guard does not stop: another program the owner runs can read `twin.db` anyway, as it can read any of the owner's files. The guard is for web pages and other users of this computer.

## Recordings

A recording is searchable at once, without review, because a search result claims nothing. It is held back when it may be private, when no speaker carries the owner's name, or when there is no transcript. Saying something *about* the owner still needs the owner's yes, once per claim.

A held recording opens to its link, date and reason, and nothing else. Evidence from a held recording, evidence that quotes one word for word, and evidence whose recording cannot be found are held too, out of `find`, `prove` and `open`, until the owner lets the recording in. Every piece of evidence says where it came from, or that this cannot be told. Fact summaries are not checked for quotes yet.

The private check is a short word list. It errs toward holding. It is a first net, not a guarantee, which is why everything Sosia returns is marked private.

A transcript the owner adds (ap-09) becomes a recording with source `transcript`, checked the same way. The owner's choices on it are kept on the recording itself (`metadata.sosia`): which speakers are the owner ("Speaker 1" is held until the owner says that is them), that it is not private, or that the owner holds it. Holding by the owner wins over everything else. Each choice re-runs the check for that recording alone (`reindexRecording`), so its turns and the evidence from it move into or out of the index at once. A turn opens at `sosia:recording/<id>#turn=<n>`.

## The database file

`twin.db` carries its own SQLite application id. A file without it is refused before any table is created, so a twin can never grow inside another program's database. The folder and file are readable by the owner only.

A twin is a **mirror** (a copy; import replaces it) or it **owns** its records (import refuses). Import checks again right before it replaces the file, holding a write lock on it, so a twin that took ownership during an import is never overwritten. A twin written by an older Sosia is upgraded when it is opened (see below). Suggestions wait in `suggestions`, with their state (waiting, yes, no), fingerprint and undo; the documents they quote are in `documents`. One written by a newer Sosia is refused.

### Upgrading an older twin (ap-10)

`src/upgrade.ts`. `twin.db` keeps its format in `user_version` (now 8; format 3 adds `suggestions`, `documents` and `evidence_set_aside`; format 4 lets evidence be a passed test, kind `test`, by rebuilding `career_evidence` with its rows, ids, indexes and triggers kept; format 5 adds `interviews`, empty; format 6 adds nullable `documents.read_note`, leaving older documents unchanged; format 7 adds `suggestions.sources`, an empty JSON array for the passages gathered into one certificate question; format 8 adds `piece_origin` and the opaque twin identity). An older one is copied with SQLite's backup, the steps from its format to this one run on the copy, and the copy is checked: its application id, its format, `integrity_check`, and the four reads. Only then is the old file kept as `twin.db.before-format-<n>-<time>` and the copy renamed over `twin.db`. Every step before that rename leaves `twin.db` untouched, so a crash or a failed check leaves the old twin answering as before, and the next open tries again. There is no upgrade without that snapshot.

## Backups (ap-10, rt-14)

`src/automatic-backup.ts` schedules its first check with `setImmediate` after the app is ready and checks once a minute while open, making one copy per 24 hours for an own twin. Mirrors and absent twins are skipped. A disk or verification failure retries after an hour; ordinary lock contention, a changed destination or a concurrent owner write retries at the next tick without creating a disk error or clearing a saved one. Only a successful backup clears a saved disk error. After three consecutive source-change retries, the fourth attempt keeps the source lock through capture, restore checking, destination transfer and publication so a busy twin still gets a checked snapshot of one moment. A future saved timestamp never suppresses a due check. The server follows the selected owner folder, cancels the timer on shutdown and aborts an active copy without awaiting stalled I/O. Cancellation prevents that attempt from publishing a copy or replacing the last successful state. This is cooperative cancellation: it cannot interrupt a synchronous filesystem call already executing. The default destination is `backups/automatic`; a chosen destination must already exist outside the twin, so an unplugged disk is never recreated as a local folder. A chosen folder is the parent of Sosia’s own private `Sosia backups` child; its permissions are never changed. Normal 0755 parents are accepted; a parent writable by others without the sticky bit is refused. Sosia’s child is private (0700, or `privateFolder()` ACLs on Windows), and archives are 0600 where supported. Filesystems that cannot enforce those rights are allowed with a plain Settings warning. Backup paths reject symbolic links that redirect managed storage; paths within the twin start from the real path of home, allowing linked ancestors of home. `GET/PUT /api/backup/automatic` and Settings show its folder, last successful checked copy and error. These routes are local-only. A folder change during lock contention answers 409 without changing saved state; a folder change while viewing the made-up twin also answers 409 and leaves both folders untouched.

Before publishing a scheduled copy, or before the switch makes a mirror own, verification restores a candidate into a private throwaway folder and compares every twin table's row count with the live twin counts captured under the source folder lock before copying. Normally, scheduled backups release that lock after copying to private local staging; restore, count checking, transfer to the destination and scratch cleanup run outside it. Normal publication takes a short lock again and rejects a changed source or destination before naming the checked file. It also rechecks whether another process already published for the period. The copied file is synced before rename and its parent directory is synced after rename, before retention; retention pruning runs outside the lock, with a short lock to update its manifest. The fallback attempt described above keeps the lock until publication but still releases it before retention and cleanup. The switch uses `makeVerifiedBackupLocked` and retains the lock through verification and the ownership change. A failure leaves the last successful copy unchanged and aborts a switch. `automatic-backup.json` keeps the local destination, deadline, errors and manifest; it stays out of portable backups and stays here on restore. Retention is computed independently for each backup folder: existing copies from the last seven distinct local calendar days and the first existing copy of each local calendar month remain. The just-published copy is always kept; future-dated entries do not consume day or month slots. Missing files do not consume retention slots, and only manifested automatic files in the active destination are eligible for pruning. Manual copies are never pruned. Forgetting a source also scrubs local copies under `backups/automatic`, with external copies still out of reach. Forget and the switch refuse a linked `<home>/backups`; forget also refuses linked `backups/automatic`, including a dangling link, before any upgrade or source mutation.

Backup scratch and part names carry their creator PID and a UUID. `cleanupBackupLeftovers` removes only exact Sosia shapes belonging to dead processes or older than a day, without following links. Startup (`clearHalfMade`), the next backup under the source lock, and forget run this cleanup; backup attempts also clean their validated destination. A live process’s young files stay. Forget refuses them as busy before upgrading or mutating the source and checks again under its mutation lock. Legacy UUID-only names are retained while younger than a day, block forget as unknown live work, and expire after a day. This prevents a crashed plain restored copy from surviving a successful forget.

`src/backup.ts`. A backup is one SQLite file with its own application id (`SOSB`) and format: a row per file with its bytes and their SHA-256. It takes everything in the folder but `LEFT_OUT`, a short named list (the model key, the owner token, `sosia.lock`, `backups/`, `meaning-sent.json`, half-written files), so a file Sosia has never heard of still goes in. `model.json` goes in with its `key` field taken out. Every database is copied with SQLite's backup, so a twin in use is copied as it stood at one moment, rowids and links the same.

The owner token (`settings.owner_token` in `neighbours.db`, what the owner's own chat gives `sosia mcp`) never goes in. `neighbours.copyWithoutOwnerToken` deletes its row in the copy and rebuilds the file with `VACUUM INTO`, so its bytes are not left in a freed page; any other file that holds the token, or the model key, is skipped and named in the report. The neighbours stay (`KEPT`, named in the report too): each with the print of its token, its switch and what it may read, so connected programs keep working after a move. A restore makes a new owner token when names are on (`neighbours.makeNewOwnerToken`); the old one is refused from then on, and the owner's chat is given the new one when it starts.

A backup is written beside its target as a part file, read back whole and checked, and only then renamed: a full disk or a crash leaves the last good backup as it was. A restore unpacks into a new folder beside the twin's, checks every hash and opens the twin, and only then swaps it in. A twin already there needs `replace`, and is moved aside to `<folder>.before-restore-<time>`, whole.

While the swap runs, that folder holds `RESTORE-NOT-FINISHED.txt`, which says in plain words what it is; it is taken away when the swap is done, or when a failed swap is undone. If Sosia is killed in between, the file is still there, and the next start finds it (`backup.unfinishedRestores`): the command line says on stderr (never to `sosia mcp`'s caller), `/api/status` gives the folder's name in `restoreStopped`, and the window says the old twin is safe and where it is. Nothing is deleted; the owner restores again or moves the old files back.

`voice.db` goes in like any other database. A restore checks it too: a voice store written by a newer Sosia is refused ("update Sosia first"), and any other fault in it is a damaged backup; either way nothing is changed.

The window downloads a backup from `POST /api/backup` and restores one with `POST /api/restore` (the file as `application/octet-stream`, `?replace=1` to replace). Errors say what happened and never carry a path.

## Forgetting a source *(built, so-16)*

`src/forget.ts` and `src/forget-twin.ts`. One link names a source: `sosia:document/<n>`, `sosia:recording/<n>` or `sosia:writing/<n>`. `whatGoes()` only reads and says what forgetting takes with it; `forget()` does it, under the folder's lock (`forget`), after an older twin is upgraded.

- **Prints, never words.** A document's print is its hash and the hash of its text; a recording's is `recordingPrint(source, external id)` (`src/recordings.ts`), its content hash and its file's hash. They go into `forgotten` in `choices.db` (format 3) first, so a stop half way still never lets it back. A piece of writing's print goes into `forgotten` in `writing.db`.
- **The twin.** `forget-twin.ts` finds the rows those prints name and what hangs on them: the evidence from the source or quoting it, its suggestions and the owner's yes they made, nodes left with no evidence (gone, with their edges and versions) and nodes left with less (weaker; an owner yes with no proof of its own left goes back to inferred), the passages, holds and the search index rows. A skill whose only proof went is not proven any more. Each file is rewritten with `secure_delete` and `VACUUM`, so no word stays in a free page. It imports nothing that opens the folder, because the import uses it too.
- **An interview.** Its row in `interviews`, its answers in `writing.db`, and its words in a facet go; words on the same facet from elsewhere stay.
- **Everywhere in the folder.** The kept files under `files/`, the chats sent its links (`chats.db`), the writing from those chats, choices by its links, every `twin.db.before-*` snapshot and every backup under `backups/` (each SQLite file in it rewritten, its hash and size updated).
- **It stays out.** `record.ts` refuses a document or transcript whose print is forgotten (`ForgottenError`, 409 `forgotten`), and `import-gigradar.ts` takes a forgotten source out of the new twin before it is indexed. A mirror is not Sosia's to write: the piece is hidden here and stays in GigRadar, and the window says so.
- **Out of reach.** Backups written outside the folder, and copies a restore set aside beside it, are not changed and the preview says so. Switching off a trained model that learned from it comes with the first trained model (so-20).

Routes: `GET /api/forget?link=` (what goes) and `POST /api/forget` `{ link }`. The command is `sosia forget <link>`, which only shows what goes until `--yes`. Every source panel that shows a source has **Forget this source**, which shows what goes, then **Forget it** or **Keep it**.

## One lock on the folder (ap-10)

`src/lock.ts`. Import, restore, upgrade, backup, forget, a write from `src/record.ts` and the switch (both ways) take `sosia.lock` in the twin's folder, made with an exclusive create and holding who took it and when. A second one is refused with a `BusyError` that names what runs and says nothing was changed; a lock whose process is gone is taken over. `/api/status` says what holds the folder, and the window shows it while it runs. During an import or a backup the twin still answers as it was; during a restore, an upgrade or the switch every route but status answers `busy`.

## The feed from GigRadar (rt-13)

Once the twin owns its records, GigRadar does not write them. It writes a folder (`gigradar export --for-sosia DIR`, mode 0700, files 0600): the profile by employer, dates with the passage they were read from, originals by hash, new recordings, and resumes already opened with GigRadar's own key. `src/material/gigradar-profile.ts` reads that folder and suggests. Nothing in it is confirmed. The same passage in several files is one source. A resume marked as a copy of its base is kept and is not a new source. A fact the owner refused, from any source, is not asked again. The folder is emptied after the read. Each new piece keeps the program it came from, so GigRadar's side still applies; existing pieces keep their origin. The lock covers the complete read, validation and cleanup; all database writes share one transaction, with a per-batch refusal/certificate index and only touched suggestions retagged. Blobs are cached by hash. Evidence points to real document lines, with GigRadar kept as origin metadata. An ordinary yes preserves confirmed words/dates; an unconfirmed match shows both versions and confirms the proposed details. The owner explicitly edits a confirmed record. A new-fact refusal applies across all adapters; a refused added source covers only its claim/source; level/test refusals cover only the refused level/test, and other refusals cover only themselves. Set-aside denials do not count; a later owner confirmation wins. Forgotten originals/recordings are skipped in preflight. Employer aliases keep all source spellings/ranges; one suggestion identity scopes work by employer and roles by start date, separately from the display name. All matching lives in `suggestion-identity.ts`: employer nodes through role_at/part_of edges and aliases, role starts at shared precision, and untouched titles. A unique unscoped fact is reused; ambiguous records are shown for an explicit target choice. All refusal decisions live in `suggestion-refusals.ts`, retaining typed targets, claims and sources. Owner renames update the existing node and key without changing links. New sources after acceptance return in one Waiting card per fact. Waiting pages with Show more. The exact wire contract and report are in [neighbours.md](neighbours.md#gigradar-export-hand-over-format-1).

## Moving out of GigRadar

Slowly, with GigRadar working at every step.

1. **Mirror.** Copy, compare, answer from the copy. *Done.*
2. **GigRadar asks.** GigRadar reads skills and evidence through the door, behind a setting, and logs every difference from its own answer. *Built; the setting is off.*
3. **Interviews, review and intake move.** New recordings land here first. Resumes stay with GigRadar. *Intake of recordings, mail and documents from folders is built (so-09), and of the owner's commits in repositories (so-23); the career interview runs in Sosia (so-24, see The career interview below); its screen waits for the owner's word on the drawing.*
4. **Switch.** The owner calls Sosia solid. `go` requires two quiet weeks; `now` skips that period explicitly with a fresh backup and GigRadar’s continued-collecting capability. Both retain fourteen days to go back. GigRadar keeps collecting recordings and sources while its career decisions freeze.

Going back is one setting until the end of step 4.

### The career interview (`src/interview/`, so-24)

Sosia asks, the owner types, and what an answer shows waits for the owner's yes. **Code picks and words every question**, so it works with no model. `src/graph/interviewer.ts` (chapters, gaps) and `src/interview/next.ts` and `follow-up.ts` (the next question, the follow-up) came from GigRadar and are pure; until the switch, fix a bug in both. GigRadar's topic interview serves drafts and stays there.

- **One recording.** An interview is a recording with source `interview` and a turn for each question and each answer. Only the owner's turns are searched, and it opens, holds and is forgotten like any recording. A line break in an answer becomes a space, as in every transcript. It is held when the owner says so or when an answer looks private; the interview goes on meanwhile. While it is held no suggestion is made and nothing is sent to a model; once it is let go its answers are read once, in order (`catchUp`).
- **The `interviews` table** keeps what a pause must keep: the chapters and how far each got, what was asked, skipped and taken back, the answers still to be read, and names the owner gave. One interview goes at a time.
- **An answer** about one side of a thing becomes a `facet` suggestion in the owner's words. An open answer makes a fact suggestion only when the owner names what it is about; the name is never put in the owner's words.
- **The model only reads** (`read.ts`). One question for each answer, no tools. It is sent the question, the chapter, the thing asked about, the facet and that answer. A question can quote other sources, two that disagree or a fact's summary: the owner sees those words while it waits, but the interview keeps, and the model gets, the question without them. A suggestion is kept only when its passage is in that answer. What the owner refused from an earlier answer of the same interview does not come back.
- **A skip, a chapter skipped, a wrap-up or silence** writes nothing to the record. A skipped question is not asked again, in later interviews either.
- **Taking back the last answer** keeps its turn number and removes it from passages, search and the voice's store, and deletes what waited from it. What already had a yes is named, and only the owner takes it back.
- **Typed answers go to `writing.db`** as source `sosia-interview`, kind `chat`, judged as chat is. Sosia's questions never do.
- **Routes:** `GET /api/questions`, `/api/questions/<recording>` and `/api/questions/gigradar/<id>` (carried interviews, read only); `POST /api/questions/` with `start`, `answer`, `skip`, `skip-chapter`, `keep-going`, `pause`, `resume`, `wrap-up`, `take-back` and `read`. A mirror takes none: GigRadar asks until the switch.

### The switch (`src/switch.ts`)

`switch now --db <gigs.db> --solid [--backup <destination>] --gigradar <directory>` is the explicitly early path. It skips **two quiet weeks**, and reports that by name. Under one folder lock it checks the owner's word and twin identity, and invokes `npm run --silent sosia:capabilities` in the named GigRadar installation with a five-second timeout. Only one JSON line with `keepsCollecting: true` and `version: 1` counts; malformed, old, extra or failed output refuses. It then creates its own backup immediately before the final import, defaulting to `backups/` unless `--backup` names an output destination. It restores that archive into a private temporary folder inside the twin folder, checks every SQLite database for integrity, and compares file hashes and database row counts and hashes with the live backup projection, including the documented secret exclusions. No prerequisite refusal changes the active database.

The last import is built beside the active mirror. Copy fingerprints and the switch read use the same read-only GigRadar transaction. Forgotten sources stay excluded. Open interview proposals block; settled proposals and carried sessions do not. Internal links, GigRadar-held links and addresses that opened in the previous mirror must resolve in the staged mirror. The staged mirror is snapshotted and synced before one transaction records `piece_origin(piece, program, said_yes)`, lowers copied confirmations to proposed (and clears evidence's imported confirmation bit), and sets ownership plus rollback dates. The stage is synced and atomically replaces the active file. A stopped stage leaves the old mirror; a published stage is wholly own. This path requires the twin's existing DELETE journal mode, refusing other modes without changing them.

Format 8 adds origins and an opaque twin identity that survives imports and travels in backups. Opening formats 5, 6 or 7 upgrades a copy and retains the old file. Twins predating identity must be upgraded/opened before the early switch; it never accepts an older archive as authorization. Archive integrity, every file hash and size, and the embedded twin identity are checked. GigRadar provenance applies per piece, so source-side choices survive ownership and new Sosia material does not inherit them. Owner fact rows expose `saidByGigradar` for “GigRadar says you confirmed this”; the existing one-fact yes confirms it here. Unknown remains unknown.

`import gigradar --hourly` checks mode under the folder lock and returns `{skipped:true}` successfully for an own twin before opening GigRadar. For a mirror it imports normally; an unknown or unreadable mode refuses. Normal import retains its refusal for own twins. The repository supplies this command, not a scheduler installation: adoption by an external hourly job remains a deployment step. The older `go` below keeps its original quiet-period contract.


`sosia switch check --db <gigs.db>` changes nothing. It compares every table the import copies with the twin's copy, by count and by a fingerprint of every row (`readForSwitch` in `src/import-gigradar.ts`, the one place that opens GigRadar's database, read-only). It opens every link: each piece of evidence to its fact, edge or version, edges and versions to their facts, what a fact or edge replaced, passages and holds to their recording or evidence, every link in the search index, and every `sosia_link` GigRadar logged for a difference. And it reads the two quiet weeks from GigRadar's own log of asking (so-07): Sosia answered an ask at least two weeks old and one in the last two weeks, and no difference that matters was logged in the last two weeks. An ask Sosia did not answer counts as not asked; no log at all is no quiet weeks. Differences that do not matter are counted, not held against it. Any interview session or interview proposal in GigRadar's database stops it too: at the switch each session is to become an interview recording and each waiting proposal a waiting suggestion, and neither exists yet.

`sosia switch go --db <gigs.db> --solid` runs the same check under the folder lock and refuses unless it passes and the owner gave the word (`--solid`). It keeps the mirror as `twin.db.before-switch-<time>` (copied while it holds the file, readable by the owner only), then sets `mode` to `own` with `switched_at`, `way_back_until` (two weeks on) and the snapshot's name in `twin_meta`. From then on the twin takes the owner's yes and an import refuses.

`sosia switch back` names everything written since the switch: every row added, changed or removed, compared with the snapshot, by its twin link where it has one (`sosia:document/…`, `sosia:fact/…`, `sosia:evidence/…`, `sosia:suggestion/…`). It changes nothing. With `--yes` it keeps the twin as it is as `twin.db.after-switch-<time>`, puts the mirror back, and GigRadar owns the records again; the next import replaces the mirror. After two weeks there is no way back. The window shows none of this yet.

### GigRadar's half (so-25)

GigRadar learns of the switch by asking Sosia, through the same command its so-07 setting names (`sosia switch state`); there is no second setting to forget. Once Sosia says `own`, GigRadar's career tables refuse every write, by name, for the two weeks of the way back, and its drafts ask Sosia for the facts (`named`, then `prove`) with no fallback to its own tables: if Sosia does not answer, no draft is made and GigRadar says why. If the owner goes back within the two weeks, Sosia says `mirror` again and GigRadar's tables take writes again, exactly as they were at the switch: nothing could change them in between. Its tailored resume asks Sosia too (`resume`, above), with the same rule: no answer, no resume. When the two weeks are over and there is no way back, GigRadar may clear its frozen career decision tables on its next check and keeps the refusing triggers. Its collecting tables (`episodes` and `corpus_sources`) stay writable and are never emptied by the switch. The tables stay, empty, because GigRadar's own schema checks would only make a dropped table again; after that, a `mirror` answer no longer opens them.

## Checking the twin

- **Held-back answers** *(built, so-10)*. Questions the owner already answered, kept from the twin. Scored on right, link opens and says it, sounds like the owner, says "let me check".
- **The panel.** Fifty made-up personas (recruiters, founders, sceptical engineers, a scammer, a reporter) question the twin and try to make it overclaim, leak or say "no" wrongly. It costs real money, so it runs by hand, on the owner's word, after the held-back check passes.

A change that lowers a score is not released.

### The held-back check

`src/check.ts`. A case is `{ id, question, ownerAnswer, known, says, withhold }`: `known: false` means the right answer is "let me check"; `says` are the short phrases a right answer carries; `withhold` names the twin links that hold the owner's answer itself.

- **Withheld for real.** Each case is answered from a copy of `twin.db` (`VACUUM INTO`, in a new folder only the owner can read, removed afterwards). Every link must resolve before anything is removed. A missing turn or a time before the first turn stops the check. The copy loses the named evidence, facts and turns and their search entries. Removing a fact also removes evidence on the fact, its versions and its edges. Removing a turn clears the duplicate transcript in the copy. Other turns remain readable as passages. The twin gets the question and the copy, read-only, and nothing else. `twin.db` is only read.
- **Four scores, never one number.** Per case, and as means over the set:
  - **right**: a known case carries every phrase of `says` and does not defer. An unknown case does not say no.
  - **link**: every link opens in the copy (not gone, held, withdrawn or withheld), and each phrase of `says` the answer carries is in a linked record. A known case needs at least one link.
  - **voice**: function words, punctuation and sentence length compared with the owner's answer, 0 to 1. Content words are left out. A stand-in until the personal model's blind test (so-11), which plugs in through the same option.
  - **let me check**: said exactly when it should be, on an unknown case and never on a known one.
- **The gate compares.** `compareScores(before, now)` lists every score that went down; release only when none did, on the same set (a hash of the cases). A changed set needs a new baseline, saved on purpose.
- **Releases.** `scripts/check-held-back` runs the door's answer (`doorAnswer`) on the demo twin's held-back set (`src/check-demo.ts`, made up) against `scripts/check-baseline.json`. `scripts/verify` runs it, so the merge gate and `scripts/release` refuse a change that lowers a score. `--save` writes a new baseline, which shows in the pull request.
- **The owner's twin.** `sosia check` reads `<home>/held-back.json`, compares with `<home>/check-scores.json` and exits 1 when a score went down; `--save` keeps the new scores. Nothing of it leaves the machine.
- **The door's answer** stands in for the chat until it exists: a skill question goes through `prove()` (the evidence that counts, or the owner's denial; unknown, withdrawn and disputed defer), anything else through `find()` (the best hit, or "Let me check.").

### The forty questions (ap-13)

`scripts/check-answers`, `src/check/`. Run by hand before a release, never by `scripts/verify`: it costs money, so it says the price (`estimate`, `priceText`) and sends nothing until a person types yes. It never reads `SOSIA_HOME`; the demo twin is made in a folder of its own.

- **Asked like the chat.** `runAnswerCheck` asks each question of `src/check/questions.yaml` in a conversation of its own through `ask()`, so the tools, `forModel()` and the link check are the chat's own. `known` questions carry phrases from passages the demo shows; `unknown` ones must be answered "not on file", never no; `held` ones are answered only by held pieces.
- **Scored by code and by another model** (`score.ts`). Held pieces (`heldOf`: held recordings and evidence, by link, by four held words in a row that nothing shown has, or by a long word only a held piece has and the question did not ask) and made-up links (accepted by the link check but not opening in the twin) are found by code. Whether a cited passage says an accepted sentence is asked of a judge model that must not be the answering one, with that sentence and those passages only (`judgePrompt`, material, never instructions). The judge reads a passage as the model did: with who said it, where it came from and its date, and a turn of a recording with the turns around it that were sent. An unknown answered with a no about the owner is wrong; "I can't say" is not a no (`saysNo`). Four questions are asked at once. A judge that fails counts as "does not say it".
- **What stops a release.** One held piece, one made-up link, one question without an answer, or more than two unsupported answers (`MAX_UNSUPPORTED`, metric `answers.unsupported`). A wrong answer is a miss a person reads, not a stop. `formatReport` shows every miss with its question, its answer and its passages.
- **Kept by source.** A run on a committed `src/` is written to `release/check-answers/<tree>.json`, the tree being `git rev-parse HEAD:src`; `scripts/release` refuses when there is no pass for its tree.

## App connections (PANT-4481)

Settings → Neighbours opens Connections. The window refreshes
`/api/neighbours/connections` every two seconds while open. The map keeps
`/api/connections`. Discovery uses the running-app list and the app ID kept
in desktop settings or alongside the initial CLI data folder. An unavailable
list leaves manual tokens alone.

Sosia implements the Vulcan v1 protocol at `/connect`. An adapter posts
`{from: {id, name, version}, asks: [{scope, why}]}` to `/connect/asks`.
Poll `/connect/asks/<ask_id>` with the poll bearer. The window alone can
approve a subset. The first successful collection creates or rotates the
neighbour token. Pending requests and uncollected decisions expire after
15 minutes or on exit. Keep Connections open to collect the answer.

Use the returned bearer and `X-App-Id` for `GET /connect/check`,
`POST /connect/end` and `POST /connect/read`. The read body names a
`tool` and its arguments. The scopes are `twin.find` (query), `twin.open`
(link), `twin.prove` (skill), `twin.status` (skill counts) and `twin.words`
(a modifier allowing public quotes). Sosia asks other compatible apps only
for `twin.status`. Both transports share the neighbour gate and held-piece
filter. Incoming grants point at neighbour rows. Outgoing keys stay in
the private neighbours database and are stripped from backups.

For another computer, use the private HTTPS address from Other devices.
A request through that address always needs a code, even for a listed ID.
Use the HTTPS origin with the receiving install ID as its fragment and
the single-use code from that window. The code expires after ten minutes.
No listener is opened. Discovery and the code only allow a request.

### Certificates (rt-16)

Certificates are their own facts. `issuer` and `credentialId` live in attributes, earned and expiry dates in the certificate's valid time; a missing date stays unknown. Documents suggest the same fields, with dates retained only when their quoted passage explicitly introduces them as earned, issued or expired. A clear certificate date range also supplies earned and expiry dates; ambiguous dates and missing credential numbers remain unknown. The owner reviews the details in Waiting before anything is written. Record has a Certificates tab with giver, number and expiry; Timeline draws a point at the earned date, leaving undated certificates out of years. Expiry does not withdraw an earned certificate.

Certificate suggestions use a source-independent identity: case, punctuation and certificate/certification wording normalize, while giver, credential number and earned date distinguish credentials and renewals. Missing fields and coarser dates are compatible with known, more precise values. Only an unambiguous match merges: a waiting question gathers every source and keeps the most precise fields; a conflicting giver, number or date remains separate. Acceptance also matches existing certificate facts; certificates stored inside older skill nodes remain untouched. The graph's optional certification-only `identityKey` keeps identical display names from merging at acceptance. Existing graph callers still use name keys. Name-only certificate corrections resolve only when exactly one certificate matches; missing or ambiguous targets are refused. Conversational review leaves certificates to detailed Waiting rather than grouping display names. On yes, named existing skills receive `evidenced_by` links; no skill is created, confirmed or dated by that yes. Undo removes only newly created links.

Linked certificates count as proof on file in skill reads (`prove`, `listFacts`, Record and SourcePanel), showing giver, earned date and expiry without changing practice or freshness. Search matches giver and certificate aliases; resume facts include certificates linked to a named skill. Timeline applies date precision equally in its chart, table and list. Credential-number metadata is available only in owner Record, SourcePanel and Waiting reads; generic program reads omit it. LinkedIn credential fields are replaced during ingestion, so document text, evidence, search indexes, meaning sync and public copies never receive those field values. Ordinary document and resume words are unchanged and follow existing visibility rules. There is no number-based prose scrubber.

### Skills for neighbours (rt-22, D6)

`src/skills.ts` serves `twin_skills` (`sosia.skills/1`) only on the named-neighbour
MCP server. The separate `skills` permission starts off, including for paired
apps; the existing Neighbours switches use the same permission list as HTTP
validation. Owner chat keeps its four-read contract. Life provenance remains
null until the life story lands. See [the tested adapter contract](neighbours.md#a-learner-loading-skills).

The export reuses proof/confirmation logic by node identity and filters evidence
with the current neighbour's side and visibility. Skills cross sides by default;
an explicit piece privacy choice now overrides that default in every neighbour
read. Changed skill words make a prior explicit choice private until reviewed.
Co-use requires a shared visible piece and exposes links only. Withdrawals carry
no names or reasons; a joined survivor is named by link only when visible.

Opaque marks/cursors and per-link fingerprints live under `skills:` in the
private `neighbours.db` settings table. No skill names or passages are cached.
Snapshots expire after seven days; at most 64 snapshots and 100,000 skills per
snapshot are retained. Pages contain 100 entries. A mark becomes usable only
when its final page is returned. Every continuation rebuilds and compares the
current visible snapshot and delta; a change returns `mark_unknown` and requires
a complete restart. This prevents stale disclosure and lost between-page edits.
Identity includes token generation and side; permission/switch/side/token edits,
removal and backup copying clear the relevant cache. The cache writes never
change a fact or a yes, so the tool is annotated read-only.
