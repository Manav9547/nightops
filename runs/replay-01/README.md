# Historical repair challenge

Could NightOps pass someone else’s tests? We selected three historical regressions from the MIT-licensed [more-itertools](https://github.com/more-itertools/more-itertools) Python library. The maintainers had already fixed them. These local experiments are separate from the overnight shifts. NightOps made no upstream changes.

| Case | Upstream tests | Failing cases | Final syntax tree versus maintainer |
| --- | ---: | --- | --- |
| [`one` and `only`](exceptions.json) · [upstream](https://github.com/more-itertools/more-itertools/commit/def2dabea858b6ecb84ee0c52e6e07929f2c409c) | 918 | 4 → 2 → 0 | Different |
| [`numeric_range`](range.json) · [upstream](https://github.com/more-itertools/more-itertools/commit/c629214760c78c0a2235e896d335cccfb3a64466) | 935 | 9 → 0 | Same |
| [`replace`](padding.json) · [upstream](https://github.com/more-itertools/more-itertools/commit/af341af7fd98bd77246930eed7260ee64f83201e) | 931 | 3 → 0 | Same |

**A green gate missed two failures.** The first exception patch kept a caller’s custom exception but still evaluated the representation of input items prematurely. Two withheld tests caught it. The local SonarQube gate passed. We added a single correction step after seeing this rejection. It sent the remaining test failures back to Tirion, with no prescribed fix. Tirion started from the original file, and all 918 tests passed. Each final module had two existing local findings and zero new ones.

## Reproduce a result

Use Node 24.24.0 and Docker running Linux containers. Start in the NightOps checkout.

```sh
npm ci --ignore-scripts
docker pull python@sha256:d348349087e79cfc52b4a3eda389c62ff9cee8f71f01cafb9e0f4e3e7eb70c14
npm run replay
```

Run `node lab/replay.ts padding` for just the first case. The other cases are `range` and `exceptions`. Allow several minutes for seven complete suite runs. The command downloads public files from GitHub, checks their pinned digest and runs the tests offline. Internet access is also required for the final reference comparison. It needs no AI account, Sonar token or GitHub write permission.

The replay checks the original failures, test inventory, prompt digest, exact edit and complete patched suite. After testing, it downloads the maintainer’s source and compares Python syntax trees in an isolated container. This comparison ignores formatting and comments. A matching tree says the executable structure matches. It does not establish how a model arrived at that answer.

## What the repair agent saw

1. **Sentinel** took the package and tests from the parent commit and replaced only `tests/test_more.py` with the upstream regression revision. It scanned the original module locally. The live challenge retrieved individual files and never requested the later implementation, commit message or diff.
2. **Detective** ran the upstream unittest and doctest suites. It found definitions referenced as `mi.name(...)` in failing test methods. This heuristic is specific to this package. A missing match stops the job.
3. **Engineer** gave Tirion each implicated definition and one failing example per definition. Other tests stayed outside the prompt. No fix pattern was supplied. Tools were disabled. The host accepted only bounded, unique literal edits inside the implicated source regions.
4. **Inspector** ran the same suite in a fresh unprivileged Python container. It required unchanged test IDs, zero skips, zero failures, a passing local SonarQube gate and zero new finding IDs on the changed module.
5. **Reporter** closed the local workflow. Omega checkpoints and the SQLite ledger preserved completed steps. The JSON receipts include timestamps, input hashes, selected tests, exact edits and analysis IDs.

## Interruptions and limits

The first local scanner token had expired. All three initial attempts stopped before diagnosis. The recorded runs used a fresh local SonarQube instance. During the third case the session was interrupted before Tirion returned an edit. NightOps resumed at Engineer with its original input and saved baseline. The correction ran through a new Omega execution reusing the same ledger. The trace spans those executions. A separate verification run of the range case also stopped and was restarted.

Selection was manual. Prior model exposure to public code cannot be ruled out. The suite counts include tests shared across snapshots. An individual failing subtest counts as a failure, while its parent method counts once in the inventory. Sonar results and workflow receipts are unsigned local evidence. Replay does not rerun Tirion or SonarQube. These cases have no SonarCloud PR gate.

To generate a new candidate, configure [local SonarQube](../../docs/operations.md#external-repositories) and sign in to Tirion, then run `node lab/challenge.ts padding my-run`. This sends public code and a failing example to the configured provider. Use the same arguments to resume. It cannot open a PR. Independent replay above is sufficient to judge the recorded patches.

[MIT notice](LICENSE) · [Tirion build receipt](builder.json) · [Snapshot pins and prompt](../../lab/benchmark.ts) · [Omega workflow](../../lab/challenge.ts) · [Docker harness](../../lab/replay.py) · [Independent replay](../../lab/replay.ts)
