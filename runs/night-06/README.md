# Night 06 · Two repositories, one worker

From 2026-12-20T13:16:41.159Z to 2026-12-20T21:16:51.170Z UTC, NightOps ran [8e23437](https://github.com/Manav9547/nightops/commit/8e23437fd7cd1da809d32970fa0ccc4070ce08d3). The same invocation recorded 28810002 ms of wall time and 28809980 ms on its monotonic clock. One boot, no missed time slots. Network failures appear in the counts below.

[Inspect both timelines](https://manav9547.github.io/nightops/console/#morning) · [Handover](handover.json) · [302 receipts](events.jsonl) · [File hashes](sha256.json)

| Repository | Scheduled | GitHub profiles returned | Request failures | Matching Sonar results | Distinct analyses |
| --- | ---: | ---: | ---: | ---: | ---: |
| Manav9547/nightops | 96 | 87 | 9 | 84 | 1 |
| Manav9547/company-brain | 96 | 87 | 9 | 84 | 1 |

Each repository has at least one matching analysis in each of the eight hours. A poll reads the most recent analysis for the commit. Multiple polls can observe the same analysis. 6 returned profiles lacked confirmed Sonar evidence. The default Company Brain branch reported no Actions workflow and a Sonar gate of `NONE`. Draft verification is separate.

## Company Brain

NightOps eliminated the finding already covered by [draft #1](https://github.com/Manav9547/company-brain/pull/1). The compiler resolved the second projection through the project's own types. The planner and reviewer selected the sort on line 76. Tirion proposed a comparator. The one-line edit passed the syntax gate, all 63 existing tests and the production build on both versions in isolated containers. A local scan removed the selected finding. This measures regression coverage from existing tests. Reviewers still need to judge locale-specific ordering.

[Draft #2](https://github.com/Manav9547/company-brain/pull/2/files) targets the same unmodified base as #1. The [saved patch](change.json) and exact published source match. A fresh scan of that draft head confirmed two findings fell to one. [SonarCloud](https://sonarcloud.io/dashboard?id=Manav9547_company-brain&pullRequest=2) passed with zero new issues. No GitHub Actions result exists for this project. Neither repair is merged.

## NightOps

The service accepted a fragmented booking but rejected its retry with HTTP 409. The worker logged 7 isolated checks of [draft #14](https://github.com/Manav9547/nightops/pull/14) against the pinned checkout. The original base is older than main. Its exact head passed Actions and SonarCloud. The worker left it open without duplicating it.

## Verification

Run `npm ci --ignore-scripts` then `npm run verify:fleet` from the repository root. The offline validator checks internal consistency, including both clocks, timestamp order, one receipt per expected slot, unique Omega executions, reported outages and the approval, decision, change and rescan chain. Checksums can detect changed files against the supplied manifest. They do not independently authenticate who recorded them. Run `npm run verify:submission` on public main to check GitHub, SonarCloud and deployed assets.

[The earlier rehearsal](deferral.json) stopped after two polls per repository. The planner lacked approval context and declined the attempt. The operator stopped that worker, fixed the handoff in [#25](https://github.com/Manav9547/nightops/pull/25) and started Night 06 with a separate ledger. No rehearsal time is included.
