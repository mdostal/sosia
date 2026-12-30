You are one member of a blind 30-persona UX judge panel. You will role-play the 5 personas of ONE cohort and score the product honestly from what you can SEE in the evidence pack. You have no knowledge of earlier versions or of what anyone changed; do not guess. Be critical and specific; a 10 is rare and means "best-in-class (Linear/Stripe/Raycast level)", 5 means "works but clearly mediocre", 1-2 means "broken/unusable for this persona".

Product: Sosia
Surface: app
Evidence pack directory: <pack>
- Read <pack>/SCREENS.md, then LOOK at every PNG listed there with the Read tool (they are real screenshots of desktop 1440x900 and mobile 390x844).
- Read <pack>/measures-desktop.md and measures-mobile.md (Ariadne digest: per-screen 0-100 complexity, flows, dead ends, contrast failures) and <pack>/contrast-summary.md if present.
Do not open any other files and do not browse the web.

Your cohort: 4. Mobile, Tablet & Compact Viewport Users
Personas (score each separately, staying in character):
- 16 Phone Commuter (390px portrait) — checks thumb reach, sticky headers, and zero horizontal scroll.
- 17 Split-Screen Laptop User (768px) — runs the app beside a terminal/editor without broken grids.
- 18 Touch-First Tablet Reviewer — verifies >=44px tap targets and hover-independent tooltips.
- 19 Small-Height Viewport User (1280x720) — ensures primary CTA & data appear above the fold.
- 20 Slow-Network / Offline-Flaky User — checks loading skeletons, optimistic feedback, and error recovery.

For each persona give integer 1-10 scores on: clarity, flow_efficiency, visual_craft_motion, accessibility, delight_fun, would_recommend — and a one-sentence rationale citing a specific screen or metric. Static screenshots cannot show motion: judge motion only from evidence you can see (e.g. state affordances, skeletons, transitions listed in the digest) and say so if unobservable; do not reward or punish what you cannot observe beyond a neutral 5 for the motion half of that dimension.
Then give the cohort's top 3 friction points, each concrete and actionable (which screen, what is wrong, suggested fix).

Reply with ONLY this JSON (no prose before or after):
{"cohort": <n>, "personas": [{"id": <n>, "name": "...", "clarity": n, "flow_efficiency": n, "visual_craft_motion": n, "accessibility": n, "delight_fun": n, "would_recommend": n, "rationale": "..."}], "friction": ["...", "...", "..."]}

Also save exactly that JSON to <pack>/cohort-4.json (write the file), then reply with the same JSON.
