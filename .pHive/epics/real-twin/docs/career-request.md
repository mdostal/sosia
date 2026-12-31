# What the owner asked, 31 December 2026 (names left out)

The plan extends the epic `real-twin`. Each line has a number; every number must be covered by a story (traceability). Names of firms, products, certificates and places are left out on purpose: this repo is public. "The owner" is they.

## The owner's points
- **O1** The timeline has nothing from the beginning of the career; it only claims things from recent talks. "Completely wonk".
- **O2** A platform used at two early jobs must show at those jobs, in those years.
- **O3** Certificates: one for that platform (its version is not certain) and others of the same vendor. They belong on the career, with issuer, version and date where known, or named as "no paper found".
- **O4** Later work with the same vendor (a database product, a client programme, contracts) is tied to the work it belongs to.
- **O5** The timeline is cleaned up in how it looks and how it interacts: hover that explains itself, motion that helps, cleaner and useful.
- **O6** The Record is not useful. It must pull up which projects a job had, what was underneath, which technologies, and what the sources were.
- **O7** Sources that exist and are not used: the full LinkedIn export (projects, previous history), the owner's website (its record of all companies with years and tech, and the resume PDF), and what the owner said.
- **O8** An end-to-end, true knowledge base.
- **O9** Its own internal Mnemosyne instance with several levels, set up by itself: the files; a vector index and graph of the information; a full semantic search layer; a database of all pieces that tie together.
- **O10** Nobody clicks yes a thousand times. When several sources agree, it is taken in by itself.
- **O11** Conflicting sources are brought up and called out to the owner, both sides with their sources.
- **O12** Auto accept is on by default and can be turned off.
- **O13** Automatic acceptance is logged apart from the owner's own yes; it can be undone and done again; the owner can rate and judge it, and the ratings serve training.
- **O14** The owner's own voice model, trained on the writing already cleared, so replies are worded like the owner. Thinking stays with the owner's Claude.
- **O15** The UI needs heavy work; the drawing on branch `design/one-drawing` (`.pHive/design/real-twin/`) is approved: timeline, Record, source panel, tray, "Say when", work and friends, Home, Settings, light and dark, phone and wide.
- **O16** The import of data must be fixed before the owner starts testing. The owner opens the app again when their career is really in it.

## What was found in a real twin (shape only)
Skills have no date and are tied to no job, so the timeline puts them where they were *talked about*: the last two years. Most projects have no date and are listed as a wall of names under the chart. Hundreds of papers are in the twin and were never read by the model. Certificates and education are nearly empty. Search by meaning exists (`src/meaning.ts`) and was never set up, because it takes terminal commands.

## Decided, do not reopen
- Order: slice 1 (the career is in it), slice 2 (timeline and Record), slice 3 (layers by themselves), and the voice alongside. Each slice is a release by the updater. Version bump: minor. Sidecars: committed.
- The papers are read once with the owner's Claude, *after* the reading asks for the job, client, project or certificate a technology was used in.
- A skill's time comes from the work it is tied to, and says so ("from your time at …"). It is never made up. When it only came up in talks, that is a different, quieter thing on the timeline.
- Auto accept: ticket PANT-4792 (story rt-27, no screen), PANT-4793 (rt-28, screen). An automatic acceptance is never the owner's yes. Levels `careful` and `wide`; on by default at `careful`. A line with one source and no conflict is listed quietly, never as a task.
- Voice: writing since ChatGPT, held pieces and other people's words stay out. Never starve other work on the GPU. Judged by blind cards in the app. The voice of the early years is the one the owner likes best.
- Layers: offline, Linux and Mac, no terminal, no fixed port, no NVIDIA packages, nothing to install or type.
- Never in: family health, legal, tax. A held piece stays held. Unknown is never "no". Picked logos are never redrawn.
- Existing stories: rt-05, rt-07, rt-12, rt-16, rt-18, rt-19, rt-25 (merged), rt-26 (pull request 208), rt-27, rt-28. Extend or reuse them; do not double them. New stories start at rt-29.
