import { z } from "zod";
import { cloudBase, githubBase, projectKey, type Reader } from "./catalog.ts";
import { repository } from "./discovery.ts";

export type Draft = {
  repo: string;
  key: string;
  branch: string;
  base: string;
  number: number;
  ref: string;
  commit: string;
};
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const text = z.string().min(1);
const count = z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER);
const draftSchema = z.object({
  repo: text.refine((value) => repository(value) === value),
  key: text.refine((value) => projectKey(value) === value && !value.startsWith("local:")),
  branch: text,
  base: sha,
  number: count.refine((value) => value > 0),
  ref: z.string().regex(/^nightops\/fix-(?:http-)?[a-f0-9]{64}$/),
  commit: sha,
});
const repoSchema = z.object({ full_name: text });
const prSchema = z.object({
  state: z.literal("open"),
  draft: z.literal(true),
  merged: z.literal(false),
  head: z.object({ sha, ref: text, repo: repoSchema }),
  base: z.object({ sha, ref: text, repo: repoSchema }),
});
const checksSchema = z.object({
  total_count: count,
  check_runs: z
    .array(
      z.object({
        id: count,
        name: text,
        head_sha: sha,
        app: z.object({ id: count }),
        status: text,
        conclusion: text.nullable(),
      }),
    )
    .max(100),
});
const analysisSchema = z.object({
  pullRequests: z.array(z.looseObject({ key: text })),
});
const analysisRow = z.object({
  key: text,
  branch: text,
  base: text,
  target: text,
  url: text,
  status: z.object({ qualityGateStatus: z.literal("OK") }),
  commit: z.object({ sha }),
  analysisDate: text.refine((s) => Number.isFinite(Date.parse(s))),
});

/** Reader must supply authenticated API reads; this verifier never performs network I/O. */
export async function reviewDraft(
  draft: Draft,
  read: Reader,
): Promise<{
  commit: string;
  analysis: string;
  gate: "OK";
  newIssues: number;
  ci: "success" | "none";
}> {
  const d = draftSchema.parse(draft);
  const github = githubBase + d.repo;
  const number = String(d.number);
  const project = encodeURIComponent(d.key);
  const verifyPR = async () => {
    const pr = prSchema.parse(await read(`${github}/pulls/${number}`));
    if (
      pr.head.sha !== d.commit ||
      pr.head.ref !== d.ref ||
      pr.head.repo.full_name !== d.repo ||
      pr.base.repo.full_name !== d.repo ||
      pr.base.ref !== d.branch ||
      pr.base.sha !== d.base
    )
      throw Error("Pull request does not match pinned draft");
  };
  await verifyPR();
  const checks = checksSchema.parse(
    await read(`${github}/commits/${d.commit}/check-runs?per_page=100`),
  );
  if (
    checks.total_count !== checks.check_runs.length ||
    new Set(checks.check_runs.map((run) => run.id)).size !== checks.total_count ||
    checks.check_runs.some((run) => run.head_sha !== d.commit)
  )
    throw Error("Incomplete or mismatched check runs");
  const sonar = checks.check_runs.filter(
    (run) => run.app.id === 12526 && run.name === "SonarCloud Code Analysis",
  );
  const actions = checks.check_runs.filter((run) => run.app.id === 15368);
  const relevant = checks.check_runs.filter((run) => run.app.id === 12526 || run.app.id === 15368);
  if (
    sonar.length !== 1 ||
    relevant.some((run) => run.status !== "completed" || run.conclusion !== "success")
  )
    throw Error("Required checks are not successful");
  const latest = async () => {
    const listing = analysisSchema.parse(
      await read(`${cloudBase}project_pull_requests/list?project=${project}`),
    );
    const matches = listing.pullRequests.filter((pr) => pr.key === number);
    const pr = analysisRow.parse(matches[0]);
    if (
      matches.length !== 1 ||
      !pr ||
      pr.branch !== d.ref ||
      pr.base !== d.branch ||
      pr.target !== d.branch ||
      pr.url !== `https://github.com/${d.repo}/pull/${number}` ||
      pr.commit.sha !== d.commit
    )
      throw Error("Missing or stale PR analysis");
    return pr.analysisDate;
  };
  const analysis = await latest();
  z.object({ projectStatus: z.object({ status: z.literal("OK") }) }).parse(
    await read(
      `${cloudBase}qualitygates/project_status?projectKey=${project}&pullRequest=${number}`,
    ),
  );
  // This is the unresolved PR-scoped total, not a claim that existing issues were removed.
  const issues = z
    .object({ total: count })
    .parse(
      await read(
        `${cloudBase}issues/search?componentKeys=${project}&pullRequest=${number}&resolved=false&ps=100`,
      ),
    );
  if ((await latest()) !== analysis) throw Error("PR analysis changed during review");
  await verifyPR();
  return {
    commit: d.commit,
    analysis,
    gate: "OK",
    newIssues: issues.total,
    ci: actions.length ? "success" : "none",
  };
}
