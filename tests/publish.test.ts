import assert from "node:assert/strict";
import { test } from "node:test";
import { publish, type Remote, verdict } from "../src/publish.ts";

const base = "a".repeat(40);
const sha = "b".repeat(40);
const incident = "c".repeat(64);
const branch = `nightops/fix-${incident}`;
const marker = `<!-- nightops:incident:${incident} -->`;

class Fake implements Remote {
  main = base;
  ref: string | null = null;
  prs: Awaited<ReturnType<Remote["find"]>> = [];
  creates = 0;
  drafts = 0;
  loseCreate = false;
  loseDraft = false;
  onFind = () => {};
  async base() {
    return this.main;
  }
  async head(name: string) {
    assert.equal(name, branch);
    return this.ref;
  }
  async create(name: string, value: string) {
    assert.equal(name, branch);
    assert.equal(this.ref, null);
    this.creates++;
    this.ref = value;
    if (this.loseCreate) throw new Error("lost create response");
  }
  async find(name: string) {
    assert.equal(name, branch);
    this.onFind();
    return this.prs;
  }
  async draft(name: string, value: string) {
    assert.equal(name, branch);
    assert.equal(value, marker);
    this.drafts++;
    this.prs.push({ number: 7, state: "open", sha, marker: value });
    if (this.loseDraft) throw new Error("lost draft response");
    return 7;
  }
}

test("publishes once and reconciles repeated invocations", async () => {
  const remote = new Fake();
  assert.equal(await publish(remote, base, sha, incident), 7);
  assert.equal(await publish(remote, base, sha, incident), 7);
  assert.equal(remote.creates, 1);
  assert.equal(remote.drafts, 1);
});

for (const loss of ["loseCreate", "loseDraft"] as const) {
  test(`reconciles ${loss} without duplicates`, async () => {
    const remote = new Fake();
    remote[loss] = true;
    await assert.rejects(publish(remote, base, sha, incident), /lost/);
    assert.equal(await publish(remote, base, sha, incident), 7);
    assert.equal(remote.creates, 1);
    assert.equal(remote.drafts, 1);
  });
}

test("rejects malformed inputs before touching remote", async () => {
  for (const args of [
    ["a", sha, incident],
    [base, sha.toUpperCase(), incident],
    [base, sha, "C".repeat(64)],
    [base, sha, `${incident}\n`],
  ]) {
    const remote = new Fake();
    remote.base = async () => {
      throw new Error("remote touched");
    };
    await assert.rejects(publish(remote, args[0] ?? "", args[1] ?? "", args[2] ?? ""), /invalid/);
  }
});

test("rejects stale main and conflicting branch without writes", async () => {
  for (const field of ["main", "ref"] as const) {
    const remote = new Fake();
    remote[field] = "d".repeat(40);
    await assert.rejects(publish(remote, base, sha, incident), /moved/);
    assert.equal(remote.creates + remote.drafts, 0);
  }
});

test("refuses main and branch races before drafting", async () => {
  for (const field of ["main", "ref"] as const) {
    const remote = new Fake();
    remote.ref = sha;
    remote.onFind = () => {
      remote[field] = "d".repeat(40);
    };
    await assert.rejects(publish(remote, base, sha, incident), /moved/);
    assert.equal(remote.drafts, 0);
  }
});

test("reconciles a PR appearing during branch creation", async () => {
  const remote = new Fake();
  const create = remote.create.bind(remote);
  remote.create = async (name, value) => {
    await create(name, value);
    remote.prs.push({ number: 9, state: "open", sha, marker });
  };
  assert.equal(await publish(remote, base, sha, incident), 9);
  assert.equal(remote.drafts, 0);
});

test("refuses closed, ambiguous, wrong-revision and foreign PRs", async () => {
  const pr = { number: 7, state: "open", sha, marker };
  for (const prs of [
    [{ ...pr, state: "closed" }],
    [pr, pr],
    [{ ...pr, sha: base }],
    [{ ...pr, marker: "foreign" }],
  ]) {
    const remote = new Fake();
    remote.ref = sha;
    remote.prs = prs;
    await assert.rejects(publish(remote, base, sha, incident), /PR/);
    assert.equal(remote.creates + remote.drafts, 0);
  }
});

test("verdict requires both successful checks at the exact head", () => {
  const success = { sha, status: "success" };
  assert.equal(verdict(sha, success, success), "reviewable");
  for (const status of [
    "failure",
    "failed",
    "error",
    "cancelled",
    "timed_out",
    "pending",
    "queued",
    "unknown",
  ]) {
    const expected = ["pending", "queued", "unknown"].includes(status) ? "pending" : "failed";
    assert.equal(verdict(sha, { sha, status }, success), expected);
    assert.equal(verdict(sha, success, { sha, status }), expected);
  }
  assert.equal(verdict(sha, { ...success, sha: base }, success), "pending");
  assert.equal(verdict(sha, success, { sha: base, status: "failure" }), "pending");
  assert.equal(verdict("short", success, success), "pending");
});
