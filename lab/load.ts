import { once } from "node:events";
import { strict as assert } from "node:assert";
import { createRoomsServer } from "../examples/rooms/src/http.ts";
import { Rooms } from "../examples/rooms/src/rooms.ts";
import { setTimeout as wait } from "node:timers/promises";

const db = new Rooms();
const server = createRoomsServer(db);
server.listen(0, "127.0.0.1");
await once(server, "listening");
try {
  const address = server.address();
  assert.ok(address && typeof address === "object");
  const base = "http://127.0.0.1:" + address.port;
  const start = performance.now();
  const timings: number[] = [];
  const read = async (path: string) => {
    const response = await fetch(base + path, { signal: AbortSignal.timeout(3000) });
    assert.equal(response.status, 200);
    return response.json();
  };
  await read("/health");
  async function user(i: number) {
    await read("/rooms");
    const params = {
      room: "R02",
      start: `2026-12-19T1${i}:00:00Z`,
      end: `2026-12-19T1${i + 1}:00:00Z`,
    };
    const response = await fetch(base + "/reservations", {
      method: "POST",
      body: JSON.stringify({ ...params, capacity: 1, idempotencyKey: "load-" + i }),
    });
    assert.equal(response.status, 201);
    await response.json();
    while (performance.now() - start < 30000) {
      const before = performance.now();
      const result = await read("/availability?" + new URLSearchParams(params));
      assert.deepEqual(result, { available: false });
      timings.push(performance.now() - before);
      await wait(125);
    }
  }
  await Promise.all([user(0), user(1)]);
  const p95 = timings.sort((a, b) => a - b)[Math.floor(timings.length * 0.95)];
  console.log({
    mode: "lab",
    users: 2,
    reads: timings.length,
    elapsedMs: performance.now() - start,
    p95,
  });
  assert.ok(p95 !== undefined && p95 < 500);
} finally {
  server.close();
  db.close();
}
