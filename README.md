# NightOps

[![GitHub Actions](https://github.com/Manav9547/nightops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Manav9547/nightops/actions/workflows/ci.yml) [![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=Manav9547_nightops&metric=alert_status)](https://sonarcloud.io/dashboard?id=Manav9547_nightops&branch=main) · [MIT license](LICENSE) · [Recovery trace](runs/unplug-01/terminal.jsonl) · [Operating guide](docs/operations.md)

**NightOps monitors public GitHub repositories and turns a supported finding into a tested draft for human review.** Add a repository, inspect its test plan and follow Omega and Tirion from diagnosis to a one-file diff.

[Connect a GitHub repository](https://manav9547.github.io/nightops/console/#repositories) · [Replay the external repair](https://manav9547.github.io/nightops/console/#external) · [Watch the demo](https://manav9547.github.io/nightops/#demo)

## Five repositories, two repairs and a deliberate crash

[Explore the report](https://manav9547.github.io/nightops/console/#morning) · [Read the 652 receipts](runs/night-07/events.jsonl) · [Inspect the pinned worker](https://github.com/Manav9547/nightops/tree/5045c1af98e1f6b1a2de651acaeff47a28263d8b)

**Zinc became “z”.** A company matcher stripped the letters “inc” from inside a word. A separate country-ranking tool could return 1.01 on a scale capped at 1. Neither bug triggered a local Sonar finding. Targeted regression tests exposed both.

On December 21, 2026, NightOps ran unattended from **08:18:00 to 16:18:10 IST**. One scheduler boot, five repositories, 96 five-minute slots each. All **480 polls returned**. The worker checked repair eligibility throughout the eight hours on three approved repositories. Each had one pinned incident slot. AIOps-Guardian was read-only and NightOps replayed its existing HTTP draft.

| Result | Independent checks | Review |
| --- | --- | --- |
| GlobalLaunchAI bounded inverted scores | 2 failures before, 0 of 8 after | [Draft #1](https://github.com/Manav9547/GlobalLaunchAI/pull/1/files) |
| DALL-NEXUS preserved names ending inside suffixes | 2 failures before, 0 of 7 after | [Draft #1](https://github.com/Manav9547/DALL-NEXUS/pull/1/files) |
| Company Brain simplified identical branches **after the shift** | 4 checks preserved redacted output. Local S3923 count fell from 1 to 0. [Cloud passed](https://sonarcloud.io/dashboard?id=Manav9547_company-brain&pullRequest=3) | [Draft #3](https://github.com/Manav9547/company-brain/pull/3/files) |

**What survived two process kills?** The supervisor deliberately killed the GlobalLaunchAI subprocess after verification and again after GitHub accepted the draft, before local acknowledgment. Both restarts restored the same Omega execution and candidate digest. The publisher reconciled the saved intent with one existing draft. Both functional patches passed eight later rechecks apiece. No runtime repair was merged.

**What failed?** An overlong Company Brain plan (308 characters against a 300-character limit) blocked four job starts. Each restored the same answer. [PR #33](https://github.com/Manav9547/nightops/pull/33) added one bounded correction that must retain the exact ticket. The [separate follow-up](runs/night-07-followup/) revalidated the issue and opened the third draft. It is excluded from shift totals.

**Coverage.** NightOps and Company Brain had revision-matched Cloud analyses. Three projects had no Cloud connection. The new Python checks exercised selected functions or statements inside offline containers. Phonetic encoders were stubbed for the suffix test. Local Sonar rescans covered each changed file. End-to-end application behavior remains for human review.

## Previous overnight shift

[Explore the morning report](https://manav9547.github.io/nightops/console/#morning) · [Watch the narrated demo](https://manav9547.github.io/nightops/#demo) · [Audit 302 receipts](runs/night-06/)

On December 20–21, one worker monitored **NightOps and Company Brain for 8 hours and 10 seconds**. It opened [Company Brain draft #2](https://github.com/Manav9547/company-brain/pull/2/files) after both versions passed 63 tests and the production build. No runtime repair was merged.

| Evidence | Result |
| --- | --- |
| Schedule | 18:46:41 to 02:46:51 IST, one boot, 96 five-minute slots per repository |
| Availability | 174 returned profiles out of 192 attempts. Nine failed requests per repository. |
| SonarQube Cloud | 168 revision matches and six unconfirmed lookups. Each repository had one distinct main analysis. |
| NightOps | Seven isolated replays of [draft #14](https://github.com/Manav9547/nightops/pull/14). Its base is older than current main. |
| Company Brain | One new unmerged draft. Its head passed [SonarCloud](https://sonarcloud.io/dashboard?id=Manav9547_company-brain&pullRequest=2) with zero new issues. No Actions workflow ran there. |

### How one finding became a draft

Company Brain has a Vite frontend inside a larger repository. SonarQube flagged two sorts. The first had already been addressed in [draft #1](https://github.com/Manav9547/company-brain/pull/1/files). The worker excluded it and checked the remaining field against the project's TypeScript types.

During the [rehearsal](runs/night-06/deferral.json), the planner lacked evidence of operator approval and deferred. [The fix](https://github.com/Manav9547/nightops/pull/25) passed the checked repository and commit to both reviewers. The full shift started with a new ledger. Omega handed the plan to a skeptic who could veto the attempt. Tirion proposed a comparator on line 76. After offline checks, NightOps rescanned the actual draft head. One local finding remained, down from two. The drafts target the same unmodified base.

[Read the earlier retry trace](runs/external-01/) · [Check the overnight patch](runs/night-06/change.json) · [Read the morning handover](runs/night-06/handover.json)

### When green checks miss a bug

**A booking worked once. Its retry returned 409.** Both requests contained the same key, `Zürich`. The HTTP handler decoded each chunk separately, so a network split inside `ü` corrupted the stored key. CI and SonarQube were green. A regression probe in the sample app reproduced it and Tirion proposed one line. [Draft #14](https://github.com/Manav9547/nightops/pull/14/files) passed GitHub Actions and SonarCloud on its original head.

## Mission control

[Explore the interactive replay](https://manav9547.github.io/nightops/console/) or start the local control room from a clean clone with Node 24.24.0 and Git.

```sh
npm ci --ignore-scripts
npm run dashboard
```

Open **http://127.0.0.1:4317**. The first launch installs the web dependencies and builds the client. For subsequent launches use `node src/dashboard.ts` until the UI changes.

- **Run scan** checks real GitHub, SonarQube and the local booking contract in dry-run mode. **Start shift** also offers a seven-hour watch and a single live Tirion review. Live reviews and external repairs use model quota and require a configured Tirion CLI.
- **Recovery lab** runs the controlled booking regression. Click **Interrupt process** when the checkpoint appears, then **Resume at Inspector**. Keep the server running until recovery finishes.
- Select a character to inspect its receipts. Search or pause the activity feed, inspect individual events or download JSONL. The browser remembers recent jobs for this page session. Refresh reconnects to the server’s current job.
- **Repositories** keeps a watchlist of up to eight public projects. Pages offers live public inspection and a recorded repair. The local runner can verify selected findings in supported npm packages. Draft publication requires an explicit single-repository opt-in. [Set up local SonarQube and review limits](docs/operations.md#external-repositories).

Tirion implemented the scheduler, the Omega decision workflow, SonarCloud verification, repair policies, the console server, ledger notifications, discovery, npm sandbox, syntax checks, repair log and evidence checker. Codex built the fleet integration, public proof checks and React interface using shadcn/ui patterns and Radix primitives, and integrated the provider clients, repair workflow, publisher and operator controls.

## Earlier read-only shift

The [eight-hour watch](runs/night-04/) ran unattended from 23:37:05 IST on December 19 to 07:37:15 IST on December 20, 2026. It observed [b4b138d](https://github.com/Manav9547/nightops/commit/b4b138dfc00da2c9838fef9feded24e34264fb24) in read-only mode. [Inspect the timeline](https://manav9547.github.io/nightops/watch.html) or [download the original JSONL](https://manav9547.github.io/nightops/watch.jsonl).

| What the worker checked | Recorded result |
| --- | --- |
| GitHub Actions and Sonar | 177 complete scans, each checking the [same passing analysis](https://sonarcloud.io/api/qualitygates/project_status?analysisId=4a137ac6-3a33-4d41-b091-b32c2229ed84) |
| Availability | 16 failed polls, automatic recovery, longest gap 458.128 seconds |
| Reservation contract | 17 passes |
| Continuity | 398 receipts, no resume or intervention, zero new incidents |

The booking draft came from [night-02](runs/night-02/events.jsonl#L7-L22), a separate write-enabled run. The sample defect was identified during development. The worker independently detected it with the new diagnostic, reproduced it twice, generated the patch and verified it before publication. [The original draft head](https://github.com/Manav9547/nightops/commit/4df41a5504dfd9461d5eeb99d53095f5fb491711) is deliberately unmerged. Recheck against current main before considering any merge.

Hibernation interrupted night-02 after the PR checks. A reboot interrupted [night-03](runs/night-03/events.jsonl). Neither contributes time to night-04. The controlled [crash test](#pull-the-plug) uses a separate boundary error in a disposable service copy.

### Earlier six-hour run

[Download the demo](https://manav9547.github.io/nightops/NightOps.mp4) · [Morning handover](runs/night-01/morning.md) · [173 event receipts](runs/night-01/events.jsonl) · [Verify the export](docs/operations.md#verify-the-handover)

On 19 December 2026, NightOps monitored [8e4f406](https://github.com/Manav9547/nightops/commit/8e4f406f6ad05403f536bc23d16dcbd6afdc92d4) from 03:43:58 to 09:58:58 IST. Publication was disabled. The live run passed the local continuity and checksum audit.

| Observation | Result |
| --- | --- |
| GitHub Actions | 74 of 75 polls completed, all 74 green |
| Availability | One TypeError at 09:14 IST, followed by a successful scan. Longest gap 599.851 seconds |
| Reservation contract | 13 checks passed |
| SonarQube Cloud | Before import, all 74 completed scans returned HTTP 404 for Sonar |
| Live repairs | Zero incidents observed, zero PRs opened |
| Separate lab | One Tirion proposal survived process termination and passed Docker verification |

### After Sonar import

At 13:06 IST a [separate live scan](runs/sonar-01.jsonl) of [21bf514](https://github.com/Manav9547/nightops/commit/21bf51490ff6dbd3df9e91cdc0c62005e3ab989a) found a green CI run, a [passing quality gate](https://sonarcloud.io/api/qualitygates/project_status?analysisId=cb727b53-edb5-444a-8406-bcae59da37ff) and zero open findings. Two Tirion advisers reviewed the result. NightOps stayed in read-only mode. The [snapshot](runs/sonar-01.json) records the analysis ID. This check is separate from the six-hour evidence.

## Judge quick start

Use **Node 24.24.0**. These local checks work without credentials.

```sh
npm ci --ignore-scripts
npm run check
npm run verify:contracts
npm run verify:fleet
npm run lab -- run --case boundary
npm run test:recovery
```

In a full Git clone, `npm run verify:build` checks the merge parents and 16 integrated file hashes against [six Tirion session receipts](runs/build-receipts.json). The session IDs, prompts, raw response digests and pre-review hashes are locally recorded and unsigned. Git verifies the reviewed files. [Replay the Python checks](docs/operations.md#python-regression-checks-and-night-07) with Docker and GitHub CLI access.

Run `node lab/transport-oracle.ts` on main. The outstanding defect returns `"retry":409` and `"same":false`. The [draft CI job](https://github.com/Manav9547/nightops/actions/runs/50498281359) requires a 200 replay with the same reservation and one write.

Run `npm run verify:submission` from a clean checkout of current main with internet access. It checks public CI, Sonar, the license, continuity, each scan’s matching analysis receipt and deployed files. It also fetches the draft source at the recorded commit and compares its SHA-256 digest to the Tirion proposal and Docker verification. No tokens are required.

On **PowerShell**, use `node lab/run.ts run --case boundary`. Look for two reproductions of the same failed test followed by `restored: true`.

## Pull the plug

```sh
node lab/recover.ts --run-id demo --stop-after Engineer
```

Wait for `INTERRUPT HERE`, press **Ctrl+C**, then resume the same run.

```sh
node lab/recover.ts --run-id demo --resume
```

The default demo restores a known-good sample as a controlled test. Omega checkpoints and the SQLite ledger preserve completed work across interruption. Use a fresh run ID for another completed demo.

For a real proposal, add **`--tirion` to both commands**. Sign in to Tirion and build the Docker verifier at the current revision first.

```sh
docker build --build-arg REVISION=$(git rev-parse HEAD) -t nightops-runner:local .
```

Both lab paths keep changes local. On the [recorded run](runs/unplug-01/events.jsonl), Inspector received the same `1106924fde59…` digest that Engineer saved before the process was killed.

## Overnight observation

```sh
npm run doctor
node src/cli.ts shift --mode dry-run --once
node src/cli.ts shift --mode live --duration 28810s --interval 150s --run-id night01
```

`doctor` checks Git, Docker, Tirion and provider access. It exits nonzero when a required service is unavailable. The live command runs two Tirion advisory agents inside Omega. Publication requires a separate `--write` flag and scoped credentials. See [setup and permissions](docs/operations.md).

Open `.nightops/live/night01/report/index.html` for the timeline and review queue. The same directory contains `morning.md`, `events.jsonl`, `summary.json`, and `manifest.json`. The run ledger is `.nightops/live/night01/run.sqlite`. The recovery demo exports to `.nightops/lab/demo/report/` on completion.

```sh
node src/cli.ts audit --mode live --run-id night01
```

**Audit checks continuity and checksums only.** It does not establish a passing Sonar quality gate or a successful repair.

## Architecture

```mermaid
flowchart TD
  P[GitHub Actions / SonarCloud] --> S[Sentinel: observe]
  S --> D[Detective: reproduce]
  D --> E[Engineer: candidate]
  E --> I[Inspector: policy + Docker verifier]
  I --> R[Reporter: morning handover]
  O[Omega workflow + Tirion advisory reviews] -. coordinates .-> D
  O -. coordinates .-> R
  L[(SQLite receipts + checkpoints)] <--> O
  R --> H[HTML / Markdown / JSON evidence]
```

Five role tools handle the evidence. Two model-backed reviewers assess diagnosis and handover. Deterministic checks control every publication decision.

## Evidence and boundaries

- [Clean CI build at the first runtime revision](https://github.com/Manav9547/nightops/actions/runs/50399031309) · [Tests and recovery instructions](docs/operations.md)
- [Recorded Tirion and Docker lab](runs/unplug-01/morning.md) · [Process transcript](runs/unplug-01/terminal.jsonl)
- The worker supports a [bounded set of 16 JS and TS repair rules](src/rule-book.ts), [three opt-in Python contracts](src/contract-policy.ts) and dedicated sample-service probes. Unsupported findings go to human review. [Schedule a multi-repository shift](docs/operations.md#eight-hour-multi-repository-shift). NightOps never merges runtime repairs or deploys them.

## Credits

**Tirion** was the primary author of the scaffold, rooms, Omega team, Docker verifier, policy, report, and auditor, with tests. **Codex** handled integration, orchestration, testing, fixes, and PRs.

[AIOps-Guardian](https://github.com/Manav9547/AIOps-Guardian) inspired the separation of service and supervisor. NightOps has its own implementation, scenarios and evidence. See [Tirion’s evidence verifier build](runs/tirion-14.json), [Tirion session outcomes](runs/development.json) and [an excerpt from the scaffold run](runs/tirion-foundation.txt).
