# NightOps demo transcript

This screen recording combines the eight-hour daytime shift of December 21, its post-shift follow-up, earlier development footage and a separate recovery lab. It condenses waiting time. The event displays use recorded log entries. Narration uses the synthetic af_heart voice from [Kokoro](https://github.com/thewh1teagle/kokoro-onnx).

- **0:00** A company called Zinc goes into my matching system. Out comes the letter Z. My code mistook the last three letters for a corporate suffix.
- **0:09** I built NightOps because I want to open a pull request and see exactly which input broke, who checked it, and what still needs my judgment.
- **0:17** I start with a public GitHub URL. NightOps discovers packages and pins the commit. Repairs require a supported rule and explicit permission.
- **0:28** I used Tirion as my primary builder. Here it’s working on the verifier. Codex helped with integration, review and testing.
- **0:36** The verifier ties a tested file to the exact bytes on GitHub. I can check that claim independently.
- **0:43** Omega routes the evidence through a planner, a deterministic guard and a skeptical reviewer. Tirion proposes a line. Only the host can publish.
- **0:53** In another project, inverting a negative indicator produced a score above one. SonarQube didn’t flag it. My regression test did.
- **1:02** Here’s the actual diff. The score now stays in range. All eight checks passed twice in isolated containers.
- **1:09** I tested a failure that worries me more than a bad suggestion. What if the worker dies right after GitHub accepts a draft?
- **1:17** During the shift, a supervisor killed the repair process twice. Once after verification, then immediately after GitHub accepted the draft.
- **1:27** Both restarts recovered the same verified edit. NightOps found the existing draft by its incident marker. One edit. One pull request.
- **1:36** The scheduler stayed up across five repositories. All four hundred and eighty polls returned. Only two repositories had cloud analysis.
- **1:46** NightOps rechecked both fixes eight times each. Local Sonar scans covered each changed file. The full Python applications weren’t tested.
- **1:56** Company Brain exposed a flaw in NightOps itself. The planner exceeded its limit by eight characters. Every retry restored the same invalid answer.
- **2:06** I added one constrained correction. In a separate follow-up, the agent removed a redundant conditional. SonarCloud passed the published commit.
- **2:15** You can reproduce those failures, verify all three patches against GitHub, and check every five-minute interval.
- **2:23** I wanted to wake up to small decisions I can defend. Three drafts are waiting for review. Nothing was merged by the repair agents.
