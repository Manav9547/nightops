import test from "node:test";
import assert from "node:assert/strict";
import { patrol } from "../src/patrol.ts";
import { Outage } from "../src/observe.ts";
test("every patrol samples fresh state and returns a separate Omega execution", async () => {
  let reads = 0;
  const read = async () => ({
    sha: "b".repeat(40),
    ci: "success",
    gate: "OK",
    scanned: ++reads,
    findings: [],
  });
  const a = await patrol(read);
  const b = await patrol(read);
  assert.ok(a.execution && b.execution);
  assert.notEqual(a.execution, b.execution);
  assert.equal(b.snapshot.scanned, 2);
});
test("preserve provider retry delay across an Omega failure", async () => {
  await assert.rejects(
    patrol(async () => {
      throw new Outage("HTTP 429", 650);
    }),
    (e) => e instanceof Outage && e.wait === 650,
  );
});
