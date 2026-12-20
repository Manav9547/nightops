import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ledger } from "../src/ledger.ts";
import { schedule } from "../src/timetable.ts";

const SLOT = 300_000;
const HOURS = 96 * SLOT;
const START = Date.parse("2026-01-01T00:00:00Z");
function fixture(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "nightops-timetable-"));
  const meta = {
    id: "schedule",
    mode: "lab" as const,
    started: new Date(START).toISOString(),
    revision: "test",
    configHash: "test",
  };
  let db = new Ledger(root, meta);
  t.after(() => {
    db.close();
    rmSync(root, { recursive: true, force: true });
  });
  return {
    get db() {
      return db;
    },
    reopen() {
      db.close();
      db = new Ledger(root, { ...meta, started: new Date(START + SLOT).toISOString() });
      return db;
    },
  };
}
function virtual() {
  let wall = START;
  let mono = 0;
  return {
    utc: () => wall,
    mono: () => mono,
    sleep: async (ms: number) => {
      wall += ms;
      mono += ms;
    },
    jump(ms: number, monotonic = ms) {
      wall += ms;
      mono += monotonic;
    },
  };
}

test("96 unique fixed slots, snapshots, deadline and completed-run no-op", async (t) => {
  const f = fixture(t);
  const clock = virtual();
  const calls: number[] = [];
  let snapshots = 0;
  const hooks = {
    poll: async (_repo: string, slot: number) => {
      calls.push(slot);
    },
    snapshot: () => {
      snapshots++;
    },
    stopping: () => false,
  };
  const result = await schedule(f.db, ["a", "a"], hooks, clock);
  assert.deepEqual(
    calls,
    Array.from({ length: 96 }, (_, slot) => slot),
  );
  assert.equal(snapshots, 97);
  assert.deepEqual(result, {
    boots: 1,
    missed: 0,
    failures: 0,
    elapsedMs: HOURS + 10_000,
    continuousMs: HOURS + 10_000,
    complete: true,
    uninterrupted: true,
  });
  assert.deepEqual(f.db.read("schedule"), result);
  assert.deepEqual(await schedule(f.reopen(), ["a"], hooks, clock), result);
  assert.equal(calls.length, 96);
});

test("clean checkpoint and resume retain original start and never repeat slots", async (t) => {
  const f = fixture(t);
  const clock = virtual();
  const calls: number[] = [];
  const poll = async (_repo: string, slot: number) => {
    calls.push(slot);
  };
  const first = await schedule(
    f.db,
    ["a"],
    {
      poll,
      snapshot: () => {},
      stopping: () => clock.utc() >= START + SLOT,
    },
    clock,
  );
  assert.equal(first.complete, false);
  assert.deepEqual(calls, [0]);
  clock.jump(SLOT * 2);
  const result = await schedule(
    f.reopen(),
    ["a"],
    {
      poll,
      snapshot: () => {},
      stopping: () => false,
    },
    clock,
  );
  assert.equal(result.boots, 2);
  assert.equal(result.missed, 2);
  assert.equal(result.complete, true);
  assert.equal(result.uninterrupted, false);
  assert.equal(new Set(calls).size, calls.length);
  assert.deepEqual(calls.slice(0, 3), [0, 3, 4]);
  assert.ok(f.db.events().some((event) => event.action === "missed"));
});

test("bad lane is isolated and errors never contain exception secrets", async (t) => {
  const f = fixture(t);
  const clock = virtual();
  const good: number[] = [];
  const result = await schedule(
    f.db,
    ["bad", "good"],
    {
      poll: async (repo, slot) => {
        if (repo === "bad") throw new Error("token=DO_NOT_PERSIST\nsecret");
        good.push(slot);
      },
      snapshot: () => {},
      stopping: () => false,
    },
    clock,
  );
  assert.equal(result.failures, 96);
  assert.equal(good.length, 96);
  assert.equal(result.missed, 0);
  const errors = f.db.events().filter((event) => event.action === "error");
  assert.equal(errors.length, 96);
  assert.ok(errors.every((event) => event.detail === "poll hook failed"));
});

test("hung lane has one outstanding job; healthy lane finishes without waiting", async (t) => {
  const f = fixture(t);
  const clock = virtual();
  let hung = 0;
  let good = 0;
  const result = await schedule(
    f.db,
    ["hung", "good"],
    {
      poll: async (repo) => {
        if (repo === "hung") {
          hung++;
          await new Promise<void>(() => {});
        } else good++;
      },
      snapshot: () => {},
      stopping: () => false,
    },
    clock,
  );
  assert.equal(hung, 1);
  assert.equal(good, 96);
  assert.equal(result.missed, 96);
  assert.equal(result.complete, true);
  assert.equal(result.uninterrupted, false);
});

test("wall jumps record missed slots, never backfill, and cannot certify continuity", async (t) => {
  const f = fixture(t);
  const clock = virtual();
  const calls: number[] = [];
  const result = await schedule(
    f.db,
    ["a"],
    {
      poll: async (_repo, slot) => {
        calls.push(slot);
        if (slot === 0) clock.jump(3 * SLOT, 0);
      },
      snapshot: () => {},
      stopping: () => false,
    },
    clock,
  );
  assert.deepEqual(calls.slice(0, 3), [0, 3, 4]);
  assert.equal(result.missed, 2);
  assert.equal(result.complete, true);
  assert.equal(result.uninterrupted, false);
  assert.ok(f.db.events().some((event) => event.action === "clock"));
});

test("snapshot failures are sanitized and final checkpoint remains durable", async (t) => {
  const f = fixture(t);
  const result = await schedule(
    f.db,
    [],
    {
      poll: async () => {},
      snapshot: () => {
        throw new Error("private snapshot data");
      },
      stopping: () => true,
    },
    virtual(),
  );
  assert.equal(result.complete, false);
  assert.equal(result.failures, 1);
  assert.deepEqual(f.db.read("schedule"), result);
  assert.equal(f.db.events()[0]?.detail, "snapshot hook failed");
});

test("interrupted durable claim is missed rather than replayed", async (t) => {
  const f = fixture(t);
  f.db.save("schedule:state", {
    lanes: [{ repo: "a", through: 0, completed: -1, pending: 0 }],
    anomaly: false,
  });
  f.db.save("schedule", {
    boots: 1,
    missed: 0,
    failures: 0,
    elapsedMs: 0,
    continuousMs: 0,
    complete: false,
    uninterrupted: false,
  });
  const clock = virtual();
  const calls: number[] = [];
  const result = await schedule(
    f.reopen(),
    ["a"],
    {
      poll: async (_repo, slot) => {
        calls.push(slot);
      },
      snapshot: () => {},
      stopping: () => false,
    },
    clock,
  );
  assert.equal(calls[0], 1);
  assert.equal(result.missed, 1);
  assert.equal(result.boots, 2);
});
