# NightOps

[![GitHub Actions](https://github.com/Manav9547/nightops/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/Manav9547/nightops/actions/workflows/ci.yml) [![Quality Gate](https://sonarcloud.io/api/project_badges/measure?project=Manav9547_nightops&metric=alert_status)](https://sonarcloud.io/dashboard?id=Manav9547_nightops&branch=main) · [MIT license](LICENSE) · [Recovery trace](runs/unplug-01/terminal.jsonl) · [Operating guide](docs/operations.md)

**NightOps is an overnight team of Omega agents that turns failing checks and SonarQube findings into tested draft pull requests, and tells you each morning what it fixed, what it refused and why.** Every code change is written by Tirion, verified in an isolated container, rescanned by SonarQube and published only as an unmerged draft. Humans decide what merges.

**The chore:** a backlog of SonarQube findings and quiet regressions that nobody has time to triage. **The morning result:** a short review queue with links to exact diffs, before/after test counts and the Sonar verdict for each one.

| Run | What happened | Evidence |
| --- | --- | --- |
| night-07 · 5 repos, 8 hours | 480 of 480 polls answered. Two functional drafts passed 15 focused checks. Two deliberate process kills produced no duplicate draft. One repository was blocked and reported honestly. | [**Morning report**](runs/night-07/) · [652 receipts](runs/night-07/events.jsonl) · [Interactive replay](https://manav9547.github.io/nightops/console/#morning) |
| night-06 · 2 repos, 8 hours | SonarQube rule S2871 found in Company Brain. Tirion fixed it. 63 tests and a production build passed before and after. | [Draft #2](https://github.com/Manav9547/company-brain/pull/2/files) · [SonarCloud PR gate](https://sonarcloud.io/dashboard?id=Manav9547_company-brain&pullRequest=2) |
| After night-07 | A separate retry removed a redundant condition (S3923) in Company Brain. Excluded from shift totals. | [Draft #3](https://github.com/Manav9547/company-brain/pull/3/files) · [SonarCloud PR gate](https://sonarcloud.io/dashboard?id=Manav9547_company-brain&pullRequest=3) |

[Watch the 3-minute demo](https://manav9547.github.io/nightops/#demo) · [Pull the plug yourself](#pull-the-plug-yourself-one-minute) · [Judge quick start](#judge-quick-start) · [Connect a repository](https://manav9547.github.io/nightops/console/#repositories)

## For judges · where each criterion is answered

| Criterion | Evidence you can open or run |
| --- | --- |
| **Tirion and SonarQube** | Tirion built the scaffold, Omega workflows, scheduler, repair policies, Docker verifier, Sonar integration and tests across [31 recorded sessions](runs/tirion-sessions.json) (30 completed, 182 tool calls, every session in `fail-on-ask` mode with no approval bypass), each linked to its development PR. The [quality gate on main passes](https://sonarcloud.io/dashboard?id=Manav9547_nightops&branch=main) with about 24,500 lines of code and zero bugs, vulnerabilities, code smells or open hotspots. SonarQube found [19 issues in this repository](https://sonarcloud.io/project/issues?id=Manav9547_nightops&resolved=true) that were then fixed. At runtime, Sonar findings are the agents' work queue. |
| **Omega** | Nine roles with one job each ([table below](#the-team)). Each Omega node checkpoints to SQLite, and a restarted process skips completed nodes. The [eight-hour night-07 log](runs/night-07/events.jsonl) has timestamped receipts and a [readable morning report](runs/night-07/) generated from them. Run `npm run plug` to test recovery yourself. |
| **Working together** | Omega agents hand every code change to Tirion. The Omega Planner and Skeptic call their model through Tirion. Tirion's Engineer edit must pass isolated tests and a local SonarQube rescan with no new findings before the Publisher may open a draft. Reviewers then recheck each draft, and its SonarCloud PR gate where the repository has one. Both night-07 drafts [passed SonarCloud](runs/night-07-cloud/) when their repositories were connected after the shift. NightOps never merges. |
| **Would a team leave it running?** | It only writes when a repository has an explicit, file-scoped grant. It records the intent to publish in SQLite before the GitHub call, so a crash cannot create a duplicate. It stops instead of looping: night-07 blocked Company Brain four times and [said so](runs/night-07/#what-went-wrong-and-what-changed-after). |
| **Demo** | [2 min 58 s narrated video](https://manav9547.github.io/nightops/#demo): the Sonar finding, Tirion's patch, the passing gate and, at 2:01, a [recorded Ctrl+C and resume](runs/plug-01/). |

## The team

| Role | Runs as | Job | Hands to |
| --- | --- | --- | --- |
| **Sentinel** | Omega tool step | Polls GitHub Actions and SonarQube Cloud for each repository every five minutes | Detective, or Reviewer for an existing draft |
| **Detective** | Omega tool step | Reproduces the failure twice in an offline container and records the failing checks | Planner |
| **Planner** | Omega agent, model via Tirion | Picks one supported finding and writes a 300-character verification plan as strict JSON | Guard |
| **Guard** | Omega tool step | Rejects any plan that names an unknown ticket, changes the candidate list or breaks the schema | Skeptic |
| **Skeptic** | Omega agent, model via Tirion | Reviews the plan adversarially and can veto it. It cannot authorize a repair. | Engineer |
| **Engineer** | Tirion | Proposes the smallest edit inside the pinned file and allowed fix pattern | Inspector |
| **Inspector** | Docker and local SonarQube | Runs the tests before and after, then rescans the changed file. Any new finding blocks publication. | Publisher |
| **Publisher** | GitHub | Saves the publication intent, then opens or reconciles one draft PR. It never merges. | Reviewer |
| **Reviewer and Reporter** | Worker | Recheck drafts and their SonarCloud gates through the night, then write the morning report | You |

## Pull the plug yourself (one minute)

```sh
npm ci --ignore-scripts
npm run plug
```

Each role pauses for four seconds. **Press Ctrl+C whenever you like**, then run `npm run plug` again. The second process finds the saved Omega checkpoint, lists the roles it restored without running them again, finishes the job and prints a check:

```text
Found saved Omega checkpoint for judge; resuming instead of starting over
Restored without re-running: Sentinel, Detective
Pull-the-plug proof · 2 process starts · each role executed once: Sentinel 1, Detective 1, Engineer 1, Inspector 1, Reporter 1
Engineer saved 1106924fde59 · Inspector verified 1106924fde59
PASS no completed step was repeated
```

A role you interrupt mid-step had not finished, so it runs again. On Windows, npm may ask `Terminate batch job (Y/N)?` after Ctrl+C. Answer `Y`. Use `npm run plug -- --run-id <new name>` for another attempt. This uses the controlled booking sample and needs no accounts. It has been tested with real Ctrl+C on Windows and Linux with Node 22.18.0 and on Linux with Node 24.24.0. [See a recorded session](runs/plug-01/). To use a real Tirion proposal and Docker verification, see [Pull the plug](#pull-the-plug).

## Night-06 · How Sonar and Tirion fixed a sort

1. **SonarQube found two sorts without comparators** in Company Brain’s `KnowledgeExplorerPage.tsx` (TypeScript rule `S2871`). NightOps skipped the one covered by [draft #1](https://github.com/Manav9547/company-brain/pull/1/files) and confirmed that line 76 sorted strings.
2. **Omega coordinated the review.** In [rehearsal](runs/night-06/deferral.json), the planner deferred because it could not see the operator’s approval. [PR #25](https://github.com/Manav9547/nightops/pull/25) supplied the approved repository and revision to both reviewers. The overnight run started with a fresh ledger.
3. **Tirion changed `.sort()` to `.sort((a, b) => a.localeCompare(b))`.** The original and patched versions each passed 63 tests and a production build in isolated Docker containers. NightOps opened [Company Brain draft #2](https://github.com/Manav9547/company-brain/pull/2/files).
4. **Two checks answered different questions.** A local SonarQube rescan of the published commit confirmed the selected finding was gone, reducing the local finding count from two to one. [SonarCloud passed the PR](https://sonarcloud.io/dashboard?id=Manav9547_company-brain&pullRequest=2) with zero new issues. Both drafts target the same unchanged base.

The [overnight run](runs/night-06/handover.json) lasted from 18:46:41 to 02:46:51 IST on December 20–21, 2026. Of 192 scheduled polls, 174 returned profiles and 168 matched a Cloud analysis to the expected commit. The [302 receipts](runs/night-06/events.jsonl) include 18 failed polls and six unconfirmed Cloud lookups.

## Could NightOps pass someone else’s tests?

I chose three historical bugs in [more-itertools](https://github.com/more-itertools/more-itertools). Omega ran the maintainers’ regression tests against the earlier source. Tirion started with one failing example per affected definition. I supplied no bug-specific tests or fix patterns. The challenge kept the maintainers’ patches out of the prompts.

**The first exception patch passed local SonarQube but failed two withheld tests.** I added one correction step that returned the remaining failures to Tirion. The new edit passed all 918 tests. The other two cases passed 931 and 935 tests on their first proposals. Both matched the maintainers’ Python syntax trees. The exception fix differed.

These were local replays after the shifts. No upstream PRs were opened. [Compare the edits](https://manav9547.github.io/nightops/#challenge) · [Run the three cases without a model account](runs/replay-01/#reproduce-a-result)

## Night-07 · Tests caught what Sonar missed

**Zinc became “z”.** The DALL-NEXUS matcher treated “inc” inside a word as a corporate suffix. GlobalLaunchAI could return 1.01 on a scale capped at 1. Neither bug triggered a local Sonar finding.

Before the shift, I wrote the [contract tests](lab/contracts.py) and defined the [allowed fix patterns](src/contract-policy.ts) with Tirion and Codex. For Zinc, I required a word boundary before a suffix. For scoring, I required the normalized value to stay between 0 and 1 before inversion. NightOps reproduced the failures, asked Tirion for an edit within those constraints and verified the result.

On December 21, 2026, [NightOps](https://github.com/Manav9547/nightops/tree/5045c1af98e1f6b1a2de651acaeff47a28263d8b) ran unattended from **08:18:00 to 16:18:10 IST**. One scheduler boot, five repositories, 96 five-minute slots each. All **480 polls returned**. The worker checked repair eligibility throughout the eight hours on three approved repositories. Each had one pinned incident slot. AIOps-Guardian was read-only and NightOps replayed its existing HTTP draft.

| Result | Independent checks | Review |
| --- | --- | --- |
| GlobalLaunchAI bounded inverted scores | 2 failures before, 0 of 8 after | [Draft #1](https://github.com/Manav9547/GlobalLaunchAI/pull/1/files) |
| DALL-NEXUS preserved names ending inside suffixes | 2 failures before, 0 of 7 after | [Draft #1](https://github.com/Manav9547/DALL-NEXUS/pull/1/files) |
| Company Brain simplified identical branches **after the shift** | 4 checks preserved redacted output. Local S3923 count fell from 1 to 0. [Cloud passed](https://sonarcloud.io/dashboard?id=Manav9547_company-brain&pullRequest=3) | [Draft #3](https://github.com/Manav9547/company-brain/pull/3/files) |

**What survived two process kills?** The supervisor deliberately killed the GlobalLaunchAI subprocess after verification and again after GitHub accepted the draft, before local acknowledgment. Both restarts restored the same Omega execution and candidate digest. The publisher reconciled the saved intent with one existing draft. Both functional patches passed eight later rechecks apiece. No runtime repair was merged.

**What failed?** An overlong Company Brain plan (308 characters against a 300-character limit) blocked four job starts. Each restored the same answer. [PR #33](https://github.com/Manav9547/nightops/pull/33) added one bounded correction that must retain the exact ticket. The [separate follow-up](runs/night-07-followup/) revalidated the issue and opened the third draft. It is excluded from shift totals.

**Coverage.** NightOps and Company Brain had revision-matched Cloud analyses. Three projects had no Cloud connection during the shift. On December 23, the owner connected GlobalLaunchAI and DALL-NEXUS, and [SonarCloud passed both drafts](runs/night-07-cloud/) at their published commits with zero new issues. The new Python checks exercised selected functions or statements inside offline containers. Phonetic encoders were stubbed for the suffix test. Local Sonar rescans covered each changed file. End-to-end application behavior remains for human review.

### An earlier booking bug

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
npm run morning
```

`npm run morning` regenerates the [night-07 morning report](runs/night-07/) from its receipts and fails if the committed copy differs.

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
  F["Fleet configuration and pinned permissions"] --> S["Scheduler · one lane per repository"]
  S --> P["Omega Sentinel · poll GitHub and SonarQube Cloud"]
  P --> M["Monitor existing drafts and replay registered probes"]
  P --> T["TypeScript or JavaScript · match local and Cloud findings"]
  P --> C["Python · reproduce an approved contract in Docker"]
  T --> G{"Pinned scope and no duplicate?"}
  C --> G
  G -->|No| H["Morning report and JSONL receipts"]
  G -->|Yes| O["Omega · Planner, Guard and Skeptic"]
  O -->|Defer or veto| H
  O -->|Proceed| E["Tirion · propose a bounded edit"]
  E --> I{"Policy, isolated tests and local Sonar rescan pass?"}
  I -->|No| H
  I -->|Yes| W{"Authorization and revision still valid?"}
  W -->|Changed| H
  W -->|Valid| D["Publish or reconcile one GitHub draft"]
  D --> R["Check the published file and available remote gates"]
  R --> H
  D --> A["Human review"]
  M --> H
  L[("SQLite checkpoints and publication intent")] <--> O
  L <--> D
```

The scheduler polls each repository independently every five minutes. The [npm fleet](fleet.json) and [Python fleet](fleet-contracts.json) run separately. Omega coordinates the reviewers and repair steps. The host checks every proposed edit and records publication intent in SQLite before creating a draft. A restarted worker checks GitHub for the same incident before writing again.

## Evidence and boundaries

- [Demo transcript](docs/transcript.md) · [Tirion verifier build](runs/tirion-14.json) · [Session outcomes](runs/development.json) · [Scaffold excerpt](runs/tirion-foundation.txt)
- [Clean CI build at the first runtime revision](https://github.com/Manav9547/nightops/actions/runs/50399031309) · [Tests and recovery instructions](docs/operations.md)
- [Recorded Tirion and Docker lab](runs/unplug-01/morning.md) · [Process transcript](runs/unplug-01/terminal.jsonl)
- The worker supports [16 JS and TS repair rules](src/rule-book.ts), [three opt-in Python contracts](src/contract-policy.ts) and dedicated sample-service probes. Unsupported findings go to human review. [Schedule a multi-repository shift](docs/operations.md#eight-hour-multi-repository-shift). NightOps never merges runtime repairs or deploys them.

## Credits

**Tirion** was the primary builder for the scaffold, booking service, Omega workflows, scheduler, repair policies, Docker verifier, Sonar integration, reporting and tests. **OpenAI Codex** helped integrate the multi-repository worker, GitHub publisher and React dashboard, using shadcn/ui patterns and Radix primitives. It also assisted with review, testing, fixes, development PRs and demo production. Tirion used the OpenAI Codex provider. **Claude Code** (Claude Opus) handled the final-day work after Tirion's provider quota ran out: the paced pull-the-plug command, the receipt-generated night-07 morning report, the Tirion session ledger, the plug-test segment of the demo and this README. **Kokoro** generated the demo narration locally using the `af_heart` voice via [kokoro-onnx](https://github.com/thewh1teagle/kokoro-onnx). [AIOps-Guardian](https://github.com/Manav9547/AIOps-Guardian) inspired the separation of service and supervisor. NightOps has its own implementation, scenarios and evidence.
