# Home: a question to try, and four first steps (PANT-4409)

The judges in PANT-3877 found that Home shows a first-time reader nothing they can try in a few seconds. Home had counts and what is missing, but no question to ask and no short path from an empty twin to a first answer with sources.

Made with `/plugin-hive:design` read from its `SKILL.md` and followed by hand, headless (no plugin in this harness). Frame0 needs a live window, so there is no `.f0` file and no PNG. The drawing is the text one under "Layout". The touchpoints (picking a rendition, signing off the brief) ran headless. There is one rendition, and the owner's yes is still open: see "Open" below.

## What it adds

1. **Try a question** (`homecard`, always on Home once a twin exists). One sample question, written as a link: *"What am I best at, and what shows it?"* Pressing it opens Talk with the question already in the box. It is **not sent**: the owner reads it, can change it, and presses Ask. One line under it says why it is worth trying: "Each sentence of the answer links to where it came from." With no model chosen yet, Talk has no box; it says "To ask “…”, your twin needs a model first." above its usual no-model note, so the question is never a dead end.
2. **First steps** (`homecard`, an ordered list of four). Each step is a link while it waits and a tick with "Done" once done:
   | Step | Done when | Goes to |
   | --- | --- | --- |
   | Add a file | the twin holds evidence, own words or facts | `#/add` |
   | Say yes to a fact | at least one fact is confirmed | `#/waiting` |
   | Choose who thinks with your twin | `/api/model` names a model | `#/settings` |
   | Ask your twin something | at least one chat is kept | Talk with the sample question in the box |
   Once all four are done the card is gone for good: nothing to dismiss, nothing to hide.

## Layout

```
Your twin
┌ Try a question ───────────────────────────────┐
│ "What am I best at, and what shows it?"  →     │   link, opens Talk with it filled in
│ Each sentence of the answer links to where it  │
│ came from.                                     │
└────────────────────────────────────────────────┘
┌ First steps ──────────────── 2 of 4 done ─────┐
│ 1 ✓ Done  Add a file                           │
│ 2 ✓ Done  Say yes to a fact                    │
│ 3 Choose who thinks with your twin  →          │
│ 4 Ask your twin something  →                   │
└────────────────────────────────────────────────┘
(How you sound card, In it, What is missing: as before)
```

The empty twin keeps its "Empty" state and its list of what can be done next; the two cards come under it.

## Rules followed

- **Brand:** both cards use the existing `homecard` (lift, edge, large radius). The tick is the existing `Mark tone="ok"`: a shape and a word, never colour alone. No new colour, type or shape.
- **Motion:** none new. The cards appear with the page (`mo-appear`, already in `motion.yaml`); a step turning done does not animate, since it only changes on another screen.
- **No layout shift:** First steps is drawn only after the model and the chats were read, so it never pops a line in later.
- **Unknown is never "no":** if the model or the chats cannot be read, that step is shown as still to do, never as failed, and the card stays.
- **Nothing becomes true without the owner's yes:** the sample question is put in the box, never sent.
- **Accessibility:** both cards are `section`s with headings; the list is an `ol` named "First steps"; "Done" is in words; each link is at least `--min-target` high.

## Open

- The owner's yes on the sample question's wording.
- Whether a twin that is only being looked at (the made-up one) should show First steps. It shows them now, since looking is how a first-time reader learns.
