# NightOps demo transcript

This screen recording combines the overnight shift, its earlier rehearsal and a separate recovery lab. It condenses waiting time. The event displays use recorded log entries. Narration uses the synthetic af_heart voice from [Kokoro](https://github.com/thewh1teagle/kokoro-onnx).

- **0:00** Two repositories. Eight hours. One new draft to review. Here’s what I’d check before touching merge.
- **0:07** This is Company Brain, a separate GitHub project. NightOps changed one line in its knowledge explorer.
- **0:14** SonarQube flagged two sorts. One already had a draft. The overnight worker set it aside and investigated the other.
- **0:22** Paste a public GitHub URL. NightOps finds the package, reads its test scripts, and pins the default branch commit.
- **0:30** Here it found a TypeScript frontend inside a larger project. Unsupported findings stay open for manual review.
- **0:39** I used Tirion to build the verifier and its tests. This is the recorded tool stream, sped up.
- **0:45** It checks that the file published to GitHub matches the exact proposal tested in Docker.
- **0:51** During rehearsal, the planner couldn’t see the operator’s approval. It deferred. No draft went out.
- **0:58** I fixed that handoff before starting a fresh shift. Omega passed the verified scope and type evidence to the planner and a skeptical reviewer.
- **1:07** The reviewer allowed one attempt. Tirion proposed a comparator. An independent syntax check restricted the edit to the reported sort.
- **1:16** Both versions passed all sixty-three tests and built offline. The worker then opened an unmerged draft.
- **1:24** SonarCloud reported zero new issues on that exact commit. A separate local scan confirmed the original finding disappeared.
- **1:33** Meanwhile, a booking retry failed even though CI was green. Splitting one accented character changed the reservation key.
- **1:41** NightOps replayed an earlier fix in isolation. The retry worked, but the original draft targets an older base. It still needs review.
- **1:51** What happens if a worker dies? In a separate controlled test, I killed it after the engineer saved the edit.
- **1:58** Omega resumed at inspection. The proposal fingerprint stayed the same. There was no second edit.
- **2:05** Back on the overnight report, these red marks are failed requests. Both repositories recovered without a restart.
- **2:13** You can check each five-minute slot, open the exact draft on GitHub, and download the receipts.
- **2:19** NightOps does the overnight investigation. You decide what ships.
