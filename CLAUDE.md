# CLAUDE.md

Read `docs/ARCHITECTURE.md` before changing anything under `src/`.

- **No personal data here.** No real names, companies, transcripts or counts from anybody's twin: not in code, tests, docs, commits or issues. A twin lives in `SOSIA_HOME`, outside the repo.
- **Nothing becomes true without the owner's yes.** Tools may suggest.
- **Unknown is never "no".**
- **A program that plugs in goes through an adapter.** Sosia never opens another program's database except in `import-gigradar.ts`, read-only, until the switch.
- `src/graph/` came from GigRadar's `src/lib/experience-graph`. Until the switch, fix a bug in both.
- Before a change is done: `npm run typecheck` and `npm test`.
- Work goes to a branch and a pull request. Mark a breaking change with `!` in the subject (`feat!: ...`); updaters hold those back.

## Pantheon Ways of Working

Follow `.claude/rules/pantheon-ways-of-working.md` (full Hive loop: plan → grill → execute → test → verify → ship; local tests before every PR; Pantheon gate steps as the merge gate; GitHub Actions not used; Multica + Mnemosyne + Portunus rules).
