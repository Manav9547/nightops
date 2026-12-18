import { test } from "node:test";
import assert from "node:assert/strict";
import { duration, shift } from "../src/shift.ts";
import { loadConfig } from "../src/config.ts";
import { observe, Outage } from "../src/observe.ts";

test("schedule bounds reject accidental writes and invalid timing", async () => {
  assert.equal(duration("7h"), 25200000);
  assert.equal(duration("5m"), 300000);
  for (const input of ["-1s", "0m", "25h", "1min", ""]) assert.throws(() => duration(input));
  const settings = {
    mode: "dry-run" as const,
    id: "test",
    interval: 300000,
    duration: 0,
    write: true,
  };
  await assert.rejects(shift(settings), /Unsafe/);
  await assert.rejects(shift({ ...settings, write: false, interval: 1000 }), /Unsafe/);
});
test("Sonar 404 preserves GitHub facts and cannot imply a passing gate", async () => {
  const read = async (url: string) => {
    if (url.includes("/commits/")) return { sha: "a".repeat(40) };
    if (url.includes("/runs?")) return { workflow_runs: [] };
    throw new Outage("sonarcloud.io HTTP 404");
  };
  const result = await observe(loadConfig(), read);
  assert.equal(result.gate, "unavailable (404)");
  assert.equal(result.sha, "a".repeat(40));
  assert.equal(result.ci, "missing");
});
