# Grill Record — daily-updates

**Source draft:** .pHive/epics/daily-updates/docs/design-discussion.md
**CONTEXT.md substrate:** present
**inconsistency_risk_signals:** absent (heuristic pass)
**round_number:** 1
**unresolved_count:** 1
**Generated:** 2026-12-30T19:06:12Z

## Summary

- Vocabulary mismatches: clean; installation and activation are explicitly distinct.
- Hidden assumptions: one unresolved validation dependency.
- Unresolved tensions: daily attempts include retries; manual look is the explicit exception.
- Convention violations: no app-code domain violations; reduced local checks are a worker restriction, not a claimed gate pass.
- Posture mismatches: clean; release trust and owner consent stay in existing boundaries.

## Vocabulary mismatches

Clean.

## Hidden assumptions

- **H1** — Real AppImage validation depends on an available Linux worker (design discussion, Validation and delivery). SSH to the gate worker currently reports no route; this macOS worker cannot supply equivalent execution evidence. Question for planner: which supported Linux worker will execute the acceptance scenario before acceptance? This remains open and must appear in the review handoff.

## Unresolved tensions

Clean. A failed automatic attempt waits for the next daily deadline; manual Look now is an owner-requested exception. Keeping the old process alive is not the same as activating the installed version.

## Convention violations

Clean. Existing Settings controls are extended without a new screen. Full verification is deferred to the permitted worker and is not reported as passed here.

## Posture mismatches

Clean. The signed manifest/installer remains authoritative and no real twin is read.
