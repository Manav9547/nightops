import assert from "node:assert/strict";
import { test } from "node:test";
import { Rooms, RoomsError } from "../examples/rooms/src/rooms.ts";

const booking = {
  room: "R01",
  start: "2026-12-19T10:00:00Z",
  end: "2026-12-19T11:00:00Z",
  capacity: 2,
  idempotencyKey: "booking",
};
const status = (code: number) => (error: unknown) =>
  error instanceof RoomsError && error.status === code;

test("adjacency, conflict and idempotent replay", () => {
  const rooms = new Rooms();
  try {
    assert.equal(rooms.availability(booking.room, booking.start, booking.end), true);
    const first = rooms.reserve(booking);
    assert.equal(first.replayed, false);
    assert.equal(rooms.availability(booking.room, booking.start, booking.end), false);
    assert.deepEqual(rooms.reserve(booking), { reservation: first.reservation, replayed: true });
    assert.deepEqual(rooms.metrics(), { reservations: 2, audits: 1 });
    assert.throws(() => rooms.reserve({ ...booking, capacity: 3 }), status(409));
    assert.throws(() => rooms.reserve({ ...booking, idempotencyKey: "other" }), status(409));
    rooms.reserve({
      ...booking,
      start: booking.end,
      end: "2026-12-19T12:00:00Z",
      idempotencyKey: "after",
    });
    rooms.reserve({
      ...booking,
      start: "2026-12-19T08:00:00Z",
      end: "2026-12-19T09:00:00Z",
      idempotencyKey: "before",
    });
  } finally {
    rooms.close();
  }
});

test("invalid input consistently returns 400", () => {
  const rooms = new Rooms();
  try {
    for (const input of [
      null,
      [],
      "bad",
      { ...booking, room: "R03" },
      ...[0, -1, 1.5, 5, "2", null].map((capacity) => ({ ...booking, capacity })),
      ...[
        "bad",
        "2026-13-01T00:00:00Z",
        "2026-02-30T00:00:00Z",
        "2026-12-19T25:00:00Z",
        "2026-12-19T10:00:00",
        "2026-12-19T10:00:00+24:00",
        booking.end,
      ].map((start) => ({ ...booking, start })),
      ...["", " ", null, 1].map((idempotencyKey) => ({ ...booking, idempotencyKey })),
    ])
      assert.throws(() => rooms.reserve(input), status(400));
    assert.deepEqual(rooms.metrics(), { reservations: 1, audits: 0 });
  } finally {
    rooms.close();
  }
});

test("audit failure rolls back reservation and idempotency key", () => {
  const rooms = new Rooms();
  try {
    rooms.db.exec(
      "CREATE TRIGGER fail_audit BEFORE INSERT ON audit BEGIN SELECT RAISE(ABORT, 'audit failure'); END;",
    );
    assert.throws(() => rooms.reserve(booking), /audit failure/);
    assert.deepEqual(rooms.metrics(), { reservations: 1, audits: 0 });
    assert.equal(rooms.availability(booking.room, booking.start, booking.end), true);
    rooms.db.exec("DROP TRIGGER fail_audit");
    assert.equal(rooms.reserve(booking).replayed, false);
    assert.deepEqual(rooms.metrics(), { reservations: 2, audits: 1 });
  } finally {
    rooms.close();
  }
});
