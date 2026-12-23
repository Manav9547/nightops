# NightOps demo transcript

This screen recording combines the overnight Company Brain repair (night-06), the five-repository shift (night-07), its separate follow-up, earlier development footage a separate recovery lab and a [recorded Ctrl+C test](../runs/plug-01/) on the controlled sample. It condenses waiting time. The event displays use recorded log entries. Narration uses the synthetic af_heart voice from [Kokoro](https://github.com/thewh1teagle/kokoro-onnx).

- **0:00** SonarQube flagged two string sorts in Company Brain. One already had a draft. NightOps investigated the other during an eight-hour shift.
- **0:09** NightOps confirmed the values were strings. Omega passed the proposed repair through a guard and a reviewer who could veto it.
- **0:17** Tirion added a locale-aware comparison. The original and the patch each passed sixty-three tests and a production build in Docker.
- **0:26** A local rescan confirmed the finding was gone. SonarCloud passed the draft with zero new issues. I still decide whether to merge.
- **0:35** I start with a public GitHub URL. NightOps discovers packages and pins the commit. Repairs require a supported rule and explicit permission.
- **0:45** I used Tirion as my primary builder. Here it’s working on the verifier. Codex helped with integration, review and testing.
- **0:54** The verifier ties a tested file to the exact bytes on GitHub. I can check that claim independently.
- **1:01** But Sonar missed this one. My company matcher shortened Zinc to the letter Z. It mistook the last three letters for a corporate suffix.
- **1:10** Another project gave a score above one. With Tirion and Codex, I wrote both contract tests and defined which fixes the worker could try.
- **1:19** The tests reproduced both bugs. Omega reviewed the evidence, and Tirion proposed an edit within the allowed patterns.
- **1:27** Here’s the actual diff. The score now stays in range. All eight checks passed twice in isolated containers.
- **1:34** I tested a failure that worries me more than a bad suggestion. What if the worker dies right after GitHub accepts a draft?
- **1:42** During the shift, a supervisor killed the repair process twice. Once after verification, then immediately after GitHub accepted the draft.
- **1:52** Both restarts recovered the same verified edit. NightOps found the existing draft by its incident marker. One edit. One pull request.
- **2:01** Control C stops this run mid-job. The same command resumes at Inspector, and every role ran exactly once.
- **2:09** The scheduler stayed up across five repositories. All four hundred and eighty polls returned. Only two repositories had cloud analysis.
- **2:18** NightOps rechecked both fixes eight times each. Local Sonar scans covered each changed file. The full Python applications weren’t tested.
- **2:28** Company Brain exposed a flaw in NightOps itself. The planner exceeded its limit by eight characters. Every retry restored the same invalid answer.
- **2:38** I added one constrained correction. In a separate follow-up, the agent removed a redundant conditional. SonarCloud passed the published commit.
- **2:48** My morning report tells me what failed, which fixes passed, and where the worker stopped. Every repair stays in draft for human review.
