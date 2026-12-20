import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDraft } from "../lab/draft-evidence.ts";
import { hash, type Receipt } from "../src/ledger.ts";

const source = "synthetic candidate\n";
const head = "a".repeat(40);
function fixture(): Receipt[] {
  return [
    ["Engineer", "proposal", "completed", hash(source), ""],
    ["Inspector", "isolation", "passed", hash(source), ""],
    ["Publisher", "publish-intent", "pending", hash(source), ""],
    ["Publisher", "draft", "pending", head, "https://github.com/Manav9547/nightops/pull/14"],
    ["Inspector", "remote", "reviewable", head, ""],
  ].map(([role = "", action = "", outcome = "", digest = "", detail = ""], seq) => ({
    role,
    action,
    outcome,
    digest,
    detail,
    seq,
    utc: "",
    ms: 0,
  }));
}
function at(events: Receipt[], index: number): Receipt {
  const event = events[index];
  assert.ok(event);
  return event;
}
test("happy path permits unrelated workflow rows and does not mutate inputs", () => {
  const events = fixture();
  events.splice(2, 0, { ...at(events, 0), role: "Sentinel", action: "scan" });
  const before = JSON.stringify(events);
  assert.deepEqual(checkDraft(events, head, source), []);
  assert.equal(JSON.stringify(events), before);
});
test("rejects modified candidate, bad heads and mismatched commits", () => {
  assert.ok(checkDraft(fixture(), head, source + "changed").length);
  for (const bad of ["", "a".repeat(39), "g".repeat(40), head.toUpperCase(), "b".repeat(40)])
    assert.ok(checkDraft(fixture(), bad, source).length);
  for (const index of [0, 1, 2, 3, 4]) {
    const events = fixture();
    at(events, index).digest = "b".repeat(index < 3 ? 64 : 40);
    assert.ok(checkDraft(events, head, source).length);
  }
});
test("rejects ordering, failure, missing and duplicate stages", () => {
  for (let index = 0; index < 5; index++) {
    for (const change of ["order", "failure", "missing", "duplicate", "failed duplicate"]) {
      const events = fixture();
      const event = at(events, index);
      if (change === "order") events.reverse();
      if (change === "failure") event.outcome = "failed";
      if (change === "missing") events.splice(index, 1);
      if (change.includes("duplicate"))
        events.push({ ...event, outcome: change === "duplicate" ? event.outcome : "failed" });
      assert.ok(checkDraft(events, head, source).length, `${index}: ${change}`);
    }
  }
  const events = fixture();
  at(events, 3).detail += "/files";
  assert.ok(checkDraft(events, head, source).length);
});
