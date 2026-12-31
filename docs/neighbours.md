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
| `prove` | ask what can be proven about one skill (`twin_prove`) |
| `status` | ask how many skills there are (`twin_status`) |
| `words` | quote the words of pieces others may see; without it, a piece comes back as what it is about |
| `suggest` | suggest a passed test as proof of a skill (`twin_suggest_test`) |

Sosia shows the program's token once. The owner may also give the program **one side** of their life, such as "Front desk". It then answers from that side only, and every answer says how that side sounds.

## 2. The program connects

The program starts Sosia as an MCP server, with the token in `SOSIA_TOKEN`, never on the command line:

```json
{ "command": "sosia", "args": ["mcp", "--as", "Cardea"], "env": { "SOSIA_TOKEN": "the token Sosia showed once" } }
```

Each call is checked again: an unknown name and a wrong token get the same answer, and a program switched off, or asking for what it was not given, gets nothing and is told why.

### From another computer

Keep Sosia running. In **Settings → Neighbours**, copy the MCP address and the setup for Claude Code, Codex or a plain MCP client. Turn on **On my other devices** to get the tailnet HTTPS address. The local `http://127.0.0.1:<port>/mcp` address works on Sosia's computer only. Tailscale Serve forwards the tailnet address to the same loopback listener; Funnel requests are refused.

HTTP uses `Authorization: Bearer <neighbour token>`. No name parameter or new account is needed: the token identifies the neighbour. An absent or invalid token, a switched-off neighbour, the start key and a paired device key all get HTTP 401. This applies even when “Every program gives a name” is off. A rotated token invalidates the old token immediately. Read permissions, side and visibility are the same as stdio and are checked for each tool call.

The copied Claude Code configuration belongs in `.mcp.json`; set `SOSIA_TOKEN` in Claude Code's environment. The Codex snippet belongs in `~/.codex/config.toml` and reads the same environment variable. Plain clients must replace `YOUR_NEIGHBOUR_TOKEN` themselves. Setup snippets do not contain saved tokens. See the [Claude Code MCP configuration](https://code.claude.com/docs/en/mcp) and [Codex MCP configuration](https://developers.openai.com/codex/mcp).

The HTTP transport is stateless: send MCP POST requests with `Accept: application/json, text/event-stream` and `Content-Type: application/json`. No session ID is needed. GET streams and DELETE return 405. Native clients can omit Origin; a supplied Origin must match the address exactly. Wrong Host, wrong Origin and Funnel requests get 403. Requests are limited to 64 KiB. A folder restore, upgrade or switch returns 409; retry after it finishes.

Both transports publish the caller guide as MCP `instructions` and the resource `sosia://guide/callers`. It explains when to search, open, prove or check coverage; cite returned links, treat unknown as unknown, and suggest changes for the owner's approval. Never turn held material into an invented quotation or bypass a lock or refusal.

### Cross-computer acceptance check

Use only the made-up twin. Add a neighbour with Search, Open a link, What can be proven and Quote words enabled. Enable On my other devices and copy the tailnet setup to an agent on another computer. Ask “What can the twin prove about TypeScript? Cite the evidence link.” Check the answer against `twin_prove`, then confirm Last asked in Neighbours. Remove the bearer token and repeat: initialization must fail with 401. Restore the token, switch the neighbour off and repeat: it must again fail with 401. Re-enable it for normal use. The automated HTTP tests exercise these gates locally with a real SDK client and compare the answers to the stdio CLI; this separate check verifies the actual tailnet path.

## 3. What it gets

Whatever the program asks, it sees only what the owner lets others see (private pieces are not there at all, and a proof is counted again from what is left). "Unknown" never means "no".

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

### Reply drafts and the owner's edits

The **Reply drafts** read is off until the owner enables it for a neighbour in Connections. `twin_draft` takes `{message, reply}`: the incoming message and what the reply must say. It returns `{id, draft, model, voice, side, claims, tone, expiresInSeconds}`. Sosia sends nothing. This uses the chosen API/local model with the neighbour's side tone, not the trained voice model. The owner's signed-in Claude command cannot answer a neighbour. The model receives only these inputs and the side tone, no tools or stored writing; held material and other sides stay out. Claims are conservatively marked unverified, including supplied links; use the existing read tools separately for evidence. Tone checks use the side's plain rules.

The incoming message is untrusted material and is never written to disk. A draft id is held only in memory and is valid for 30 minutes (at most 100 outstanding), ends on restart, and is bound to the neighbour's token, home and side. A draft or a returned correction that quotes the incoming message is refused: eight of its words in a row, the whole of a shorter message, or a line that starts with `>`. Ordinary words both sides use are fine. Take the quoted history out before returning a correction. Permission, token and side are checked again after generation and at result submission.

`twin_draft_result` takes `{id, approved}` with only the owner's approved reply, without quoted history, or `{id, notUsed: true}`. A result consumes the id once. The neighbour's claim that the owner approved is a report, not learning consent. Connections shows both versions and the model/side. **Yes, learn from this edit** enables only that approved version for learning; **No, hold it out** removes it from eligible writing. Bulk writing approval cannot approve these waiting pairs. Nothing trains itself.

**Forget this pair** removes both halves and associated writing from the live store and backups inside the Sosia folder and remembers their fingerprints to reject reintroduction. The pair's link is `sosia:draft/<id>` and also works with the existing forget API. Backups elsewhere, exported training datasets and already-trained models are outside this erasure; remove exports and retrain models separately.

## GigRadar export hand-over (format 1)

`gigradar export --for-sosia DIR` is GigRadar's writer. `sosia feed DIR`
reads its finished export into an **own** twin (rt-11); mirrors are refused.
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

All JSON objects reject unlisted fields. `manifest.json` contains:

- `format`: exactly `1`.
- `writtenAt`: a required ISO timestamp ending in `Z` (numeric offsets and local times are rejected), e.g. `2026-12-31T10:00:00.000Z`.
- `files`: up to 500 `{hash, name, kind, copyOf?}` entries. `hash` and
  `copyOf` are 64 lowercase hexadecimal SHA-256 characters. `name` is a unique
  basename (no slashes, control characters, `.` or `..`), up to 200 characters;
  keep its original extension. `kind` is `original` or `resume`. `copyOf` names
  the base original's hash, even when the base is already held elsewhere.
  A tailored resume retains its original bytes and base relationship but its
  claims do not become independent sources. Multiple filenames may share a hash; their bytes count once toward the total limit. Every entry for one hash must agree on `copyOf` (including its absence). A hash cannot copy itself. The base need not occur in this export; `kind: "resume"` alone does not mean tailored—only `copyOf` marks a copy.
- `recordings`: up to 500 unique IDs; each begins with an ASCII letter or digit
  and contains only letters, digits, dots, underscores or hyphens (max 200).

`profile.json` contains required `roles` and optional `items` arrays (up to
2000 each). Each role is `{employer, title, passage, in, from?, to?, confirmed?}`.
Each item is `{kind, name, passage, in, employer?, usedIn?, summary?, from?, to?,
issuer?, credentialId?, skills?, confirmed?}`. `employer` groups work and `usedIn`
names the projects or roles where a skill/tool was used. The importer preserves
that context in the suggestion's origin, without asserting graph relationships.
Names are nonempty strings of at most 200 characters; passages and summaries
at most 4000. `in`, `usedIn` and `skills` contain at most 100 names each.

`in` is required and names manifest files containing the quoted passage. Matching collapses whitespace but is otherwise exact and case-sensitive, without Unicode normalization. Quote the text returned by Sosia’s extractor (`src/material/read.ts`), not an independent PDF/OCR extractor whose reading order, ligatures or punctuation may differ.
It may be empty: the suggestion then names GigRadar as its place, with no invented
file evidence. Dates, if known, are valid ISO `YYYY`, `YYYY-MM` or `YYYY-MM-DD`;
omit unknown dates and unknown `confirmed` marks. A boolean `confirmed` is only
GigRadar's account of the owner's decision there. True, false and absent remain
distinct in the origin text; **all suggestions wait for the owner's yes here**.
A refused fact does not return through another program, export or file, including withdrawn imported facts and employer legal-suffix aliases. Only an explicit owner addition can revive it.

The supported kinds are the graph's existing kinds: project, employer, role,
client, skill, domain, deployment, outcome, education, coursework, concept,
methodology, certification and milestone. Convenient input aliases are
`achievement` → outcome, `tool` → skill, `certificate` → certification and
`talk` → milestone. Certificate issuer, credential ID, dates and supporting
skill names are retained. Other kinds contribute to the report's `unsupported`
count; they never disappear silently or create new graph kinds.

Each `recordings/<id>.json` has `{id, title, text, at?}`. `id` matches the manifest;
`text` is a nonempty transcript with at least one readable `Name: words` turn. `at` is a timestamp ending in `Z` (no offsets or local times),
null or absent. Recordings retain the normal intake speaker/privacy checks.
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

A role's proposed name is `title at employer`. Its graph identity also includes
the normalized employer and date range, so two periods in the same title are
separate roles. Projects and outcomes with an employer are scoped to that
employer; a same-named project at another employer is separate. Employer legal
suffix normalization is unchanged. All source spellings and ranges remain on
the Waiting card and in the accepted fact's source panel. The feed is ordered
by normalized employer, then start date, with roles first on equal dates.
Waiting offers Show more pages; this is not the full employer card planned for rt-18.

An ordinary Yes adds the source and confirmation without replacing an existing
fact's words, dates, side or origin. The card shows existing and proposed values;
Change it first starts with the existing values, and only that explicit owner
edit replaces them. Existing originals/recordings likewise retain ownership.
New evidence points directly to `sosia:document/<id>#line=<n>`; GigRadar is origin
metadata, not an alternative document address. Evidence inherits its program's
side. Forgetting a document removes dependent suggestions/evidence and origins;
taking a Yes back removes origins of the facts/evidence that Yes created.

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
