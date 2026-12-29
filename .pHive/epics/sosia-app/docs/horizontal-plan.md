# Horizontal plan: what each layer needs

No order here; that is in [the vertical plan](vertical-plan.md).

## 1. Layers

| Layer | Today | Change |
| --- | --- | --- |
| Record | `twin.db`, written only by import | A write path, suggestions, upgrades, `choices.db`, chats |
| Door | Four reads, for agents and the command line | Fixed (so-18), plus owner's reads |
| Model | None | One provider at a time, one function for what it sees |
| Local server | None | New |
| Window | None | New |
| Package | None | New |
| Neighbours | `sosia mcp` over stdio, no caller name | Names, a page to switch each off |
| Project | MIT licence, private repo | Ready for the public |

## 2. What each needs

### Record
- `src/record.ts`: the only writer. Fact, evidence and index in one transaction. Refuses a mirror.
- `suggestions` and `documents` tables, format 2.
- `src/upgrade.ts`: snapshot, upgrade, check, or go back.
- `src/backup.ts`: one file out, one file in, never the model key.
- `src/lock.ts`: one lock for import, restore, upgrade and switch.
- `choices.db`: side per source or piece, later who may see.
- `chats.db`: what was said, with links instead of copies of records.
- `createTwin` also makes the recording and waiting tables, so an empty twin does not throw.

### Door
- `src/owner.ts`: lists with paging, a whole recording, a held piece after "show", what waits. Never given to a model or a neighbour.
- `prove` returns the fact; the caller picks the words ("not on file" or "let me check").

### Model
- `src/model/config.ts`: provider, model, address, key. Key in `model.json`, readable by the owner only, outside backups and logs.
- Providers: Anthropic, OpenAI, Google, and any address that speaks OpenAI's format.
- `src/model/for-model.ts`: what a model sees. Each passage has its own link.
- `src/model/chat.ts`: four read tools, streamed answer, link check, stop.
- `src/model/fake.ts`: a scripted model for tests.

### Local server (`src/app/`)
- `server.ts`: Node's `http`, port picked by the system, this computer only.
- `guard.ts`: Host, Origin and start key on every route.
- `launch.ts`: `sosia app` opens a page only the owner can read, with a code that works once.
- Routes: status, list, open, find, prove, chat, chats, model, suggestions, material, choices, backup.
- `parent.ts`: stop when the desktop shell is gone.

### Window (`web/`)
- React, Vite, built to `web/dist`.
- Screens: Talk, Work together, Timeline, Map, Record, Add, Waiting, Settings (with model, sides, neighbours and the public copy), First run. Drawn in `.pHive/design/app-look/`.
- Shared: source panel, proof and level marks, held mark, states (empty, loading, error, session ended).
- Works by keyboard and screen reader; light and dark.

### Connections (`src/connections.ts`)
- Moments per theme, and why two things belong together. Counted from the record, nothing new becomes true.
- `src/hardly-shown.ts`: strong skills the public sources miss; words that come up often and are not on file.

### Public (`src/public-copy.ts`, `site/`)
- `public.db`: a new file with only what the owner made public.
- `site/`: a small server and page for the owner's website. It never reaches the owner's computer.

### Package (`desktop/`)
- Tauri 2 shell with Node 24 inside: AppImage, .deb, .app, then Windows.
- Update check against GitHub releases, signed with our own update key.

### Neighbours
- A name and a token per neighbour; its own allowed reads.

### Project
- `scripts/check-public`: no addresses, home folders, internal host names or keys.
- Licence check of dependencies, `CONTRIBUTING.md`, `SECURITY.md`, a made-up twin to try.

## 3. What leans on what

- Every screen needs the server; the server needs the owner's reads; those need the fixed door.
- The chat needs a model setting and the source panel.
- Suggestions need format 2, which needs upgrade and backup.
- Drafts need sides; sides need `choices.db`.
- The download needs a public repo, or nobody can fetch an update.
- Neighbours need "who may see", which needs `choices.db`.
- The timeline and the map need connections; connections need only the owner's reads.
- The website needs the public copy, which needs "who may see" and forgetting.

## 4. Layer map

```mermaid
graph TD
  accTitle: Layer map
  accDescr: The window calls the local server, which uses the door, the record and the model; neighbours and the desktop package sit at the edges
  package[Package: Tauri and Node 24] --> window[Window: web]
  window --> server[Local server: src/app]
  server --> door[Door and owner's reads]
  server --> record[record.ts, suggestions, backup]
  server --> model[Model: for-model, chat]
  model --> door
  neighbours[Neighbours: sosia mcp] --> door
  door --> twin[(twin.db)]
  record --> twin
  server --> own[(choices.db, chats.db, writing.db)]
```

## 5. Size

    Layers affected: 8
    Items: about 50 (45 new, 5 changed)
    Effort: xlarge as a whole, 5 to 7 small stories per step
    Largest layer: the window
    Riskiest layer: reading somebody's own papers into suggestions
