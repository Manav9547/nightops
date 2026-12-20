# Operator guide

## Install and check

Use a clean Git clone of this repo. Put the native Git, Docker and Tirion executables on trusted absolute PATH entries outside the checkout and node_modules. Install the Node version in `.nvmrc`, run `npm ci`, then `npm run check`. TypeScript runs directly from source. The build also compiles it into `dist/`. Node provides SQLite.

| Command | What it checks |
| --- | --- |
| `npm run check` | Biome, strict TypeScript, build, 69 tests (55 at the overnight revision) |
| `npm run verify:submission` | Public main checks, overnight evidence, license and Pages files |
| `npm run test:integration` | SQLite transactions and an independent reservation oracle |
| `npm run test:smoke` | Loopback HTTP endpoints, validation and competing reservations |
| `npm run test:load` | Two clients against a private service for 30 seconds, asserts availability p95 below 500 ms |
| `npm run test:recovery` | Kills two child processes at different handoffs and resumes their SQLite journals |
| `node lab/run.ts reset` | Explains the fresh database and temporary directory used per case |
| `node lab/run.ts run --case boundary` | Mutates a copy, requires matching failures, then reruns the clean version |
| `node examples/rooms/src/http.ts` | Serves the example at 127.0.0.1 on port 3000. Set PORT and ROOMS_DB to override. |

The fixture seeds R01 between 09:00 and 10:00 UTC on 19 December 2026. Try `GET /availability?room=R01&start=2026-12-19T10:00:00Z&end=2026-12-19T11:00:00Z`. Create a booking by posting JSON to `/reservations` with room, start, end, capacity and idempotencyKey. See [the HTTP test](../tests/smoke.test.ts).

## Models and credentials

1. Install [Tirion CLI](https://github.com/tirioncode/tirion). Run `tirion auth login --setup` with a supported provider, then `tirion auth status`. This build used 0.5.0.983 with a ChatGPT sign-in. The model provider may charge for use. Never commit its profile.
2. Check a noninteractive turn with `tirion --mode ask --prompt "Reply OK without using tools" --format result-json --prompt-permission-mode fail-on-ask`. Expect a completed result with zero tool calls. The worker launches Tirion from an empty directory and accepts one exact replacement. It does not grant shell access or provide GitHub credentials.
3. Omega 1.5.0 is installed through the lockfile. The two advisory agents use the Tirion CLI as a model provider. The workflow, tool registry, runtime, checkpoints and resume mechanism come from Omega. No second model subscription is needed.
4. Use the shell environment for the names in [the example](../.env.example). The CLI does not load dotenv files. Public reads can work without tokens. For authenticated use, supply a read-only `GITHUB_READ_TOKEN` scoped to contents, Actions, checks and PRs. Supply a separate `SONAR_TOKEN` with project browse access when needed. The Sonar API host is sonarcloud.io.
5. Check the GitHub repository import in SonarQube Cloud and copy the public project key from project information. The repo pins `Manav9547_nightops`. A different key requires a reviewed change to the validator, config and tests. Keep the event gate unchanged. Use one analysis method, the automatic GitHub integration. Confirm both the main revision and the PR revision independently.

## Read-only shift

Run `node src/cli.ts shift --mode live --duration 7h --interval 5m --run-id night01` in a clean, fixed checkout. Use a different ID for every shift. Verify the host will remain awake. The default is one observation in dry-run mode. A dry run uses real providers and controlled model responses. Live observation polls real providers and invokes Tirion for changed evidence, with a 20-call cap on advisory requests. Cached reviews avoid spending tokens on identical inputs. The team runs a local contract check every 30 minutes.

Each poll has an Omega execution ID. GitHub observations and Sonar availability are separate receipts. A completed scan means a current Actions result was read. A Sonar outage remains visible and blocks writes. An unchanged snapshot does not trigger a new repair. Anonymous GitHub API quotas are shared by network address.

To pause between checks create `.nightops/PAUSE`. The scheduler stops at the next control check. Remove the file before a new shift. For a crashed run, use `node src/cli.ts resume --mode live --run-id night01` with the original revision and config. A SQLite lease excludes another worker sharing that state root. Keep one checkout per active target and do not run another publisher from a separate clone.

## Write gate

The supported target is the pinned repository and its main push workflow. Pull request text never supplies instructions. Only enable `--write` after reviewing the checkout, checking the project integration and building the Docker verifier from that exact revision. The reservation publisher requires a separate repository-scoped `GITHUB_PUBLISH_TOKEN` with contents and PR writes and no workflow administration. Tokens are separated at the worker subprocess boundary. The controller and publisher share a trusted process. Use a dedicated host.

For the reservation workflow, only a current, reproducible Actions failure can trigger a candidate. The current implementation correlates failures at workflow level, so check the original job log during review. A missing or stale Sonar verdict blocks writing. A rejected candidate stays local. The worker can only replace a unique substring of `examples/rooms/src/rooms.ts`. Static checks bound the diff to 100 added plus deleted lines and restrict imports. This lexical check cannot prove safety. The verifier streams code to a non-root, network-disabled container by immutable image ID with a temporary filesystem, no host mounts and resource limits.

Generation failures consume a bounded attempt budget. A failed independent verification requires human review. One deterministic branch and hidden PR marker identify a repair. After an uncertain create response, the publisher looks up the exact head and existing PRs, including closed ones. Divergence stops publication. Reviewability requires the PR revision, approved workflow and matching Sonar check. Draft status is left for a human to change. The transport path below uses a separate opt-in and authentication method.

### Transport diagnostics

Run `node lab/transport-oracle.ts` from the root to send fragmented UTF-8 through the real HTTP handler with an isolated SQLite store. A corrupted key and 409 on an identical retry expose a latent defect even when CI and Sonar pass. The probe also checks multibyte controls, normal retries, one reservation and audit row, and the 64 KiB limit.

To authorize only this diagnostic and its draft publisher on the configured repository, build the pinned verifier as above and add `--write --transport-draft` to a live shift. Repeat both flags on resume. The host requires a signed-in GitHub CLI with contents and pull request write access. Use a dedicated least-privilege account. The host allows creation of trees, commits, new repair refs and draft PRs. GitHub CLI credentials stay outside Docker and the Tirion prompt. The host account itself may have broader privileges.

This path requires clean Actions, no open findings and a passing Sonar analysis for the pinned main commit. The agent can insert a UTF-8 stream decoder in `examples/rooms/src/http.ts` and optionally drop the redundant string conversion. The whole file must match one of the allowed results. Docker must reproduce the defect twice, pass the candidate twice, then pass the full suite and HTTP smoke. CI explicitly requires a healthy transport result on `nightops/fix-http-*`. A reviewable verdict is tied to the main and draft revisions observed at the time. Recheck both before human review.

## Verify the handover

The [current watch](../runs/night-04/) lasted 8 hours and 10 seconds. To reproduce its schedule on a clean checkout with a configured Tirion CLI, run `node src/cli.ts shift --mode live --duration 28810s --interval 150s --run-id fresh-watch`. The 193 polls include the first and final observations. Keep the host powered, awake and online. The read-only command does not publish drafts.

Run `npm run verify:submission` on current main to pair each successful scan with a Sonar receipt, check distinct Omega runs, and compare the draft source with the proposed and tested digest. The check also expects [draft #14](https://github.com/Manav9547/nightops/pull/14) to remain open at its original head. A later human decision can change that status.

Use `node src/cli.ts report --mode live --run-id night01` to regenerate local exports. Use `node src/cli.ts audit --mode live --run-id night01` for continuity. The first night and recovery lab HTML handovers were regenerated with a hash-based content security policy after the run. Only the HTML checksum changed in each manifest. The original receipts, Markdown and summaries are unchanged. For a downloaded evidence directory run the following from the repo root.

```sh
node --input-type=module -e "import {audit} from './src/audit.ts'; const issues=audit('runs/night-04'); console.log(issues); process.exitCode=Number(issues.length>0)"
```

The audit checks the manifest, summary, regenerated presentations, timestamps, run identity, monotonic sequence and observation gaps. It requires a continuous live interval of at least six hours with at least 72 successful GitHub scans. Review Sonar coverage, role outcomes, model use and the submitted main revision separately. Hashes detect changes against a supplied manifest. They cannot prove autonomy or who ran the process.

Only copy a reviewed report directory into `runs/`. Keep SQLite files, raw prompts, provider traces and tokens private. Lab-only transcripts are supplementary evidence outside the five generated report files.
