# NightOps demo transcript

Screen recording of the sample service, local console and GitHub CLI. Tirion ran live with a filtered tool stream. Waits and incident replays are condensed. UTC timestamps on screen come from the recorded runs.

- **0:00** A booking retry should return the same reservation. This one returned 409.
- **0:06** Splitting the bytes of ü corrupts the key. On retry, the sample server rejects its own booking.
- **0:13** Tirion builds the draft verifier and its tests. The live tool stream is condensed.
- **0:22** The verifier checks that the file on GitHub matches the proposal tested in Docker.
- **0:29** Replay of night-02, the earlier shift that opened the repair draft.
- **0:35** Sentinel flagged the retry. Detective reproduced it. Tirion proposed one edit.
- **0:42** Inspector ran the original and the patch twice each in Docker, then ran the full suite.
- **0:49** The draft adds a streaming decoder. The 64 KiB limit stays in place.
- **0:57** Both checks passed on the exact draft commit. NightOps leaves the merge to a human.
- **1:05** A separate controlled lab tests crash recovery. It cannot publish a PR.
- **1:12** Engineer saved the proposal. Now we terminate the actual worker process.
- **1:21** Omega restarts at Inspector. Watch the proposal digest stay the same.
- **1:31** The earlier Tirion and Docker lab also recovered the same digest after SIGKILL.
- **1:41** Night-04 monitored main for eight hours and ten seconds with publishing disabled.
- **1:48** 177 polls confirmed one passing Sonar analysis. The worker recovered from 16 missed polls.
- **1:55** Each decision links to the original log. Review the diff before merging.
- **2:05** Explore the evidence at manav9547.github.io/nightops/console/
