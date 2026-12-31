# The look of the app

Story ap-01. The owner saw three directions on 2026-12-28 and took all three, each for its own job. So Sosia has one look and a room for each thing you do. The same day the owner locked the logo and the colours, and the drawings were redrawn in them. Layouts and content stayed as accepted.

| Drawing | Room | From |
| --- | --- | --- |
| `1-talk` | Talk: the answer is a printed text, its sources are notes in the margin. A claim without a source stands between daggers. | A, the edition |
| `2-work` | Work together: your words on the left, the twin's draft on the right. A backed part is one block across both. | B, the double |
| `3-timeline` | Timeline: what you did, and what kept coming up | C, the ribbon |
| `4-map` | Map: skills and knowledge as words, and what belongs together | new |
| `5-add` | Add: files, talking, pasting, questions, other programs | new |
| `6-ask-my-twin` | A page on the owner's own website | new |
| `7-record` | Record: everything on file, with a recording open | |
| `8-waiting` | Waiting: what needs your yes | |
| `9-settings` | Settings: model, sides, other programs, backup | |
| `10-first-run` | Make your twin: where the opening film comes to rest, so the logo leads | |
| `11-states` | What each screen says when something is missing | |
| `12-questions` | Questions: Sosia asks, you type, and what your answer shows waits under it as suggestions. Its states are below the page (`-full-` pictures). Story so-24; waits for the owner's yes | |

Each has four pictures: `-light.png` and `-dark.png` (1200 by 780), `-phone-light.png` and `-phone-dark.png` (390 wide, the whole page, at double size). They come from one html file; `data-dark` on the root turns it dark. `a-edition`, `b-double` and `c-ribbon` are the first three directions in their old colours, kept as history.

## Where the brand is

- Colours, type, corners and what each colour may do: `.pHive/brand/brand-system.yaml`. In the app they are the tokens in `web/src/tokens.css`. No colour values are written here.
- Movement: `.pHive/brand/motion.yaml`.
- Logo: `.pHive/brand/logo/USAGE.md`. It is used as a file and never redrawn. In the menu it is 56 wide with the name under it, on a phone 44 with the name beside it. It always stands on paper: on mustard or teal one of the two faces disappears.

## Rules

- Mustard is you, teal is the twin, maroon is a source and nothing else. Never colour alone: there is always a word, a line or a shape.
- Ink shows where you are: the mark in the menu, the line under a tab, the open row. Mustard shows what waits for you: the count, the thick line under something you can answer, the Yes button.
- States have a sign and a word: waiting `?`, done with a tick, stopped with a cross, held with a dashed outline and the word held.
- Your words and the twin's draft share one straight edge; only outer corners are round.
- Level, proof, last used and your yes are four separate words, never one score. On the map, size is how often something comes up and the outline is proof. Words that do not meet the picked one step back in colour. A thick ink outline marks what is strong but hardly shown.
- On the timeline, jobs are plain, the picked theme is mustard, and the picked moment lets a maroon line down to its words. A whole ribbon can be pressed and takes the nearest moment.
- Unknown is "not on file", never "no".
- Alegreya for words that belong to somebody, Alegreya Sans for the program. Both are under the Open Font License. The app ships them; it loads nothing from outside. The drawings load them from the web.
- Everything you can press is at least 44 px high and wide, also when it looks smaller. Text is at least 13 px.

## On a phone (390 wide)

- The menu becomes a bar at the bottom: Talk, Timeline, Map, Add and More. More opens Work together, Record, Waiting and Settings, and carries the count of what waits. First run and the website page have no bar.
- Talk: each note opens under its claim.
- Work together: the halves are stacked, yours on top, the twin's below; the shared edge lies flat.
- Timeline: names stand above their ribbon, all years stay in view.
- Map: opens as its list, the picked word open.
- Record: the four words stand under each skill, the recording opens under its skill.
