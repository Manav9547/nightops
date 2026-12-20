import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkExternal } from "../lab/external-evidence.ts";
import { hash } from "../src/ledger.ts";

const load = (name: string) =>
  JSON.parse(readFileSync(new URL(`../runs/external-01/${name}.json`, import.meta.url), "utf8"));
const source = "controlled decoded head source\n";
function fixture() {
  const job = structuredClone(load("repair"));
  job.result.digest = hash(source);
  const sonar = load("sonar");
  const events = load("events");
  const pr = {
    number: 1,
    state: "open",
    draft: true,
    merged: false,
    merged_at: null,
    changed_files: 1,
    additions: 1,
    deletions: 1,
    head: { sha: job.result.draft.commit, repo: { full_name: job.repo } },
    base: { sha: job.sha, repo: { full_name: job.repo } },
  };
  return { job, sonar, events, pr };
}
type Fixture = ReturnType<typeof fixture>;
const check = (f: Fixture, text = source) => checkExternal(f.job, f.sonar, f.events, f.pr, text);

test("canonical archived evidence with controlled source and REST PR; no remote inference", () => {
  const f = fixture();
  const before = JSON.stringify(f);
  assert.deepEqual(check(f), []);
  assert.equal(JSON.stringify(f), before);
  assert.ok(check(f, source + "changed").length);
  assert.notEqual(load("repair").result.digest, hash(source));
});

test("rejects unbound PR, source, issue, scans and local receipts", () => {
  const changes: Array<(f: Fixture) => void> = [
    (f) => {
      f.pr.number = 2;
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
      f.pr.changed_files = 2;
    },
    (f) => {
      f.pr.additions = 2;
    },
    (f) => {
      f.pr.deletions = 0;
    },
    (f) => {
      f.pr.head.sha = "a".repeat(40);
    },
    (f) => {
      f.pr.base.sha = "b".repeat(40);
    },
    (f) => {
      f.pr.head.repo.full_name = "other/company-brain";
    },
    (f) => {
      f.pr.base.repo.full_name = "other/company-brain";
    },
    (f) => {
      f.job.status = "failed";
    },
    (f) => {
      f.job.result.issue.line++;
    },
    (f) => {
      f.job.result.digest = "0".repeat(64);
    },
    (f) => {
      f.job.result.tests++;
    },
    (f) => {
      f.job.result.build = false;
    },
    (f) => {
      f.job.result.scan.gate = "ERROR";
    },
    (f) => {
      f.sonar.base.analysis = "wrong";
    },
    (f) => {
      f.sonar.base.findings.shift();
    },
    (f) => {
      f.sonar.base.findings[0].id = "wrong";
    },
    (f) => {
      f.sonar.draft.sha = f.job.sha;
    },
    (f) => {
      f.sonar.draft.analysis = f.job.result.scan.analysis;
    },
    (f) => {
      f.sonar.draft.gate = "ERROR";
    },
    (f) => {
      f.sonar.draft.total++;
    },
    (f) => {
      f.sonar.draft.findings[0] = { ...f.job.result.issue, id: "new-id" };
    },
    (f) => {
      f.events.reverse();
    },
    (f) => {
      f.events[16].outcome = "failed";
    },
    (f) => {
      f.events[18].detail = "Candidate: 62 tests passed";
    },
    (f) => {
      f.events.splice(19, 1);
    },
    (f) => {
      f.events.push({ ...f.events[19] });
    },
    (f) => {
      f.events.pop();
    },
    (f) => {
      f.job.log.pop();
    },
  ];
  for (const [index, change] of changes.entries()) {
    const f = fixture();
    change(f);
    assert.ok(check(f).length, `mutation ${index}`);
  }
});

test("fails closed on missing, null and malformed JSON shapes", () => {
  for (const bad of [undefined, null, false, 1, "", [], {}, { result: null }]) {
    const f = fixture();
    assert.ok(checkExternal(bad, f.sonar, f.events, f.pr, source).length);
    assert.ok(checkExternal(f.job, bad, f.events, f.pr, source).length);
    assert.ok(checkExternal(f.job, f.sonar, bad, f.pr, source).length);
    assert.ok(checkExternal(f.job, f.sonar, f.events, bad, source).length);
  }
  const f = fixture();
  f.events[0] = null;
  assert.ok(check(f).length);
});
