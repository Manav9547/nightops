import { test } from "node:test";
import assert from "node:assert/strict";
import type { Profile } from "../src/catalog.ts";
import { sources } from "../src/local-scan.ts";
import { snapshot, scope } from "../src/project-github.ts";
import { pinned, patchFor, cleared, snippet } from "../src/external.ts";
import { selected } from "../src/targets.ts";
import { projectClient } from "../src/github.ts";
const issue = {
  id: "one",
  rule: "typescript:S6759",
  severity: "MINOR",
  line: 2,
  path: "app/src/Widget.tsx",
};
const profile: Profile = {
  repo: "Owner/project",
  branch: "trunk",
  sha: "a".repeat(40),
  language: "TypeScript",
  checked: "today",
  ci: "success",
  sonar: "local:p",
  analysis: "abc",
  gate: "OK",
  partial: false,
  total: 1,
  findings: [issue],
  projects: [
    {
      root: "app",
      language: "TypeScript",
      framework: "Vite",
      manager: "npm",
      test: "npm test",
      build: "",
      supported: true,
    },
  ],
};
test("only known findings on fully discovered packages qualify", () => {
  assert.deepEqual(selected(profile, "app", "one"), issue);
  for (const change of [
    { partial: true },
    { ci: "pending" },
    { analysis: "" },
    { gate: "stale" },
    { findings: [issue, issue] },
    { findings: [{ ...issue, path: "app/src/Widget.spec.tsx" }] },
    { findings: [{ ...issue, rule: "typescript:unknown" }] },
  ])
    assert.throws(() => selected({ ...profile, ...change }, "app", "one"));
  assert.throws(() => selected(profile, "elsewhere", "one"));
  assert.throws(() => pinned(profile, "b".repeat(40)));
  assert.throws(() => scope(profile));
});
test("incomplete, linked, oversized or corrupt Git trees cannot reach Docker", async () => {
  const blob = { path: issue.path, mode: "100644", size: 1, type: "blob", sha: profile.sha };
  for (const [file, truncated] of [
    [blob, true],
    [{ ...blob, mode: "120000" }, false],
    [{ ...blob, size: 3000000 }, false],
    [blob, false],
  ]) {
    await assert.rejects(
      snapshot(profile, "app", async (url) =>
        url.includes("/git/trees/")
          ? { tree: [file], truncated }
          : { encoding: "base64", content: "YQ==", sha: profile.sha },
      ),
    );
  }
});
test("local scanner receives source files without repository settings", () => {
  const tar = sources("app", {
    "src/ok.ts": "export {}",
    "package.json": "secret",
    "sonar-project.properties": "secret",
    "src/.env": "secret",
  });
  assert.ok(tar.includes("app/src/ok.ts"));
  assert.ok(!tar.includes("secret"));
  assert.throws(() => sources("../", { "src/bad.ts": "x" }));
});
test("missing or still-present problems do not count as cleared", () => {
  cleared(issue, profile, { findings: [], total: 0, gate: "OK" });
  assert.throws(() => cleared(issue, profile, profile));
  assert.throws(() => cleared(issue, profile, { findings: [], total: 3, gate: "OK" }));
  assert.throws(() => cleared(issue, profile, { findings: [], total: 0, gate: "ERROR" }));
});
test("downloadable patch preserves unchanged context and line endings", () => {
  assert.equal(
    patchFor("src/a.ts", "a\nb\nc\n", "a\nx\nc\n"),
    "--- a/src/a.ts\n+++ b/src/a.ts\n@@ -1,3 +1,3 @@\n a\n-b\n+x\n c\n",
  );
  assert.throws(() => snippet("a\npassword = 'hidden'", issue));
  assert.throws(() => patchFor(issue.path, "same", "same"));
});
test("project draft client binds the owner, target branch, path and marker", async () => {
  const calls: string[] = [];
  const { remote, prepare } = projectClient(
    async (route, data) => {
      calls.push(route);
      if (route === "/git/ref/heads/trunk") return { object: { sha: profile.sha } };
      if (route.startsWith("/contents/")) return { type: "file", content: "YQ==" };
      if (route.startsWith("/git/commits/")) return { tree: { sha: profile.sha } };
      if (route.startsWith("/pulls?")) return [];
      if (route === "/pulls") {
        assert.deepEqual(data, {
          base: "trunk",
          head: "repair",
          draft: true,
          title: "title",
          body: "marker\n\nbody",
        });
        return {
          number: 8,
          body: "marker",
          state: "open",
          head: { sha: profile.sha, repo: { full_name: profile.repo } },
          base: { ref: "trunk" },
        };
      }
      return { sha: "e".repeat(40) };
    },
    { repo: profile.repo, branch: profile.branch, path: issue.path, title: "title", body: "body" },
  );
  assert.equal(await prepare(profile.sha, "a", "b"), "e".repeat(40));
  await remote.find("repair");
  assert.equal(await remote.draft("repair", "marker"), 8);
  assert.ok(calls.includes("/contents/" + issue.path + "?ref=" + profile.sha));
  assert.ok(calls.includes("/pulls?state=all&base=trunk&head=Owner%3Arepair"));
  await assert.rejects(prepare(profile.sha, "changed", "b"));
});
