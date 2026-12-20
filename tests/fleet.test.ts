import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Profile, Issue } from "../src/catalog.ts";
import { readFleet, shortlist, incident, approved, reserve } from "../src/fleet-policy.ts";
import { Ledger } from "../src/ledger.ts";
import { handover } from "../src/fleet.ts";

const repo = "sample/app",
  sha = "a".repeat(40);
const first: Issue = {
  id: "1",
  path: "app/src/a.ts",
  rule: "typescript:S2871",
  line: 5,
  severity: "CRITICAL",
};
const second = { ...first, id: "2", line: 7 };
const profile: Profile = {
  repo,
  sha,
  branch: "main",
  language: "TS",
  sonar: "sample_app",
  gate: "NONE",
  ci: "none",
  checked: "now",
  partial: false,
  analysis: "sample",
  total: 2,
  findings: [first, second],
  projects: [
    {
      root: "app",
      language: "TS",
      supported: true,
      test: "vitest",
      framework: "react",
      manager: "npm",
      build: "tsc",
    },
  ],
};
const target = {
  repo,
  branch: "main",
  key: profile.sonar,
  mode: "draft" as const,
  root: "app",
  prior: [],
};
const other = { ...target, repo: "sample/other", mode: "monitor" as const };

test("fleet requires distinct safe public coordinates and explicit pinned write capability", () => {
  assert.equal(readFleet([target, other]).length, 2);
  for (const bad of [
    { repo: "SAMPLE/app" },
    { root: "../other" },
    { mode: "transport" },
    { key: "local:abc" },
    { mode: "write" },
    { branch: "--all" },
  ]) {
    assert.throws(() => readFleet([target, { ...other, ...bad }]));
  }
  const env = { NIGHTOPS_DRAFT_REPO: repo, NIGHTOPS_DRAFT_BASE: sha };
  assert.ok(approved(target, profile, env));
  assert.ok(!approved(target, profile, {}));
  assert.ok(!approved(target, { ...profile, sha: "b".repeat(40) }, env));
  assert.ok(!approved({ ...target, mode: "monitor" }, profile, env));
  assert.ok(!approved(target, { ...profile, branch: "feature" }, env));
});

test("prior repair branches suppress only the matching incident and reject incomplete evidence", async () => {
  const prior = { head: { ref: "nightops/fix-" + incident(profile, first) } };
  const next = await shortlist(profile, "app", async () => [prior]);
  assert.deepEqual(
    next.map((i) => i.id),
    ["2"],
  );
  assert.match(next[0]?.goal ?? "", /localeCompare/);
  await assert.rejects(shortlist(profile, "app", async () => Array(100).fill(prior)));
  await assert.rejects(shortlist({ ...profile, total: 3 }, "app", async () => []));
});

test("one durable incident per repository across reopen and no private context in the report", () => {
  const dir = mkdtempSync(join(tmpdir(), "fleet-"));
  const meta = {
    mode: "lab" as const,
    id: "test",
    started: "now",
    configHash: "test",
    revision: sha,
  };
  let db = new Ledger(dir, meta);
  try {
    db.save("baseline:" + repo, "private facts");
    const id = reserve(db, profile, second);
    db.close();
    db = new Ledger(dir, meta);
    assert.equal(reserve(db, profile, second), id);
    assert.throws(() => reserve(db, profile, first));
    assert.equal(db.events().length, 1);
    assert.doesNotMatch(JSON.stringify(handover(db, [target, other])), /private facts/);
  } finally {
    db.close();
    rmSync(dir, { recursive: true, force: true });
  }
});
