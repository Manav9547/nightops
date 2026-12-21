import assert from "node:assert/strict";
import test from "node:test";
import { contractIds, probe, validateContractResult } from "../src/contracts.ts";
import type { Contract } from "../src/contracts.ts";

const fixtures: Record<Contract, { tests: number; failed: string[] }> = {
  score: {
    tests: 8,
    failed: [
      "negative",
      "negative-inverted",
      "fractional",
      "fractional-inverted",
      "saturated",
      "saturated-inverted",
      "null",
      "null-inverted",
    ],
  },
  suffix: {
    tests: 7,
    failed: ["zinc", "syncorp", "distinct-inc", "zinc-inc", "private-limited", "spaces", "empty"],
  },
  redundant: {
    tests: 4,
    failed: ["public-member", "public-nonmember", "redacted-member", "redacted-nonmember"],
  },
};

for (const id of contractIds) {
  test(`${id}: accepts passes, individual failures and full failures`, () => {
    const fixture = fixtures[id];
    for (const failed of [[], ...fixture.failed.map((label) => [label]), fixture.failed]) {
      const result = { tests: fixture.tests, failed };
      assert.deepEqual(validateContractResult(id, JSON.stringify(result)), result);
    }
  });

  test(`${id}: rejects malformed and forged responses without leaking content`, () => {
    const { tests, failed } = fixtures[id];
    const label = failed[0];
    const invalid: unknown[] = [
      null,
      [],
      true,
      1,
      "private diagnostic",
      {},
      { tests },
      { failed: [] },
      { tests: tests - 1, failed: [] },
      { tests: tests + 1, failed: [] },
      { tests: String(tests), failed: [] },
      { tests: tests + 0.5, failed: [] },
      { tests, failed: null },
      { tests, failed: "negative" },
      { tests, failed: [null] },
      { tests, failed: [1] },
      { tests, failed: [{}] },
      { tests, failed: ["private diagnostic"] },
      { tests, failed: [label, label] },
      { tests, failed: [], extra: "private diagnostic" },
    ];
    for (const value of invalid) {
      assert.throws(() => validateContractResult(id, JSON.stringify(value)), {
        message: "Invalid contract response",
      });
    }
    for (const output of ["", "private diagnostic", "{}\n{}", "x".repeat(16_385)]) {
      assert.throws(() => validateContractResult(id, output), {
        message: "Invalid contract response",
      });
    }
  });
}

test("failure labels cannot cross contract boundaries", () => {
  assert.throws(
    () => validateContractResult("score", JSON.stringify({ tests: 8, failed: ["zinc"] })),
    {
      message: "Invalid contract response",
    },
  );
});

test("unknown runtime IDs are rejected by the validator", () => {
  assert.throws(() => validateContractResult("unknown" as Contract, "{}"), {
    message: "Invalid contract response",
  });
});

test("invalid probe inputs fail before Docker is needed", async () => {
  await assert.rejects(probe("unknown" as Contract, ""), { message: "Unknown contract" });
  await assert.rejects(probe("score", "x".repeat(1_048_577)), {
    message: "Invalid contract source",
  });
  await assert.rejects(probe("suffix", "é".repeat(524_289)), {
    message: "Invalid contract source",
  });
  await assert.rejects(probe("score", null as unknown as string), {
    message: "Invalid contract source",
  });
});
