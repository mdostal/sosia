# Voice cards: "How you sound"

One screen where the owner answers a few cards about how he writes. Three working drawings, each one file that opens from disk: `v1.html`, `v2.html`, `v3.html`. They save in the browser for real, so close them and come back. Add `?theme=dark` or `?motion=reduce` to the address, or use the three links at the bottom left ("Only in this drawing"; on a phone they are under More).

Followed: `accessibility-constraints.md`, `animations-constraints.md`. Where they disagree or were changed, see "Choices" below. There is no `.f0` file: Frame0 needs a live window. The html files are the source of the drawing.

## Recommendation: v1

- **One card, one question, one move.** Right is yes, left is no. Nothing has to be remembered from the other side, so it is the quickest to learn and the closest to what the owner described.
- **It allows "both" and "neither".** v2 and v3 force a choice, even when both versions are wrong, and the model would learn from a choice nobody meant. In v1 two honest answers say it.
- **It is the only one that carries over as it is** to "Did you write this?" and "Is this true?". Those have one text and a yes or no, not two versions.
- **What it costs:** two cards for each message, so a comparison takes twice as many answers. The turned corner gives the comparison when he wants it.

v3 is the best looking and the best for a straight comparison; keep it in mind for a "which of these two" round. v2 is the weakest: "throw away the one less like you" has to be thought about each time, which is the mistake the accessibility notes warn of.

This is a judgement from the drawings and the script. Nobody has tried them by hand yet. The owner's own hand decides, above all on the 96 px and 0.5 px/ms thresholds.

## Layout

| Part | Desktop | Phone (390) |
| --- | --- | --- |
| Shell | Menu as in `app-look`, with Home marked: the screen is reached from Home | Logo on top, bar below, More marked |
| Head | `How you sound`, "Card 3 of 5" with five dots | the same, smaller |
| Deck | One card, at most 600 px wide, the next one showing 12 px below it | full width |
| Answers | Under the card, each on the side its throw goes, 56 px high | the sign above the word, 62 px high |
| Below | Undo, the saved mark, the keys in small text | Undo, the saved mark, Earlier answers |
| Earlier answers | The margin on the right, always open, as the notes in Talk | A list under the deck, opened by its button |

The card grows with its text; nothing has a fixed height. Short messages are set larger. The size follows the message, not the version, so both versions look the same and start on the same line.

## Parts

- **Card:** handle, question (`h2`), situation, message (`blockquote`), Show all, Fix it. Colour `lift` with an `edge` outline. It has no colour of its own, so nothing hints at a source.
- **v1 corner:** a turned page corner with the other version's number, and the words "See version 2".
- **v2 sides:** two halves, "Version 1 shown" and "Version 2", ink line under the one you see.
- **v3 hand:** version 1 always leans left and version 2 right. The back card shows a 49 px strip to press.
- **Answer buttons:** mustard is the owner's yes. "Not me" is an ordinary answer: ink on `lift`, not red.
- **Word while dragging:** a patch on the card's edge, dashed until the throw counts, then solid ink: "let go now".
- **End of the round:** the join. The owner's half says what he did, the twin's half what it takes from that.
- **Home card:** a heading, one sentence and one button. It says "You stopped at card 4 of 5. It is as you left it." when that is so.

## What you can do

| | v1 | v2 | v3 |
| --- | --- | --- | --- |
| Throw right / left | sounds like me / not me | throw away the version you see | bring the other version forward |
| Throw up | later | later | the front one is me |
| Throw down | nothing | nothing | later |
| Left / Right key | not me / sounds like me | show version 1 / 2 | version 1 / 2 forward |
| Up key | later | later | the front one is me |
| Trackpad, sideways | answers | answers | brings the other forward |

In all three:
- **Later** puts the card behind the next three, with "You kept this for later" on it. If it is the last card, the round ends and offers it again.
- **Undo** goes back up to 40 steps, also after a reload and from the end of the round. The card shows what was said.
- **Earlier answers:** Change brings the card back; "Leave it" returns to the card you were at.
- **Swap** is never an answer. In v1 it trades places with the other version, which still comes as its own card. One version, one answer.
- **Fix it:** the words are saved while typing. Cancel and Escape ask before dropping changes. Saving is the answer to that card.
- **Double click or double Enter** answers one card. Focus goes to the next card, not to a button, and a second click within 400 ms of an answer is ignored.
- **Saving fails:** a message stays until it works, with Try again. The word "Saved" is only shown after the store took it.
- **Two windows:** each takes over the other's answers.

## What the end of a round says

It is counted from the round's own answers, test cards left out. A sentence is shown only if the owner turned down (or accepted) every message with that habit, at least twice: "You turned down every message with an exclamation mark: 3 out of 3." If there is no such habit but he wrote his own words, those are shown. If neither, it says plainly that there is no conclusion yet, without the join. In the drawing the four habits are simple text searches; in the app this has to come from the voice model's real rules on file.

Then: "One of them only checked how well your twin is doing. It learns nothing from that one." No model is named, at any time.

## What is saved after each answer

One record for each card, written before anything moves:

```json
{
  "card": "shelves:1",
  "message": "shelves",
  "question": "sounds-like-me",
  "shown": 2,
  "answer": "not-me",
  "kept": null,
  "words": null,
  "test": false,
  "round": 0,
  "at": "2026-12-29T19:47:33.417Z",
  "changed": 0
}
```

- `question`: `sounds-like-me` (v1), `which-is-me` (v2, v3), later `did-you-write-this`, `is-this-true`.
- `answer`: `me`, `not-me`, `keep` (then `kept` is 1 or 2), `fixed` (then `words`). In the drawing `kept` and `words` are left out when empty.
- `changed`: how often it was changed. The app should add a new row for a change and keep the old one.
- `test`: kept on the server, **not sent to the window before the round ends**. In the drawing it is in the file. Test answers never go to training, their `words` neither.
- Which model wrote which version is also kept on the server only.

Saved beside it: the order of the cards, the round, the version shown, whether the text is open, words being typed, what was kept for later, and the steps for Undo. The drawing uses `localStorage`, one key for each file (`sosia-voice-cards-v1` and so on). The app uses the owner's own store, and shows "Saving" after 240 ms.

## The same deck for other questions (v1)

| | Does this sound like you? | Did you write this? | Is this true? |
| --- | --- | --- | --- |
| Small line | who it is to | from which mailbox, which day | where it was found, opens the source |
| Text | the message | the mail | the fact, with the words it was read from |
| Right | Sounds like me | I wrote this | Yes, true |
| Left | Not me | Not mine | Not true |
| Up | Later | Later | Later |
| Corner | the other version | none | none |
| Fix it | How would you say it? | none | What is right? |
| End | what the twin learned | what now counts as your writing | what is on file now |

So a deck is given: `question`, `right`, `left`, `up`, `corner` (or none), `fix` (or none), and a list of cards. Later means "not known yet", never no. Nothing becomes a fact without the right-hand answer. The drawings show only the first question.

## Movement: entries to add to motion.yaml

Not added yet; the owner's plain words asked for throwing.

```yaml
tokens:
  hand:  # new
    tilt: 6deg      # --mo-tilt; 0deg with less motion
    commit: 96      # --mo-commit, px, or 28% of the card if that is less; the same with less motion
    flick: 0.5      # --mo-flick, px per ms; the same with less motion

moments:
  - id: card-throw
    name: "Throwing a card"
    trigger: "Letting go past 96 px or faster than 0.5 px/ms; an arrow key; an answer button"
    moves: "The card follows the hand 1:1 and turns 6 degrees at most. Let go, it flies on the way it was going. The next card rises 12 px from 0.95"
    properties: [transform, opacity]
    duration: "160 to 420 ms by speed; 420 from a key or button; the next card quick"
    easing: arrive
    less_motion: "It follows flat. Thrown, it is gone at once and the next one fades in, 120 ms"
    why: "The owner asked for cards you can throw. The throw is the answer, so it may leave the screen."
    build: "Save, next card and focus come first; the flight is a picture of it, inert. Two in the air at most. A new press takes over from where things are."
  - id: card-back
    name: "A card that stays, or comes back"
    trigger: "Letting go too early; Undo"
    moves: "To its place, 4 px past it, once. Undo starts 80 px out, on the side it left by, or where it still flies"
    properties: [transform, opacity]
    duration: open
    settle: "4 px, once"
    easing: "arrive, then soft"
    less_motion: "In its place at once; Undo fades in"
    why: "It shows that nothing was answered, or that the answer was taken back."
  - id: card-later
    name: "Later"
    trigger: "Throw up (v3: down), or the button"
    moves: "80 px, to 0.95, fading. Laid aside, not thrown"
    properties: [transform, opacity]
    duration: open
    easing: arrive
    less_motion: "Gone at once"
    why: "It must not look like an answer."
  - id: card-swap
    name: "The other version"
    trigger: "The corner, a side, or a key"
    moves: "v1, v2: the new words come 28 px from their own side. v3: the two cards trade places, the back one 28 px aside and turned 3 degrees"
    properties: [transform, opacity]
    duration: "quick; v3 open"
    easing: arrive
    less_motion: "Fades in place"
    why: "Both versions start on the same line, so the eye can compare."
  - id: round-end
    name: "The end of a round"
    trigger: "The fifth answer"
    moves: "The twin's half meets the owner's, with what it learned; then its tick"
    class: [mo-still, mo-meet, mo-tick]
    duration: "meet; the tick open, 286 ms later"
    settle: "4 px, once"
    less_motion: "Already joined, fades in"
    why: "The brand's own join, for something true. Nothing learned: words only, no join."
```

Rules to change with it: `idea.used_for` gets `round-end`; "nothing follows the pointer" and "there are no exit animations" get the exception `card-throw`; `past_the_limit` gets the throw (card width + 80 px); "swipe" leaves the kit's `leave` list. In v2 the kept side also stays 420 ms on top of the next card; any key or press removes it.

## Accessibility

- Every throw has a button in words, always in the same place. The whole round works with Tab and Enter.
- Tab order: card, corner or sides, Show all, Fix it, (v3: the back card), answers, Undo, Earlier answers. **Different from rule 7**, which puts Show all before Swap: here it follows what the eye sees.
- One polite line says "Saved: not me.", "Undone.", "Version 2 shown.". The cards beneath are `inert` and hidden from screen readers.
- Answer buttons are 56 px or more, everything else at least 44. Checked at 390, 360 and 320 px wide, and with text at 200%.
- Not tested with a real screen reader, a real phone or a real trackpad.

## Choices where the two notes differ

1. **Throwing up on a phone:** from anywhere on the card when the page fits the screen; only from the handle at the top when the page has to scroll or the text is open.
2. **The next card shows its words** while you drag (v1, v2), because a blank card looked broken. It cannot be read by a screen reader or reached.
3. **Arrow keys also work when nothing has focus**, so the first press after a click on the page is not lost.
4. **v3 sideways** brings the other card forward instead of springing back, the same as its keys. Its back card stands 50 px higher, not 12, to give a 44 px target.

## Questions for the owner

1. v1, or v3 for the straight comparison?
2. If v2 or v3: add a "Neither" button?
