# NightOps • delivery plan

Each phase depends on the preceding merge. Use solo/pN-name, a reviewed diff, local checks and GitHub CI. Revert a development merge with a new PR. Never auto-merge repair branches.

| Phase | Budget | Exit test |
|---|---:|---|
| 1 foundation | 2h | Clean TypeScript install, invalid scopes rejected |
| 2 lab | 3h | Exercise the HTTP service, transaction rollback, adjacency mutation and protected oracle |
| 3 omega | 4h | Recover a persisted Omega handoff in a different process |
| 4 repair | 4h | Reproduce twice, isolate the worker, enforce the diff and verify independently |
| 5 publish | 4h | Recover lost remote responses and require same-revision CI and Sonar |
| 6 shift | 3h | Monitor and export a human handover, reject inadequate evidence |
| 7 verify | 4h | Exercise failures, timing, escalation and recovery |
| 8 submit | 3h | Clean clone walkthrough, judge commands, evidence status |

## Evidence ledger

Use each development PR for its checked SHA and CI log. CI exercises controlled inputs. Only audited live runs qualify for submission. Account onboarding, a passing Sonar gate, uninterrupted work, recording and submission require independent receipts.

- P1 · Tirion scaffold, configuration and SQLite checks. See the foundation PR for the clean build.
- P2 · Boundary oracle failed twice on the isolated mutation and passed after reset. HTTP load trial completed locally with two users.
- P3 · Omega workflow and SQLite ledger passed fresh-process recovery after Detective and Engineer. Model responses controlled in tests.
- P4 · Real Tirion ask-mode candidate 1106924fde59a2c87aa888da16295da82136d1a71402dad14bf5db9381634f94 restored the isolated sample. Two baseline failures, two passing oracles, check and smoke passed under Docker. No remote repair.
- P5 · GitHub port and recovery tests with lost responses. No failing trusted main revision, so no live repair PR.
- P6 · Real GitHub read-only rehearsal started against 768181c. Omega persisted the handover. Sonar returned 404. Dry runs are excluded from qualifying evidence.
- P7 · Auditor, provider-specific receipts, immutable Docker image selection and optional real Tirion recovery. Continuity is evaluated separately from provider health. No event gate claim.
- P8 · Pinned runtime 8e4f406 passed the clean clone, real Tirion crash test and 6h15m continuity audit. See runs/night-01 and runs/unplug-01. One outage and 74 unavailable Sonar analyses. Event gate and submission pending.
- P16–P18 · GitHub discovery, verified npm repair and multi-repository console. See development PRs #17–19. An initial container failure blocked publication. The retry reused the candidate and opened the external draft.
- P19 · External report, head-bound local Sonar receipts, public verification and the recorded demonstration. See runs/external-01.
