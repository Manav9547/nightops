# NightOps demo transcript

Real console, Tirion CLI and GitHub recordings. Waits and replays are condensed. The first external baseline failed before the retry. The booking repair, recovery lab and overnight run are separate. Timestamps use UTC.

- **0:00** Which repairs can I review this morning? NightOps checks GitHub projects while I sleep.
- **0:07** Tirion builds the draft verifier and its tests. The live tool stream is condensed.
- **0:16** The verifier checks that the file on GitHub matches the proposal tested in Docker.
- **0:22** I add company-brain, a separate GitHub repository. No checkout is required.
- **0:30** NightOps detected TypeScript, Vite and npm in frontend. This repo has no Actions or cloud analysis.
- **0:36** I start a local SonarQube scan on the exact GitHub revision. Waiting time is condensed.
- **0:43** Two sorts need comparators. I choose the explicitly typed set of strings at line 72.
- **0:50** Omega checks the finding against GitHub. Tirion proposes one change.
- **0:59** The first baseline container stopped. NightOps blocked publication and kept the edit.
- **1:05** I retry with the same analysis and the saved candidate.
- **1:09** NightOps restores the edit from SQLite and checks it against the TypeScript syntax tree.
- **1:15** Docker runs the original and the candidate offline, each in a fresh container.
- **1:22** Both builds and all 63 tests passed twice. A new local analysis confirms one fewer finding.
- **1:30** This draft fixes only the reported line. The second finding still needs a decision.
- **1:37** GitHub confirms one unmerged draft on company-brain. Remote checks are still unconfirmed.
- **1:45** A different shift caught a split UTF-8 character. Retrying the same booking returned 409.
- **1:52** Night-02 replay. Omega handed the booking evidence to Tirion for a one-line fix.
- **1:58** GitHub Actions and SonarQube Cloud passed on booking draft #14. A human decides.
- **2:04** A separate controlled lab tests crash recovery. It cannot publish a PR.
- **2:10** Engineer saved the proposal. Now we terminate the actual worker process.
- **2:16** Omega restarts at Inspector. Watch the proposal digest stay the same.
- **2:24** The earlier Tirion and Docker lab also recovered the same digest after SIGKILL.
- **2:30** Night-04 monitored main for eight hours and ten seconds with publishing disabled.
- **2:36** 177 polls confirmed one passing Sonar analysis. The worker recovered from 16 missed polls.
- **2:43** Each decision links to the original log. Review the diff before merging.
- **2:50** Explore the evidence at manav9547.github.io/nightops/console/
