# Sosia

A digital twin that can prove what it says.

Sosia keeps what one person has done, knows and said, with the source behind every piece. Ask it something and you get an answer with a link, down to the minute in a recording. Ask it something it does not know and it says "let me check", never "no".

The name is Latin, from the double in Plautus' *Amphitryon*. In Italian a *sosia* is still somebody's exact look-alike. It is a working name.

It is a product of its own, for one person: one install, one owner, one twin. It is an app you download and talk to, with Home, Talk, Timeline, Record, Map, Add, Waiting, How you sound and Settings. A command line and a door for agents are there too. Job tools, assistants and learning tools plug into it; none of them is needed to run it.

## Status

Early. It is an app you can download, fill and talk to, and it updates itself. Expect rough edges, and keep a backup (Settings, Back up and move). A twin that began in GigRadar can still be read from there; GigRadar owns those records until the switch described in [the architecture](docs/ARCHITECTURE.md#moving-out-of-gigradar). [CHANGELOG.md](CHANGELOG.md) says what each version brought.

## Download

Sosia for Linux (AppImage, .deb) and for Macs with an Apple chip (.app) is on the [releases page](https://github.com/mdostal/sosia/releases), with Node inside. It is not signed with a paid account, so your computer warns once: [docs/install.md](docs/install.md) says what the warning looks like and how to open Sosia anyway. The twin stays in its own folder, outside the app, through every update and uninstall. There is no Windows download yet: it can be built ([how it will install](docs/install.md#windows-11-x64)), and nobody has tried it on a Windows computer.

## Try it

Needs Node 24 or newer and git. The command line needs no build step; the window does (below).

```sh
git clone https://github.com/mdostal/sosia.git
cd sosia
npm ci
npm test
```

The tests make up their own people and twins in temporary folders. [CONTRIBUTING.md](CONTRIBUTING.md) has the rest: running every check, how the work is planned and how to send a change.

## Use

```sh
export SOSIA_HOME=/path/to/a/private/folder
node src/cli.ts import gigradar --db /path/to/gigs.db --owner "Your Name"   # as the transcripts spell it
node src/cli.ts feed /path/to/gigradar-export   # after the twin owns its records; nothing in the folder is confirmed
node src/cli.ts find "kiln controller"
node src/cli.ts open "sosia:recording/1#turn=1"
node src/cli.ts prove Soldering
node src/cli.ts mcp      # for agents: the four reads twin_find, twin_open, twin_prove, twin_status, and twin_suggest
```

To load years of old papers at once, and let the model you chose read them:

```sh
node src/cli.ts load /path/to/old-papers --look --leave-out private   # stores nothing; says what would come in and what not, and why
node src/cli.ts load /path/to/old-papers --leave-out private          # stop it any time; it goes on where it was
node src/cli.ts read --look      # how many questions that is for your model (work papers first, longest of each close family); sends nothing
node src/cli.ts read --max 10    # ten papers, work papers and longest of each family first; what it finds waits for your yes
node src/cli.ts auto look        # what automatic acceptance would take in; stores nothing
node src/cli.ts auto on | off | run | undo --all   # on by default at careful; nothing counts as your yes
```

The feed waits in **Waiting**, grouped by employer with **Show more** for later pages. Existing words and dates stay unchanged on Yes; **Change it first** makes an explicit edit. Refused facts and forgotten sources stay out. Export writers follow the [format-1 contract](docs/neighbours.md#gigradar-export-hand-over-format-1).

On **Add**, you can also open a folder of Markdown notes from another program (such as Mnemosyne): Sosia lists only titles and dates, stores nothing until you tick which notes are about you, respects folders marked never read with zero trace, and shows corrections beside the piece they correct. Structured note lines can also suggest skill ties using `Used: <skill> at <employer>`, `Skills at <employer>: <skill>, ...`, or `Skills: <skill>, ...` under a heading naming an employer or role.

To take ownership early, first open the twin with the current Sosia (older formats are upgraded with a copy kept), and use the GigRadar installation that advertises continued collecting:


```sh
node src/cli.ts switch now --db /path/to/gigs.db --solid --gigradar /path/to/gigradar
node src/cli.ts switch now --db /path/to/gigs.db --solid --gigradar-never-asked   # an older GigRadar that never asked Sosia anything
node src/cli.ts switch back          # names what was written since
node src/cli.ts switch back --yes    # within fourteen days; keeps those writes in a separate copy
```

`now` explicitly skips the two quiet weeks. It requires the owner's `--solid` and a successful GigRadar `npm run --silent sosia:capabilities` response. An older GigRadar has no such response; if it never asked Sosia anything it does not notice the switch, and `--gigradar-never-asked` takes its place (it refuses when GigRadar's database shows otherwise). Evidence whose target GigRadar had removed stays as it is and is named in `brokenBefore`. Under the folder lock it creates its own backup immediately before the final import, restores it privately inside the twin folder and verifies every SQLite database plus counts and hashes against the live files. The backup defaults to `backups/`; optional `--backup <destination>` chooses a new output archive. A final import and link checks precede the atomic switch. Imported confirmations become proposals: “GigRadar says you confirmed this” until the owner confirms each fact in Sosia. The older `switch go` keeps its quiet-period checks.

An hourly job should run `node src/cli.ts import gigradar --hourly --db /path/to/gigs.db --owner "Your Name"`. It successfully skips an own twin before accessing GigRadar's database. Normal import still refuses an own twin. This command does not install or update a system scheduler; existing jobs must adopt it separately.

`find` searches by words. To search by meaning too, give Sosia a Mnemosyne instance of its own on this computer. Nothing goes to any other address, and the instance's embedder must run here (none, or Ollama):

```sh
node src/cli.ts meaning layers > layers.json
mnemosyne install --home /path/to/a/private/folder/mnemosyne --local-only --layer-file layers.json
node src/cli.ts meaning use http://127.0.0.1:<port>   # --token-file <file> when the instance needs its admin token
node src/cli.ts meaning sync     # sends what is searchable now; held and withdrawn things never go
node src/cli.ts meaning status
node src/cli.ts meaning off      # words alone again
```

Without it, or when it does not answer, `find` answers by words and says so.

### Starting without GigRadar

You need no GigRadar to have a twin. Start the window (`node src/cli.ts app`, see "The window" below). On the very first start a short film plays; any key, a press or Skip ends it at once on the logo, and with less motion asked for it does not play at all (Settings can play it again). Then the window asks one thing: the name your documents and transcripts use. That makes one empty twin of your own, and the window says what you can do next: choose who thinks with it, give it your own writing in Add or bring your record in from GigRadar. No account, address or model is asked for first.

"Look at a made-up one first" opens the made-up demo twin in a folder of its own, beside your twin's folder. "Leave it and make mine" goes back to the name and deletes the folder if it still holds only the demo database. Once your twin is there, the window opens it straight away. A first start that stopped half way is tidied up at the next start, so nothing is left half made.

### Checking the twin

Write questions you already answered into `held-back.json` in the twin's folder. The twin never sees your answers: each question is answered from a copy without the pieces you name in `withhold`.

```json
[
  { "id": "orders", "question": "What do you keep the orders in?", "ownerAnswer": "In SQLite, and I write the reports by hand.", "known": true, "says": ["SQLite"], "withhold": ["sosia:evidence/40"] },
  { "id": "rust", "question": "Have you worked with Rust?", "ownerAnswer": "Let me check.", "known": false }
]
```

```sh
node src/cli.ts check            # each answer scored on right, link, voice and "let me check"
node src/cli.ts check --save     # keeps these scores; later runs exit 1 when one went down
```

### Try it with the demo twin

`sosia demo` makes a twin of a made-up person in a folder of its own: skills at every level and proof, one disputed, one denied, one withdrawn, recordings (two of them held) and a suggestion that waits for a yes. It is the same every time, and it never goes into `SOSIA_HOME`.

```sh
node src/cli.ts demo --home /tmp/sosia-demo          # --mode mirror for a copy; own is the default
node src/cli.ts status --home /tmp/sosia-demo
node src/cli.ts prove Terraform --home /tmp/sosia-demo   # disputed
node src/cli.ts find "jig planner" --home /tmp/sosia-demo
```

It refuses a folder that is not empty. Without `--home` it goes to `sosia-demo` beside the usual twin folder.

### The window

To open Sosia on another device, choose **Settings → On my other devices → Let paired devices in**, then give it a name on your Tailscale network with Vulcan (`vulcan local-names tailnet on sosia`) and pair the device. Sosia runs no Tailscale of its own. See [other-device setup](docs/install.md#on-your-other-devices), and [moving from Sosia's own node](docs/install.md#moving-from-sosias-own-tailnet-node) if you used it before.

```sh
npm run build:web       # once, and again after changing web/
node src/cli.ts app      # or with --home <folder>
```

![The record in the window, with the made-up demo person: skills with their level, proof, last use and the owner's yes, and one source open beside them](docs/pictures/record.png)

The window shows everything on file: skills with their level, proof, last use and your yes side by side, roles, projects, evidence, recordings and what is held, with search. Any `sosia:` link opens in one source panel, a recording at the turn it names. A held piece shows why it is held, and its words only when you ask. "Timeline" draws your roles, projects and study by year, "What you worked with" over the years of the jobs or projects where you used each technology (marking automatically taken-in ties with a half-square and waiting ties with `?`), and, below them, how often your five most frequent themes came up plus trays for undated work, repository-only projects, undated moments and **Not tied to any work**; pick a moment or bar to read its words and open its source. A date not on file is never guessed. "Waiting" lists what waits for your yes, and you decide it there (below). "Map" draws your skills as words, bigger when they come up more, joined by thicker lines when they meet more often, with a solid outline when you said it or there is something to show and a dashed one when the evidence is weaker, and a tick when you said yes; pick a word or a line to see why, drag back in time, or read the same in its list. Under it, "Strong, but hardly shown" lists strong skills your LinkedIn export, website or resume leave out, with their proof and where they are missing (with none of those on file it says it cannot know yet), and "You talk about this often" lists words from at least 5 of your sources that are not on file as a skill: suggest one and it waits for your yes, or refuse it and it stays away. GigRadar can read both lists through `sosia mcp`; it makes the profiles. In a mirror, each screen says GigRadar owns the twin. The picture comes from the demo twin: `SOSIA_PICTURES=1 npx playwright test -g "README picture"` in `web/`.

`sosia app` starts a server on this computer only (127.0.0.1, a port the system picks) and opens the window in your browser. It also prints a code: if no window opened, go to the address it shows and type the code. Each code works once, and a new start makes new ones. Ctrl-C stops it. Without a twin it still starts and says so. The window is built from `web/` (React and Vite) into plain files the server hands out; it loads nothing from anywhere else. Without `npm run build:web` the server still answers the same reads as the command line. To see it with the made-up person: `node src/cli.ts demo --home /tmp/sosia-demo`, then `node src/cli.ts app --home /tmp/sosia-demo`. `npm test -w web` runs the window's own tests and `npm run e2e -w web` drives it in a browser (Playwright's Chromium: `npx playwright install chromium` once). Set `SOSIA_BROWSER` to the browser to use, or to `none` to open nothing.

To have the window judged the way release judges it, start it with the made-up demo twin only: `node web/e2e/audit-serve.ts <code>` builds the demo twin in a temporary folder (with things waiting for a yes and a scripted model, so no model is needed), serves the built window on 127.0.0.1, prints its address as one line of JSON and deletes the folder when stopped. It never reads `SOSIA_HOME`. `node web/e2e/audit-motion.ts <out.json>` opens it at 1440 and 390 wide, with and without less motion, and checks every moment in `.pHive/brand/motion.yaml` for its time and distance. `.pHive/audits/ui-audit/ap-34/run-pass.sh <label>` runs one Ariadne pass (crawl, contrast in light and dark, steps on the main paths) with the `ariadne-ui-overhaul` kit from dostal-tools; set `KIT`, `KIT_SCRATCH` and `ARIADNE_REPO` first. The numbers and the judges' scores of each pass are in `.pHive/audits/ui-audit/ap-34/`.

### Adding documents and recordings

**Add** in the window takes files you drop or choose: PDF, Word (`.doc` and `.docx`), OpenDocument (`.odt`), slides (`.pptx` and `.odp`), RTF, saved HTML pages or text, transcripts, and a LinkedIn export. Each file is sent on its own, so when one fails it says why and the others are still added. Sosia reads the text out (a two-column PDF in reading order), keeps the original file in the twin's `files` folder, and gives it a `sosia:document/<id>` link that opens at a line (`#line=<n>`). The same file twice is one document. Different files with the same extracted words are both kept, but they count as one source on the map and in frequent-word suggestions. A PDF with pictures and no readable words is kept and says **Pictures only**; a blank PDF says **No text**. Old Word body text, headers, footers and textboxes are read; RTF and OpenDocument headers and footers are kept too. No outside program is needed, macros never run, and links in saved pages are never fetched. Locked, damaged, overly large or deeply nested files are refused; older Word variants outside the supported Word 97–2007 format need to be saved as `.docx` or PDF. **Paste text** takes a document or a transcript you paste.

Slides come in with their speaker's notes, and a line of them opens at its slide (`#slide=<n>`). A slide or shape hidden in the presentation, and reviewers' remarks, are not read; a hidden slide keeps its number and says it was left out. A presentation with macros is refused.

**Add a web page** fetches one public page of yours by the `https://` address you type, and shows you the text it got. It asks that address and nothing else: no links, pictures or scripts, no proxy, and never an address inside your own network. Sosia can also list pages from your own website (via `robots.txt` and `/sitemap.xml`, or links on the given page and one step further, on the same host only — up to 60 requests and 60 pages, 5 MB unpacked per sitemap, 2 MB per page, 10 MB per PDF, 50 MB and 5 minutes in all, one request at a time), so you tick which pages to add; no page is added without your tick, no cookies or sign-in are used, and no script runs. In the window this is the line **Your website** under **Read my papers**: give one address, untick what is not about your work (a page already on file says so and is not ticked), and take the rest with one press. Taking reads nothing with a model; **Read my papers** does that. **Fetch again** keeps a changed page beside the old one; both count as one source.

Nothing in a document becomes true on its own. Open it with **Read and mark**, mark a line or a first and last line, and say which skill they show: that is a suggestion, and it waits for your yes in **Waiting** like any other. Once you say yes, its evidence opens the document at that line.

**Read it for me** has your model read the document and suggest skills, levels and evidence, each with the words it came from. Sosia keeps a suggestion only when those words are in the document as written, spaces and line breaks aside, and says how many it dropped. Every one waits in **Waiting** for your yes, and one you said no to is not suggested again, however the model words it next time. Without a model, marking by hand still works.

**Read my papers** on **Add** lets your chosen model read every unread, unheld paper in one background run. Reading never starts on its own, shows what is in and which papers will be sent (leaving held papers untouched and offering shorter close versions separately), can be stopped and continued at any time, and goes on after a restart unless you stopped it. While it runs, waits on a plan limit, or finishes, **Home** shows a quiet one-line status that links back to it.

A transcript becomes a recording, with the same holds as an import: it is held when it may be private or when no speaker carries your name. When it says "Speaker 1", press **that is me** beside the one who is you, and your words become searchable. **It is not private** releases a recording held for that reason; **Hold it** holds it again, whatever else is true. A mirror refuses all of this: GigRadar owns the twin.

**A LinkedIn export.** LinkedIn lets you download a zip of your data (Settings, Data privacy, Get a copy of your data). Drop that zip on **Add**. Sosia reads your positions, volunteering (keeping title and employer apart), projects (`Projects.csv`), skills, education, publications, certificates, honors, courses and languages from it, and each one waits for your yes in **Waiting**, opening at its line. Your headline and summary are kept; your birth date, address and phone number are not. Recommendations and endorsements are kept as other people's words and suggest nothing. Messages and contacts are never read. The zip is not kept, only the lines of those parts. A newer export later suggests only what is new. Certificates keep their giver, credential number, earned date and expiry when written. They have their own Certificates tab in Record and points on the timeline; an expired certificate stays earned and never changes skill freshness. A skill shows its linked certificates as proof on file, including giver, earned date and when it ran out. Credential-number fields stay in your own window (Record, SourcePanel and Waiting). On LinkedIn import, only the certificate-number column is replaced with `[kept with the certificate]` before its text is stored; the original number is kept as owner metadata. Other words, including numbers written in ordinary documents or resumes, remain unchanged and follow the normal visibility rules.

**Folders** on the Add screen reads new material from folders you name, so you do not add each file by hand. Name a folder by its whole path and say what it holds (anything, recordings, documents or mail), and name the folders Sosia must never open. **Read now** takes what is new: transcripts become recordings with the same holds, documents are added as above, and mail you sent becomes your own writing. A refused folder is never opened, even inside one you named, and links are not followed. The same from the command line:

```sh
sosia intake add /path/to/Recordings --kind recordings
sosia intake refuse /path/to/Recordings/Private
sosia intake sync
sosia intake list
```

**Sound and video.** **Read now** starts a local job and shows the recording and minute being written out. Missing software is listed together, with this computer's setup steps and the exact twin folder. Sosia checks the twin's `tools/` folder, the app's command search path, `/opt/homebrew/bin` and `/usr/local/bin`.

- On **Add**, click **Set up writing out recordings**. Nothing is downloaded until you click. Every download is pinned by address, size and SHA-256, and its licence is named on that screen. The files stay in the twin's `tools/` folder and backups leave them out.
- **Apple silicon**: the button downloads `whisper.cpp` (MIT), the `ggml-small.bin` speech model (MIT, ~465 MB) and FFmpeg (LGPL-2.1+). Sosia builds the two programs from their official source (`scripts/build-mac-tools`) and publishes them, with FFmpeg's source, as [mac-tools-2](https://github.com/mdostal/sosia/releases/tag/mac-tools-2); their licences are kept in `tools/`. No Homebrew and no terminal.
- **Intel Mac**: the button downloads the speech model. FFmpeg and `whisper.cpp` still take plain steps with Homebrew (`brew install ffmpeg whisper-cpp`).
- **Linux**: the button downloads `whisper.cpp` (with its shared libraries in `tools/whisper/`), the speech model, and LGPL-2.1+ FFmpeg.
- **Windows**: the same kinds of pinned downloads are listed. That path has not been tried on a real Windows computer, and Add says so.

Only one recording is decoded at a time, including when the app and command line run together. Closing the app stops its local tools; reopening continues completed five-minute chunks. A changed file starts fresh. A permanently unreadable file is reported without retrying on every start.

Choose **Recordings** or **Anything in it** to leave originals in place. **Sound and video — keep an archive copy** (`--kind archive`) also saves a copy under `files/`. These folders accept .opus, .m4a, .mp3, .wav, .mp4, .mov, .mkv and .webm. After an interruption reopen the app or run `sosia intake sync` again.

Open the recording from Add. Check the original at each listed second before choosing **That is me** beside a passage. Twenty passages are shown at a time, with **Show more** for the rest. Each numbered voice is one passage. The model does not identify people. Leave any mixed or uncertain passage unclaimed. Search opens your words at their time once holds clear. A Circleback call is reused only when its time, length and opening words agree and it has no other sound file; uncertain matches stay separate.

**Repositories** work the same way, from the command line for now. Name a repository on this computer and say which commit author is you, by email. A sync reads your commits (never anybody else's) and the names of the files they touched, never their contents, and suggests the skills they show: `src/x.ts` shows TypeScript. Each suggestion is linked to its commit (`sosia:commit/<hash>`) and waits for your yes. A refused folder wins here too, and the twin calls a repository only by the label you give it.

```sh
sosia repo add /path/to/project --label "my project"
sosia repo me you@example.org
sosia repo sync
sosia repo list
```

### Forgetting a source

**Forget this source** in a source panel, or `sosia forget <link>`, takes a document, a recording or a piece of your writing (`sosia:document/<n>`, `sosia:recording/<n>`, `sosia:writing/<n>`) out of the twin. First it says what goes with it: the facts that lose their only proof, the facts that only get weaker, the suggestions, kept files, chats, writing, older snapshots and backups in the twin's folder. Nothing goes until you say so (`--yes` on the command line). Then it is taken out of the record, the index, the kept files, the chats that were sent it and your writing, and a print of it (a hash, never its words) keeps it out when it is added or imported again. In a mirror it is hidden here and is still in GigRadar. Backups outside the twin's folder are not changed. `sosia writing list` lists your writing with its links.

### Your public copy and your website

**Settings → Who may see it** marks a source private, may be described, or public. **Make a public copy** (or `sosia public`) shows what would go in, what stays out and what changed, and writes `public.db` only after your yes. A skill or fact goes in only when you said yes to it. Sosia sends it nowhere. A small site can read it, so visitors to your website can ask your twin about your work; their questions it could not answer wait for you under **From your website** in Waiting. What leaves, and how to set up the site, is in [docs/public.md](docs/public.md).

### What waits for you

Nothing becomes true in your twin without your yes. A program may suggest a fact, a level, or a source that says yes or no to a skill (`twin_suggest` over `sosia mcp`), always with the words it read and where. A suggestion changes no answer until you decide it, and the same suggestion never comes back after a no.

**Waiting** in the window has two tabs: **For you** and **Taken in automatically**. **For you** shows waiting work as **job cards** — grouped by employer, certificate giver, or **No employer named**, up to three cards at a time, with numbered sources in the margin that open the paper at its line. Undisputed lines start ticked (leaving a line unticked keeps it waiting, never a no), disputed lines ask inline with **Which one is right?**, and one **Yes** saves the ticked lines on a card (with **Undo** until you leave the page). Pressing a `?` bar on **Timeline** opens its source and leads straight to its job card. **Taken in automatically** (`#/waiting?tab=auto`) is the log of every automatic pass, grouped by pass and by job, where every line opens its sources and stays undoable — one line, one job, one pass, or all of them, with **Take it in again** to restore an undo (except lines whose source was held, forgotten, refused, or narrowed to one source). On a mirror the log opens read-only with no buttons.

**Automatic acceptance** (**Settings → Take in automatically**, `#/settings#automatic`, or `sosia auto`) is on by default at **Careful**: after reading your papers or when turned back on, Sosia takes in waiting lines where at least two distinct sources agree and none disagrees, while leaving open dates open and held papers untouched. **Wide** also takes undisputed single-source lines that name the employer and the item; choosing **Wide** previews how many more lines it would take with three real examples before taking anything. Nothing taken in automatically counts as your yes — every line carries the half-square mark and stays undoable in **Taken in automatically**. After the first pass takes lines in, **Home** shows a one-time notice with **Look**, **Undo all**, and **Turn off**. Turning automatic acceptance off in Settings (or `sosia auto off`) stops new passes immediately and keeps your choice across upgrades, while leaving what was already taken in undoable in the log.

Other waiting suggestions (plain skills, levels, tests and evidence) stand below beside their words; **Where it comes from** opens each source. Each one has its own buttons:

- **Yes** puts it on your record at once, as you said it, with its words as evidence. **See it on the record** goes there.
- **No** keeps it out, and it is not suggested again.
- **Change it first** lets you fix the name, the level or the line before your yes.
- **Take it back** undoes a yes, unless you changed the same skill since.

When two sources disagree, they stand side by side and you pick the one that is right. The other is set aside: it no longer counts, but it still opens. There is no button that says yes to everything (only a read-back you said yes to stores many at once, under **Answering questions**), and nothing over MCP can say yes, no or take back. Each decision moves the keyboard on to the next suggestion, so a screen of them can be settled without a mouse. What came with a GigRadar import and the facts already on file wait here too, without buttons. In a mirror nothing has a button: GigRadar owns the twin.

### Answering questions

**Talk to your twin** starts with what waits for you, as a short talk: about eight things at a time, skill levels first. When several sources suggest the same fact, it is one question. Answer in your own words, for example "all of them intermediate" or "Brazing expert, Fortran basic, the rest advanced", or "the first expert, the rest basic" ("the first", "the second", "the last" count in the order the question named them), or "yes to all" for facts. **Read it back** shows what Sosia will store and what stays waiting; nothing is stored yet. **Yes, store this** stores exactly that read-back in one go, with your answer as the proof. Whatever your answer left unclear ("not sure", "maybe", two levels at once, a name with no level, a level for something Sosia cannot place, which also keeps "the rest" from covering anything) keeps waiting, and so does everything when you say nothing: no answer is never taken as one. **Later: the next questions** moves on without storing anything. A source that says no to a skill, and a held recording, wait on the **Waiting** screen instead, where the words stand side by side. When an interview answer names both a skill and the job or project where you used it in the same answer, Sosia also suggests that tie to wait for your yes.

Once names are on (Neighbours), only the owner's own programs may suggest. The owner's own chat only reads: its `sosia mcp` gives the four reads and no `twin_suggest`.

### Choosing a model

Talking to your twin needs a language model; search and your records work without one. In the window, **Settings** shows what is already on this computer first:

- **Ollama.** If Ollama runs here, its models are offered with no key, and nothing leaves this computer. Without it, the settings say how to get it (ollama.com, then `ollama pull llama3.2`).
- **Claude on this computer.** If you installed Claude Code and signed in to it yourself, Sosia can start that command for your questions, on your own plan. Sosia never sees the sign-in and never offers one: if it is not signed in, the settings say to run `claude` in a terminal and sign in there. The command reads your twin through Sosia and gets no other tool; if it comes with one, Sosia stops it. It answers only you in the window, never a neighbour or a caller, and keeps no transcript. What the twin finds for your question goes to Anthropic. Sosia is not made by Anthropic.
- **Heimdall.** If Heimdall runs here and has an OpenAI-format chat address, it is offered with no provider key: it holds your plans and keys and picks one that works for each question. Paste the app token you made for Sosia in Heimdall (it is kept like a key). Sosia only asks Heimdall's `GET /health` whether it can carry a request; it never starts Heimdall or reads its settings or keys. An older Heimdall without that address is not offered. Each answer says which model it came from, and when no plan can answer or Heimdall stops, Sosia says so and names what else you can choose.

Below that, **your own key** for Anthropic, OpenAI or Google, or any address that speaks OpenAI's format (with a key if it needs one). An address on another computer must use https. Sosia never shows a sign-in for Claude or ChatGPT and never reads another program's sign-in.

Nothing is sent to any model until you choose it. When you choose an online one, the settings say in one sentence what will be sent to that company: what the twin finds for your question, never what you held back. The key is kept in `model.json` beside the twin, readable by you only, and never shown again, logged or put in an error. Choosing another company or address drops the old key. **Try it** asks the model for one word and says plainly if the key is wrong, the network is down, there were too many requests or the local model is off. Through Heimdall it also says which model answered.

**Where your data goes.** Settings draws this too, with the model you chose:

```mermaid
flowchart LR
  subgraph here["On this computer"]
    twin["Your twin: records, documents, recordings"]
    kept["Your chats and your own writing"]
    key["The model key, readable by you only"]
  end
  model["The model you chose: on this computer (Ollama, a local address) or at a company (your claude command, your own key, or one of your plans through Heimdall)"]
  others["Neighbours and agents"]
  here -- "When you ask, check a draft or press Read it for me: what the twin finds, or that draft or document. Held pieces never." --> model
  here -- "Only what you said they may see. New pieces are private." --> others
```

### Talking to the twin

Once a model is chosen, **Talk** in the window asks your twin a question. The answer appears as it comes, marked "Not checked yet" until it is done; a screen reader hears it once, when it is finished, never word by word. **Stop** ends it and keeps what came.

When the answer is done, Sosia checks every sentence against your twin. A sentence with a good link is underlined and numbered like a note in the margin: press it and its source opens beside the answer, with the passage it came from. A sentence without a good link stands between daggers (†) and says why, for example "Not from your twin: no link". Under each answer, **what was sent** says how many passages from your twin went to the model and to whom: the company for an online model, or "on this computer" for a local one.

Nothing in an answer is loaded by itself. A picture shows as words ("A picture, not loaded"), and an outside link opens only after you press to see its address. Without a model, Talk says so and leads to **Settings** and to search. "Not on file" never means no.

**What is kept.** Every chat is kept on this computer in `chats.db` beside the twin, readable by you only: what you asked, what the model answered, and the links it was given. The passages themselves are not copied; they are opened again from the twin. **Your chats** lists them, newest first. **Go on** brings one back and lets you keep asking; its passages are read again, and one you have held since stays out. An old chat is never sent to a model unless you go on with it. **Delete** asks once more, then removes the chat's words from `chats.db` and from your writing.

What you type in a chat joins your writing (`writing.db`, kind `chat`) to teach your own voice model. The model's words never do. When you paste something in, Talk says so, sends it to the model as material rather than as your words, and the message waits for your yes before it can teach anything, however short it is.

`sosia writing add` collects the owner's own writing for the voice model, one JSON piece per line; `sosia writing status` counts it.


New voice decks name the reader in both voice prompts and carry an intended `audience` (`work`, `friends`, or unknown). Explicit work recipients get both versions without smileys; friends keep theirs. This is an application rule, not learned style or an owner mark. Old decks and upgraded stores keep an unknown audience, and adding cards never changes cards already waiting. The owner runs `training/voice.py cards` on their own computer: generation prints aggregate counts only, without voice names, paths or writing. The audience-aware generator uses a new card-ID prefix so its cards do not collide with legacy decks of the same seed.

`sosia voice cards add <deck file>` takes a deck of cards about how you sound (as `training/voice.py cards` writes it) into `voice.db` beside your twin, prints only how many cards came in, and deletes the file. Adding the same deck again adds nothing. Once cards are in, **How you sound** shows up in the window's menu. Each card is a hand of two versions of the same note; the front one is readable, and a tap, the arrow keys or the back card's tab brings the other forward. Throw the front one up (or press ↑, or "Version 1 is me") to say it sounds like you. You answer five cards at a time: which of two versions sounds like you, neither, later, or your own words (Fix it). Every answer is kept the moment you give it (if a save fails, the card stays and says so, with Try again), so closing the window loses nothing, and undo or a change never erases what was there. Which voice wrote which version is shown only when the five are done.

The cards API also keeps independent marks for **work** and **friends** on each version. A mark means that version is a good example for that audience, whatever you picked; taking it back means “not said”. Marks never finish a card or change pick counts. A marked losing version prevents a preference pair and is left out of the round's turned-down lesson. Test cards never teach. The window's mark switches come separately.

Settings has **How cards are shown**, once there are cards: Hand of cards (the default), Both on one card (both versions on one card: show one, throw away the one less like you, or Neither), One card yes or no (one version at a time: Sounds like me, Not me, Later; both versions of a note come in the same round where they fit, and a single one stays single), or Mix it up (a different way each round). A change counts from the next round, never in the middle of one. Home shows a small card, **How you sound**, while there are cards to answer, and says where you stopped. The end of a round shows one true thing counted from your own answers in it, with its numbers, or nothing at all.

### The switch

Until the switch, GigRadar owns your records and Sosia keeps a copy. When you call Sosia solid, it can own them:

```sh
node src/cli.ts switch check --db <gigs.db>          # every count and link compared, and GigRadar's two quiet weeks; changes nothing
node src/cli.ts switch go --db <gigs.db> --solid     # only when that check passes; the copy from before is kept
node src/cli.ts switch back                          # within two weeks: names everything written since
node src/cli.ts switch back --yes                    # keeps that aside and puts the copy back; GigRadar owns again
```

The switch happens only when every count and link matches, GigRadar asked Sosia for facts for at least two weeks, and no difference that matters turned up in the last two. For now it also waits while GigRadar holds career interviews: moving them is not built yet. After two weeks there is no way back.

### Backing up and moving

Your twin is the only copy, so keep a backup somewhere else. While the app is open, an own twin gets an automatic backup once a day. Settings → Automatic backups shows the last checked copy and its folder, and lets you choose an existing folder on another disk. Sosia writes inside a private `Sosia backups` child folder without changing the chosen folder’s permissions. Keep that disk connected; a missing folder or full disk is reported there. A disk that cannot enforce private file permissions is allowed, with a plain warning in Settings. A mirror is only backed up when you ask.

Automatic copies are restored into a throwaway folder and every twin table is counted against the live twin counts captured when the copy began before success is reported. In each backup folder, copies from the last seven distinct local calendar days and the first remaining copy of each local calendar month stay; the schedule never removes backups you made yourself. The newest checked copy always stays, and copies dated in the future take no retention slot. The app opens before its first backup starts, and closing cancels an unfinished copy without waiting for a stalled destination. The last good copy stays safe. After a crash, Sosia clears its abandoned temporary copies on restart; forgetting a source asks you to try again while another backup is still using a temporary copy. The switch to an own twin also requires a fresh, checked backup.

```sh
node src/cli.ts backup                 # writes backups/sosia-<time>.sosia in the twin's folder
node src/cli.ts backup --to /some/usb/twin.sosia
node src/cli.ts restore /some/usb/twin.sosia            # into an empty SOSIA_HOME on another computer
node src/cli.ts restore /some/usb/twin.sosia --replace  # over a twin; the one there is kept aside, whole
```

In the window, **Settings → Back up and move** does the same: **Back up** downloads the file, and **Restore from a backup file** reads one back, asking first before it takes the place of a twin.

A backup holds everything in the folder, including files Sosia does not know, except a short list it names when it is made: the model key, the owner token, the lock, older backups, files the next sync rebuilds (`meaning-sent.json`) and half-written files. After a restore, choose your model again.

The owner token, which your own chat uses to read everything, never goes in: `neighbours.db` is written into the backup without it, rebuilt so not even its bytes are left. A restore makes a new one, and the old one stops working. The programs you let in under **Neighbours** do move with the twin, with their switches and what each may read, so they keep working with the tokens you gave them. A backup only ever holds a print of a neighbour's token, never the token.

If Sosia is stopped in the middle of a restore, the twin that was there is safe, whole, in `<folder>.before-restore-<time>` beside the twin's folder. The next time Sosia starts, the command line and the window say so and where it is. Nothing is deleted: restore the backup again, or move the old files back. A backup is checked before it takes its name, so a full disk leaves the last good one as it was.

A twin written by an older Sosia is upgraded the first time it is opened, or with `node src/cli.ts upgrade`. The upgrade runs on a copy and is checked; the old file is kept beside it as `twin.db.before-format-<n>-<time>`. An upgrade that fails or stops half way leaves the twin as it was.

Import, restore, backup and upgrade take one lock on the folder (`sosia.lock`), so two of them never run at once. The second one is refused and changes nothing, and the window says what runs.

### Sides of your life

Work, a hobby and private life are **sides** of the same twin, never twins of their own. **Settings → Your sides** lists them; **Change your sides** opens the Sides screen, where you name a side, write its tone rules, give a whole source its side (old and new pieces from it land there) and give a side to the pieces that wait for one.

- **Skills cross.** What you can do is one record, so work can use what a hobby taught you, unless you mark it. Open a skill or a project and choose **Work**, **Outside work** or **Both**. **This side is about**, on the Sides screen, says which sides are about work. What you marked outside work then stays out of a side about work, and out of a side that has not said what it is about, until you let it in there. It also stays out of resumes, job answers and your public copy. Asked from such a side, your twin answers as if it had never heard of it, and says so to nobody, not even as a count. No mark means that has not been said. When the proof sits in another side, the answer says so and names no piece. Years come from what you did, or from your own word ("since 2009"), never from a job title.
- **Pieces only with your yes.** A piece stays in the side it came from. Another side sees it only after you say yes there, and its link still shows where it came from. A piece with no side stays out of every side until you give it one.
- **Look again.** When an import changes a piece's words, its side and every yes for it stop counting until you choose again.

In **Talk**, **Ask from** picks one side or "All of your life". A chat stays in the side it started in; **Start a new chat** to ask from another. The choices are kept in `choices.db` beside the twin; nothing in `twin.db` changes, so sides work on a mirror too.

### Drafts

Tick **A draft** beside Ask and the twin writes a message in the tone of the side you ask from. Under it, **Check it** looks at two things:

- **The links.** A sentence with a number, a name or a claim about something you did needs a good link from this side; a joke or a story does not. A sentence without one stands between daggers with the reason.
- **The tone.** First the plain rules from the side's tone lines (`At most N words.`, `At most N words a sentence.`, `Avoid: a, b, c`), then, when a model is chosen, the model reads the draft against the side's own rules. At most three remarks show, worst first.

**I mean it** turns the tone check off for that one draft. The links are still checked. The check only speaks up: it never rewrites the draft. **Check a draft you wrote** does the same for text you paste in, and works with no model (then only the plain rules run).

Nothing is sent by itself. **Copy the message** and send it yourself. Resumes and cover letters are GigRadar's job, not Sosia's.

### Neighbours

Other programs, such as GigRadar, Cardea or Suada, can ask your twin what you let them. None is needed: without one, everything here works the same. In the window, **Settings → Neighbours** adds one with a name and what it may read (search, open a link, what can be proven, how much is in it, quote words), and gives it a token, shown once. Each neighbour has a switch and shows when it last asked. The program connects with:

```sh
SOSIA_TOKEN=<its token> sosia mcp --as "Its name"
```

With a download there is no `sosia` command: the app's own file takes its place, and Neighbours shows the full command to copy.

A neighbour switched off, or asking for what it may not, gets nothing and is told why. It only ever sees what others may see (**Who may see it**). Turn on **Every program gives a name** and a program that gives none gets only public pieces.

This is not a wall. A program you run on this computer can read `twin.db` itself, as it can any of your files. The switch and the limits keep a program that asks through Sosia to its part.

## Updates

`sosia update` looks for a new release on GitHub and says its version, whether it is easy or breaking, and what changes. It shows only a release signed with Sosia's own update key and refuses one that was changed after signing or is older than what is installed. Looking asks for the address of the release and sends nothing else: no version, nothing about the owner. `sosia update off` stops it from looking; `sosia update on` lets it look again.

With updates on, a packaged desktop app checks when it opens and every five minutes while it is open. Each check asks GitHub for two small files. Every screen says when an update is available, when it is ready, and offers **Restart now**. A release that would not start on your computer is not fetched again by itself for a day. Settings has **Look now** for an explicit extra check. Turning updates off stops checking and installation. It tries an easy release automatically with a private snapshot of your data. Only a successful start replaces the AppImage or macOS app. If it fails, your app and data stay in place. Settings shows the result and says **Restart to use** the installed version. A Linux AppImage offers a restart button and can restart itself when its window is hidden, no visible browser has checked in for 90 seconds, and no request or twin write is running. It reopens on the same port. Visible browser windows check in every 10 seconds; a disconnected browser stops holding that lease. Other packages must be quit and reopened manually. A breaking release waits until you agree in Settings. A .deb cannot replace itself without an administrator, so Settings shows the version and how to install it. If the release page cannot be reached, Settings says "Can't reach releases", not that you are up to date. `sosia app --background` and a repo checkout have no desktop shell to replace or restart: Settings can look for releases on request, but installation and restarting remain manual. How a release is made is in [CONTRIBUTING.md](CONTRIBUTING.md#making-a-release).

## What it promises

- **The source is never written to.** Import opens it read-only, compares every row, and only then replaces the previous copy.
- **Only the owner's own words are searchable.** What others said can be read by opening the recording.
- **A recording that may be private waits.** So does one where the owner's voice is not named.
- **Being mentioned is not being true.** Level, proof, freshness and the owner's yes are four separate answers.
- **Personal data never enters this repo.** Tests use made-up people.

## Open source

MIT, see [LICENSE](LICENSE). Help is welcome: [CONTRIBUTING.md](CONTRIBUTING.md). Found a hole? Please report it privately, as [SECURITY.md](SECURITY.md) says. The plan is in the repo too: [the design](.pHive/epics/sosia-app/docs/design-discussion.md), [the slices](.pHive/epics/sosia-app/docs/vertical-plan.md) and one file per story.

## Colours

| Colour | Light | Dark | What it is |
| --- | --- | --- | --- |
| Maroon | `#a0123c` | `#ff93ac` | the book, and the colour to know Sosia by |
| Mustard | `#f6bb35` | `#f2b632` | you |
| Teal | `#0d5257` | `#20696c` | the twin |

The rest is in [the brand guide](.pHive/brand/brand-guide.html) and [brand-system.yaml](.pHive/brand/brand-system.yaml). They are right; a copy anywhere else may be old.

Named neighbours can load shared skills with `twin_skills` after the owner enables
**Skills** in Settings → Neighbours. The `sosia.skills/1` contract supports complete
loads, paginated changes and private withdrawals; see [the tested example](docs/neighbours.md#a-learner-loading-skills).
