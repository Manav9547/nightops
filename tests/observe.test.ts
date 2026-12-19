import assert from "node:assert/strict";
import { test } from "node:test";
import { loadConfig } from "../src/config.ts";
import { observe, Outage } from "../src/observe.ts";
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
    if (url.includes("analyses")) return { analyses: [{ revision, key: "analysis-one" }] };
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
  assert.equal(data.analysisId, "analysis-one");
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

test("gate uses an encoded analysis ID and main-branch Sonar queries", async () => {
  const key = "analysis /?&+#";
  const fallback = read([run]);
  const urls: string[] = [];
  const data = await observe(config, async (url) => {
    urls.push(url);
    if (url.includes("analyses")) return { analyses: [{ revision: sha, key }] };
    return fallback(url);
  });
  const project = encodeURIComponent(config.sonarKey);
  assert.equal(data.analysisId, key);
  assert.equal(data.gate, "OK");
  assert.equal(
    urls.filter((url) => url.endsWith("project=" + project + "&branch=main&ps=1")).length,
    2,
  );
  assert.ok(
    urls.includes(
      "https://sonarcloud.io/api/qualitygates/project_status?analysisId=" + encodeURIComponent(key),
    ),
  );
  assert.ok(urls.some((url) => url.includes("&branch=main&resolved=false")));
  assert.ok(!urls.some((url) => url.includes("projectKey=")));
  assert.equal(
    data.findings.find((finding) => finding.kind === "sonar")?.ref,
    "https://sonarcloud.io/project/issues?id=" + project + "&open=one",
  );
});

test("missing analysis identity is stale without requesting the gate", async () => {
  for (const analysis of [
    undefined,
    {},
    { key: "id" },
    { revision: sha },
    { revision: sha, key: "" },
    { revision: sha, key: "   " },
    { revision: null, key: "id" },
    { revision: sha, key: null },
  ]) {
    const fallback = read([run]);
    const data = await observe(config, async (url) => {
      if (url.includes("analyses")) return { analyses: analysis ? [analysis] : [] };
      assert.ok(!url.includes("qualitygates") && !url.includes("issues/search"));
      return fallback(url);
    });
    assert.equal(data.gate, "stale");
    assert.equal(data.analysisId, undefined);
    assert.equal(data.ci, "failure");
    assert.deepEqual(
      data.findings.map((finding) => finding.kind),
      ["actions"],
    );
  }
});

test("analysis moving during issue pagination discards only Sonar findings", async () => {
  for (const latest of [
    { revision: sha, key: "analysis-two" },
    { revision: "b".repeat(40), key: "analysis-one" },
    {},
  ]) {
    let analyses = 0;
    let pages = 0;
    const fallback = read([run]);
    const data = await observe(config, async (url) => {
      if (url.includes("analyses")) {
        analyses++;
        if (analyses === 2) {
          assert.equal(pages, 2);
          return { analyses: [latest] };
        }
      }
      if (url.includes("issues/search")) {
        pages++;
        assert.equal(new URL(url).searchParams.get("p"), String(pages));
        return {
          issues: [{ key: "issue-" + pages, component: "file", rule: "test" }],
          paging: { total: 101 },
        };
      }
      return fallback(url);
    });
    assert.equal(analyses, 2);
    assert.equal(data.gate, "stale");
    assert.equal(data.analysisId, undefined);
    assert.equal(data.ci, "failure");
    assert.equal(data.scanned, 3);
    assert.deepEqual(data.findings, [
      {
        id: (await observe(config, read([run], "outdated"))).findings[0]?.id,
        kind: "actions",
        ref: "https://github.com/" + config.repo + "/actions/runs/42",
      },
    ]);
  }
});

test("Sonar 404 preserves GitHub context without partial Sonar findings", async () => {
  for (const stage of ["analyses", "qualitygates", "issues/search", "recheck"]) {
    let analyses = 0;
    const fallback = read([run]);
    const data = await observe(config, async (url) => {
      if (url.includes("analyses")) analyses++;
      if (url.includes(stage) || (stage === "recheck" && analyses === 2))
        throw new Outage("sonarcloud.io HTTP 404");
      return fallback(url);
    });
    assert.equal(data.gate, "unavailable (404)");
    assert.equal(data.analysisId, undefined);
    assert.equal(data.sha, sha);
    assert.equal(data.ci, "failure");
    assert.equal(data.findings.length, 1);
    assert.equal(data.findings[0]?.ref, "https://github.com/" + config.repo + "/actions/runs/42");
  }
});

test("Sonar authorization and rate-limit failures remain safe failures", async () => {
  for (const status of [401, 403, 429]) {
    for (const stage of ["analyses", "qualitygates", "issues/search", "recheck"]) {
      let analyses = 0;
      const fallback = read([run]);
      const error = new Outage("sonarcloud.io HTTP " + status, 120);
      await assert.rejects(
        observe(config, async (url) => {
          if (url.includes("analyses")) analyses++;
          if (url.includes(stage) || (stage === "recheck" && analyses === 2)) throw error;
          return fallback(url);
        }),
        (caught) => caught === error,
      );
    }
  }
});
