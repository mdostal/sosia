# Request: swipe cards, "Does this sound like me?"

Surface: one screen in the Sosia window (desktop and phone), plus the small card on Home that leads to it.

## What the owner said (2026-12-29)
The first test was a loose page: 20 long comparisons back to back, and every reopen lost all answers. "There's absolutely no reason that it's not saving for each and every answer." "These need to be savable, skippable, returnable." "Basically the Tinder card type of swipe thing where we can do different things, swap between them, come back to them." "This isn't fun to use."

## Must
1. **Every answer is saved the moment it is given**, in the owner's own store. Closing, reloading or a crash loses nothing. The screen opens where it was left.
2. **Skip** (comes back later), **undo** the last one, and **go back** to any earlier answer and change it.
3. **A few at a time.** A round is five cards. One card is a real result. No guilt: no streaks, no red counts, no "15 left".
4. **Swipe** by touch, mouse drag, trackpad and arrow keys, with buttons that do the same. Every gesture has a button.
5. **Swap** between the two versions of the same message, in place, so the eye can compare. The page never says which version came from which model.
6. **Fix it**: change the words on the card to how the owner would say it. That is the strongest lesson for the model.
7. Long messages stay readable: the card shows the first lines, opens on tap, and never needs two long columns side by side.
8. It feels good: weight, throw, settle, and a small reward at the end of a round that shows something true (for example what the twin just learned: "you never write 'Kind regards'").
9. The same card deck later serves other questions: "Did you write this?" for mail that waits, and "Is this true?" for suggested facts. Design the card so its question and its answers can change.

## Must not
- Show a model's name, a score or a winner before a round ends.
- Use an answer from a test card for training. Teaching cards and test cards look the same to the owner; the end of the round may say how many were tests.
- Use new colours, fonts or a new motion language: brand `.pHive/brand/`, tokens `web/src/tokens.css`, motion `.pHive/brand/motion.yaml` and `web/src/motion.ts`, look `.pHive/design/app-look/`.
- Use a real person's words: all sample text is made up. Never read `SOSIA_HOME` or `/pantheon/state`.

## Three renditions, really different in how one answers
- **v1, one card, one version:** right = sounds like me, left = not me, up = later. The two versions of a message come as separate cards, apart from each other.
- **v2, one card, two sides:** the card flips or slides between version 1 and 2; throw away the one that is less like me.
- **v3, two cards in a hand:** both versions held like playing cards, the front one readable, tap to bring the other forward, throw up the one that is me.
