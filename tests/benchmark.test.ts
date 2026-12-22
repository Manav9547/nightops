import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { hash } from "../src/ledger.ts";
import {
  cases,
  image,
  snapshots,
  target,
  apply,
  challenge,
  checkInput,
  consistent,
  feedback,
  localize,
  verified,
  type Suite,
} from "../lab/benchmark.ts";

const source = "def other():\n    return 3\n\ndef probe(n):\n    return n + 1\n";
const red: Suite = {
  inventory: "a".repeat(64),
  skipped: 0,
  tests: 7,
  failed: ["input", "holdout"],
  evidence: [
    { id: "input", test: "assert mi.probe(1) == 1", error: "2 != 1", lines: [] },
    { id: "holdout", test: "assert mi.probe(10) == 10", error: "secret-example", lines: [] },
  ],
};
const green = { ...red, failed: [], evidence: [] };
const edit = { old: "return n + 1", replacement: "return n" };

test("historical replay reveals only the first failing method per implicated definition", () => {
  assert.deepEqual(
    localize(source, red).map((e) => e.name),
    ["probe"],
  );
  const prompt = challenge(source, red);
  assert.match(prompt, /mi\.probe\(1\)/);
  assert.doesNotMatch(prompt, /secret-example|probe\(10\)|def other/);
  assert.throws(() => challenge(source, green), /localization/);
  assert.throws(() => checkInput("padding", { "tests/test_more.py": "replacement" }), /changed/);
});
test("only unique non-overlapping edits in implicated code can be replayed", () => {
  assert.equal(apply(source, red, { edits: [edit] }), source.replace(edit.old, edit.replacement));
  for (const edits of [
    [edit, edit],
    [{ ...edit, old: "return 3" }],
    [{ ...edit, old: "not here" }],
    [{ ...edit, old: "return" }],
    [{ ...edit, replacement: "import sys" }],
    [{ ...edit, replacement: edit.old }],
    [{ ...edit, path: "other.py" }],
    [],
  ])
    assert.throws(() => apply(source, red, { edits }));
});
test("a passing replay requires the same inventory, no skips and a real initial failure", () => {
  verified(red, green);
  assert.throws(() => consistent(green, green));
  assert.throws(() => verified(red, red));
  for (const change of [{ tests: 6 }, { skipped: 1 }, { inventory: "b".repeat(64) }]) {
    assert.throws(() => verified(red, { ...green, ...change }));
  }
});

test("only a strict reduction in the original failures can request feedback", () => {
  const rejection = { ...red, failed: ["holdout"] };
  const prompt = feedback(source, red, rejection, { edits: [edit] });
  assert.match(prompt, /secret-example/);
  for (const invalid of [
    red,
    green,
    { ...rejection, failed: ["unrelated"] },
    { ...rejection, skipped: 1 },
    { ...rejection, evidence: [] },
  ]) {
    assert.throws(() => feedback(source, red, invalid, { edits: [edit] }));
  }
});

type Finding = { id: string; rule: string; path: string };
type Entry = { action: string; outcome: string; digest: string; seq: number };

for (const name of cases) {
  test(`recorded ${name} replay binds the edits and local analyses to the workflow trace`, () => {
    const archive = JSON.parse(
      readFileSync(new URL("../runs/replay-01/" + name + ".json", import.meta.url), "utf8"),
    );
    assert.deepEqual(archive.input, snapshots[name]);
    assert.equal(archive.meta.revision, archive.input.base);
    assert.equal(archive.meta.configHash, archive.input.digest);
    assert.equal(archive.image, image);
    assert.match(archive.execution, /^workflow_run_[\da-f-]+$/);
    assert.match(archive.inventory, /^[a-f0-9]{64}$/);
    assert.equal(archive.skipped, 0);
    assert.deepEqual(archive.residual ?? archive.remaining, []);
    assert.match(archive.reference.digest, /^[a-f0-9]{64}$/);
    assert.equal(typeof archive.reference.same, "boolean");
    if (archive.correction) {
      assert.ok(archive.remaining.length > 0 && archive.remaining.length < archive.failed.length);
      assert.notEqual(archive.retryScan.digest, archive.after.digest);
      assert.equal(archive.retryScan.gate, "OK");
    }
    assert.ok(archive.tests > 0 && archive.failed.length > archive.scope.length);
    assert.equal(archive.after.gate, "OK");
    assert.notEqual(archive.before.analysis, archive.after.analysis);
    assert.notEqual(archive.before.digest, archive.after.digest);
    for (const scan of [archive.before, archive.after, archive.retryScan].filter(Boolean)) {
      assert.equal(scan.total, scan.findings.length);
      for (const item of scan.findings as Finding[]) {
        assert.equal(item.path, target);
        assert.ok(
          archive.before.findings.some(
            (old: Finding) => old.id === item.id && old.rule === item.rule,
          ),
        );
      }
    }
    const events: Entry[] = archive.trace;
    assert.deepEqual(
      events.map((e) => e.action),
      [
        "before",
        "red",
        "advisory",
        "proposal",
        "green",
        "after",
        ...(archive.correction ? ["correction", "retrySuite", "retryScan"] : []),
        "advisory",
      ],
    );
    events.forEach((event, i) => {
      assert.equal(event.seq, i + 1);
      assert.equal(event.outcome, "completed");
      if (["before", "proposal", "after", "correction", "retryScan"].includes(event.action)) {
        assert.equal(event.digest, hash(hash(JSON.stringify(archive[event.action]))));
      }
    });
  });
}
