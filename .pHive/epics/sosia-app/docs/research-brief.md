# Research brief: sosia-app

Read on 2026-12-28 at `779c77f` (setup branch), Suada at `950be3e`. No real twin was opened.

## Summary

Sosia today is a read-only door over a copy of GigRadar's records: a command line, four MCP tools, no window and no way to write. The app needs three things the code does not have: a way to write that keeps search in step, a check on who is calling, and a rule for what may go to an online model. Suada has already solved the shell and packaging for Linux and macOS.

## Key files

- `src/twin.ts`: `find`, `open`, `prove`, `status`. Plain functions that take the database. The app can call them as they are.
- `src/home.ts`: `createTwin(file, "own")` exists, but no command calls it. `openTwin` opens read-only.
- `src/import-gigradar.ts`: replaces the whole `twin.db` on each import. Fills the search index once, at the end.
- `src/graph/store.ts`: every write the graph needs (`upsertCareerNode`, `addCareerEvidence`, `confirmCareerRows`). Used by GigRadar, not by Sosia.
- `src/graph/interviewer.ts`: plans interview questions and ranks gaps. Works on a snapshot, so the app can use it.
- `src/recordings.ts`: hold rules and whose words they are.
- `src/writing.ts` (pull request 2): the owner's writing, in `writing.db`.
- Suada: `apps/suada/src/local-access.ts` (Host and Origin check), `parent.ts` (stop with the shell), `doctor.ts`; `packages/core/src/model/config.ts` (provider, model, key in a file only the owner can read); `apps/desktop` (Tauri 2, Node 24 inside the package; AppImage, .deb, .app).

## Tried on an empty twin that owns its records

| Call | Result |
| --- | --- |
| `status`, `find`, `prove` | work; `prove` says unknown |
| `open` on a recording link | throws `no such table: episodes`; only the import makes that table |
| write a skill, then `find` it | **not found**; the index does not follow writes |
| write a skill, then `prove` it | "not proven yet", correct |

## Constraints

- A **mirror** is replaced whole by each import. Anything the owner decides in it would be lost.
- `TWIN_FORMAT` is 1. A newer format is refused; there is no upgrade path for an older one.
- `open` on a recording returns two turns either side, including **other people's words**. On a held recording it returns the title and web address, not the words.
- MCP over stdio does not know who is calling. Any program of the same user can also read the file.
- Everything the door returns is marked private until so-03 lands.
- Anthropic does not let other developers offer Claude.ai login in their apps, or send requests through a user's plan ([legal page](https://code.claude.com/docs/en/legal-and-compliance.md)). Claude's own apps can connect to `sosia mcp` instead.
- Node calls `node:sqlite` a release candidate from 24.15 on ([docs](https://beta.docs.nodejs.org/sqlite)).
- An unsigned Windows app shows a SmartScreen warning, and Smart App Control on Windows 11 blocks it ([Tauri](https://v2.tauri.app/distribute/sign/windows/)).

## Risks

- **High:** private material, or somebody else's words, going to an online model unnoticed.
- **High:** a new owner with an empty twin and nothing to put in it.
- **High:** an own twin is the only copy, and nothing backs it up.
- **Medium:** two epics changing the same files (`twin.ts`, `home.ts`).
- **Medium:** Windows: Suada has not done it, and file modes such as 0600 do not protect a file there.

## Open questions

See section 6 of the design discussion.

## Validation note

context7 is not installed here. Node, Tauri, Chrome and Anthropic rules were checked on the web; confidence is high for the linked pages. Signing prices were not checked.

inconsistency_risk_signals:
- "'Private' means 'not for outsiders' in so-03, but the app must send private pieces to the owner's model."
- "so-05 and so-06 write to the twin; GigRadar owns the records until so-15."
- "'Let me check' is what an outsider hears. The app talks to the owner."
- "ap-02 makes an empty twin; no story fills it without GigRadar."
- "'Switched off means it gets nothing' (ap-07) cannot hold for a program of the same user that opens the file."
