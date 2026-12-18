import assert from "node:assert/strict";
import { test } from "node:test";
import { boundary } from "../lab/boundary.ts";
import { Rooms, RoomsError } from "../examples/rooms/src/rooms.ts";

test("a disposable boundary mutation fails the same oracle twice", () => {
  const trial = boundary();
  assert.ok(trial.mutation.failures.length);
  assert.notEqual(trial.baseline.sha256, trial.mutation.sha256);
});
test("invalid calendar months are client errors", (t) => {
  const rooms = new Rooms();
  t.after(() => rooms.close());
  assert.throws(
    () => rooms.availability("R01", "2026-13-19T12:00:00Z", "2026-12-19T14:00:00Z"),
    (e) => e instanceof RoomsError && e.status === 400,
  );
});
