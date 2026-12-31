# Constraints: career marks

Two notes bind this drawing. Both are to be read in full:

- [accessibility-constraints.md](accessibility-constraints.md): marks, names, the box, placing, targets, contrast, forced colours (points 1 to 33).
- [animations-constraints.md](animations-constraints.md): when the box comes and goes, the job's outline, years-from, what never moves (points 1 to 24).

**Where they meet**

| Matter | What holds |
| --- | --- |
| The box comes | on pointing after 120 ms of rest; on keyboard focus at once; on touch never |
| The box goes | at once, no fade: 120 ms after the pointer has left bar and box, or on Escape, a press, focus moving away |
| Escape | one press closes one thing: box, paper from the right, unfolded source, page |
| Focus put back by the program | raises no box |
| Marks | nothing in them moves, and none is told by colour alone |
| Less motion | the box fades in 120 ms; the line of years-from is whole and fades in 120 ms; the 120 ms of rest stays |

**Decided on top of them, for this drawing**

- `motion.css` is not touched. `.years-line` has its own `clip-path: inset(0)`, so `mo-pin` draws there. `timeline-pick` still has the fault of point 1 of the motion note.
- After the design review the box stands beside its bar (right, left, else under or over it from 16 px beside the pointer), so the way straight up and down stays free. This goes further than the placing points of the access note.
- From bar to bar with the keys the boxes swap with no gap. "Focus moving away" means: to something that has no box.
- Escape closes the page only when the focus is in it or on the bar that opened it.
- With the focus ring drawn, the box stands 7 px from its bar instead of 4, so it does not lie on the ring.
- The job's outline is 2 px, the focus ring 3. It stays while the page of its technology is open, also when another bar is pointed at.
