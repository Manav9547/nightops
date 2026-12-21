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

## Eight-hour multi-repository shift

### Python regression checks and night-07

The [December 21 worker](https://github.com/Manav9547/nightops/tree/5045c1af98e1f6b1a2de651acaeff47a28263d8b) used [fleet-contracts.json](../fleet-contracts.json). For the corresponding read-only replay, use Node 24.24.0, Git, authenticated GitHub CLI reads and Docker.

```sh
npm ci --ignore-scripts
npm run verify:contracts
docker pull python@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
node lab/verify-contracts.ts --replay
```

The first check audits timing, identities, recovery and repeated verification offline. The replay fetches both versions from GitHub, compares the published patches, runs the isolated Python checks and verifies the post-shift Cloud verdict. It makes no GitHub writes. Never execute the Python harness on the host.

For a new shift follow the installation and Docker steps below, then run `node lab/fleet.ts my-shift --contracts` from a clean checkout. Leave `NIGHTOPS_PINS` unset to monitor. Only with authorization, supply a JSON array of at most three grant objects to that worker's environment. Each must specify `repo`, `branch` (main), `sha` (full current revision), `path` and `id` matching the reviewed adapter. Never combine the two draft modes. The local scanner and registered rules are required before any write. An existing branch or PR can block publication. The flag `recovery: true` deliberately kills the supervised repair subprocess at verification and publication boundaries during a real authorized job. Turn it off in your committed manifest for ordinary use.

- The [Python policy](../src/contract-policy.ts) accepts only three reviewed source shapes. A matching line, expected baseline and permitted change are all mandatory. These are purpose-built regression checks. The public repository browser does not automatically repair arbitrary Python code.
- Allow up to two model edit attempts per incident and four supervisor starts per target. A duplicate or a reviewer veto blocks work. The archive records a policy check per poll. Once a draft is reserved, later checks cannot grant a second incident.
- The functional checks require the exact failure set twice before, then zero failures twice after. The cleanup needs agreement between local and Cloud scans and unchanged output. The synthetic inputs test behavior independently of the model. The runner checks only the selected code and compiles the source. It never starts the external application.
- [Full shift receipts](../runs/night-07/) and [follow-up receipts](../runs/night-07-followup/) are separate. The follow-up used the corrected planner on a fresh checkout, a single Company Brain grant and the same pinned file. Its immediate report predates the [remote review](../runs/night-07-followup/cloud.json).

### Original npm fleet

The [recorded run](../runs/night-06/) used `npm run fleet -- night-06` at [8e23437](https://github.com/Manav9547/nightops/commit/8e23437fd7cd1da809d32970fa0ccc4070ce08d3). Use a fresh ID for a new shift. This command runs in the foreground and does not depend on a browser. Keep the host powered, online and awake. Use a dedicated worker checkout.

1. Install the dependencies on Node 24.24.0. Sign in with `gh auth login` for GitHub reads. Configure Tirion and Docker as above. The NightOps transport replay requires a local verifier built from the worker revision.
2. Review [fleet.json](../fleet.json). Set two to eight distinct public repositories, explicit SonarCloud project keys, default branches and package roots. Use `monitor` and an empty `prior` list for inspection. The `transport` adapter is specific to the NightOps booking service. Commit your local configuration before starting. The worker refuses a dirty checkout.
3. For read-only operation leave both draft variables unset. A repository in `draft` mode can publish only when `NIGHTOPS_DRAFT_REPO` equals that exact owned repository and `NIGHTOPS_DRAFT_BASE` equals its current 40-character commit. That path also requires the local SonarQube setup below. Never put credentials in fleet.json.

```sh
npm ci --ignore-scripts
docker build --build-arg REVISION="$(git rev-parse HEAD)" -t nightops-runner:local .
npm run fleet -- my-night
```

Open the dashboard in another terminal with `npm run dashboard`. Select **Morning report**. For separate checkouts set `NIGHTOPS_FLEET_CHECKOUT` to the absolute worker directory in the dashboard process. The endpoint reads the latest snapshot and poll receipts without taking the worker lease. Public Pages shows the archived report.

The scheduler polls each repo every five minutes. It checks prior draft heads and gates every 30 minutes and replays the registered transport candidate hourly when the checkout matches the remote revision. The historical night-06 build limited repairs to the first 30 minutes. Current builds check eligibility throughout the eight hours, with up to two attempts and one reserved incident per approved repository. The verifier compares local and cloud findings, asks Omega's planner and skeptic, checks syntax, runs isolated tests and any supported build, and rescans before publication. It checks the published head again. Missing remote evidence remains unconfirmed. A new-issues gate alone does not establish that an existing issue was removed.

Interrupt with Ctrl+C. Resume with the same ID, revision, configuration and approval variables. A second boot or missed slot prevents an uninterrupted claim. Failed requests have explicit failure receipts. They remain visible even after recovery. Per-run artifacts live under `.nightops/fleet/live/<id>/`. Keep SQLite files, model sessions and credentials private.

For the bundled evidence, run `npm run verify:fleet` offline and `npm run verify:submission` on current public main. Only NightOps main requires both the GitHub Actions check and SonarCloud Code Analysis. Runtime drafts always stay open for human review.

## Read-only shift

Run `node src/cli.ts shift --mode live --duration 7h --interval 5m --run-id night01` in a clean, fixed checkout. Use a different ID for every shift. Verify the host will remain awake. The default is one observation in dry-run mode. A dry run uses real providers and controlled model responses. Live observation polls real providers and invokes Tirion for changed evidence, with a 20-call cap on advisory requests. Cached reviews avoid spending tokens on identical inputs. The team runs a local contract check every 30 minutes.

Each poll has an Omega execution ID. GitHub observations and Sonar availability are separate receipts. A completed scan means a current Actions result was read. A Sonar outage remains visible and blocks writes. An unchanged snapshot does not trigger a new repair. Anonymous GitHub API quotas are shared by network address.

To pause between checks create `.nightops/PAUSE`. The scheduler stops at the next control check. Remove the file before a new shift. For a crashed run, use `node src/cli.ts resume --mode live --run-id night01` with the original revision and config. A SQLite lease excludes another worker sharing that state root. Keep one checkout per active target and do not run another publisher from a separate clone.

## Write gate

For the original booking shift, the supported target is the pinned repository and its main push workflow. Pull request text never supplies instructions. Only enable `--write` after reviewing the checkout, checking the project integration and building the Docker verifier from that exact revision. The reservation publisher requires a separate repository-scoped `GITHUB_PUBLISH_TOKEN` with contents and PR writes and no workflow administration. Tokens are separated at the worker subprocess boundary. The controller and publisher share a trusted process. Use a dedicated host.

For the reservation workflow, only a current, reproducible Actions failure can trigger a candidate. The current implementation correlates failures at workflow level, so check the original job log during review. A missing or stale Sonar verdict blocks writing. A rejected candidate stays local. The worker can only replace a unique substring of `examples/rooms/src/rooms.ts`. Static checks bound the diff to 100 added plus deleted lines and restrict imports. This lexical check cannot prove safety. The verifier streams code to a non-root, network-disabled container by immutable image ID with a temporary filesystem, no host mounts and resource limits.

Generation failures consume a bounded attempt budget. A failed independent verification requires human review. One deterministic branch and hidden PR marker identify a repair. After an uncertain create response, the publisher looks up the exact head and existing PRs, including closed ones. Divergence stops publication. Reviewability requires the PR revision, approved workflow and matching Sonar check. Draft status is left for a human to change. The transport path below uses a separate opt-in and authentication method.

### Transport diagnostics

Run `node lab/transport-oracle.ts` from the root to send fragmented UTF-8 through the real HTTP handler with an isolated SQLite store. A corrupted key and 409 on an identical retry expose a latent defect even when CI and Sonar pass. The probe also checks multibyte controls, normal retries, one reservation and audit row, and the 64 KiB limit.

To authorize only this diagnostic and its draft publisher on the configured repository, build the pinned verifier as above and add `--write --transport-draft` to a live shift. Repeat both flags on resume. The host requires a signed-in GitHub CLI with contents and pull request write access. Use a dedicated least-privilege account. The host allows creation of trees, commits, new repair refs and draft PRs. GitHub CLI credentials stay outside Docker and the Tirion prompt. The host account itself may have broader privileges.

This path requires clean Actions, no open findings and a passing Sonar analysis for the pinned main commit. The agent can insert a UTF-8 stream decoder in `examples/rooms/src/http.ts` and optionally drop the redundant string conversion. The whole file must match one of the allowed results. Docker must reproduce the defect twice, pass the candidate twice, then pass the full suite and HTTP smoke. CI explicitly requires a healthy transport result on `nightops/fix-http-*`. A reviewable verdict is tied to the main and draft revisions observed at the time. Recheck both before human review.

## Verify the handover

The [earlier read-only watch](../runs/night-04/) lasted 8 hours and 10 seconds. To reproduce its schedule on a clean checkout with a configured Tirion CLI, run `node src/cli.ts shift --mode live --duration 28810s --interval 150s --run-id fresh-watch`. The 193 polls include the first and final observations. Keep the host powered, awake and online. The read-only command does not publish drafts.

Run `npm run verify:submission` on current main to pair each successful scan with a Sonar receipt, check distinct Omega runs, and compare the draft source with the proposed and tested digest. The check also expects [draft #14](https://github.com/Manav9547/nightops/pull/14) to remain open at its original head. A later human decision can change that status.

Use `node src/cli.ts report --mode live --run-id night01` to regenerate local exports. Use `node src/cli.ts audit --mode live --run-id night01` for continuity. The first night and recovery lab HTML handovers were regenerated with a hash-based content security policy after the run. Only the HTML checksum changed in each manifest. The original receipts, Markdown and summaries are unchanged. For a downloaded evidence directory run the following from the repo root.

```sh
node --input-type=module -e "import {audit} from './src/audit.ts'; const issues=audit('runs/night-04'); console.log(issues); process.exitCode=Number(issues.length>0)"
```

The audit checks the manifest, summary, regenerated presentations, timestamps, run identity, monotonic sequence and observation gaps. It requires a continuous live interval of at least six hours with at least 72 successful GitHub scans. Review Sonar coverage, role outcomes, model use and the submitted main revision separately. Hashes detect changes against a supplied manifest. They cannot prove autonomy or who ran the process.

Only copy a reviewed report directory into `runs/`. Keep SQLite files, raw prompts, provider traces and tokens private. Lab-only transcripts are supplementary evidence outside the five generated report files.

## External repositories

Open [Repositories](https://manav9547.github.io/nightops/console/#repositories) and enter an `owner/repo` or a full public GitHub URL. GitHub Pages reads GitHub directly from the browser, subject to its anonymous API limit. Cloud requests can also fail due to browser restrictions. Unavailable or outdated results stay unconfirmed. Use the local console for repairs.

### Start a local inspection

From a clean checkout with Node 24.24.0 installed, run the following commands.

```sh
npm ci --ignore-scripts
node lab/inspect.ts Manav9547/company-brain
npm run dashboard
```

Visit [the local watchlist](http://127.0.0.1:4317/#repositories). Add up to eight public projects. A custom SonarQube Cloud key overrides the default `owner_repo`. The watch switch rechecks the default branch, GitHub Actions and Sonar every five minutes while the browser is running. It spends no model credits. The browser saves repository names and optional keys, then refreshes the results on reload. Browsers may throttle background tabs.

For higher read limits, sign in to GitHub CLI and set `NIGHTOPS_GH_READ=1` before starting the server. Scanning and repairing require an authenticated `gh` even when anonymous onboarding succeeds. The local controller uses the signed-in account. Run it on a trusted computer.

### Run a repair without publishing

Choose the detected npm package and a supported finding from a matching analysis. Select **Verify patch** and confirm to send a short public code excerpt to your configured Tirion CLI. A cloud-sourced patch without a rescan is a proposal with local test results. The console shows no claim of remote verification. Download the patch, check it against the pinned commit with `git apply --check nightops-repair.patch` and review before applying it.

For an independent local analysis, use Docker with Linux containers. The following commands create a dedicated SonarQube Community Build instance. Use a free loopback port 19000, at least 6 GB of Docker memory and a fresh network. If those names already exist, check their ownership before using them.

```sh
docker network create nightops-quality
docker run -d --name nightops-sq --network nightops-quality --memory=3800m -p 127.0.0.1:19000:9000 sonarqube@sha256:823d10b1fb7b1524c9abd339f13caefbe52a5d1e26f5b3d436099b0aa7e941dc
docker pull sonarsource/sonar-scanner-cli@sha256:8bb84373f00346f9a579adb7ccb2999f8cd050ab7167fa9ae08a16069de03c84
```

Sign in at [the new local instance](http://127.0.0.1:19000) using the initial admin login, change its password and generate a short-lived user token under **My Account → Security** with permission to create and analyze local projects. Keep the token in the shell that runs the console. Treat the scanner and local Docker daemon as trusted. No app tests receive this token. In PowerShell 7 use the following commands.

```powershell
$env:NIGHTOPS_LOCAL_SONAR = "1"
$env:NIGHTOPS_LOCAL_TOKEN = Read-Host "Local Sonar token" -MaskInput
$env:NIGHTOPS_GH_READ = "1"
npm run dashboard
```

On macOS or Linux export the same variables from a private shell before launch. Select **Scan locally** on the npm package. The scanner receives JS and TS sources from that package's `src/` directory, without repository settings or a host mount. For the recorded [Company Brain run](../runs/external-01/), we chose `frontend`, then the issue on line 72. The package and findings may change over time. Click **Verify patch** for a no-write run. Local analysis results and downloaded images persist until you clean up. Revoke the token when finished and stop the dedicated container with `docker stop nightops-sq`.

### Boundaries and recovery

- Discovery looks for shallow manifests for JavaScript, TypeScript, Python, Go, Rust and Java. Framework identification is a hint. The interactive repair flow supports JS and TS source under `src/`, a registry-only npm v3 lock and a recognized Vitest, Jest or Node test command. The package must fit within 200 files and 10 MB of supported text. Monorepo workspaces, linked files, custom installers, binaries and arbitrary shell commands can block verification.
- The first 100 matching issues are inspected. A local rescan needs complete results. The [16 rule families](../src/rule-book.ts) cover bounded string sorting, React props, numeric parsing and narrowly specified syntax changes. For projected strings the checker resolves package types before selection. A syntax check can still reject a candidate on a supported rule. Manual inspection is needed for unsupported forms, missing checks, partial results or failed verification.
- The verifier sends a filtered lock and dependency manifest to a fresh Docker volume for `npm ci --ignore-scripts`. Two separate network-disabled containers run the selected tests and any supported build. They receive no host mounts or operator credentials. Repository tests are untrusted and may be incomplete. Run only projects you trust on a dedicated Docker host. Matching counts cannot prove all behavior.
- A rerun against the same analysis and issue reuses saved artifacts from `.nightops/projects/`. A changed commit or stale analysis stops publication. There is no automatic merge. The repository watch switch observes only. Every external repair starts from an explicit action.
- For a draft, set `NIGHTOPS_DRAFT_REPO` to one exact personal public repository you control before starting the local server. Use a narrowly scoped GitHub identity. The **Open draft** control requires a matching local analysis and confirmation. The writer checks owner, admin access, source and default branch, reconciles the deterministic branch and creates a draft only after local verification. Clear the variable and restart after the run. This is independent of the sample shift's `--write` option.
- The CLI equivalent is `node lab/project.ts owner/repo frontend scan`, then `node lab/project.ts owner/repo frontend patch local:PROJECT_KEY ISSUE_ID`. Use an empty string for the repository root. Use the returned key and issue identifier. The explicit `draft` action requires the same operator opt-in. Missing remote checks stay pending.
