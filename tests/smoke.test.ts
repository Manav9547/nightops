import assert from "node:assert/strict";
import { once } from "node:events";
import { test } from "node:test";
import { createRoomsServer } from "../examples/rooms/src/http.ts";
import { Rooms } from "../examples/rooms/src/rooms.ts";

test("HTTP routes, validation, replay and parallel race", async () => {
  const rooms = new Rooms();
  const server = createRoomsServer(rooms);
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const address = server.address();
  assert.ok(address && typeof address !== "string");
  const base = `http://127.0.0.1:${address.port}`;
  const booking = {
    room: "R01",
    start: "2026-12-19T10:00:00Z",
    end: "2026-12-19T11:00:00Z",
    capacity: 2,
    idempotencyKey: "http",
  };
  const post = (body: unknown) =>
    fetch(`${base}/reservations`, { method: "POST", body: JSON.stringify(body) });
  try {
    assert.deepEqual(await (await fetch(`${base}/health`)).json(), { status: "ok" });
    assert.deepEqual(await (await fetch(`${base}/rooms`)).json(), [
      { id: "R01", capacity: 4 },
      { id: "R02", capacity: 8 },
    ]);
    const query = new URLSearchParams({
      room: booking.room,
      start: booking.start,
      end: booking.end,
    });
    assert.deepEqual(await (await fetch(`${base}/availability?${query}`)).json(), {
      available: true,
    });
    assert.equal((await fetch(`${base}/availability`)).status, 400);
    assert.equal((await post({ ...booking, capacity: 99 })).status, 400);
    assert.equal((await fetch(`${base}/reservations`, { method: "POST", body: "{" })).status, 400);
    const first = await post(booking);
    assert.equal(first.status, 201);
    const original: unknown = await first.json();
    const replay = await post(booking);
    assert.equal(replay.status, 200);
    assert.deepEqual(await replay.json(), original);
    assert.equal((await post({ ...booking, capacity: 3 })).status, 409);
    assert.deepEqual(await (await fetch(`${base}/availability?${query}`)).json(), {
      available: false,
    });
    const race = await Promise.all(
      Array.from({ length: 8 }, (_, index) =>
        post({ ...booking, room: "R02", idempotencyKey: `race-${index}` }),
      ),
    );
    assert.deepEqual(
      race.map((response) => response.status).sort(),
      [201, 409, 409, 409, 409, 409, 409, 409],
    );
    assert.deepEqual(await (await fetch(`${base}/metrics`)).json(), { reservations: 3, audits: 2 });
    assert.equal((await fetch(`${base}/missing`)).status, 404);
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
    rooms.close();
  }
});
