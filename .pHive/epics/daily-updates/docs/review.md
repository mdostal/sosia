# Daily updates independent review

Reviewed source head: `a493dae`, after merging latest dev and companion PR #150.

Review target: PANT-4546 changes to the scheduler, guarded server, existing Settings panel and Linux AppImage shell. The reviewer did not edit application code. Review follows `skills/review/SKILL.md`; claim evidence follows `skills/verify/SKILL.md`.

Audit-first walk: complete (6/7 ACs evidenced, 3/3 refs re-read). **change_verdict: needs_revision**, solely because AC-7 requires real AppImage evidence that is absent. No unresolved source defect was identified after the fixes below. This is ready for a review PR, not an acceptance or merge approval.

## Findings

- **Critical — spec-fidelity:** `.pHive/epics/daily-updates/stories/du-01-daily-updates.yaml:20` requires a real AppImage replacement and same-port restart. The current macOS worker cannot run that acceptance scenario; access to the Linux gate worker is unavailable. Rust compilation and the full `scripts/verify` gate are also outstanding. Run these on the permitted Linux worker before accepting/merging.
- No remaining source-code findings. Earlier review found missing remote presence protection, the delayed-ACK timeout race, discarded nonblocking restart acknowledgements, strict-bind cleanup, and the inherited restart port leaking into the next update probe. The final code adds a presence lease, keeps admission frozen until an explicit shell answer, retries complete atomic acknowledgement lines, closes timers/control readers on bind failure, and clears restart environment state for trial starts.

## Rubric

| Criterion | Severity | Outcome | Evidence |
| --- | --- | --- | --- |
| spec-fidelity | critical | fail | AC-7 live evidence absent; `verify.md` enumerates all criteria |
| domain-compliance | critical | pass | App/server/UI changes are within the story touch-set; reviewer edits only this epic/episodes |
| security | critical | pass | `src/app/server.ts:1648`, `src/app/server.ts:1679` retain place/key guards; `src/app/update.ts:345` rechecks installation consent/lifecycle |
| architecture | critical | pass | `src/app/server.ts:1914` accounts for requests/locks; `src/app/launch.ts:122` keeps quiescence until shell acknowledgement |
| convention-adherence | improvement | pass | `web/src/screens/Settings.tsx:258` extends existing controls; no new style or motion system |
| performance | improvement | pass | `src/app/update-schedule.ts:28` coalesces checks, `src/app/update-schedule.ts:39` uses an unref'ed minute timer |
| test-coverage | improvement | fail | Fake-clock and focused integration tests exist; real AppImage/native Rust coverage not executed |

The default reviewer rubric maps any critical failure to `needs_revision`; missing live evidence is not converted into a source-code defect or a false pass.

## References re-read

- `docs/ARCHITECTURE.md:397`: keeping the loopback port across restarts remains true under strict restart binding.
- `.pHive/epics/sosia-app/stories/ap-20-updates-install.yaml:21`: breaking updates still require agreement.
- `CLAUDE.md:10`: one twin per install; tests use temporary made-up folders, never the owner's twin.

Configured methodology is TDD. Actual regression tests were developer-authored during implementation; no independent test-spec or completed full gate is claimed. Existing Settings design is reused; no new visual sign-off is claimed.

Focused validation results and their exact scope are in `checks.md`; complete acceptance text and evidence are in `verify.md`.
