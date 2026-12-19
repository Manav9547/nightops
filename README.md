# NightOps

[![GitHub Actions](https://github.com/Manav9547/nightops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Manav9547/nightops/actions/workflows/ci.yml) [![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=Manav9547_nightops&metric=alert_status)](https://sonarcloud.io/dashboard?id=Manav9547_nightops&branch=main) · [MIT license](LICENSE) · [Recovery trace](runs/unplug-01/terminal.jsonl) · [Operating guide](docs/operations.md)

**Which failed checks can I safely review this morning?** NightOps watches a TypeScript service, reproduces a failure twice and asks Tirion for one small fix. Omega keeps the investigation moving across process restarts. A deterministic verifier checks the candidate before a draft PR can be opened.

The sample is a room reservation service. Two people can reserve the same room back to back. A single extra equals sign makes the second booking fail. The lab introduces that bug in a disposable copy and leaves the checkout clean.

[Watch the 1m 50s demo](https://manav9547.github.io/nightops/#demo) · [Current main gate](https://sonarcloud.io/dashboard?id=Manav9547_nightops&branch=main) · [Interactive handover](https://manav9547.github.io/nightops/night.html)

## Mission control

[Explore the interactive replay](https://manav9547.github.io/nightops/console/) or start the local control room from a clean clone with Node 24.24.0 and Git.

```sh
npm ci --ignore-scripts
npm run dashboard
```

Open **http://127.0.0.1:4317**. The first launch installs the web dependencies and builds the client. For subsequent launches use `node src/dashboard.ts` until the UI changes.

- **Run scan** checks real GitHub, SonarQube and the local booking contract in dry-run mode. **Start shift** also offers a seven-hour watch and a single live Tirion review. Only the live review uses model quota and requires a configured Tirion CLI.
- **Recovery lab** runs the controlled booking regression. Click **Interrupt process** when the checkpoint appears, then **Resume at Inspector**. Keep the server running until recovery finishes.
- Select a character to inspect its receipts. Search or pause the activity feed, inspect individual events or download JSONL. The browser remembers recent jobs for this page session. Refresh reconnects to the server’s current job.
- The local server accepts only loopback controls and never enables PR publication. GitHub Pages offers recorded replays only. The initial view shows the archived post-import run until a new job starts.

Tirion implemented the console server and ledger notifications. Codex built the React interface using shadcn/ui patterns and Radix primitives, and integrated and tested the controls.

## Recorded night shift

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

Use **Node 24.24.0**. The first four commands work without credentials.

```sh
npm ci
npm run check
npm run lab -- run --case boundary
npm run test:recovery
```

Run `npm run verify:submission` from a current clone with internet access. It checks the live gate against the main commit, CI, public MIT license, local overnight evidence and deployed demo files. No tokens are required.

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
node src/cli.ts shift --mode live --duration 7h --interval 5m --run-id night01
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

- [Clean CI build at the runtime revision](https://github.com/Manav9547/nightops/actions/runs/50399031309) · [Tests and recovery instructions](docs/operations.md)
- [Recorded Tirion and Docker lab](runs/unplug-01/morning.md) · [Process transcript](runs/unplug-01/terminal.jsonl)
- Automatic repairs cover reproducible reservation regressions or a [split UTF-8 retry failure](docs/operations.md#transport-diagnostics). Each policy permits a change to one specific source file. Sonar issues are collected for human triage. No automatic repair merges or production deployment.

## Credits

**Tirion** was the primary author of the scaffold, rooms, Omega team, Docker verifier, policy, report, and auditor, with tests. **Codex** handled integration, orchestration, testing, fixes, and PRs.

[AIOps-Guardian](https://github.com/Manav9547/AIOps-Guardian) inspired the separation of service and supervisor. NightOps has its own implementation, scenarios and evidence. See [Tirion session outcomes](runs/development.json) and [an excerpt from the scaffold run](runs/tirion-foundation.txt).
