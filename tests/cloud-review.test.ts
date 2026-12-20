import assert from "node:assert/strict";
import { test } from "node:test";
import { cloudBase, githubBase, type Reader } from "../src/catalog.ts";
import { type Draft, reviewDraft } from "../src/cloud-review.ts";

const draft: Draft = {
  repo: "demo/web",
  key: "demo_web",
  branch: "main",
  base: "a".repeat(40),
  number: 1,
  ref: "nightops/fix-" + "1".repeat(64),
  commit: "b".repeat(40),
};
const date = "2026-01-01T00:00:00Z";
const github = githubBase + draft.repo;
const urls = {
  pr: `${github}/pulls/1`,
  checks: `${github}/commits/${draft.commit}/check-runs?per_page=100`,
  analysis: `${cloudBase}project_pull_requests/list?project=demo_web`,
  gate: `${cloudBase}qualitygates/project_status?projectKey=demo_web&pullRequest=1`,
  issues: `${cloudBase}issues/search?componentKeys=demo_web&pullRequest=1&resolved=false&ps=100`,
};
function fixture() {
  const pr = {
    state: "open",
    draft: true,
    merged: false,
    head: { sha: draft.commit, ref: draft.ref, repo: { full_name: draft.repo } },
    base: { sha: draft.base, ref: draft.branch, repo: { full_name: draft.repo } },
  };
  const run = {
    id: 1,
    name: "SonarCloud Code Analysis",
    head_sha: draft.commit,
    app: { id: 12526 },
    status: "completed",
    conclusion: "success",
  };
  const checks = { total_count: 1, check_runs: [run] };
  const analysis = {
    key: "1",
    branch: draft.ref,
    base: draft.branch,
    target: draft.branch,
    url: "https://github.com/demo/web/pull/1",
    status: { qualityGateStatus: "OK" },
    commit: { sha: draft.commit },
    analysisDate: date,
  };
  const gate = { projectStatus: { status: "OK" } };
  const issues = { total: 123 };
  const responses = new Map<string, unknown>([
    [urls.pr, pr],
    [urls.checks, checks],
    [urls.analysis, { pullRequests: [analysis] }],
    [urls.gate, gate],
    [urls.issues, issues],
  ]);
  const calls: string[] = [];
  const read: Reader = async (url) => {
    calls.push(url);
    assert.ok(responses.has(url), `Unexpected URL: ${url}`);
    return structuredClone(responses.get(url));
  };
  return { pr, run, checks, analysis, gate, issues, responses, calls, read };
}

test("verifies pinned PR evidence, retains PR total and supports optional Actions", async () => {
  for (const actions of [false, true]) {
    const f = fixture();
    if (actions) {
      f.checks.check_runs.push({ ...f.run, id: 2, app: { id: 15368 }, name: "tests" });
      f.checks.total_count++;
    }
    assert.deepEqual(await reviewDraft(draft, f.read), {
      commit: draft.commit,
      analysis: date,
      gate: "OK",
      newIssues: 123,
      ci: actions ? "success" : "none",
    });
    assert.deepEqual(f.calls, [
      urls.pr,
      urls.checks,
      urls.analysis,
      urls.gate,
      urls.issues,
      urls.analysis,
      urls.pr,
    ]);
  }
});

test("stale, incomplete, wrong-SHA and failing evidence fails closed", async () => {
  const cases: Array<(f: ReturnType<typeof fixture>) => void> = [
    (f) => {
      f.analysis.commit.sha = draft.base;
    },
    (f) => {
      f.analysis.branch = "other";
    },
    (f) => {
      f.analysis.base = "other";
    },
    (f) => {
      f.analysis.target = "other";
    },
    (f) => {
      f.analysis.url = "https://github.com/other/repo/pull/1";
    },
    (f) => {
      f.responses.set(urls.analysis, { pullRequests: [] });
    },
    (f) => {
      f.responses.set(urls.analysis, { pullRequests: [f.analysis, f.analysis] });
    },
    (f) => {
      f.checks.total_count = 101;
    },
    (f) => {
      f.checks.total_count = 0;
    },
    (f) => {
      f.checks.check_runs = [];
      f.checks.total_count = 0;
    },
    (f) => {
      f.run.head_sha = draft.base;
    },
    (f) => {
      f.run.app.id = 99;
    },
    (f) => {
      f.run.name = "unrelated";
    },
    (f) => {
      f.run.status = "in_progress";
    },
    (f) => {
      f.run.conclusion = "failure";
    },
    (f) => {
      f.checks.check_runs.push({ ...f.run, id: 2 });
      f.checks.total_count++;
    },
    (f) => {
      f.checks.check_runs.push({ ...f.run, id: 2, app: { id: 15368 }, conclusion: "failure" });
      f.checks.total_count++;
    },
    (f) => {
      f.pr.head.sha = draft.base;
    },
    (f) => {
      f.pr.head.ref = "other";
    },
    (f) => {
      f.pr.head.repo.full_name = "other/repo";
    },
    (f) => {
      f.pr.base.repo.full_name = "other/repo";
    },
    (f) => {
      f.pr.base.sha = draft.commit;
    },
    (f) => {
      f.pr.base.ref = "other";
    },
    (f) => {
      f.pr.state = "closed";
    },
    (f) => {
      f.pr.draft = false;
    },
    (f) => {
      f.pr.merged = true;
    },
    (f) => {
      f.gate.projectStatus.status = "ERROR";
    },
    (f) => {
      f.analysis.status.qualityGateStatus = "ERROR";
    },
    (f) => {
      f.analysis.analysisDate = "invalid";
    },
    (f) => {
      f.issues.total = -1;
    },
    (f) => {
      f.responses.set(urls.issues, { total: "0" });
    },
    (f) => {
      f.responses.set(urls.checks, null);
    },
  ];
  for (const change of cases) {
    const f = fixture();
    change(f);
    await assert.rejects(reviewDraft(draft, f.read));
  }
});

test("analysis and GitHub races fail closed", async () => {
  for (const race of ["date", "sha", "head", "base"]) {
    const f = fixture();
    let reads = 0;
    const read: Reader = async (url) => {
      if (url === (race === "date" || race === "sha" ? urls.analysis : urls.pr)) {
        if (++reads === 2) {
          if (race === "date") f.analysis.analysisDate = "2026-01-02T00:00:00Z";
          if (race === "sha") f.analysis.commit.sha = draft.base;
          if (race === "head") f.pr.head.sha = draft.base;
          if (race === "base") f.pr.base.sha = draft.commit;
        }
      }
      return f.read(url);
    };
    await assert.rejects(reviewDraft(draft, read));
  }
});

test("invalid inputs and unavailable evidence reject without fallback", async () => {
  for (const patch of [
    { number: 0 },
    { commit: "bad" },
    { base: "bad" },
    { repo: "demo/web?x=1" },
    { key: "local:demo" },
    { ref: "other" },
    { branch: "" },
  ]) {
    const f = fixture();
    await assert.rejects(reviewDraft({ ...draft, ...patch }, f.read));
    assert.equal(f.calls.length, 0);
  }
  await assert.rejects(
    reviewDraft(draft, async () => {
      throw Error("Unavailable");
    }),
  );
});
