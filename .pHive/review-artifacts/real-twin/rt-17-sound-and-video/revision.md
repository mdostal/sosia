## Review revision

The eight initial tests in `src/__tests__/sound-review.test.ts` failed against the reviewed implementation before the fixes. They reproduced all six blocking points: dead scratch, unsafe duplicate matching, concurrent decoders, close waiting on speech, contaminated progress after a changed file, and incomplete setup guidance. Refusal cleanup and permanent video-only failures also failed first.

The revision uses one sound worker for queueing, the independent process lock, local tools, decoding, checkpoints, hashing, archive staging and cancellation. Intake and recording publication use that worker. No database format change or automatic download was added.

| Review concern | Regression evidence |
| --- | --- |
| Cleanup and progress | Dead scratch, immediate refusal, removed source, forget, and unchanged permanent failure tests |
| Duplicate calls | Unrelated opening words stay separate; agreeing opening words reuse Circleback; a second sound file stays separate |
| Queue and lock | Concurrent callers decode once; two Node processes share the queue and recover a dead PID lock |
| Shutdown and responsiveness | TERM-ignoring child is killed and joined; desktop control-pipe close cleans it too; HTTP returns 202 while decoding, and a device mutation responds |
| File integrity | Same-byte-length replacement with its original mtime restored is rejected; progress is removed |
| Prerequisites | Combined missing-parts message; private tools discovered with an empty PATH |
| Smaller points | Empty audio chunks skip Whisper; exact chunk-boundary times accepted; archive stream opens with owner-only mode outside the twin lock |
| Passage UI | Twenty readable passages, Show more, one explicit claim; 1,500 local labels create no voice-button row on Add |

The desktop shell had a second shutdown deadline (700 ms), earlier than the worker's two-second kill escalation. It now sends a close message on its private pipe and allows five seconds; the Node fallback begins after sound children finish. The desktop-close regression failed before that handoff was fixed.

## Validation scope

Individual core files passed: sound-review, sound, intake, app-intake, app-launch, forget, backup. The two desktop restart-protocol tests passed. Individual web files passed: folders, sound-passages, add. Core and web TypeScript checks, `scripts/check-public`, and `git diff --check` passed.

Only made-up twins and local tool stand-ins were used. The full `scripts/verify`, native desktop compilation, and native Windows/Linux execution remain for the reviewer. The previous PR gate block applies only to the earlier head and is not evidence for this revision.
