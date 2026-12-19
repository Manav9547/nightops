import test from "node:test";
import assert from "node:assert/strict";
import { github, reconcile } from "../src/github.ts";

test("GitHub prepares one fixed file against the pinned parent, never updates a ref in place", async (t) => {
  const sha = "a".repeat(40);
  const routes: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const path = url.split("/nightops")[1] ?? "";
    routes.push(path);
    assert.equal(options.redirect, "error");
    const body = JSON.parse(String(options.body ?? "{}"));
    if (path.startsWith("/git/ref/")) return Response.json({ object: { sha } });
    if (path.startsWith("/contents/"))
      return Response.json({ type: "file", content: Buffer.from("before").toString("base64") });
    if (path.startsWith("/git/commits/")) return Response.json({ tree: { sha } });
    if (path === "/git/trees")
      assert.deepEqual(body, {
        base_tree: sha,
        tree: [
          { path: "examples/rooms/src/rooms.ts", mode: "100644", type: "blob", content: "after" },
        ],
      });
    if (path === "/git/commits") assert.deepEqual(body.parents, [sha]);
    return Response.json({ sha });
  });
  const client = github("dummy");
  assert.equal(await client.prepare(sha, "before", "after"), sha);
  assert.deepEqual(routes.slice(-2), ["/git/trees", "/git/commits"]);
  await assert.rejects(client.prepare(sha, "wrong", "after"), /Remote source/);
  await assert.rejects(client.prepare("b".repeat(40), "before", "after"), /Stale/);
  assert.equal(routes.filter((route) => route === "/git/commits").length, 1);
});
test("Publisher stops on auth failure", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 403 }));
  await assert.rejects(github("dummy").remote.base(), /403/);
});

test("only a successful SonarCloud app check at the PR head unlocks review", async (t) => {
  const sha = "a".repeat(40);
  const base = { sha: "b".repeat(40) };
  const head = { sha, ref: "nightops/fix-test", repo: { full_name: "Manav9547/nightops" } };
  const pull = { number: 7, head, base: { ...base, ref: "main" }, state: "open", body: null };
  const run = {
    head_sha: sha,
    check_suite_id: 7,
    head_branch: head.ref,
    head_repository: head.repo,
    event: "pull_request",
    conclusion: "success",
    pull_requests: [pull],
  };
  const ci = {
    head_sha: sha,
    check_suite: { id: 7 },
    name: "check",
    app: { slug: "github-actions" },
    conclusion: "success",
  };
  const sonar = { ...ci, name: "SonarCloud Code Analysis", app: { slug: "sonarqubecloud" } };
  let checks = [ci, sonar];
  t.mock.method(globalThis, "fetch", async (url: string) => {
    if (url.endsWith("/pulls/7")) return Response.json(pull);
    if (url.endsWith("/commits/main")) return Response.json(base);
    if (url.includes("/actions/")) return Response.json({ workflow_runs: [run] });
    assert.match(url, /check-runs/);
    return Response.json({ check_runs: checks });
  });
  const status = () => reconcile(7, sha, base.sha);
  assert.equal(await status(), "reviewable");
  run.pull_requests = [];
  assert.equal(await status(), "reviewable");
  checks = [{ ...ci, check_suite: { id: 8 } }, sonar];
  assert.equal(await status(), "pending");
  checks = [ci, sonar];
  run.head_branch = "untrusted";
  assert.equal(await status(), "pending");
  run.head_branch = head.ref;
  for (const invalid of [
    { conclusion: "neutral" },
    { head_sha: base.sha },
    { app: ci.app },
    { name: "check" },
  ]) {
    checks = [ci, { ...sonar, ...invalid }];
    assert.equal(await status(), "pending");
  }
  checks = [ci, sonar, sonar];
  assert.equal(await status(), "pending");
  checks = [ci, { ...sonar, conclusion: "failure" }];
  assert.equal(await status(), "failed");
});
