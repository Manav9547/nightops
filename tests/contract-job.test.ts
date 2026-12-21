import assert from "node:assert/strict";
import { test } from "node:test";
import { readFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { allows, pins, type Adapter } from "../src/capability.ts";
import { noDuplicate, ready, validateBaseline } from "../src/contract-io.ts";
import { contractFlow } from "../src/contract-flow.ts";
import { readFleet } from "../src/fleet-policy.ts";
import type { Profile } from "../src/catalog.ts";
import { Ledger, hash } from "../src/ledger.ts";
import { contractInfo, locate, boundedEdit } from "../src/contract-policy.ts";
import { patchFor } from "../src/external.ts";

const spec: Adapter = { id: "score", path: "rank.py", recovery: true };
const profile: Profile = {
  repo: "example/rank",
  sha: "a".repeat(40),
  branch: "main",
  partial: false,
  ci: "none",
  gate: "NONE",
  analysis: "c",
  total: 0,
  findings: [],
  sonar: "org_rank",
  projects: [],
  checked: "2026",
  language: "Python",
};
const grant = {
  repo: profile.repo,
  sha: profile.sha,
  branch: "main",
  id: spec.id,
  path: spec.path,
};
test("only the pinned operator scope can draft within three distinct repositories", () => {
  const grants = pins(JSON.stringify([grant]));
  assert.ok(allows(profile, spec, grants));
  for (const p of [{ sha: "b".repeat(40) }, { repo: "example/another" }, { branch: "dev" }])
    assert.ok(!allows({ ...profile, ...p }, spec, grants));
  assert.ok(!allows(profile, { ...spec, path: "other.py" }, grants));
  assert.ok(!allows(profile, { ...spec, id: "suffix" }, grants));
  assert.ok(!allows(profile, spec, []));
  assert.throws(() => pins(JSON.stringify([grant, grant])));
  assert.throws(() =>
    pins(JSON.stringify([1, 2, 3, 4].map((i) => ({ ...grant, repo: "owner/repo" + i })))),
  );
  assert.throws(() => pins(JSON.stringify([{ ...grant, path: "../other.py" }])));
});
test("contract fleet cannot mix permissions or change the branch", () => {
  const list = readFleet(JSON.parse(readFileSync("fleet-contracts.json", "utf8")));
  const target = list.find((t) => t.adapter);
  assert.equal(list.filter((t) => t.mode === "contract").length, 3);
  assert.throws(() => readFleet([{ ...target, branch: "dev" }, list[0]]));
  assert.throws(() => readFleet([{ ...list[0], mode: "draft" }, target]));
});
test("network errors cannot turn into approval or a claim of remote coverage", async () => {
  const local = { ...profile, analysis: "", gate: "not connected" };
  assert.equal(ready(local, false), true);
  assert.equal(ready(local, true), false);
  for (const changed of [
    { ci: "attention" },
    { ci: "unavailable" },
    { partial: true },
    { gate: "unavailable" },
    { gate: "stale" },
  ])
    assert.equal(ready({ ...local, ...changed }, false), false);
  await assert.rejects(noDuplicate(profile, "fix", async () => [{ head: { ref: "fix" } }]));
  await assert.rejects(
    noDuplicate(profile, "fix", async () => Array(100).fill({ head: { ref: "other" } })),
  );
  await noDuplicate(profile, "fix", async () => []);
  const ticket = { id: "1", path: "a.py", rule: "python:S3923", line: 1, severity: "MAJOR" };
  const current = { ...profile, gate: "OK", total: 1, findings: [ticket] };
  assert.throws(() => validateBaseline(profile, current, ticket));
  assert.throws(() => validateBaseline(current, profile, ticket));
  validateBaseline(current, current, ticket);
});
test("a restarted process reuses verified artifacts across poll timestamps and rejects altered inputs", async () => {
  const root = mkdtempSync(join(tmpdir(), "contract-"));
  const meta = {
    id: "test",
    started: new Date().toISOString(),
    mode: "lab" as const,
    revision: profile.sha,
    configHash: "cfg",
  };
  let db = new Ledger(root, meta);
  try {
    const source = contractInfo("score").line + "\n";
    const ticket = locate("score", spec.path, source);
    const line = "    norm = max(0.0, min(val / max_val, 1.0))";
    const after = boundedEdit("score", ticket, source, line);
    const digest = hash(after);
    const ctx = {
      profile,
      ticket,
      source,
      ...spec,
      baseline: { ...profile, analysis: "local" },
      checkpoint: async () => assert.fail("repeated verification"),
    };
    const save = (k: string, v: unknown) => db.save("contract-flow:" + k, v);
    save(
      "baseline",
      [1, 2].map(() => ({ tests: 8, failed: ["negative", "negative-inverted"] })),
    );
    save("decision", { selected: ticket, plan: "plan", review: "review" });
    save("candidate", { line, digest });
    const scan = {
      analysis: "preview",
      gate: "OK",
      before: 0,
      after: 0,
      revision: digest.slice(0, 40),
    };
    save("checks", { tests: 8, digest, build: false, failures: [], scan });
    save("execution", "workflow");
    save("verified", {
      repo: profile.repo,
      sha: profile.sha,
      root: "",
      issue: ticket,
      execution: "workflow",
      analysis: "local",
      tests: 8,
      build: false,
      digest,
      patch: patchFor(ticket.path, source, after),
      failures: [...contractInfo("score").failures],
      scan,
    });
    assert.equal((await contractFlow(db, ctx)).digest, digest);
    db.close();
    db = new Ledger(root, meta);
    const resumed = await contractFlow(db, {
      ...ctx,
      profile: { ...profile, checked: "later", execution: "next poll" },
    });
    assert.equal(resumed.execution, "workflow");
    assert.equal(db.read("contract-flow:attempts"), undefined);
    await assert.rejects(
      contractFlow(db, { ...ctx, profile: { ...profile, sha: "b".repeat(40) } }),
    );
    save("candidate", { line, digest: "invalid" });
    await assert.rejects(contractFlow(db, ctx));
  } finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
