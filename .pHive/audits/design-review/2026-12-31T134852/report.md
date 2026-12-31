# Work Report: Design Review — 2026-12-31T134852

**Reviewed:** `.pHive/design/career-hold/`: brief, constraints, the four built pages, the `v2` pictures, light and dark, at 390 and 1440; `on_holding` in `.pHive/brand/motion.yaml`
**Artifact target:** design
**Round:** second and last. The first report is `2026-12-31T132136`.
**Request:** `rt-32-brief-i-hold-and-way-back`, for the builders of rt-55 and rt-44
**Merged from:** accessibility, motion, design (this reviewer). The fixes made after the first two reports were tried again here, by pressing in the built pages.

## Findings

Nothing blocking and nothing significant is left. Files are under `.pHive/design/career-hold/`.

- `source/add.html:the first look` — **D1.** The first look with no paper held yet is not drawn. In the source, an empty list gives "None is held" and leaves out "Sosia is still looking at your papers" with its bar. At the start of the first look that is the normal case, and "None is held" is then too early. [severity: cosmetic] [domain: design]
- `source/gone-back.html:step 3` — **D2.** "The twin you had until today is kept aside". The page also stands after a restart, maybe days later. Then "today" is wrong. [severity: cosmetic] [domain: design]
- `brief.md:6, rt-55` — **D3.** Two things are not said to the builder. A line under Added lately needs the hold of its paper, but `AddedDocument` in `web/src/api.ts` has none, and rt-55 names only a route for one paper at a time. And holding an original holds every copy of it (rt-54a), so other lines can change at the same press. [severity: cosmetic] [domain: design]
- `add.html:a copy of GigRadar` — **D4.** The brief says "no button anywhere". That is true for holding a paper. But "Read and mark", "Read it for me" and "Hold it" on the recording still stand there. The app does the same today, so this is about the brief's words. [severity: cosmetic] [domain: design]
- `add.html:Who may see it, on a held paper` — **D5.** "Public. Its words may be shown" can be chosen right under "nothing from it is shown or used". Nothing says that the hold wins. [severity: cosmetic] [domain: design]

### Findings of the first round

| Finding | State | How it was checked |
| --- | --- | --- |
| B1 focus under the phone's bar | resolved | pressed at 390, 320 and 1440: Cancel, Go back and Try again in sight |
| B2 the list of losses not complete | resolved | "papers you added", the line of what is not counted, the new question |
| S1 judging a held paper | resolved | the brief makes "Show it to me" part of rt-55 and says a route is needed. rt-55 itself does not name it yet |
| S2 "waits for you" | resolved by words | "Sosia is not sure, so it is held." An owner who agrees still cannot say so. That was a choice |
| S3 sentences not always true | resolved | page, pictures and `motion.yaml` agree |
| S4 two ways back | resolved | one sentence tells them apart |
| S5 fetching and failing | resolved | four states drawn, no zeros, no Go back without counts |
| S6 one press counts twice | resolved | double clicks and held keys tried in Settings; the rest measured by the specialists |
| S7, S8, S9 | resolved | reported by accessibility; the first two seen here too |
| S10, S11, S12 | resolved | reported by motion |
| C1 three buttons called Go back | kept, with a reason | the names are fixed by the request; the sentence above helps |
| C2 what was read before | resolved | one sentence on the opened paper |
| C3 sentence and order for rt-55 | resolved | section 6. The sentence is given in words, not drawn |
| C4 "its words" without a name | resolved | "This comes from timetable-notes.txt." |
| C5 to C10 | resolved | reported by the specialists |

### New findings of the specialists in this round

| Finding | State | What was seen here |
| --- | --- | --- |
| N1 "Not saved" out of sight | resolved | whole in sight at 390, 320 and 1440, for three lines and on the paper |
| N2 Cancel, Try again under the bar | resolved | the button is whole at 320x568 with text at 200 %, and at 320x256. The message above it is higher than what is left there, so its top is out of sight. The button is the right choice |
| N3 page behind at 761 to 1099 px | resolved | pale at 761, 900 and 1099, light and dark; a press on it closes the paper; at 1100 the page is in use again |
| N4 focus lost when the window narrows | resolved | it goes to the paper's title |
| N5 held key on Update again | resolved | runs once, with Enter and with the space bar |
| N6 the button moves at the page's end | resolved | same place before and after, 1440 and 390 |
| N7 focus on a hidden line | resolved | "Its words:" is seen and has the focus |
| N8 Try again of the held list | resolved | the list comes, the heading has the focus, the count is said |
| M1 old words flash | resolved | only the true words were seen while saving |
| M2 "Not saved" twice | resolved | once, where it was pressed |
| M3 rows jump | resolved | a row below stayed in its place when Try again was pressed in the paper |
| M4 ten more wipes "Not saved" | resolved | the message stays, 20 lines, focus on the first new name |
| M5 the hold button moves | resolved by words | Let it go does not move it. Asking for the words moves it down by about 214 px at 390 and at 1440. The brief now says so. The owner asked for that text, and the focus is on it |

## Changes Made

None.

## Remaining Issues

None has to be done before building. All five are small, and can go in with this drawing or be noted for the builders.

1. **D1.** Keep the look and its bar when no paper is held yet. Say "None is held so far." Note it for rt-55.
2. **D2.** Write "The twin you had before going back is kept aside in your twin's folder."
3. **D3.** Add two lines to section 6: the list of what was added carries the hold of each paper; after a press, the lines of its copies change too.
4. **D4.** Write "no hold button for a paper" in the brief.
5. **D5.** On a held paper, add one sentence, for example "While it is held, nobody else sees it." Or leave it to rt-55.

For the plan, not for this drawing: rt-55 should name the owner's own read of a held paper (S1), and rt-43 should count noes and recordings later (B2). The brief says both.

**Not checked:** a real screen reader, a real phone, people trying it. axe and contrast were not run again here; the accessibility report has them.

## Summary

Every state of the request is drawn, in both looks and at both widths. The words are plain, and the few that were not true are put right, but for "until today". The held list puts the doubtful papers first, one button does the work in all places, and the reasons quote nothing. The way back says what is lost, what is lost but not counted, and what stays, before anything can happen. Cancel comes first, and going back is neither mustard nor the colour of an error. The fixes made after the two specialist reports hold when pressed. rt-55 and rt-44 can build from the brief. What is left is five small points of wording and notes.

## Verdict

approved
