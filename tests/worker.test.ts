import { test } from "node:test";
import assert from "node:assert/strict";
import { decode, applyReplacement } from "../src/worker.ts";
test("worker rejects ambiguous edits, tools, permission errors and malformed output", () => {
  const good = {
    exit_code: 0,
    outcome: { status: "completed" },
    tools: { calls: 0 },
    final_text: JSON.stringify({ old: "a", replacement: "$&" }),
  };
  const reply = decode(JSON.stringify(good));
  assert.equal(applyReplacement("ab", reply), "$&b");
  assert.throws(() => applyReplacement("aa", reply));
  assert.throws(() => applyReplacement("b", reply));
  for (const bad of [
    { exit_code: 1 },
    { tools: { calls: 1 } },
    { outcome: { status: "failed" } },
    { final_text: "" },
  ]) {
    assert.throws(() => decode(JSON.stringify({ ...good, ...bad })));
  }
  assert.throws(() => decode("oops"));
  assert.throws(() => applyReplacement("ab", '{"old":"a","replacement":"a"}'));
});
