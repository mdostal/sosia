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

## Settled by the planner after the research
- **D1** Slice 1 is not done while an accepted role, project, client or skill has no edge to what it belongs to: display and matching read the same relation. Facts accepted before get their edges when the twin is upgraded, from the employer they already name.
- **D2** The time of a technology comes from the work it was *used* in, by a passage that says so. That does not break the rule that a job *title* never counts: the title still proves nothing. It is shown as "from your time at …", and it never becomes the owner's own "since when".
- **D3** Auto accept covers everything that reading brings: roles, employers, clients, projects, results, certificates, education, skills, and the relation of a skill to its work. PANT-4792 builds the mechanism on career-card lines; a story after it widens it. On by default in both tickets; PANT-4793's "off at first" is outdated.
- **D4** Agreement needs sources that are really different. Near-identical versions of one resume count as one source.
- **D5** A LinkedIn position is a title and an employer, like in a resume, and makes the same card line.
- **D6** One mark tells which reading a paper had, so a better reading can be done later without doubling anything and without losing an earlier yes or no.
- **D7** The owner starts the reading, sees how far it is and can stop it, in the window. It must not need a terminal.
- **D8** The drawing is approved; what it lacks (career-findings-screens.md, part 3) is drawn by /plugin-hive:design inside the approved look before it is built, and does not wait for another yes.
- **D9** A made-up career rich enough to judge the screens is a story of its own, early in slice 1, behind a flag so the plain demo stays as tests expect it.
- **D10** The layers ship inside the app: a pinned Mnemosyne (Node, run by the Node in the package), a `llama-server` built for the processor (Vulkan and Metal where they are there), and one small embedding model with a licence that fits MIT. About 55 MB more to download is accepted; nothing is fetched on first start, so it works offline. Weight is measured before it is merged. If the package cannot carry it on one of the two systems, the parts are fetched once by themselves with a checksum and visible progress, never with a click.
- **D11** Sosia starts and stops its own instance (free port, loopback, tokens in files), and nothing of it stays behind after a crash. The instance's folder is a cache: outside backups, deleted and rebuilt when something is forgotten. The facts, the graph and the links stay in `twin.db`; the index only finds.
- **D12** Documents become searchable, by word and by meaning, in passages that open at their line. This comes before the instance, because word search gains from it at once.
- **D13** The voice: the epic `voice-training` holds the design (`llama-server` with a GGUF add-on, links taken out and put back by code, checks per paragraph, plain text one press away). Here it gets the shortest road to "replies in the app are worded by the owner's own model": the add-on trained outside the app by its script, put in by a file, no training screen. `llama-server` is the same program as in D10. The training screen stays in `voice-training`.
- **D14** The first slice also fixes what makes an install unusable for meaning today only where slice 1 touches it; everything else of the layers waits for slice 3.
- **D15** Slice 1 includes the years: the timeline as it looks today draws a technology over the years of the work it was used in, and what only came up in talks quieter and apart. The owner starts testing after slice 1, so slice 1 must make O1 and O2 visible. Slice 2 brings the drawn look, the opened job and the hover.
- **D16** The owner's website: from one address Sosia lists the pages of the same site it links to, and the owner takes them all with one press. A PDF at an address is read like a file.
- **D17** Slice 1 ships the switch, the log and the undo of automatic acceptance on a screen; no round starts in the app before those are there. Judging by a hand of cards may follow in slice 2.
- **D18** Answers to the open questions of the design discussion: 1 as D17; 2 yes, by D15; 3, 4, 5, 6, 7, 8, 9, 10 as recommended there.
