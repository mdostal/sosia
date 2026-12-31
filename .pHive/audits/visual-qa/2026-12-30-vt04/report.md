# Visual QA: vt-04 How you sound (PANT-4164)

Skill: `/plugin-hive:visual-qa`, run by hand from its SKILL.md (the plugin is not loaded in this harness),
prompt `hive/references/ui-prompts/visual-qa.md`, persona `hive/agents/ui-designer.md`.

- Reference: `.pHive/design/voice-cards/v3.png`, `v3-dark.png`, `v3-phone.png`, `v3-end.png` (rendition 3, accepted).
- Built: `built-desktop.png`, `built-dark.png`, `built-phone.png`, `built-end.png` in this folder, made-up
  people from the e2e `voice` scenario, 1280px and 390px.

## Matches

- Hand of two: front card readable, back card tilted behind with "Version 2 / bring it to the front",
  grab bar, "Version 1, in front", "Which one is you?", the recipient line with "Swipe it up.", Fix it.
- Answer row: wide yellow "↑ Version 1 is me", thin-bordered Later, Neither small beside Later.
- Undo, Saved, Earlier answers link; position line "Card N of 5" bold with five dots, no other counts.
- Earlier answers as its own rail at wide (left rule, 290px), rows with a top rule, "Version N is me" and Change.
- Dark: same layout on the dark tokens, back card visible, contrast held (axe run in e2e).
- End of round: "Five answers, all kept", Five more and Done.

## Findings

| # | Severity | Finding | Outcome |
| - | -------- | ------- | ------- |
| 1 | major | Back card ran into the Earlier answers column | fixed: grid 560px + 290px, 64px gap, rail rule |
| 2 | major | Phone header: extra menu entry pushed the wordmark into a vertical column, then off 390px | fixed: nav wraps, brand does not shrink |
| 3 | minor | Message had the global crimson blockquote rule | fixed |
| 4 | minor | Earlier heading too large; list used left rules | fixed: small bold heading, top rules |
| 5 | minor | End heading at 2xl, larger than v3 | fixed: text-lg |
| 6 | minor | Phone navigation is the app's existing top header, not v3's bottom tab bar | accepted: the app shell is outside this story; v3 drew a shell that does not exist yet |
| 7 | minor | v3's end panel "Your twin learned something" (you vs your twin) is not shown | accepted: needs what the twin learned, which is vt-06 (PANT-4165) |
| 8 | nit | Earlier rows lack the ✓ before "Version N is me" and the bold weight | accepted |

## Verdict

**acceptable**: the screen matches rendition 3 in structure, type and colour in light, dark, 390px and
1280px; the two open differences belong to the app shell and to vt-06.
