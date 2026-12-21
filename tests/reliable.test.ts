import assert from "node:assert/strict";
import test from "node:test";
import type { Reader } from "../src/catalog.ts";
import { withinFleetDeadline } from "../src/fleet.ts";
import { ReadFailure, reliable } from "../src/reliable.ts";

const url = "https://user:secret@example.com/private?token=secret";

test("successful GET is read once", async () => {
  let calls = 0;
  const value = { ok: true };
  const read = reliable(async () => {
    calls++;
    return value;
  });
  assert.equal(await read(url), value);
  assert.equal(calls, 1);
});

for (const error of [
  new TypeError("fetch failed"),
  new TypeError("Failed to fetch"),
  new DOMException("private timeout details", "TimeoutError"),
  new ReadFailure(undefined, true),
  ...[408, 429, 500, 502, 503, 599].flatMap((status) => [
    new ReadFailure(status),
    Error("HTTP " + status),
  ]),
]) {
  test(
    "transient failure gets at most three attempts: " +
      error.name +
      " " +
      (error instanceof ReadFailure ? (error.status ?? "transport") : "fetch"),
    async () => {
      let calls = 0;
      const delays: number[] = [];
      const retries: [string, number][] = [];
      const read = reliable(
        async () => {
          calls++;
          throw error;
        },
        (origin, attempt) => retries.push([origin, attempt]),
        {
          sleep: async (ms) => {
            delays.push(ms);
          },
          random: () => 1,
        },
      );
      await assert.rejects(read(url), (actual) => actual === error);
      assert.equal(calls, 3);
      assert.deepEqual(delays, [500, 750]);
      assert.deepEqual(retries, [
        ["https://example.com", 2],
        ["https://example.com", 3],
      ]);
    },
  );
}

for (const error of [
  ...[400, 401, 403, 404, 409, 422, 600].map((status) => new ReadFailure(status)),
  new SyntaxError("invalid JSON"),
  new TypeError("invalid input"),
  new DOMException("cancelled", "AbortError"),
  Error("unexpected response"),
  Error("HTTP 503 private URL"),
]) {
  test("permanent failures are not retried: " + error.message, async () => {
    let calls = 0;
    const read = reliable(
      async () => {
        calls++;
        throw error;
      },
      () => assert.fail("unexpected retry"),
      { sleep: async () => assert.fail("unexpected delay") },
    );
    await assert.rejects(read(url), (actual) => actual === error);
    assert.equal(calls, 1);
  });
}

test("recovers on the final attempt with bounded injected jitter", async () => {
  let calls = 0;
  const delays: number[] = [];
  const read: Reader = async () => {
    if (++calls < 3) throw new ReadFailure(429);
    return "recovered";
  };
  assert.equal(
    await reliable(read, undefined, {
      sleep: async (ms) => {
        delays.push(ms);
      },
      random: () => -1,
    })(url),
    "recovered",
  );
  assert.equal(calls, 3);
  assert.deepEqual(delays, [250, 500]);
});

test("each independent GET has its own attempt budget", async () => {
  let calls = 0;
  const read = reliable(
    async () => {
      if (++calls % 2) throw new ReadFailure(503);
      return calls;
    },
    undefined,
    { sleep: async () => {} },
  );
  assert.equal(await read(url), 2);
  assert.equal(await read(url), 4);
});

test("sanitized transport failures contain no underlying details", () => {
  assert.equal(new ReadFailure(undefined, true).message, "Read transport failed");
  assert.equal(new ReadFailure(503).message, "HTTP 503");
  assert.equal(new ReadFailure(503).cause, undefined);
});

test("fleet permits every slot until the actual eight-hour deadline", () => {
  const started = "2026-01-01T00:00:00.000Z";
  const start = Date.parse(started);
  for (let slot = 0; slot < 96; slot++)
    assert.equal(withinFleetDeadline(started, false, start + slot * 5 * 60_000), true);
  assert.equal(withinFleetDeadline(started, false, start + 8 * 60 * 60_000 - 1), true);
  assert.equal(withinFleetDeadline(started, false, start + 8 * 60 * 60_000), false);
  assert.equal(withinFleetDeadline(started, false, start + 9 * 60 * 60_000), false);
  assert.equal(withinFleetDeadline(started, true, start), false);
  assert.equal(withinFleetDeadline("invalid", false, start), false);
  assert.equal(withinFleetDeadline(started, false, start - 1), false);
});
