import { z } from "zod";
import { repository } from "./discovery.ts";
import { projectKey, type Profile } from "./catalog.ts";
import { inspect, readProject } from "./inspection.ts";
import { pinned, projectRead, repairProject, scanPackage } from "./external.ts";
import { selected, type ProjectJob } from "./targets.ts";
const body = z.strictObject({
  action: z.enum(["inspect", "scan", "patch", "draft"]),
  repo: z.string().max(300),
  sonar: z.string().max(180).default(""),
  root: z.string().max(250).default(""),
  sha: z.string().default(""),
  issue: z.string().max(120).default(""),
  analysis: z.string().max(120).default(""),
});
export function projects() {
  const jobs = new Map<string, ProjectJob & { profile?: Profile }>();
  const busy = () => [...jobs.values()].some((j) => j.status === "working");
  const state = () => ({
    jobs: [...jobs.values()],
    localScan: process.env.NIGHTOPS_LOCAL_SONAR === "1" && !!process.env.NIGHTOPS_LOCAL_TOKEN,
    draft: process.env.NIGHTOPS_DRAFT_REPO ?? "",
  });
  const request = async (input: unknown) => {
    const { action, repo, sonar, sha, issue, analysis, root } = body.parse(input);
    const name = repository(repo);
    if (sonar) projectKey(sonar);
    if (action === "inspect") {
      const profile = await inspect(
        name,
        sonar,
        process.env.NIGHTOPS_GH_READ === "1" ? projectRead : readProject,
      );
      return { profile };
    }
    if (busy() || !/^[a-f0-9]{40}$/.test(sha)) throw Error("Unavailable");
    if (action === "draft" && (!state().localScan || state().draft !== name))
      throw Error("Publishing disabled");
    if (action === "scan" && !state().localScan) throw Error("Local scan disabled");
    const job: ProjectJob & { profile?: Profile } = {
      repo: name,
      sha,
      started: new Date().toISOString(),
      status: "working",
      log: [],
    };
    jobs.delete(name);
    if (jobs.size >= 12) jobs.delete([...jobs.keys()][0] ?? "");
    jobs.set(name, job);
    const log = (message: string) => {
      job.log.push({ utc: new Date().toISOString(), message });
    };
    async function run() {
      log("Omega · checking the pinned revision");
      const profile = await inspect(name, sonar, projectRead);
      pinned(profile, sha);
      if (action === "scan") {
        job.profile = await scanPackage(profile, root, log);
        log("SonarQube · " + job.profile.total + " open findings at " + sha.slice(0, 9));
      } else {
        if (!analysis || profile.analysis !== analysis) throw Error("Analysis changed");
        selected(profile, root, issue);
        job.result = await repairProject(
          { profile, root, issueId: issue, draft: action === "draft" },
          log,
        );
      }
      job.status = "complete";
    }
    void run().catch((error: unknown) => {
      const reason =
        error instanceof Error
          ? error.message.replace(/^Team workflow failed: (?:Error: )?/, "")
          : "";
      const known = [
        "Tirion",
        "GitHub",
        "Default branch",
        "Local scan",
        "Incomplete",
        "Finding",
        "Sandbox",
        "Sonar",
        "Analysis",
        "Expected up to",
        "Unsupported",
        "Source",
        "Test counts",
        "Missing successful",
        "Change does not",
        "Unsafe",
        "Publish rejected",
        "Stored repair",
        "Untrusted",
        "Tests did",
        "Drafts require",
        "No JavaScript",
        "Git blob",
        "Verification",
        "Tirion failed",
      ];
      log(
        known.some((k) => reason.startsWith(k))
          ? reason.slice(0, 140)
          : "Stopped during verification. Check gh, Docker, Tirion and the selected package before retrying.",
      );
      job.status = "stopped";
    });
    return { job };
  };
  return { state, request, busy };
}
