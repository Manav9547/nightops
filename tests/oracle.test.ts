import assert from "node:assert/strict";
import { test } from "node:test";
import { Rooms } from "../examples/rooms/src/rooms.ts";

test("oracle: touching intervals are independently bookable", () => {
  const rooms = new Rooms();
  try {
    for (const [start, end, key] of [
      ["08:00", "09:00", "before"],
      ["10:00", "11:00", "after"],
    ]) {
      const input = {
        room: "R01",
        start: `2026-12-19T${start}:00Z`,
        end: `2026-12-19T${end}:00Z`,
        capacity: 1,
        idempotencyKey: key,
      };
      assert.equal(rooms.availability(input.room, input.start, input.end), true);
      assert.equal(rooms.reserve(input).replayed, false);
    }
    assert.deepEqual(rooms.metrics(), { reservations: 3, audits: 2 });
  } finally {
    rooms.close();
  }
});

test("oracle: repeated stale reads never authorize overlapping writes", () => {
  const rooms = new Rooms();
  try {
    for (let round = 0; round < 5; round++) {
      const start = `2026-12-${20 + round}T09:00:00Z`;
      const end = `2026-12-${20 + round}T10:00:00Z`;
      const snapshots = Array.from({ length: 6 }, () => rooms.availability("R02", start, end));
      assert.ok(snapshots.every(Boolean));
      let successes = 0;
      for (let index = 0; index < snapshots.length; index++) {
        try {
          rooms.reserve({
            room: "R02",
            start,
            end,
            capacity: 1,
            idempotencyKey: `${round}-${index}`,
          });
          successes++;
        } catch (error) {
          assert.equal((error as { status: number }).status, 409);
        }
      }
      assert.equal(successes, 1);
      assert.equal(rooms.availability("R02", start, end), false);
    }
    assert.deepEqual(rooms.metrics(), { reservations: 6, audits: 5 });
  } finally {
    rooms.close();
  }
});
