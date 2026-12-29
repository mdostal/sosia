# Vertical plan: the slices

Built on [the horizontal plan](horizontal-plan.md). Every slice works when it lands.

## 1. How it is cut

The first slice is the thinnest thing the owner can use: a window on the twin they already have. The chat follows, because it is the product. Writing comes third, because it needs backups first, and the owner's facts live in GigRadar until the switch anyway.

    Slices: 8 (one is already in progress)
    First slice: open a window, find something, open its source
    Last slice: a stranger asks on the owner's website, and gets only what is public

## 2. The slices

### Slice 0: the door keeps its promises
- **Works after:** held words stay held; a withdrawn skill proves nothing.
- **Stories:** so-18.
- **Checked by:** vitest with a marker planted in every field.
- **Commit:** the door is safe to build on.

### Slice 1: see it
- **Works after:** `sosia app` opens a window. Every fact, source and recording can be found and opened, on the owner's twin or a made-up one.
- **Stories:** ap-14, ap-15, ap-01, ap-11, ap-03, ap-16, ap-06.
- **Not yet:** a model, any writing, an installer.
- **Checked by:** vitest for reads and the guard; Playwright by keyboard; axe on each screen; the owner picks the look and tries their own twin.
- **Commit:** a read-only window on a twin.

### Slice 2: talk to it
- **Works after:** the owner asks a question and gets an answer whose claims open their sources. They see their life on a timeline and their skills on a map, with what belongs together and why.
- **Stories:** ap-04, ap-05, ap-24, ap-25, ap-17, ap-18 for the chat; ap-27, ap-26, ap-28 for the timeline and the map; so-04 for meaning. The two rows do not wait for each other, and ap-25 and so-04 hold nothing up.
- **Not yet:** changing anything by talking, drafts, sides.
- **Checked by:** vitest with a scripted model (made-up links, planted orders, held marker); Playwright; one live check by the owner.
- **Commit:** a chat with the twin.

### Slice 3: fill it
- **Works after:** somebody without GigRadar makes a twin, adds a document, says yes to some skills and hears them proven. They learn which strong skills the world does not see.
- **Stories:** ap-10, ap-02, so-06, ap-23, ap-09, ap-21, ap-22, so-05, ap-29.
- **Not yet:** mail and recording sync (so-09), drafts.
- **Checked by:** vitest for upgrade, restore and the write path; a set of made-up documents; Playwright from first run to a proven skill.
- **Commit:** a twin that fills itself with the owner's yes.

### Slice 4: sides and drafts
- **Works after:** the owner asks for a work message, sees what does not fit, and can send a goblin on purpose.
- **Stories:** so-17, ap-12.
- **Checked by:** a set of made-up drafts, good and bad; a marker from another side that must not appear.
- **Commit:** drafts that fit where they are going.

### Slice 5: hand it out
- **Works after:** a stranger downloads it, uses it, updates it and can delete anything.
- **Stories:** so-16, ap-13, so-14, ap-08, ap-20, ap-19.
- **Needs the owner:** making the repo public.
- **Checked by:** installs on clean machines without Node; an update that is broken on purpose; the answer check.
- **Commit:** version 0.2.

### Slice 6: neighbours
- **Works after:** Cardea and Suada ask, and get only what they may.
- **Stories:** so-03, ap-07, so-13, so-21, so-22.
- **Checked by:** two made-up neighbours with different limits.
- **Commit:** other programs plug in.

### Slice 7: ask my twin
- **Works after:** a visitor to the owner's website asks the twin and gets answers in the owner's voice, from public pieces only, and a way to work together.
- **Stories:** ap-30, ap-31, ap-32.
- **Needs the owner:** marking what is public, writing what they offer, a key or a server for the model, and the yes to go online.
- **Checked by:** a marker in every private piece that must not be in the public file; sixty conversations that try to break it.
- **Commit:** the twin meets visitors.

## 3. Overlay

```mermaid
graph LR
  accTitle: Slices over layers
  accDescr: Each slice in order with the layers it adds to
  s0[0 Door fixed: door] --> s1[1 See it: door, server, window, project]
  s1 --> s2[2 Talk: model, server, window]
  s2 --> s3[3 Fill: record, model, window]
  s2 --> s4[4 Sides: record, model, window]
  s3 --> s5[5 Hand out: package, record]
  s4 --> s5
  s4 --> s6[6 Neighbours: door, neighbours, window]
  s3 --> s6
  s5 --> s7[7 Ask my twin: public copy, site, model]
  s6 --> s7
```

## 4. Not in any slice

- **Resumes:** GigRadar's (so-08 is parked).
- **Lock down (so-19) and the owner's own model (so-20):** after Sosia is solid.
- **Mail and recording sync, the switch:** on the GigRadar track.
- **Paid signing, phones, voice:** nobody needs them yet.

## 5. Most likely trouble

| Slice | Risk | What |
| --- | --- | --- |
| 1 | medium | The guard and the start page behave differently per browser |
| 2 | high | Fluent answers whose source does not say it |
| 3 | high | Bad suggestions tire the owner out |
| 4 | medium | A tone check that nags is switched off |
| 5 | high | Unsigned apps scare people; macOS and Windows warn |
| 6 | low | Three repos to change |
| 7 | high | A public twin that leaks, makes something up or runs up a bill |

## 6. What can move

- Slices 3 and 4 can swap; both only need slice 2.
- Slice 7 needs only so-03 from slice 6, so-16 and ap-13 from slice 5 and ap-12 from slice 4. It can go ahead of the downloads.
- Slice 6 can go before 5 if GigRadar or Cardea needs it sooner.
- ap-19 Windows can drop out without stopping 0.2.
