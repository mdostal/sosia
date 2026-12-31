# CLAUDE.md

Read `docs/ARCHITECTURE.md` before changing anything under `src/`.

- **No personal data here.** No real names, companies, transcripts or counts from anybody's twin: not in code, tests, docs, commits or issues. A twin lives in `SOSIA_HOME`, outside the repo.
- **Nothing becomes true without the owner's yes.** Tools may suggest. An automatic acceptance is **not** the owner's yes: it puts a suggestion to use, marked as automatic, never confirmed. Passes are shut in `src/passes-open.ts` until they have a screen.
- **Unknown is never "no".**
- **A program that plugs in goes through an adapter.** Sosia never opens another program's database except in `import-gigradar.ts`, read-only, until the switch.
- `src/graph/` came from GigRadar's `src/lib/experience-graph`, and `src/interview/next.ts` and `follow-up.ts` from its `src/lib/career-graph/live-interview.ts`. Until the switch, fix a bug in both.
- **One twin per install, one owner per twin.** No accounts, no sign-in, no second twin. Parts of a life are sides of the same twin.
- **No agent opens a real twin.** Never read `SOSIA_HOME`; tests make their own.
- **Work runs through the hive.** Use the `plugin-hive` skill for the job (table in `.claude/rules/pantheon-ways-of-working.md`, "Use the hive's skills, by name"), never your own version of it.
- **Look and motion are settled before screens.** Colours, type and shapes come from `.pHive/brand/brand-system.yaml`, movement from `.pHive/brand/motion.yaml`. A movement that is not in there is added there first.
- Before a change is done: `scripts/verify`. The pull request carries the output of `scripts/gate-summary`.
- Work goes to a branch from `dev` and a pull request to `dev`. `main` takes releases only. Mark a breaking change with `!` in the subject (`feat!: ...`); updaters hold those back.

## Pantheon Ways of Working

Follow `.claude/rules/pantheon-ways-of-working.md` (full Hive loop: plan → grill → execute → test → verify → ship; local tests before every PR; Pantheon gate steps as the merge gate; GitHub Actions not used; Multica + Mnemosyne + Portunus rules).
