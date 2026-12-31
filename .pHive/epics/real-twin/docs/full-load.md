# The full load (added 2026-12-31)

The owner asked for the twin to be loaded with everything there is: documents, talks, projects, notes other programs keep, the owner's own web pages and life outside work. After that it can ask the owner questions, and Kuebiko loads from it. It comes right behind the move into Sosia (rt-11).

## What already covers it

| Source | Story |
| --- | --- |
| GigRadar: profile, answers, resumes, originals | rt-13 |
| Old Word, OpenDocument, RTF, saved web pages | rt-15 |
| Certificates | rt-16 |
| Recordings and video | rt-17 |
| Going through it, one employer at a time | rt-18 |
| Questions about gaps and doubts | Talk, as built |

## What was missing

| Need | Story |
| --- | --- |
| Slides, and own pages by address | rt-19 |
| Notes in Mnemosyne that are about the owner | rt-20 |
| Life outside work: hobbies, since when, a mark | rt-21 |
| A list of skills Kuebiko can load (PANT-4334) | rt-22 |
| Loading a lot at once, with a report | rt-23 |

## Limits

- Family health never goes in. Call transcripts and private mail stay private.
- A suggestion waits for the owner's yes. A load never says yes.
- Years count what was done, not the label.
- Only counts leave the owner's computer. Nothing of a real twin is in this repo.

## twin_skills, `sosia.skills/1`

Agreed with Kuebiko on 2026-12-31. Under `--as NAME`, permission `skills`, off at first.

Input: `{ "since": "<mark or null>", "page": "<cursor or null>" }`

```json
{ "format": "sosia.skills/1", "mark": "...", "next": null, "skills": [
  { "link": "sosia:...", "state": "present", "name": "SQL", "otherNames": [],
    "kind": "skill", "life": "work", "how": ["job"], "lastUsed": "2024-03",
    "level": "advanced", "proof": 2, "proofMeans": "...", "confirmed": true,
    "usedWith": ["sosia:..."] },
  { "link": "sosia:...", "state": "withdrawn" } ] }
```

- `state` is `present` or `withdrawn`. Withdrawn carries only the link, whatever the reason: removed, refused, joined to another or made private.
- One exception: when the owner joined two skills, the withdrawn one may carry `joinedInto`, the link of the one that stays, only if this neighbour may see that one.
- `kind`: `skill`, `concept`, `method`. `life`: `work`, `outside`, `both` or null (not said).
- `how`: any of `job`, `project`, `course`, `certificate`, `self-taught`, `hobby`, `talk`. Empty means not on file.
- `level`, `proof`, `proofMeans`, `lastUsed`, `confirmed` are what `twin_prove` gives. Unknown is null.
- `usedWith` holds links only, from pieces this neighbour may see.
- An unknown `since` gives `{ "error": "mark_unknown" }`. The caller asks again with null and treats what is missing as withdrawn, only after every page came without an error.
