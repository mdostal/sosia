# Plugging a program into Sosia

Apps on the shared list can ask for access in **Settings → Neighbours → Connections**. The owner chooses which reads to allow. See [App connections](ARCHITECTURE.md#app-connections-pant-4481) for the HTTP adapter.

A program configured by hand can still use `sosia mcp --as NAME`, an MCP server on standard input and output. It never opens `twin.db`, and Sosia never opens the program's files. None is needed: without any neighbour, everything in Sosia works the same.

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
