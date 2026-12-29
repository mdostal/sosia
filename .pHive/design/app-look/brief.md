# The look of the app

Story ap-01. The owner saw three directions on 2026-12-28 and took all three, each for its own job. So Sosia has one look and a room for each thing you do.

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
| `10-first-run` | Make your twin | |
| `11-states` | What each screen says when something is missing | |

Each has a `-light.png` and a `-dark.png`. `a-edition`, `b-double` and `c-ribbon` are the first three directions, kept as history.

## Rules

- Mustard is you, teal is the twin. Madder red is only for sources and what needs a look. Never colour alone: there is always a word, a line or a shape.
- Level, proof, last used and your yes are four separate words, never one score. On the map, size is how often something comes up and the outline is proof.
- Unknown is "not on file", never "no".
- Alegreya for words that belong to somebody, Alegreya Sans for the program. Both are under the Open Font License. The app ships them; it loads nothing from outside. The drawings load them from the web.
- At 390 wide the navigation becomes a bar at the bottom with Talk, Timeline, Map, Add and More; margin notes open under their claim; the map opens as its list.
- Colours, type and spacing: `web/src/tokens.css`.
