# Career findings: the layers that set themselves up, and the voice (O8, O9, O14)

Researcher, 31 December 2026. Raw findings, not a design. `S:` is Sosia (`real-twin-plan`, HEAD 28d8f39). `M:` is Mnemosyne `origin/dev` 1731cf1 (30 Dec), read through `git archive`. No real twin and no running service was touched. Test data was invented.

## Four things that change the plan

1. **Mnemosyne is not a Python program.** It is Node (`>=22`) with its own SQLite store (`M:src/embedded/`). One instance needs no Python, no Qdrant and no `swarm-memory`. There is nothing to freeze. The `mnemosyne/*.py` files are onboarding and inventory helpers.
2. **It has no embedder of its own.** Providers are `openai | ollama | none`, default `none` (`M:src/embedded/config.mjs`). With `none`, "search by meaning" is word search. A model and something to run it must come from Sosia or the owner.
3. **`sosia meaning sync` does not work against the current Mnemosyne** (measured, §1.4).
4. **The app's chat does not use meaning** with an API-key or Ollama model (§1.2).

## 1. `src/meaning.ts` today

### 1.1 What it is
- Four levels (`S:src/meaning.ts:1-12`, `docs/ARCHITECTURE.md` "Search by meaning"): quick = `find_index` in `twin.db`; subject = the instance's `twin` layer; links = graph edges, stay in `twin.db`; record = every hit read again from `twin.db`.
- Layer file (`:30`): owner `owner`, program `sosia`, layers `twin` (subject; link kinds fact, evidence, recording) and `record` (store: program). Current Mnemosyne accepts it (started and listed both).
- Settings: `<home>/meaning.json` = `{address, tokenFile?}` (`:23`, `:76`). Loopback only, no user or password, redirects refused. `<home>/meaning-sent.json` = link to text hash.
- Timeout 2 s for every call (`:25`), including a save of 500 (`:26`, `:187`).
- Embedder check (`:128`): only `""`, `none`, `ollama:*`. Read from `GET /config` before every lookup and sync.
- Sent: per searchable piece `{link, text, scope:"twin"}` + `writer:"sosia"`. Pieces = what `find_index` holds (`:243`): current facts (name + summary), evidence not held, own turns in recordings not held.
- A hit counts only when `writer` is `{name:"sosia", kind:"program"}` and the link still reads from the record.

### 1.2 Who uses it
| Path | Meaning used? |
| --- | --- |
| `sosia find` (`S:src/cli.ts:374`), `GET /api/search` (`S:src/app/server.ts:2264`, screen `web/src/screens/Record.tsx:130`) | yes |
| `twin_find` over `sosia mcp` for the owner (`S:src/mcp.ts:124`), so the chat through the owner's `claude` (`S:src/model/claude-here.ts:216`) | yes |
| Chat with any other engine (`aiEngine`), tool `find` (`S:src/model/chat.ts:195`) | **no**, `find()` words only |
| Neighbours (`S:src/mcp.ts:239`) | no, on purpose |
| Map connection "close in meaning" (`S:src/connections.ts:85`) | type reserved, never produced |

`syncMeaning` is called by the CLI alone (`S:src/cli.ts:166`). No load, yes, undo, hold or forget triggers it. `src/forget-twin.ts` never calls the instance.

### 1.3 Missing for a first start without a terminal
No instance and nothing that starts one; no home folder, tokens, port or address written; layer file only printed (`sosia meaning layers`); no embedder or model; no sync trigger, queue or progress; no Settings line (the only UI is "Found by its words." at `web/src/screens/Record.tsx:237`); nothing in `scripts/package*`; nothing in backup's left-out list for an instance folder.

### 1.4 Measured against the current Mnemosyne (fresh home, one process)
- `POST /remember/batch` without `status` + `source_ref` answered **422** when the server's working folder is not a git checkout ("flight-status auto-detection failed"). Sosia sends neither (`:187`). It works with `status:"confirmed", source_ref:{branch:"sosia"}` (values allowed: provisional, confirmed, superseded). Inside a git checkout it would instead take the branch as provenance.
- One batch of 500 short passages took **5.4 s with no embedder**, against the 2 s timeout. With an embedder it takes far longer (§3.3). On timeout `syncMeaning` records nothing as sent, so the next run sends the same batch again. (Machine load was about 100 on 32 threads; the times are pessimistic.)
- `meaning.test.ts` uses a fake server, so neither shows in tests.
- With an `openai`-type embedder on loopback, `/config` says `"embedder":"openai:<model>"`, which `localEmbedder()` **refuses**. A bundled llama.cpp server speaks exactly that format.

### 1.5 What documents lack to be searchable by meaning (or by word)
- A document's text is in `documents.text` (`S:src/home.ts:36`) but **not in `find_index`**. Only lines that became evidence are found.
- `FindKind` = fact | evidence | recording (`S:src/twin.ts:34`); `readHit`, the `LINK` regex (`meaning.ts:27`), layer `link_kinds`, `twin_find`'s enum and the chat's `find` schema have no `document`.
- `LINKS` in `S:src/draft/claims.ts:15` also lacks it: a sentence citing `sosia:document/…` would be marked "no link".
- Needed pieces that do not exist: a passage cutter with a stable locator (`#line=`, `#slide=` exist for opening, `ARCHITECTURE.md` "Documents"); a rule for which documents may be searched (commit rows are `documents` rows with `commit:` hashes; pasted and other people's words; corrections notes; held things); `forModel` wording for "who said it"; side filtering; `forget` of passages; search-speed test with documents (`src/__tests__/search-speed.test.ts`). `research-findings.md:204-219` already proposes a `document` kind.
- Mnemosyne also chunks by itself (~1500 chars, `M:src/embedded/store.mjs`), and a save-by-link replaces the whole note under that link.

### 1.6 "Levels" and "graph" (O9)
- Files = `<home>/files/` + `documents`; database = `twin.db`; vector index = Mnemosyne `vectors/index.sqlite` (FTS5 + Float32 blobs, brute-force cosine in memory, fused by rank); graph = `twin.db` edges (`src/graph/`).
- Mnemosyne's embedded backend has **no graph**: its `/graph/*` routes shell out to `swarm-memory`.

## 2. Mnemosyne

### 2.1 Facts
- Version string 0.16.0 both in `dev` and in the last GitHub release (7 Sept). The layer file, `/lookup`, `/forget`, save-by-link and `install` are **only in `dev`** (not on `main`, not released). The local checkout at `/pantheon/code/mnemosyne` is behind, on another branch.
- MIT, public, same owner. `"private": true`, not on npm.
- npm deps: `@modelcontextprotocol/sdk`, `better-sqlite3`, `tsx`, `unpdf`, `yaml`, `zod`. All installed production packages are MIT, ISC or BSD (`npm ci --omit=dev`, 65 MB, 27 MB of it better-sqlite3, 11 MB esbuild). No NVIDIA/CUDA package.
- **The server needs only `better-sqlite3`** (MIT, SQLite public domain, N-API prebuilds for all platforms in one package). Ran with `src/` + `bin/*.mjs` + that one package: start, save, lookup, forget, stop. `bin/` is needed (`server.mjs` imports `../bin/graphify-bridge.mjs`); `lib/`, `tsx`, the MCP SDK are not (the `/client/*` routes would need them).
- `git` is used to guess provenance when `status` is not sent.

### 2.2 `mnemosyne install` (`M:src/install-instance.mjs`)
`--home --layer-file --local-only --port --name --no-start`: creates the home, two token files (`<home>/secrets/`, 0600), `layers.json`, `config.toml`, `install.json`, and a **systemd user unit or LaunchAgent with a fixed port** (default 8477, `--port 0` refused). That is wrong for an app: it leaves a service behind and has a fixed port. `--no-start` still writes the unit. **Install is not needed**: `node src/server.mjs --home <dir> --host 127.0.0.1 --port 0` with `MNEMOSYNE_API_TOKEN`, `MNEMOSYNE_ADMIN_TOKEN`, `MNEMOSYNE_LOCAL_ONLY=1` sets the home up itself.

### 2.3 Ports, tokens, start, stop (measured)
- `--port 0` picks a free port and writes `<home>/instance.json` (`{pid, host, port, url, …}`, 0600, removed on clean stop). Listens on 127.0.0.1 only.
- Ready in 170-250 ms. RSS about 100 MB idle and with 500 pieces (no embedder). Home 6.5 MB after 500 short pieces.
- `/health`, `/healthz`, `/ui` need no token. Sosia sends one token file; `/remember/batch` and `/forget` need the admin one. The `--local-only` mark refuses a non-loopback embedder at start.
- SIGTERM stops cleanly in ms. **No parent watch**: nothing ends it if its starter dies. A second server on a home with a live pid is refused.
- Embedder gone: lookup still answers by words, with `degraded: true` and a reason.

### 2.4 Weight added to a package
| Part | Linux x86-64 | Mac arm64 |
| --- | --- | --- |
| Node | already in the package | already in the package |
| Mnemosyne `src` + `bin` + one better-sqlite3 prebuild | about 3 MB (≤1.6 MB gzip, with `lib`) | about the same (prebuild 1.98 MB) |
| llama.cpp server b13869, CPU | 25 MB download, 61 MB unpacked; 48 MB server-only (19 MB gzip) | 18 MB download (unpacked not measured) |
| llama.cpp Vulkan build | 33 MB download | n/a (the Mac build uses Metal) |
| bge-small-en-v1.5 Q8 (MIT, English, 384 dim) | 36.8 MB (34 MB gzip) | same file |
| nomic-embed-text-v1.5 Q8 / Q4_K_M (Apache-2.0, 768 dim) | 146 MB (140 gzip) / 84 MB | same |
| embeddinggemma-300M Q8 / Qwen3-Embedding-0.6B Q8 | 334 / 639 MB (Gemma licence not checked) | same |

- Today (release 0.12.0): AppImage 153.5 MB, `.deb` 84.1 MB, `Sosia.app.tar` 250.0 MB (tar, not compressed).
- Added with bge: about 55 MB compressed; with nomic Q8: about 160 MB.
- No CUDA or NVIDIA library in the llama.cpp CPU build (`ldd` checked). Highest glibc needed by it and by better-sqlite3 is 2.34; the Linux build base is Ubuntu 22.04 (`S:desktop/Containerfile`), which has 2.35.
- Other routes: **Ollama** Linux download is 1.76 GB and carries CUDA (Mac 199 MB): cannot be shipped, can only be used when the owner already has it. **onnxruntime-node** (under transformers.js) is 308 MB unpacked and its install script fetches CUDA on linux/x64 by default (`install-metadata.js`, `'linux/x64': ['cuda12']`); Mnemosyne also has no in-process provider.

## 3. Ways to ship

### 3.1 Options
| Way | Added to download | Start | Risk |
| --- | --- | --- | --- |
| **(a) Mnemosyne inside the package**, run by the bundled Node | ~3 MB | <0.3 s | Needs a pinned source (no release or npm package holds these features). Native `.node` must be filtered per platform (`linuxdeploy` stops at wrong-libc builds, `S:scripts/package-check.ts` `runsHere`); Mac ad-hoc signing of an extra `.node` not tried. Updates come with Sosia's updater |
| (a') also llama-server + bge inside | ~55 MB | +0.5 s | Bigger AppImage and every update; Mac signing of extra binaries not tried |
| **(b) engine and/or model downloaded once**, pinned SHA-256, visible progress | 0 now; 25-33 MB + 37-146 MB at first start | same after | First start offline gives words only; O9 says "set up by itself" but speech setup waits for a click |
| (c1) use Ollama if it is there (`nomic-embed-text`) | 0 | n/a | "nothing to install" broken for everyone else; Sosia already allows `ollama:*`; pulling the model is another download |
| (c2) Mnemosyne with `none` | ~3 MB | <0.3 s | Real instance, but **no meaning**: does not meet O9 |
| (c3) in-process JS embedder added to Mnemosyne | change in Mnemosyne; onnx weight above | | CUDA fetch; new provider to write and keep |
| Frozen Python / Qdrant / `swarm-memory` | not applicable | | nothing to freeze for the embedded backend |

### 3.2 How things are bundled and downloaded now
- Node: `bundle.externalBin: binaries/sosia-node`; server and production deps staged into `resources/server` (`S:scripts/package-check.ts` `stageServer`, `copyDependencies`); `S:desktop/src/lib.rs:125` finds it. `scripts/package` checks content and that the server dies with the shell.
- Downloads: `S:src/material/speech-setup.ts`: manifest per `platform-arch` with url, source, licence, `sizeBytes`, SHA-256; only on the owner's click; 60 s stall limit; checksum; smoke run in staging; all-or-nothing into `<home>/tools/` (left out of backups); status with `stage` and `error`; Intel Macs get manual steps; Mac builds come from Sosia's own release.
- `scripts/check-licences` reads `package-lock.json` only: a vendored binary or model is not checked by it. `docs/going-public.md:24` allows MIT, ISC, BSD, Apache-2.0 for what ships.

### 3.3 Embedding speed (CPU, 4 threads, load ~100 on 32 threads: a floor, not a benchmark)
| Model | ready | 60-word pieces | 200-word pieces | peak RSS |
| --- | --- | --- | --- | --- |
| bge-small Q8 | 0.47 s | 19/s | 6/s | 90 MB |
| nomic Q8 | 0.56 s | 4/s | 3/s | 212 MB |

10,000 pieces would take roughly 10 to 60 minutes at these rates: first indexing is a background job with progress, and saves need a much longer timeout or small batches. bge end to end with Mnemosyne: a query with no shared word found the right note (similarity 0.72). Mnemosyne's `min_score` default 0.5 was not tuned for any of these models.

## 4. Life of the process

- **Today's shell:** server gets `SOSIA_PARENT_PID`, `PR_SET_PDEATHSIG` on Linux (`S:desktop/src/lib.rs:194-211`), SIGTERM then kill after 5 s (`:283-307`), ready within 60 s (`:40`). `S:src/app/parent.ts` polls every 250 ms. **None of this reaches a grandchild** (an instance or llama-server started by the Node server). If Node is SIGKILLed they stay; a live orphan then blocks the next start of the same home ("already served by pid").
- **Port and token:** random port from `instance.json`; `meaning.json` stores a fixed address and the CLI and `sosia mcp` read it, so it must be rewritten at every start and is stale after close. `meaning-sent.json` is keyed by **address** (`readSent`): a new port means "another instance" and **everything is sent again at every start**.
- **Crash:** nothing restarts it. SQLite WAL covers the store. A stale `instance.json` with a dead pid is ignored; a reused pid would wrongly block.
- **Sleep:** loopback; nothing measured. Timeouts in flight end as words-only.
- **Two windows:** Tauri single-instance allows one app (`lib.rs:412`); CLI and `sosia mcp` are separate processes and would only connect. A terminal `sosia app` beside the desktop app could try a second instance (refused by pid).
- **App update/restart:** the AppImage restarts by `exec` after stopping the server (`lib.rs:466-472`); children must be stopped first or the old mount stays busy. Node or index format changes: the index is rebuildable.
- **Backup/restore:** backup takes the whole folder except a named list (`S:src/backup.ts:43-60`). An instance home inside the twin folder **would be backed up**, with its tokens, note copies and vectors, unless added to `LEFT_OUT`, `TOP_LEFT_OUT` (`:71`) and the restore's "is there" filter (`:548`). `meaning.json` is backed up today, address and token path included.
- **Forget:** Mnemosyne keeps a plain-text `.md` copy per piece under `<home>/notes/`. `POST /forget` removed the note and chunks, but the words **stayed in `vectors/index.sqlite-wal`, also after a clean stop** (grep, invented word). The vector store sets no `secure_delete` (only its people store does). Sosia's `forget` does not call the instance at all. Deleting the instance folder and rebuilding is the only sure way today.
- **Twin folder switch / demo / mirror:** `meaning.json` and the sent list are per twin folder; an instance left running on the previous folder's home holds that twin's words. The demo must not index into the real one. A mirror is replaced by import: sync writes nothing to `twin.db`, but links can point elsewhere after an import (ids), only the text hash catches it.
- **Held, sides:** holds are applied at sync and again at read; a piece held after sync stays in the index until the next sync.
- **Windows:** packages exist in the scripts; none of the above was looked at for Windows.

## 5. The voice (O14)

### 5.1 What exists
- `S:training/voice.py` (324 lines; the `voice-trial` worktree has the older 213): Qwen3-4B (Apache-2.0) + PEFT LoRA r16 via torch on **`cuda` (ROCm on the AMD card)**; steps prepare, train, drafts, blind, count, cards. Output is a **PEFT adapter folder** in a folder the person names. `added()` (`:80`) flags new names, numbers, addresses, not lost ones or negations.
- `voice-cards` worktree: an old design branch with no `training/` or `src/voice/`.
- `S:src/writing.ts`: `writing.db` with states own/ask/held/left out; `own` = before 2022-11-30, or typed in Sosia's chat or interview.
- `S:src/voice/`: card store and rounds only (`voice.db`). Cards are built (vt-01, 04, 05, 06).
- **Nothing serves a trained voice.** No GGUF, no conversion, no `voice/serve.ts`, `rewrite.ts`, `kit.ts`, no model path setting. `neighbour-drafts.ts:87` says in its answer "not the trained voice model". Whether an adapter trained on the newly cleared writing exists on disk was not looked at (would mean opening the owner's folders).

### 5.2 Already decided in `voice-training` (not built)
`design-discussion.md`: serve with **llama-server** (MIT) with a **GGUF add-on**, not Ollama (add-ons gone from its docs); two downloads (writing kit ~4.3 GB to use; ~22 GB to train and use); converter is part of the training kit; a converted voice must pass the same checks; `src/voice/rewrite.ts` works per paragraph, **links taken out and put back by code**, a sentence with a link rewritten alone; two checks against the plain draft (same names, numbers, number words, dates, addresses, negations, questions; no run of 8+ words from a taught piece), a failing paragraph stays plain; "plain text one press away"; program dies with Sosia, key from a file, no log. Stories vt-10, vt-11, vt-12, vt-13, vt-14, vt-15, vt-16 have **no story files**; vt-16 (voice in chat) depends on vt-15, the whole training screen.

### 5.3 Between an adapter and replies in the owner's words
1. Convert PEFT adapter to GGUF (llama.cpp's Python converter; torch side only).
2. Base model as GGUF: Qwen3-4B-GGUF 2.5 GB (Q4_K_M) to 4.3 GB (Q8), from `voice-training/docs/research-brief.md`; not re-measured. **Must not sit inside `SOSIA_HOME`**: backup stores each file as one blob of at most 1 GB; `tools/` is left out but restore/forget rules still apply.
3. A runner: llama-server (same binary as an embedder, separate process or model). CPU works everywhere; Vulkan for AMD on Linux and Metal on a Mac need no NVIDIA package. Speed of a 4B rewrite on CPU: **not measured**.
4. A rewrite step and its setting. `src/model/on-this-computer.ts` only *detects* Ollama, Heimdall and `claude`; `model.json` holds one model (the thinker). The voice needs its own setting beside it.
5. In chat: `ask()` streams text as it comes (`S:src/model/chat.ts:224`) and checks after. A rewrite comes after the text is whole (or per paragraph); what is shown meanwhile, what is stored in `conversation.said`, and what feeds the next turn are open.
6. **`checkClaims` (`chat.ts:135`) checks only that each sentence has a link that was sent.** A rewrite that changes a fact and keeps the link passes. `checkDraftClaims` also checks digits. The design's two checks are the missing guard. Also `NOT_ON_FILE` must stay word for word (`chat.ts`), and it is matched as the app's own sentence.
7. Fallback: no kit, no voice, busy (training), not running, failed check: Claude's plain text. Nothing exists for any of these yet.
8. Mac: the trial's trainer is `cuda` only; training on a Mac is vt-20. A voice made here would serve there if the GGUF files travel; no path for that exists.

## inconsistency_risk_signals

1. **"Mnemosyne" means three things:** the service on this computer (Qdrant via `swarm-memory`), an instance of Sosia's own (embedded SQLite), and the notes program in `material/notes.ts` (rt-20, `web/src/parts/NotesFolder.tsx:15`).
2. The request and brief assume a Python program to freeze; current Mnemosyne is Node.
3. `ARCHITECTURE.md` "Four ways of keeping things" says search by meaning is **built**; sync fails against today's Mnemosyne, nothing sets it up, and the chat mostly ignores it. `so-04` is `done` against a fake server.
4. `ARCHITECTURE.md`: "Install it with `--local-only`" and README use `mnemosyne install`, which makes a fixed-port service; the request says no fixed port.
5. `localEmbedder` equates "local" with `none|ollama`; Mnemosyne equates it with "loopback base URL".
6. **"Levels"/"layers":** meaning.ts's four levels, `ARCHITECTURE.md`'s four ways (files, database, index, voice), `design-discussion.md`'s archive/record/choices/voice, the request's four (files, vector index and graph, semantic layer, database of pieces), Mnemosyne's layer-file levels (quick, subject, links, record).
7. "Index holds short entries" vs. a document passage index, and vs. Mnemosyne keeping full text copies. "The index can be deleted and rebuilt" vs. it holding words that `forget` must remove.
8. "Graph": `twin.db` edges, Mnemosyne's `swarm-memory` code graph (absent when embedded), GigRadar's `experience-graph`.
9. `design-discussion.md:125` says Mnemosyne in the app is "optional", with an on/off line; O9 says it sets itself up with several levels.
10. **"Voice":** a trained add-on (CONTEXT.md), the tone check's score (`check.ts`), a side's written tone rules, the cards' two "voices" (early years, all years), and TTS/STT in other tools. `ARCHITECTURE.md` says it "was the personal model"; so-11 is still `pending` although the design closes it as done.
11. O14 says "trained on the writing already cleared"; CONTEXT/writing.ts `own` means pre-ChatGPT or typed in Sosia; the request says "writing since ChatGPT, held pieces and other people's words stay out". `ARCHITECTURE.md` (voice) allows only `own`; `ask` pieces the owner said yes to are also `own`.
12. The request says the voice words "replies"; the voice design puts it in drafts first and in chat at slice 4 behind vt-15; O14 runs "alongside".
13. `voice-training/epic.yaml` marks vt-04 `pending` although later stories that depend on it are `done`.
14. `real-twin` story statuses lag: most are `pending` including ones the request calls merged (rt-19); rt-25 says `in_review`, request says merged. rt-26, rt-27, rt-28 have no story files in this worktree.
15. README `meaning sync` says "held and withdrawn things never go": true at send time only.
16. Docs allow "Linux and Mac, offline"; the speech set-up pattern to copy has manual Homebrew steps on Intel Macs, which "nothing to install or type" forbids.

## Unanswered
- Rewrite and embedding speed on an idle machine and on a real Mac; Mac unpacked sizes; Mac signing of extra binaries; Windows.
- Which languages the twin holds (bge-small-en is English only).
- How many searchable pieces a loaded twin has (sets first-index time).
- Whether Mnemosyne will cut a release with these features, or Sosia pins a commit.

## Validation note
- Checked: Mnemosyne source and a running test instance; llama.cpp release assets and a running llama-server; Hugging Face file sizes and licences; npm sizes for onnxruntime-node and transformers.js; GitHub release sizes for Sosia and Ollama. Versions: llama.cpp b13869, onnxruntime-node 1.31.1, better-sqlite3 from Mnemosyne's lock, Node 24.18.1.
- Source: web (GitHub API, Hugging Face API, npm) and local measurement; context7 not available here.
- Confidence: high for behaviour and sizes on Linux; low for speed (load) and everything on a Mac.
