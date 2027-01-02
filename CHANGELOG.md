# What changed

## Unreleased

- **Your website** under Read my papers: give one address, tick the pages and take them with one press. Pages already on file say so and are not ticked.
- A technology, project, client, certificate and every other piece now opens a page of its own on the timeline: what was built, where you used it or whom it was for, in which years, what came of it, and the papers that say so. Names on it can be followed and Back returns; a source that says no is marked, and what you hold is only counted.
- **Breaking:** Sosia no longer starts a Tailscale device of its own, nor a `tailscale serve` entry on this computer. Its name on your tailnet now comes from Vulcan: turn on **Settings → On my other devices**, then run `vulcan local-names tailnet on sosia`. Each device still needs pairing. The old node passed other ports of this computer on to whoever could reach it on the tailnet.
- If you used the old setup, Settings says how to move over: remove the offline `sosia` device in the Tailscale admin console (Machines), or run the `tailscale serve ... off` command it shows, then remove the leftovers with one button. See [moving from Sosia's own node](docs/install.md#moving-from-sosias-own-tailnet-node).
- Without Vulcan or Tailscale, Sosia starts as before and prints nothing about them.
- Answering the review by talking: a level or yes now goes to a name only when it is clearly meant for it, and otherwise the item keeps waiting. Names with full stops (Node.js, Alder Inc.) are understood. A value said before a list ("Expert in Rust, React and Docker") goes to every name in it, and a correction ("no wait, advanced") replaces what was just said. "Skip Rust" or "Rust later" leaves it waiting. The read-back names, in your words, every part that was not understood.
- Forgetting a paper, and taking a yes back: a yes that is gone no longer comes back by a later step, what you marked private stays private until you say otherwise, also when its paper is forgotten and the thing comes back or comes back under another name it had (only prints of its kind and names are kept for that: a name can be checked against a guess, not read out), what another paper or you yourself gave stays, and "Not shown" is said only where something is held. No print of a forgotten summary, date or number stays behind either, also in your backups, a question you answered is asked again only when one of its own sides, or the thing it was about, was forgotten, and a forget that was stopped half way is finished to the end by the next one, chats included.
- While you hold a paper, what only that paper says (giver, date, number, summary, years, level) shows nowhere but on the paper's own page, and says "not shown", never "not on file". What an open paper says too, what you typed or said yes to, a year or a spelling you answered on Home, and what was on file before stays, also after an answer, a join or a tie. A copy, a scan, a mail or a note with the words of a held paper waits with it. Of two resumes that you both marked as "My resume", the one you do not hold keeps its own lines. A yes takes nothing away that its card could not show.
- Home goes on asking where your sources disagree while you hold a paper, as long as your open papers give the whole question. Before, one held recording that named a job was enough to keep every question about it away.
- When an answer cannot be undone, Sosia says what to take back first only where that can be taken back, and otherwise what stands in the way. Undo of "which version" now also gives back a name that came from an import or from you. "With your answer" stands only where a line went in after you answered.
- The timeline says at rest what you did where: each job names its first projects, its most used technologies and how many sources say it, and each name opens its page. Technologies of the same job and years share one bar, and the phone says nothing twice.

## 0.16.0: reading your papers and automatic passes

- **Read my papers** on Add lets your chosen model read every unread, unheld paper in one background run, with a quiet one-line status on Home; you can stop and continue at any time, shorter close versions are offered separately, and held papers (health, legal, tax, confidential, or someone else's writing) are never sent.
- Automatic passes are on by default at **Careful** (Settings → Take in automatically, or `sosia auto`): after reading your papers or when turned back on, Sosia takes in waiting lines where at least two distinct sources agree and none disagrees, leaving open dates open and held papers untouched. Switch it off in Settings (or `sosia auto off`) to stop new passes at once, or switch to **Wide** after previewing what more it would take.
- Nothing taken in automatically counts as your yes: every taken-in line carries the half-square mark and stands in **Waiting → Taken in automatically**, where you can undo one line, one job, one pass, or **Undo all**, and restore an undo with **Take it in again**.
- LinkedIn positions and volunteering now keep title and employer apart so they meet the same job from your resume, and `Projects.csv` comes in as projects with their dates; older glued role names match without renaming what is on file.
- Certificates detect their backing paper and group newer versions of the same certificate together, and structured lines in Markdown notes (`Used: <skill> at <employer>`, `Skills at <employer>: ...`, or `Skills: ...` under an employer or role heading) now suggest skill ties.
- Below Timeline, **Not tied to any work** (alongside undated work, repository-only projects, and undated moments) gives every skill, certificate, client, and project without a tie a visible place so nothing falls between screens.
- Two spellings of a technology are still two rows of their own rather than silently merged, and today's job bars on Timeline have no explanation box yet.

## 0.15.0: job cards in Waiting

- Waiting now shows waiting work as job cards — grouped by employer, certificate giver, or "No employer named", up to three cards at a time — with numbered sources in the margin, undisputed lines pre-ticked (including single-source lines marked "one source so far"), disputed lines asking inline ("Which one is right?"), one Yes button per card with Undo until you leave the page, and unticked lines staying waiting rather than becoming a no.
- Pressing a `?` bar on Timeline opens its source and leads straight to its job card; saying yes takes the `?` away on Timeline, and Undo brings it back.
- Two versions of one paper count once: close versions of the same resume, a web page and its saved download, and parts of a LinkedIn export now count as one source everywhere (cards, map, timeline spans, and "hardly shown") instead of making one piece of writing look like several sources; nothing already accepted or confirmed is withdrawn.
- Two spellings of a technology are still two rows of their own rather than silently merged.
- A certificate brings its skills again: certificates stand together under their certificate giver and bring the skills they back as ties you can answer on the card.
- Your own reads (years of a skill, employers, Map, and Review) and neighbour doors now distinguish automatically taken-in ties from facts you confirmed with your yes.

## 0.14.0: what you worked with

Breaking: your twin's format changes on first start (with a snapshot of the older file kept beside it), so an older running copy of Sosia or an older `sosia mcp` stops answering until you update it, or go back. Updaters hold this release until you say yes.

- Reading a paper with your model now also finds where you used each technology and draws "What you worked with" on Timeline, using the years of the job or project where it was used (not the year of a later talk). Waiting ties carry `?`, and pressing a bar opens the paper at its line. A tie cannot be answered yet, not even with a no; if something is wrong, hold its paper and what came from it leaves the timeline.
- Skills lists under a job and hostile instructions hidden inside a paper or web page do not become ties.
- Sosia checks papers on this computer, without a model or network, and automatically holds papers that look like health, legal, tax, confidential or someone else's writing. Held papers never go to a model.
- Add lists held papers with their reason and lets you hold a paper, let it go, or open it and press "Show it to me" on this computer. Opened papers and quoted passages offer the same hold controls.
- A copy of a piece of evidence remembers its original, so holding, setting aside or marking the original private holds every copy of it too.
- Held pieces, held edges and held interview answers stay silent everywhere, including search, Timeline, Map, neighbours, public copies and voice training.
- On upgrade, every job, project and outcome on file gets its employer edge. Upgrades check free disk space, compare every old row and its dates, and flush the snapshot to disk before replacing the twin.
- Settings ("Before the last update") and `sosia upgrade back` show what was written since an upgrade, let you go back to the file kept before the update (keeping anything forgotten since out), tell you which older version to install, and leave the twin alone until you press "Update again" or run `sosia upgrade`.
- Waiting groups suggestions once and reads one page at a time so large waiting lists stay responsive.

## 0.13.0: the rest of your LinkedIn

- A LinkedIn export now brings in all it says about you: honors, courses, volunteering, languages, your headline and summary, beside jobs, skills, education, publications and certificates. Each line waits for your yes. Recommendations are kept as other people's words. Your birth date, address and phone number are left out.
- An export you loaded before is read once more by `sosia load`, and only what is new waits.
- A passed test never lowers the level you have on file. A higher test raises it on your yes, and Waiting says beforehand what your yes will do.
- A passed test whose recording is held, or is not here, only waits: a yes to it stores nothing and says why.
- When something changed just before your yes, Home and Waiting keep it in its place and say that nothing was stored.
- Record and Home's count give the level you said yes to, not one that was only proposed since. A withdrawn skill shows no level.
- In a review by talking you can use any spelling of a name that waits, such as "Node JS" for "Node-JS".
- On a phone, the first tap after swiping a voice card is no longer lost.
- A suggestion that a held recording and another source both make now waits for your yes from the other source alone, whichever came first. What the recording says stays out of what is shown, of which fact it goes onto and of what is stored, until you let the recording in.
- A suggestion from an older Sosia that cannot tell what each source said waits as a whole while one of them is held.
- Add no longer shows the title of a held transcript.
- A program you connected is told only of the tools you let it use, not of all of them. Change what it may do and its list follows.

## 0.7.3: your work, with its dates

- The timeline reads dates the way your sources write them, such as "Mar 2019" or "03/2019". Roles that had such a date were called undated before. The words on file stay as they are.
- A role says "Title, Employer", in the chart, in the table for screen readers and in the phone's list.
- "Still going" appears only when a source says so. When no end is on file, Sosia says that, and Record no longer says "now".
- A role that is linked to two employers stays undated: its dates may come from two different jobs.

## 0.7.2: updates as soon as they are out

- Sosia looks for a new release every five minutes while it is open, not once a day. Every screen says "Update available" while it is fetched and when it is ready, with "Restart now" beside it. Nothing restarts while you are looking at it. With the window hidden and nothing running, a Linux AppImage restarts by itself.
- A release that would not start on your computer is not fetched again by itself for a day. "Look now" in Settings still tries at once.
- A change that breaks something still waits for your yes, and the notice leads to what changes.
- Groundwork for the career interview: Sosia can ask you questions about your work and keep your answers as suggestions for your yes. There is no screen for it yet. Your twin is upgraded once at the first start, with a copy kept beside it.
- Something held back also holds back what names its recording by a link.

## 0.7.1: keys from Portunus

Your model's key can stay in Portunus, and only what you said yes to goes public.

- A neighbour such as Cardea or GigRadar can ask for a reply drafted in the tone of the side you gave it, and hand back the version you approved. Off until you allow it. Sosia learns from your edit only after your own yes under Settings, Neighbours. It needs a model with a key or a local one; your own Claude answers only you.
- A key can come from Portunus: when it is on your computer, Settings has "Use a key from Portunus" for Heimdall's token and for your own key. You pick it by name. Sosia keeps the name only and asks for the key when it needs it. A backup never brings a key in, and a key stays with the address you chose it for.
- Home's empty twin points to Add in the window for your own writing.
- A skill marked in one document counts as one source, however many lines you marked.
- "Missing from" names LinkedIn once, by its newest export.
- The public copy holds only skills and facts you said yes to. What still waits is listed on its screen, with a link to Waiting.
- Before you forget a source, Sosia names the public copies elsewhere that hold it. The list of what changed since your last copy shows each piece's words, and "names somebody else" no longer flags companies and bits of titles.
- On your website, a question your twin could not answer because its model was down now waits for you, and costs nothing of the day's limit.
- Links have Sosia's own colours: maroon opens a source, teal goes to another screen.
- The first-run buttons no longer touch each other.
- When a restart for an update cannot happen because the app's file was moved, Settings says so at once.

## 0.7.0: on your own network

Every program and device on your own network can reach your twin, as far as you let it, at an address of its own.

- One MCP address: a program on another computer of your Tailscale network can ask your twin at `/mcp`, with a token you give it under Settings, Neighbours. You choose what it may read and can switch it off at any time. The set-up for Claude Code, Codex and other clients is there to copy, and every caller gets a short guide on how to ask and how to name its sources.
- An address of its own: Settings, On my other devices, can give Sosia its own name on your Tailscale network, `sosia`, apart from this computer. It asks first, and you sign in to Tailscale once. It needs Tailscale installed. This computer's own address still works instead.
- Connections: Settings, Neighbours finds the other apps on this computer that can talk to Sosia. One asks, and you allow all of it, some of it or nothing. You can pause or end it later.
- Updates: Sosia now looks once a day while it stays open, and Settings has "Look now". A new version says "Restart to use it". On Linux the AppImage can restart itself, and does so by itself only while its window is hidden and nothing is running.
- Using Claude takes one press: when you are signed in to Claude on this computer, Settings shows it first, ready, with "Use Claude". No key and no command to type.
- The AppImage now finds the tray on newer Linux systems, so "Keep running when the window is closed" is there. Until now it handed its own older libraries to the system's programs, and those stopped.

## 0.6.0: an app you download

The first download. Sosia is an app of its own for Linux and macOS, with everything it needs inside, and it keeps itself up to date.

- An app for Linux (AppImage and .deb) and for Macs with an Apple chip. It opens in its own window. Starting it twice brings the first window forward, and closing it leaves nothing running.
- It takes any free port at each start, never a fixed one.
- Updates install themselves. Sosia looks for a new release on GitHub, checks its signature, and puts it in place. If the new version does not start, the one before comes back. A release that breaks something waits for your yes. A .deb is shown with how to install it.
- Settings, On this computer: add Sosia to the app menu, start it at login, keep it running when the window is closed.
- Already have a twin? Choose its folder at the first start, or later in Settings. Sosia opens it where it is.
- A local name: with a front door for local names running, `sosia app` opens at `http://sosia.localhost`. Other apps on this computer can see that Sosia is there, and nothing about you.
- On my other devices: open your twin from your phone or another computer on your own Tailscale network. Off until you turn it on in Settings. Each device is paired once with a short code, and you can remove it at any time. Never from the internet.
- Talk answers shorter and as your twin: the answer first, in a few sentences, with level and proof only when you ask how good or how proven. It finds where you work from your role, and it no longer quotes something you took back.
- Home shows what is ready for a Yes or No first, and its counts open the record.
- How you sound shows its cards in three ways: a hand of two, both on one card, or one at a time. "Mix it up" changes between them.

The app is not signed with a paid account, so your computer warns once: docs/install.md says what you will see. There is no download for Windows or for Macs with an Intel chip yet.

## 0.5.0: fill it

You no longer need GigRadar to have a twin. Make one with your name, give it your documents, recordings and a LinkedIn export, say yes to what it suggests, and answer its questions by talking. It shows the strong skills the world hardly sees.

- First start: a short film, then one question, the name your documents use. That makes your own empty twin. "Look at a made-up one first" opens the demo twin beside it, and "Leave it and make mine" goes back.
- Add takes PDF, Word, text and transcripts, dropped or chosen, one file at a time, so one that fails says why and the rest are still added. A scan is kept and the window says it has no text. The same file twice is one document, and every document opens at a line.
- Read and mark: mark a line in a document and say which skill it shows. Read it for me: your model reads the document and suggests skills, levels and evidence. A suggestion is kept only when its words are in the document as written, and one you said no to does not come back.
- A transcript is a recording, held until you say which speaker is you or that it is not private. Held words never go to the model.
- A LinkedIn export: drop the zip on Add. Only your positions, skills, education and publications are read, never messages or contacts. A newer export suggests only what is new.
- Waiting: Yes, No, Change it first and Take it back for every suggestion, beside the words it came from. When two sources disagree you pick the right one. A yes is on your record at once, and the keyboard moves on to the next one.
- Talk turns the waiting list into short questions, the same skills asked once. Your answer is read back first; what you confirm is stored with your words as proof, and what is unclear keeps waiting.
- Strong, but hardly shown: skills with strong proof that your LinkedIn export does not show. "It is there, in other words" removes one for good.
- Back up and move: `sosia backup`, `sosia restore` and Settings, Back up and move. A backup leaves out the model key and owner token and says so; a restore over a twin keeps the old one aside, whole. A twin made by an older Sosia is upgraded on a copy, and the old file is kept.

Also changed:

- Home and Waiting now count the same things. Home says how many facts and how many suggestions wait for your yes on lines of their own, which add up to Waiting's number, and its short list of facts says "and N more" with a way to Waiting.
- Talk: a chat brought back from Your chats shows again which model answered ("Answered by …") and where the passages went ("sent to Heimdall", "… on this computer"), as it did when it was new. Chats kept before this version still say "sent to the model", because they did not keep it.
- `sosia --help` and `sosia -h` print the usage and exit 0, and `sosia <command> --help` prints that command's lines. Before, `--help` was an unknown option.
- On the Map, the lines between words are easy to pick with the mouse: words keep more room between them, and the line can be pressed anywhere in that room. The map is a little taller for it.
- Opening the window without a code, or with a code that was used already, now says so: "Code needed" or "Code used already", with how to get a new one (start `sosia app` again). Before, it said the window was closed from another place, and a typed code used twice said Sosia did not answer while it was running fine.
- Record says when a skill is disputed. If its sources disagree, the Proof cell carries "Disputed" beside the proof, the same answer `sosia prove` gives, and the opened record says the sources disagree and marks the passage that says it is not so.
- A fact you denied (Record says "Denied by you") no longer shows on Waiting or in Home's count of facts that wait for your yes. You have already answered it.
- Record has an Employers tab, and an Other tab for every other kind of fact (clients, education, certifications, ways of working and the rest), each named in a Kind column. Before, an employer could only be found by searching.
- On the Map, the outline now says only how strong the evidence is: solid when you said it or there is something to show, dashed when it is weaker. Your yes has its own tick on the word, so a skill you confirmed no longer looks unconfirmed. The legend names both.
- Waiting: a fact that waits for your yes now has Yes and No, like a suggested skill. Yes puts it on your record as it stands; No takes it off, and it does not come back with the next import. Before, the window could only open where it came from.
- Settings has Light and dark: System, Light or Dark. The choice is kept with your twin, so the window looks the same at every start.
- Cards you can open, such as Home's waiting rows and the Record and Map tabs, now have an outline you can see in both themes.
- Settings draws where your twin's data goes: what stays on this computer, what a question sends to the model you chose, and what neighbours and agents may see. The README has the same picture.
- One tab look everywhere: Record's views, the Timeline's views and scales, the Map's views and Settings' choice of model, how cards are shown and light and dark all use it.
- Add's "Choose files" and Settings' "Restore from a backup file" are drawn as buttons, over the browser's own file input, which still takes the keyboard and the screen reader.
- Public copy: Settings has "Make a public copy". It writes a new file with only the pieces you marked public, their words, the skills they prove, what you offer and how to reach you, for a website to read. You see what goes, what stays out, what changed since your last copy and any other person a piece names, and nothing is written until you say yes. Sosia sends it nowhere. `sosia public` does the same.
- Talk understands "the first", "the second" and "the last" in a level answer, in the order the question named the skills, so the window's own example "the first expert, the rest basic" reads back right. A level said for something Sosia cannot place now keeps waiting, and "the rest" no longer covers it.
- Forgetting a source or taking a piece back says which public copies must be replaced.
- Waiting names a suggestion's document by its file and line ("From workshop-notes.txt, line 1"), and the name opens the passage.
- Record's tables sort: press Level, Proof, Last used or Your yes to put the most first, and again to turn it round. What is not on file stays last either way. "Only not yet" shows just what still waits for your yes. The view, the sort and the filter are kept in the address, so a reload keeps them. "Only" stays beside its select on a phone.
- On Waiting, every button now says which item it decides to a screen reader ("Yes, Spoke lacing"), facts that wait and named documents included. After each decision a polite line says what became of it and how many still wait, and the place the words stand on ("line 1") is larger.

Also in this release, from work that comes ahead of its own slice: Neighbours (other programs may ask your twin what you let them, Settings, Neighbours), forgetting a source (`sosia forget`), folders and repositories that Sosia reads new material from, the switch from GigRadar (`sosia switch`), Ask my twin for your own website, and How you sound. The README describes each one.

There was no download yet; 0.6.0 is the first.

## 0.4.0: sides and drafts

You can now keep the sides of your life apart, ask your twin to write a work message, and see what in it does not fit before you send it.

- Sides keep work, home and anything else you name apart. Sides lists each one; choose a side for a whole source, or give one piece its own side. A piece with no side waits, and no side sees it until you choose.
- You can let a piece into another side on purpose. Sides shows what each side sees from another one.
- Skills cross into every side. When a skill's proof is in another side, the answer says so and does not show it.
- In Talk, "Ask from" chooses the side a chat answers from. A chat keeps its side, and the side cannot change once it has started.
- Tick "A draft" to get a message written for that side. "Check it" lists every sentence that does not fit the side's tone and every claim with no link to your twin. The draft itself is never changed.
- "I mean it" turns the tone check off for that draft, so you can send a goblin on purpose. Claims with no link are still marked.
- "Copy the message" copies the draft. "Check a draft you wrote" checks your own words, and works with no model, with the plain rules only.
- Nothing from another side goes to the model while you are in one side, and held pieces never do.
- Who may see it: for anybody but you, each piece is private, may be described, or public. Choose it in the source panel or on its own screen, reached from Settings. `sosia mcp --for-others` answers with only what others may see.

There is no download yet. That comes in a later release.

## 0.3.0: talk to it

You can now ask your twin a question and get an answer whose claims open their sources. You see your life on a timeline and your skills on a map. Talking does not change the twin yet.

- Settings let you choose the model that answers: Ollama on your computer, the `claude` command you are signed in to, Heimdall, or your own key for Anthropic, OpenAI, Google or an address of your own. Nothing is sent anywhere until you choose. A key stays in one file only you can read, and an address on another computer must use https.
- When something goes wrong, the window says what: a refused key, a plan that is used up, no network, or Ollama not running. Search and the record still work with no model at all.
- Talk answers from what is in your twin. Every claim links to its source, and a link opens in the source panel. A sentence that does not come from your twin is marked "Not from your twin", in words and not only by colour.
- You can stop an answer at any time and keep what came. Chats are kept on this computer, you can go on with them later, and Delete removes their words.
- Each answer says which model answered and what was sent to it. Held pieces never go to a model.
- Pasted text goes to the model as material, not as instructions.
- Timeline shows your roles and what you worked on, by year, month or day. Pick a moment to see its words and open its source. Pieces with no date are listed apart.
- Map shows your skills and how they connect. Pick a line to see why two skills belong together, with sources. A slider shows the map up to a year you choose, and a list gives the same in words.
- `sosia meaning` connects search by meaning to a Mnemosyne on this computer. Without it, search uses words and says so.
- Everything works by keyboard, in light and dark, and with reduced motion.

There is no download yet. That comes in a later release.

## 0.2.0: see it

You can now look at your whole twin in a window. Nothing in this release writes to the twin, and no model is involved yet.

- `sosia app` opens a window on your computer. Only that computer can reach it. It opens with a code that works once, and the terminal prints the code too, so you can type it in.
- Home shows what is in the twin, what is missing, what is held and what waits for your yes.
- Record shows everything on file. For each skill you see its level, its proof, when you last used it and whether you said yes, side by side. Roles, projects, evidence, recordings and held pieces each have a tab, and you can search them.
- Any `sosia:` link opens its source in one panel. A recording opens at the turn the link names.
- A held recording shows why it is held. Its words appear only when you ask, and they stay held.
- When nothing is found, the window says the thing is not on file. It never says no.
- Waiting lists what waits for your yes. Saying yes comes in a later release.
- In a mirror of GigRadar, every screen says that GigRadar owns the twin.
- Everything works by keyboard, in light and dark, and on a narrow window.
- `sosia demo` makes a complete twin of a made-up person, so you can try everything without using your own twin.

There is no download yet. That comes in a later release.
