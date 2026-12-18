import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config.ts";
import { observe } from "../src/observe.ts";
const config = loadConfig();
const sha = "a".repeat(40);
const run = {
  id: 42,
  head_sha: sha,
  event: "push",
  head_branch: "main",
  head_repository: { full_name: config.repo },
  status: "completed",
  conclusion: "failure",
};
function read(runs: unknown[], revision = sha) {
  return async (url: string) => {
    if (url.includes("/commits/")) return { sha };
    if (url.includes("/runs?")) return { workflow_runs: runs };
    if (url.includes("analyses")) return { analyses: [{ revision }] };
    if (url.includes("qualitygates")) return { projectStatus: { status: "OK" } };
    const issue = { key: "one", component: "file", line: 1, rule: "test" };
    return { issues: [issue, issue], paging: { total: 2 } };
  };
}
test("only trusted current pushes count, duplicate findings collapse", async () => {
  const data = await observe(
    config,
    read([{ ...run, head_repository: null }, { ...run, event: "pull_request" }, run, run]),
  );
  assert.equal(data.ci, "failure");
  assert.equal(data.findings.length, 2);
  assert.deepEqual((await observe(config, read([run]))).findings, data.findings);
});
test("stale analysis and cancelled or obsolete runs cannot trigger writes", async () => {
  const data = await observe(
    config,
    read(
      [
        { ...run, head_sha: "b".repeat(40) },
        { ...run, conclusion: "cancelled" },
      ],
      "outdated",
    ),
  );
  assert.equal(data.gate, "stale");
  assert.deepEqual(data.findings, []);
  await assert.rejects(observe(config, async () => ({})));
});
