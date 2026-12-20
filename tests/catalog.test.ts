import { test } from "node:test";
import assert from "node:assert/strict";
import { inspect } from "../src/inspection.ts";
import { quality, tree, projectKey, type Reader } from "../src/catalog.ts";
const sha = "a".repeat(40);
const key = "demo_web";
const issue = {
  key: "one",
  rule: "typescript:S7773",
  component: "demo_web:src/app.ts",
  line: 12,
  severity: "MINOR",
};
function fixture(override: Record<string, unknown> = {}): Reader {
  return async (url) => {
    const path = new URL(url).pathname;
    const responses: Record<string, unknown> = {
      "/repos/demo/web": {
        full_name: "demo/web",
        private: false,
        language: "TypeScript",
        default_branch: "trunk",
      },
      "/repos/demo/web/commits/trunk": { sha },
      ["/repos/demo/web/git/trees/" + sha]: {
        tree: [
          { mode: "100644", type: "blob", path: "package.json", size: 80, sha },
          { mode: "120000", type: "blob", path: "link", sha },
        ],
        truncated: false,
      },
      ["/repos/demo/web/git/blobs/" + sha]: {
        sha,
        content: btoa('{"scripts":{"test":"node --test"}}'),
        encoding: "base64",
      },
      ["/repos/demo/web/commits/" + sha + "/check-runs"]: {
        total_count: 1,
        check_runs: [
          {
            head_sha: sha,
            app: { slug: "github-actions" },
            status: "completed",
            conclusion: "success",
          },
        ],
      },
      "/api/project_analyses/search": { analyses: [{ key: "analysis", revision: sha }] },
      "/api/qualitygates/project_status": { projectStatus: { status: "ERROR" } },
      "/api/issues/search": { issues: [issue], paging: { total: 1 } },
      ...override,
    };
    if (!Object.hasOwn(responses, path)) throw Error("Unexpected URL");
    return responses[path];
  };
}
test("Omega observes the default branch and a matched Sonar finding", async () => {
  const p = await inspect("demo/web", "", fixture());
  assert.equal(p.sonar, key);
  assert.equal(p.ci, "success");
  assert.equal(p.gate, "ERROR");
  assert.equal(p.findings[0]?.path, "src/app.ts");
  assert.equal(p.projects[0]?.test, "npm test");
  assert.match(p.execution ?? "", /^workflow_run_/);
  assert.deepEqual((await tree(p.repo, sha, fixture())).blocked, ["link"]);
});
test("missing, changing and unrelated analyses never return verified findings", async () => {
  for (const scenario of [[], [{ revision: "b".repeat(40), key: "other" }]])
    assert.equal(
      (
        await quality(
          key,
          "trunk",
          sha,
          fixture({ "/api/project_analyses/search": { analyses: scenario } }),
        )
      ).gate,
      "stale",
    );
  let n = 0;
  const changing = await quality(key, "trunk", sha, async (u) =>
    u.includes("project_analyses")
      ? { analyses: [{ key: String(++n), revision: sha }] }
      : fixture()(u),
  );
  assert.equal(changing.gate, "stale");
  assert.equal(changing.findings.length, 0);
  await assert.rejects(
    quality(
      key,
      "trunk",
      sha,
      fixture({
        "/api/issues/search": {
          issues: [{ ...issue, component: "other:path" }],
          paging: { total: 1 },
        },
      }),
    ),
  );
});
test("private repositories and injected project keys are refused", async () => {
  await assert.rejects(
    inspect(
      "demo/web",
      "",
      fixture({ "/repos/demo/web": { full_name: "demo/web", private: true } }),
    ),
  );
  for (const value of ["", "owner/repo", "a?x=1", "x\n", "a&b=1"])
    assert.throws(() => projectKey(value));
});
