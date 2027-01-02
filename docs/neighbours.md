# Plugging a program into Sosia

Apps on the shared list can ask for access in **Settings → Neighbours → Connections**. The owner chooses which reads to allow. See [App connections](ARCHITECTURE.md#app-connections-pant-4481) for the HTTP adapter.

A program configured by hand asks through the same tools on two transports: `sosia mcp --as NAME` on standard input and output, or `/mcp` on the running Sosia over Streamable HTTP. It never opens `twin.db`, and Sosia never opens the program's files. None is needed: without any neighbour, everything in Sosia works the same.

The examples below run as tests (`src/__tests__/neighbours-doc.test.ts`), in order, against a made-up person's twin. Every block marked `json example` is one call and the part of its answer that must be there.

## 1. The owner adds it

In Sosia's window, under **Settings → Neighbours**, the owner adds the program by name and picks what it may do:

| Read | What it lets the program do |
| --- | --- |
| `find` | look for skills and pieces by a word (`twin_find`) |
| `open` | open one piece it was given a link to (`twin_open`) |
| `prove` | ask what can be proven about one skill (`twin_prove`), and what is hardly shown (`twin_hardly_shown`) |
| `status` | ask how many skills there are (`twin_status`) |
| `skills` | load shared skills and changes (`twin_skills`); off until explicitly chosen |
| `words` | quote the words of pieces others may see; without it, a piece comes back as what it is about |
| `suggest` | suggest a passed test as proof of a skill (`twin_suggest_test`) |
| `draft` | ask for a reply draft and hand back the approved text (`twin_draft`, `twin_draft_result`) |

Sosia shows the program's token once. The owner may also give the program **one side** of their life, such as "Front desk". It then answers from that side only, and every answer says how that side sounds.

## 2. The program connects

The program starts Sosia as an MCP server, with the token in `SOSIA_TOKEN`, never on the command line:

```json
{ "command": "sosia", "args": ["mcp", "--as", "Cardea"], "env": { "SOSIA_TOKEN": "the token Sosia showed once" } }
```

A download has no `sosia` command. There the command is the app's own file, which answers without opening a window, whether Sosia is open or not:

| Download | `command` |
|---|---|
| AppImage | the full path of the `.AppImage` file |
| .deb | `/usr/bin/sosia-desktop` |
| Mac | `/Applications/Sosia.app/Contents/MacOS/sosia-desktop`, or where the app is |

**Settings → Neighbours** shows the full command for that computer, ready to copy. It adds `SOSIA_HOME` when the twin is not in its usual folder.

Each call is checked again: an unknown name and a wrong token get the same answer, and a program switched off, or asking for what it was not given, gets nothing and is told why.

`tools/list` names only the tools the program may use at that moment, read again each time. With no rights, switched off, or with an unknown name or a wrong token the list is empty; `words` adds no tool. A side that is gone takes no tool off the list: the call says what the owner has to choose again. A call to a tool that is not named is refused with the same words as ever. Over standard input and output, a program that has read its list gets `notifications/tools/list_changed` within a few seconds when the owner changes it. The network door keeps no connection open to send that on: ask for the list again.

### From another computer

Keep Sosia running. In **Settings → Neighbours**, copy the MCP address and the setup for Claude Code, Codex or a plain MCP client. Turn on **On my other devices** and give Sosia its tailnet name with Vulcan to get the tailnet HTTPS address. The local `http://127.0.0.1:<port>/mcp` address works on Sosia's computer only. Vulcan's front door forwards the tailnet address to the same loopback listener and signs each request it lets through; a request without its proof, and every Funnel request, is refused.

HTTP uses `Authorization: Bearer <neighbour token>`. No name parameter or new account is needed: the token identifies the neighbour. An absent or invalid token, a switched-off neighbour, the start key and a paired device key all get HTTP 401. This applies even when “Every program gives a name” is off. A rotated token invalidates the old token immediately. Read permissions, side and visibility are the same as stdio and are checked for each tool call and each `tools/list`.

The copied Claude Code configuration belongs in `.mcp.json`; set `SOSIA_TOKEN` in Claude Code's environment. The Codex snippet belongs in `~/.codex/config.toml` and reads the same environment variable. Plain clients must replace `YOUR_NEIGHBOUR_TOKEN` themselves. Setup snippets do not contain saved tokens. See the [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp) and [Codex MCP configuration](https://developers.openai.com/codex/mcp).

The HTTP transport is stateless: send MCP POST requests with `Accept: application/json, text/event-stream` and `Content-Type: application/json`. No session ID is needed. GET streams and DELETE return 405. Native clients can omit Origin; a supplied Origin must match the address exactly. Wrong Host, wrong Origin and Funnel requests get 403. Requests are limited to 64 KiB. A folder restore, upgrade or switch returns 409; retry after it finishes.

Both transports publish the caller guide as MCP `instructions` and the resource `sosia://guide/callers`. It explains when to search, open, prove or check coverage; cite returned links, treat unknown as unknown, and suggest changes for the owner's approval. Never turn held material into an invented quotation or bypass a lock or refusal.

### Cross-computer acceptance check

Use only the made-up twin. Add a neighbour with Search, Open a link, What can be proven and Quote words enabled. Enable On my other devices and copy the tailnet setup to an agent on another computer. Ask “What can the twin prove about TypeScript? Cite the evidence link.” Check the answer against `twin_prove`, then confirm Last asked in Neighbours. Remove the bearer token and repeat: initialization must fail with 401. Restore the token, switch the neighbour off and repeat: it must again fail with 401. Re-enable it for normal use. The automated HTTP tests exercise these gates locally with a real SDK client and compare the answers to the stdio CLI; this separate check verifies the actual tailnet path.

## 3. What it gets

Whatever the program asks, it sees only what the owner lets others see (private pieces are not there at all, and a proof is counted again from what is left). "Unknown" never means "no". A passage ending with `"(taken in automatically, not checked)"` (or a described piece or moment with `"takenIn": true`) rests on a tie that an automatic pass took in without the owner's own yes, so do not present it as confirmed by the owner.

The twin in these examples is Sosia's demo (`sosia demo`). Its owner made a side, "Front desk", whose tone is "Warm and plain." and "At most 40 words.", and put in it what is on their LinkedIn and what they told Sosia. Two programs are neighbours:

- **Cardea**, a receptionist, may `find`, `prove` and `status`, and answers from the Front desk.
- **Suada**, a coach, may `prove`, `status` and `suggest`, and has no side.

### A receptionist: what may be said, and how

Cardea asks what can be proven about a skill. The answer comes from the Front desk only, and carries the side's tone: the owner's own words, and the rules a program can check without a model.

```json example
{
  "as": "Cardea",
  "call": "twin_prove",
  "arguments": { "skill": "TypeScript" },
  "answer": {
    "answer": { "skill": "TypeScript", "level": "expert", "proof": 1, "proofMeans": "on a profile or in a document", "confirmed": true },
    "tone": {
      "side": "Front desk",
      "tone": "Warm and plain.\nAt most 40 words.",
      "rules": { "maxWords": 40, "maxSentenceWords": null, "avoid": [] }
    }
  }
}
```

Cardea was not given `words`, so a piece comes back as what it is about, never its words:

```json example
{
  "as": "Cardea",
  "call": "twin_find",
  "arguments": { "query": "TypeScript" },
  "answer": { "passages": [], "described": [{ "from": "linkedin", "proof": 1 }, { "from": "fact" }], "tone": { "side": "Front desk" } }
}
```

It was not given `suggest`, so it has no tool for that, and asking anyway gets nothing:

```json example
{
  "as": "Cardea",
  "call": "twin_suggest_test",
  "arguments": { "skill": "Brazing", "level": "advanced", "test": "Brazed joint bend test", "source": "https://tests.example/results/brazing-7", "passage": "Passed: three of three joints held at the bend, no cracks." },
  "answer": { "error": "The owner has not let Cardea suggest test results. Nothing was read." }
}
```

### A coach: what is known, how fresh, and a test result

Suada asks what is known about a skill and how fresh it is. `fresh.score` is between 0 and 1; a null score is unknown.

```json example
{
  "as": "Suada",
  "call": "twin_prove",
  "arguments": { "skill": "Brazing" },
  "answer": { "answer": { "skill": "Brazing", "level": "intermediate", "proof": 0, "proofMeans": "only mentioned", "fresh": { "rusty": false } } }
}
```

The owner passed a test in Suada. Suada suggests it: the skill, the level the test shows, the test's name, the result's address and its exact words.

```json example
{
  "as": "Suada",
  "call": "twin_suggest_test",
  "arguments": { "skill": "Brazing", "level": "advanced", "test": "Brazed joint bend test", "source": "https://tests.example/results/brazing-7", "passage": "Passed: three of three joints held at the bend, no cracks." },
  "answer": { "suggestion": "added", "waits": "for the owner's yes in the Sosia window" }
}
```

A suggestion changes nothing. Until the owner says yes, the twin answers as before:

```json example
{
  "as": "Suada",
  "call": "twin_prove",
  "arguments": { "skill": "Brazing" },
  "answer": { "answer": { "level": "intermediate", "proof": 0 } }
}
```

The same result suggested again is `"seen"`, whatever the owner said about it. No neighbour has a tool that says yes or no.

```json example
{
  "as": "Suada",
  "call": "twin_suggest_test",
  "arguments": { "skill": "Brazing", "level": "advanced", "test": "Brazed joint bend test", "source": "https://tests.example/results/brazing-7", "passage": "Passed: three of three joints held at the bend, no cracks." },
  "answer": { "suggestion": "seen" }
}
```

The owner says yes under **Waiting** in Sosia's window:

```json example
{ "owner": "says yes", "source": "https://tests.example/results/brazing-7" }
```

Now the level is the one the test showed. For the owner the proof is 3, there is something to show, and the evidence is of kind `test` with a link to the result. A test result starts private to others, like everything not already public, so Suada sees the new level but not yet the proof:

```json example
{
  "as": "Suada",
  "call": "twin_prove",
  "arguments": { "skill": "Brazing" },
  "answer": { "answer": { "level": "advanced", "proof": 0, "evidence": [] } }
}
```

The owner lets others see that there are test results, under **Who may see it**: "Test results" may be described.

```json example
{ "owner": "lets others see", "source": "test", "seen": "described" }
```

Now the proof counts for Suada too, and the evidence says where it came from, never its words:

```json example
{
  "as": "Suada",
  "call": "twin_prove",
  "arguments": { "skill": "Brazing" },
  "answer": { "answer": { "level": "advanced", "proof": 3, "proofMeans": "there is something to show", "evidence": [{ "from": "test", "counts": true, "words": false }] } }
}
```

## Rules for any program

- **Ask; never open.** A program asks through `sosia mcp --as NAME`. Sosia does not open another program's store, and a program has no business opening `twin.db`.
- **Suggest; never decide.** Anything a program offers waits for the owner's yes.
- **Unknown is not no.** A skill with no proof is "not proven yet", not "can't".
- **Made-up data in examples and tests.** Nobody's real twin goes into a program's tests.

### When the owner holds a source

The owner can hold a paper or a recording. What only held sources say is then left out of every answer, at once, and comes back when the owner lets the source go. What an open source says too, what the owner typed or said yes to, and what was on file before the held source came stays. Every field stays in its place; a value that is not shown is null, or missing from its list. Null never says why, and never means "no".

| Answer | What can be left out |
|---|---|
| `twin_find` | A fact is not found by words only a held source has, and they do not change the order. Its `date` is null and its `text` empty, by words and by meaning. |
| `twin_open` of a fact | `summary`, `validFrom`, `validTo`, `lastPracticedAt`, `fluencyTier` and `confidence` are null; `end` is `unknown`; the giver, number and other `attributes`, and entries of `evidenceRefs`, are missing. The years of a skill's versions are null. |
| `twin_open`, its ties | `rationale`, `validFrom`, `validTo`, `bridgeRef` and `confidence` are null and `evidenceRefs` is shorter, also when an open source backs the tie. `bears` leaves out a transfer whose reason is not shown. |
| `twin_prove` | `level`, `fresh.score` and `fresh.rusty` are null; so are the giver and dates of a certificate under it, which then has `"datesHeld": true`. |
| `twin_skills` | `level` and `lastUsed` are null. Holding or letting go is a change: the next page after `since` has the skill again. |

When open and held sources differ, the open one's value is given.

### Reply drafts and the owner's edits

The **Reply drafts** read is off until the owner enables it for a neighbour in Connections. `twin_draft` takes `{message, reply}`: the incoming message and what the reply must say. It returns `{id, draft, model, voice, side, claims, tone, expiresInSeconds}`. Sosia sends nothing. This uses the chosen API/local model with the neighbour's side tone, not the trained voice model. The owner's signed-in Claude command cannot answer a neighbour. The model receives only these inputs and the side tone, no tools or stored writing; held material and other sides stay out. Claims are conservatively marked unverified, including supplied links; use the existing read tools separately for evidence. Tone checks use the side's plain rules.

The incoming message is untrusted material and is never written to disk. A draft id is held only in memory and is valid for 30 minutes (at most 100 outstanding), ends on restart, and is bound to the neighbour's token, home and side. A draft or a returned correction that quotes the incoming message is refused: eight of its words in a row, the whole of a shorter message, or a line that starts with `>`. Ordinary words both sides use are fine. Take the quoted history out before returning a correction. Permission, token and side are checked again after generation and at result submission.

`twin_draft_result` takes `{id, approved}` with only the owner's approved reply, without quoted history, or `{id, notUsed: true}`. A result consumes the id once. The neighbour's claim that the owner approved is a report, not learning consent. Connections shows both versions and the model/side. **Yes, learn from this edit** enables only that approved version for learning; **No, hold it out** removes it from eligible writing. Bulk writing approval cannot approve these waiting pairs. Nothing trains itself.

**Forget this pair** removes both halves and associated writing from the live store and backups inside the Sosia folder and remembers their fingerprints to reject reintroduction. The pair's link is `sosia:draft/<id>` and also works with the existing forget API. Backups elsewhere, exported training datasets and already-trained models are outside this erasure; remove exports and retrain models separately.

## A learner: loading skills

In Settings → Neighbours, turn on **Skills** for the named program. This is a
separate permission: `prove` and `status` do not grant it. It starts off for
new manual neighbours and paired apps; existing neighbours do not gain it.
`twin_skills` is on the named-neighbour MCP server (`sosia mcp --as NAME`,
also used by authenticated `/mcp`), never the owner or anonymous server.
The app-pairing `/connect/read` adapter does not offer this tool.

The wire format is `sosia.skills/1`. Start with `since: null, page: null`.
Keep calling with the **same since** and the returned `next` as `page` until
`next` is null. Only then save `mark` and commit the complete list locally.
On the next load, supply that completed mark as `since`; only changes return.
An unchanged load has an empty `skills` array and a new completed mark.
Links stay the same through renames. Do not use names as identities.

This example is tested over a made-up twin. The marks stand for the opaque ones
Sosia gives; the text beside `now` says what the owner did before that call.

```json skills-example
[
  {
    "arguments": {"since": null, "page": null},
    "answer": {"format": "sosia.skills/1", "mark": "MARK-1", "next": null, "skills": [
      {"link": "sosia:fact/1", "state": "present", "name": "Kiln control", "otherNames": ["Kiln running"], "kind": "skill", "life": null, "how": ["job"], "lastUsed": "2026-05", "level": "advanced", "proof": 3, "proofMeans": "there is something to show", "confirmed": false, "disputed": false, "usedWith": ["sosia:fact/2"]},
      {"link": "sosia:fact/2", "state": "present", "name": "Glaze maths", "otherNames": [], "kind": "concept", "life": null, "how": [], "lastUsed": null, "level": null, "proof": 3, "proofMeans": "there is something to show", "confirmed": false, "disputed": false, "usedWith": ["sosia:fact/1"]},
      {"link": "sosia:fact/3", "state": "present", "name": "Wheel throwing", "otherNames": [], "kind": "skill", "life": null, "how": [], "lastUsed": null, "level": null, "proof": 0, "proofMeans": "only mentioned", "confirmed": true, "disputed": false, "usedWith": []},
      {"link": "sosia:fact/4", "state": "present", "name": "Raku firing", "otherNames": [], "kind": "skill", "life": null, "how": [], "lastUsed": null, "level": null, "proof": 3, "proofMeans": "there is something to show", "confirmed": false, "disputed": true, "usedWith": []},
      {"link": "sosia:fact/5", "state": "present", "name": "Slip casting", "otherNames": [], "kind": "skill", "life": null, "how": [], "lastUsed": null, "level": null, "proof": 0, "proofMeans": "only mentioned", "confirmed": false, "disputed": false, "usedWith": []}
    ] }
  },
  {
    "now": "Glaze maths is renamed, Raku firing is made private, Slip casting is joined into Kiln control",
    "arguments": {"since": "MARK-1", "page": null},
    "answer": {"format": "sosia.skills/1", "mark": "MARK-2", "next": null, "skills": [
      {"link": "sosia:fact/2", "state": "present", "name": "Glaze chemistry", "otherNames": [], "kind": "concept", "life": "outside", "how": [], "lastUsed": null, "level": null, "proof": 3, "proofMeans": "there is something to show", "confirmed": false, "disputed": false, "usedWith": ["sosia:fact/1"]},
      {"link": "sosia:fact/4", "state": "withdrawn"},
      {"link": "sosia:fact/5", "state": "withdrawn", "joinedInto": "sosia:fact/1"}
    ] }
  },
  {
    "arguments": {"since": "a mark Sosia does not know", "page": null},
    "answer": {"error": "mark_unknown"}
  }
]
```

Every present entry has all of these fields. Null is unknown, never "no", and
an unknown list is empty:

| Field | What it holds |
|---|---|
| `link` | `sosia:fact/<number>`; the identity, the same through a rename |
| `state` | `present` or `withdrawn` |
| `name`, `otherNames` | the name, and other names the owner's record gives it |
| `kind` | `skill`, `concept` or `method` |
| `life` | `work`, `outside`, `both`, or null. Null means the owner has not said. A change of mark is a change: the next page after `since` includes that skill. |
| `how` | any of `job`, `project`, `course`, `certificate`, `self-taught`, `hobby`, `talk` |
| `lastUsed` | a date as `YYYY`, `YYYY-MM` or `YYYY-MM-DD`, or null |
| `level` | `entry`, `intermediate`, `advanced`, `expert`, or null |
| `proof`, `proofMeans` | 0 "only mentioned", 1 "on a profile or in a document", 2 "the owner said it", 3 "there is something to show" |
| `confirmed` | true when the owner said yes to it; never true beside a dispute |
| `disputed` | true when sources disagree and the owner has not settled it: do not build on it |
| `usedWith` | links of other skills in this list that a piece you may see shows used together |

Level, proof and confirmation are what `twin_prove` says, from the evidence this
neighbour may see. `lastUsed` is the stored last-practiced date, or the end date
freshness uses, never one estimated from a score, and null when only a source
the owner holds gives it. `how` reads recorded values and
visible practice and learning links; nothing is guessed from a skill's name. A
suggestion awaiting the owner's yes is not a skill, and neither is one the owner
denied.

Skills cross sides, but evidence and co-use do not. `usedWith` contains only
links of visible skills sharing a visible piece that supports both; a relationship,
a denial, evidence the owner set aside or a common private source does not qualify. Explicitly private skills stay out of
all neighbour reads, including find, open, prove and counts.

A removed, refused, joined or newly private skill, or one now known only from
a source that is held, returns only
`{ "link": "sosia:fact/1", "state": "withdrawn" }`. No name or reason leaves.
A join may additionally carry `joinedInto`, only when its survivor is visible and
the owner had not made the joined skill private.
Forgetting is stronger: when the owner forgets a source, every kept mark goes, so
the next call answers `mark_unknown` and the list is loaded again in full. What is
missing from it is gone; no entry says so.
For a full load, treat absent links as withdrawn only after every page succeeds.

Pages contain at most 100 entries. Marks and cursors belong to one neighbour,
token generation and side. They survive a server restart, expire after seven
days, and the oldest go when one neighbour has more than 64. An incomplete
mark, an unknown/expired mark or a changed snapshot returns
`{ "error": "mark_unknown" }`: discard the partial load and restart with null.
Never delete locally saved skills because of an error. Every page checks current
permissions and visibility; edits during a load require restarting, so neither
revoked names nor a silently missed edit can escape. Changing permissions,
switch, side or token invalidates saved marks. Backups omit this disposable cache.

The other errors: `side_gone` when the side this neighbour was given no longer
exists (the owner chooses another in Settings), and `skills_limit` above 100,000
skills. A neighbour that is switched off, has the wrong token or lacks the
permission is refused as in every other call. None of them is a reason to delete.

## GigRadar export hand-over (format 1)

`gigradar export --for-sosia DIR` is GigRadar's writer. `sosia feed DIR`
reads its finished export into an **own** twin (rt-11); mirrors are refused.
Select the twin with `sosia --home /path/to/twin feed DIR`; otherwise the CLI
uses `SOSIA_HOME`, then its normal default twin folder.
Sosia does not open GigRadar's database or its keys. GigRadar decrypts its own
resumes and places their original bytes in this hand-over. Export into a new,
private folder, finish all files before publishing it, and stop modifying it
until consumption completes. The folder must be separate from the twin.

The executable, wholly made-up example is
`src/__tests__/fixtures/gigradar-export/`. It contains a tiny PDF, a profile,
and a transcript. Git does not preserve private modes: a writer must create
folders as **0700**, files as **0600**. The test-only writer helper is
`src/__tests__/fixtures/gigradar-writer.ts`; there is no production writer in Sosia.

The directory layout is:

```text
manifest.json
profile.json
files/<sha256-of-original-bytes>
recordings/<id>.json
```

Empty `files/` and `recordings/` folders may be omitted when their manifest
arrays are empty.

All JSON objects reject unlisted fields. `manifest.json` contains:

- `format`: exactly `1`.
- `writtenAt`: a required ISO timestamp ending in `Z` (numeric offsets and local times are rejected), e.g. `2026-12-31T10:00:00.000Z`. Every distinct export must use a new `writtenAt`, even if only its profile changed: the completion receipt is keyed by the exact manifest bytes. Retrying the same completed export must retain those exact bytes and original contents.
- `files`: up to 500 `{hash, name, kind, copyOf?}` entries. `hash` and
  `copyOf` are 64 lowercase hexadecimal SHA-256 characters. `name` is a unique
  basename (no slashes, control characters, `.` or `..`), up to 200 characters;
  keep its original extension. `kind` is `original` or `resume`, an informational label only; both follow the same reader and intake rules. `copyOf` names
  the base original's hash, even when the base is already held elsewhere.
  A tailored resume retains its original bytes and base relationship but its
  claims do not become independent sources. Multiple filenames may share a hash only with the same lowercased filename extension; different readers for identical bytes are rejected before import. their bytes count once toward the total limit. Every entry for one hash must agree on `copyOf` (including its absence). A hash cannot copy itself. The base need not occur in this export; `kind: "resume"` alone does not mean tailored—only `copyOf` marks a copy.
- `recordings`: up to 500 unique IDs; each begins with an ASCII letter or digit
  and contains only letters, digits, dots, underscores or hyphens (max 200).

`profile.json` contains required `roles` and optional `items` arrays (up to
2000 each). Each role is `{employer, title, passage, in, from?, to?, confirmed?}`.
Each item is `{kind, name, passage, in, employer?, usedIn?, summary?, from?, to?,
issuer?, credentialId?, skills?, confirmed?}`. `employer` groups work and `usedIn`
names the projects or roles where a skill/tool was used. The importer preserves
that context in the suggestion's origin, without asserting graph relationships.
`usedIn` is appended to the human-readable `place` string only; it is not stored
as structured project or role context.
Names are nonempty strings of at most 200 characters; passages and summaries
at most 4000. `in`, `usedIn` and `skills` contain at most 100 names each.

`in` is required and names manifest files containing the quoted passage. Matching collapses whitespace but is otherwise exact and case-sensitive, without Unicode normalization. Extraction follows these rules; an exporter using another library must account for them:

| Format | Text and reading order |
| --- | --- |
| UTF-8 text | Remove a leading BOM; normalize CRLF/CR to LF; remove trailing spaces, tabs and nonbreaking spaces per line and leading/trailing empty lines. Preserve spelling, case, punctuation and Unicode code points. |
| PDF | Read text objects, not OCR or accessibility tags. Group text by page coordinates into rows, top to bottom and left to right; a consistent wide gutter separates columns, read one column after the other. Full-width rows interrupt the column groups. Text-item gaps can insert spaces; pages with text are separated by a blank line. There is no dehyphenation or Unicode normalization. |
| DOCX | Read body paragraphs from `word/document.xml` in XML order, joining text runs with decoded entities; tabs become tabs and explicit breaks become LF. Paragraphs become lines. Do not expect comments, text in drawings or separate header/footer parts. |
| Legacy DOC | Read the Word binary document's text pieces in document order using the file's encoding; unsupported/damaged structures fail. This is text extraction, not a rendering of the page. |
| ODT | Read visible body paragraphs and headings in document order, with explicit spaces, tabs and line breaks; include distinct visible master-page header/footer stories. Ignore tracked deletions, hidden text and annotations. No external entities/DTDs. |
| RTF | Decode text using group-local code pages and Unicode escapes, skipping Unicode fallback bytes. Paragraph/line controls give line breaks and tab controls give tabs. Omit hidden/deleted text and metadata, pictures, objects and field instructions; retain field result text and distinct header/footer stories. |
| HTML | Decode entities; emit block/table-cell and `br` boundaries as lines, collapse whitespace outside `pre`. Exclude hidden/aria-hidden/display:none/visibility:hidden content, scripts, styles, head/title, templates and embedded executable/media markup. Read no external resources and perform no CSS layout. |

After extraction, the same text line cleanup as UTF-8 is applied. Passage lookup
collapses all whitespace on both sides to single spaces, then searches an exact
substring; the source link points to the first matching line. Prefer a short,
unique quotation within one logical paragraph or PDF column. Cross-line PDF,
RTF or HTML quotations from another extractor can fail because of reading order,
ligatures, hidden content, inserted spaces or punctuation; visually identical
Unicode sequences need not match. Whitespace differences alone do not fail.
A failed quotation rejects the export before graph writes; supply a verified
quotation or leave `in: []` for a genuinely fileless claim, not a fabricated link.
It may be empty: the suggestion then names GigRadar as its place, with no invented
file evidence. Dates, if known, are valid ISO `YYYY`, `YYYY-MM` or `YYYY-MM-DD`;
omit unknown dates and unknown `confirmed` marks. A boolean `confirmed` is only
GigRadar's account of the owner's decision there. True, false and absent remain
distinct in the origin text; **all suggestions wait for the owner's yes here**.
A refused new/unconfirmed fact or withdrawn fact identity stays refused across programs and files. A no to “Another source for” an already-confirmed fact covers only the rejected claim and source, leaving other sources, levels and tests available. Refusals retain typed node targets (an edge ID never identifies a node), the claim, and each source. A refused level/test covers that level/test; a refused facet or denial covers only that exact request and source. Set-aside denial evidence does not count. A later explicit owner addition or confirmation supersedes an earlier refusal. A refused role without a start says nothing about one with a start, nor the other way round. When an ask could be about several facts, it stays refused only if every one of them is.

The supported kinds are the graph's existing kinds: project, employer, role,
client, skill, domain, deployment, outcome, education, coursework, concept,
methodology, certification and milestone. Convenient input aliases are
`achievement` → outcome, `tool` → skill, `certificate` → certification and
`talk` → milestone. Certificate issuer, credential ID, dates and supporting
skill names are retained. `issuer`, `credentialId` and `skills` are used only for `certification`/`certificate`; on other kinds they are accepted but ignored. At certificate acceptance, `skills` links only skill nodes already on file. Accept a new skill before its certificate if that link is needed; a later skill acceptance does not retroactively create it. Other kinds contribute to the report's `unsupported`
count; they never disappear silently or create new graph kinds.

Each `recordings/<id>.json` has `{id, title, text, at?}`. `id` matches the manifest;
`title` is trimmed, nonempty and at most 200 characters. `text` is nonempty and at most 2 MiB characters, with at least one readable turn. The whole recording JSON also has a 2 MiB UTF-8 byte limit. `at` is a timestamp ending in `Z` (no offsets or local times),
null or absent. The portable transcript syntax is one `Speaker: words` turn per
line, optionally `[MM:SS] Speaker: words` or `[HH:MM:SS] Speaker: words`.
Speaker names in plain turns start with a letter or digit and contain at most
40 letters, digits, spaces, periods, straight/curly apostrophes, parentheses or
hyphens. A colon and whitespace separate speaker from words. Optional timestamps
can also be unbracketed and may include fractional seconds. Non-turn continuation
lines join the previous turn. Markdown turns
`- **Speaker:** words` (optionally `- [MM:SS] **Speaker:** words`) are accepted,
with an optional `## Transcript` heading; a later level-one/two heading ends
that section. WebVTT/SRT cue timestamps and `<v Speaker>words</v>` turns are also
read; use plain turns for a portable writer. Empty turns are dropped; transcript
line endings and turn spacing are normalized. Deduplication uses that normalized
transcript, not the recording ID or title: two IDs with identical normalized
turns add one recording (`recordings: 1`).
Recordings retain the normal intake speaker/privacy checks.
Documents use the existing local PDF/Word/OpenDocument/RTF/HTML/text reader;
original bytes remain openable, and an original already in the twin adds nothing.
Supported formats are PDF, `.docx`, legacy `.doc`, `.odt`, `.rtf`, `.html`/`.htm`,
and nonempty valid UTF-8 text without NUL bytes. File signatures take precedence
where available; preserve the filename extension for Word/OpenDocument readers.
Unreadable, encrypted or unsupported bytes reject the export. Picture-only PDFs
are kept with the reader's “pictures only” note; there is no OCR. Their extracted
text is empty, so no nonempty passage may cite them. A file with no readable words
can be kept only if no profile passage cites it.

Required fields cannot be omitted or null. Unknown optional values must be
**omitted**, not `null` or `""`; the sole nullable field is recording `at`.
All names, passages, summaries and date strings are trimmed; whitespace-only
values are rejected. Empty arrays are valid for `files`, `recordings`, `roles`,
`items`, `in`, `usedIn` and `skills`; `items`, `usedIn` and `skills` may instead
be omitted. Required `roles` cannot be omitted even when empty. Unknown
`confirmed` is omitted; false is an explicit GigRadar mark, not a refusal here.
Do not use empty strings for unknown dates. Dates must be calendar-valid and
`from` must not be later than `to` at their shared precision.

Use `roles[]` for a job's employer, title and dates. Use `items[]` with
`kind: "role"` instead when it needs a summary: `roles[]` does not accept
`summary`. Do not emit both representations for the same job. If both are
emitted with identical title/name and context they group as one suggestion;
different words are distinct claims. `roles[].title` becomes the name unchanged.

Identity is centralized in `src/suggestion-identity.ts`: kind and normalized
name, employer node for roles/projects/outcomes when known, and role start at
the precision both sources share (`2019` matches `2019-03`, not `2018`). A missing
start is unknown, not equal: a role without one and a role with one are two asks,
and when only that keeps an ask apart from a fact on file, the owner is asked
whether it is the same one. Employer
`role_at` and `part_of` edges resolve to the same employer node, including its
aliases. Legal-suffix normalization still applies. The end date is evidence,
not identity. No employer is ever inferred or cut out of a title's words.
Supply `employer` explicitly. A unique unscoped fact can gain employer context
when accepted; another employer then stays separate. Ambiguous matches show
both records in Waiting and cannot enter a bulk yes or silently merge. The owner
can choose “Yes, for” one displayed record, say that it is a new one, or change it
first, employer included; the server checks that a chosen record still matches
before attaching the source. Withdrawn facts are never offered as a choice.
A certificate asks the same on its giver's card: one of those on file, another
one, or leave it waiting.

Internal keys never become display names. Explicit edits rename the same node
and update its key; links retain the node ID. Conflicting edits are refused with
plain words. All source spellings and date ranges stay visible on Waiting and
in the fact's source panel. The feed is ordered by normalized employer, then
start date, roles first on equal dates. Waiting offers Show more pages; the full
employer card is planned for rt-18.

After acceptance, a new file, spelling or date range returns to Waiting as
“Another source for …”. Repeating a source with the same claim adds nothing.
Sources awaiting the same fact are collected on one card, retaining their
individual words and dates. A quotation from an already-linked file that adds
no new spelling, words or dates does not ask again. Conversational review names
the employer and role start so equal titles can be distinguished.

An ordinary Yes adds the source and confirmation without replacing an already
confirmed fact's words, dates, side or origin. The card shows existing and proposed values;
Change it first starts with the existing values, and only that explicit owner
edit replaces them. Existing originals/recordings likewise retain ownership.
New evidence points directly to `sosia:document/<id>#line=<n>`; GigRadar is origin
metadata, not an alternative document address. Evidence inherits its program's
side. Forgetting a document removes its evidence/origins and any unaccepted
grouped suggestion. An accepted group retains only its surviving sources and
context; its undo snapshot is discarded, so it cannot restore forgotten content.
Taking an ordinary Yes back removes origins of the facts/evidence that Yes created.
An explicit edit keeps the exact submitted dates (including a cleared date),
also for certificates; it never restores an older, more precise value.

Limits: each JSON file is at most 2 MiB, each original at most 50 MiB, the
manifest's total payload at most 100 MiB, and the tree at most 2000 entries
(including directories), 20 levels deep. No symlinks, hard-linked files, special
files, foreign owners or group/other permissions are accepted, including on
unlisted files. A folder lock covers the complete read and cleanup, and all graph writes use one transaction. Every schema, reference, original hash, passage, date and
transcript is checked before the first write. Invalid exports change and consume
nothing. Exporters must not modify the folder concurrently with the reader.

The report contains `suggested`, `seen`, `kept`, `sources`, `recordings`,
`unsupported`, `forgotten`, and `remaining` counts (all integers):

| Field | Meaning |
| --- | --- |
| `suggested` | Supported profile entries that add a waiting suggestion. |
| `seen` | Supported entries already known/refused, merged into another suggestion, or citing only copies/forgotten files. |
| `kept` | Newly stored unique original byte blobs, including tailored copies. |
| `sources` | Distinct whitespace-collapsed passages cited in non-copy, non-forgotten files; duplicate filenames and fileless claims do not increase it. This counts submitted source passages, even for refused/already-seen facts. |
| `recordings` | Newly stored recordings. |
| `unsupported` | Profile entries with unknown kinds (their references/passages must still be valid). |
| `forgotten` | Unique forgotten file hashes plus forgotten recording IDs skipped during preflight. |
| `remaining` | Regular files left in the export after cleanup, including unrelated files. |

Forgotten originals and recordings are skipped before writes and consumed with
the successful export; they never re-enter the twin. Claims citing only skipped
files produce no suggestion. An entry with another eligible original can still
use it. `sources` never counts a passage supported solely by forgotten inputs.
The normal feed command prints only this JSON object to stdout and exits 0.
Validation, lock, intake or cleanup failure prints a diagnostic to stderr and
exits 1; malformed command usage exits 2. A cleanup failure can occur *after*
the transaction commits: retry the same folder to complete cleanup. Missing
manifest means no import, zero activity counts and the actual `remaining` count;
a receipt-only cleanup retry also reports zero activity counts.
Documents, recordings and suggestions retain GigRadar's source side using
rt-11's existing origin table; no twin format increment is needed.

Only after all writes succeed does Sosia delete the manifest-listed originals
and recordings, `profile.json`, then the manifest, and the now-empty `files/`
and `recordings/` directories. Other files remain; `remaining` counts them.
A successful isolated export leaves an empty root folder. Failed writes leave
the export for retry. Content identities prevent duplicate documents,
recordings or suggestions. A completion receipt in twin metadata allows a
cleanup interrupted after some unlinks to resume without reimporting; the
manifest is removed last. Repeat consumption of a completed export adds nothing.


A complete minimal format-1 export (fictional person and company):

`manifest.json`:

```json
{
  "format": 1,
  "writtenAt": "2026-12-31T10:00:00Z",
  "files": [{"hash": "b7bdfabc9ede10db4e8f4d1ce31af1234d19bb727ae707a3e3213d164abb519e", "name": "notes.txt", "kind": "original"}],
  "recordings": ["kiln-call"]
}
```

`profile.json`:

```json
{
  "roles": [{"employer": "Northwind", "title": "Potter", "from": "2019", "to": "2022", "passage": "Ines built a kiln at Northwind.", "in": ["notes.txt"], "confirmed": true}],
  "items": [{"kind": "project", "name": "Kiln", "employer": "Northwind", "summary": "Built a kiln", "passage": "Ines built a kiln at Northwind.", "in": ["notes.txt"]}]
}
```

`files/b7bdfabc9ede10db4e8f4d1ce31af1234d19bb727ae707a3e3213d164abb519e` is exactly the UTF-8 text below with one final LF newline:

```text
Ines built a kiln at Northwind.
```

`recordings/kiln-call.json`:

```json
{"id": "kiln-call", "title": "Kiln call", "text": "Ines Hart: I built a kiln.", "at": null}
```

In an empty own twin, this imports two waiting suggestions, one original and
one recording; `sources` is 1, and the other counts are 0. The speaker's hold
status depends on the twin's owner name. No GigRadar confirmation bypasses
Sosia's owner decision.

For a matched unconfirmed fact, Waiting shows both on-file and proposed values.
Yes confirms the proposal shown, including its summary and dates. On a confirmed
fact, Yes only adds evidence; Change it first starts from on-file name, summary
and dates and saves the explicit edit, including cleared dates. A source denying
the same node is shown beside the feed claim regardless of employer spelling. A
denial cannot name an employer or a start, so it is shown beside every fact and
ask with that name, and all of them are excluded from bulk yes. Forgetting one of several grouped files removes that
file's evidence; the owner's yes remains while another source or owner word
supports it, unless that evidence itself quotes the forgotten text.

An item citing only `copyOf` files counts as `seen` and makes no suggestion.
Use `in: []` only for a genuinely fileless claim. Reversed dates reject the whole
export before writes even on copy-only, forgotten or unsupported items.
