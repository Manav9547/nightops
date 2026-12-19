import { strict as assert } from "node:assert";
import { PassThrough } from "node:stream";
import { setImmediate as turn } from "node:timers/promises";
import { createRoomsServer } from "../examples/rooms/src/http.ts";
import { Rooms } from "../examples/rooms/src/rooms.ts";

// Exercise the actual request listener, without sockets, sleeps or dependencies.
async function request(rooms: Rooms, segments: Buffer[]) {
  const server = createRoomsServer(rooms);
  const input = Object.assign(new PassThrough(), { method: "POST", url: "/reservations" });
  let status = 0;
  let complete = false;
  let body: Record<string, unknown> = {};
  const response = {
    writeHead(code: number) {
      status = code;
    },
    end(text: string) {
      body = JSON.parse(text) as Record<string, unknown>;
      complete = true;
    },
  };
  try {
    assert.equal(server.emit("request", input, response), true);
    for (const segment of segments) {
      input.write(segment);
      // The async iterator must drain each segment before the next is offered.
      // Decoder-held incomplete UTF-8 bytes are intentionally not readable bytes.
      await turn();
      for (let attempt = 0; input.readableLength > 0 && attempt < 100; attempt++) await turn();
      assert.equal(input.readableLength, 0, "Request listener did not consume segment");
    }
    input.end();
    for (let attempt = 0; !complete && attempt < 100; attempt++) await turn();
    assert.ok(complete, "Request listener did not complete");
    return { status, body };
  } finally {
    input.destroy();
    server.close();
  }
}

function booking(key: string): Buffer {
  return Buffer.from(
    JSON.stringify({
      room: "R02",
      start: "2030-01-01T10:00:00Z",
      end: "2030-01-01T11:00:00Z",
      capacity: 1,
      idempotencyKey: key,
    }),
  );
}

function fragment(body: Buffer): Buffer[] {
  const cuts = [0];
  for (let index = 0; index < body.length; index++) {
    const byte = body[index];
    if (byte !== undefined && byte >= 0xc2 && byte <= 0xf4) cuts.push(index + 1);
  }
  cuts.push(body.length);
  return cuts.slice(1).map((end, index) => body.subarray(cuts[index], end));
}

async function scenario(key: string, split: boolean) {
  const rooms = new Rooms();
  try {
    const baseline = rooms.metrics();
    const bytes = booking(key);
    const first = await request(rooms, split ? fragment(bytes) : [bytes]);
    const retry = await request(rooms, [bytes]);
    const metrics = rooms.metrics();
    return {
      first: first.status,
      key: typeof first.body.idempotencyKey === "string" ? first.body.idempotencyKey : "",
      retry: retry.status,
      same: typeof first.body.id === "string" && first.body.id === retry.body.id,
      oneWrite:
        metrics.reservations === baseline.reservations + 1 &&
        metrics.audits === baseline.audits + 1,
    };
  } finally {
    rooms.close();
  }
}

async function main() {
  const primary = await scenario("Zürich", true);
  // Cover two-, three- and four-byte boundaries independently of the primary key.
  let boundaries = true;
  for (const key of ["é", "東京🙂"]) {
    const result = await scenario(key, true);
    const decoded = JSON.parse(
      fragment(booking(key))
        .map((part) => part.toString())
        .join(""),
    ) as { idempotencyKey: string };
    const preserved = primary.key === "Zürich";
    const expectedKey = preserved ? key : decoded.idempotencyKey;
    const expectedRetry = preserved ? 200 : 409;
    boundaries =
      boundaries &&
      result.first === 201 &&
      result.key === expectedKey &&
      result.retry === expectedRetry &&
      result.same === preserved &&
      result.oneWrite;
  }
  const normal = await scenario("control", false);
  const control =
    boundaries &&
    normal.first === 201 &&
    normal.key === "control" &&
    normal.retry === 200 &&
    normal.same &&
    normal.oneWrite;
  const rooms = new Rooms();
  let oversize: number;
  try {
    // Valid JSON exactly at the cap must work; one extra whitespace byte must not.
    const bytes = booking("cap");
    const capped = Buffer.concat([bytes, Buffer.alloc(65536 - bytes.length, 0x20)]);
    const atCap = await request(rooms, [capped]);
    assert.equal(atCap.status, 201, "64KiB body rejected");
    oversize = (await request(rooms, [Buffer.concat([capped, Buffer.from(" ")])])).status;
  } finally {
    rooms.close();
  }
  console.log(JSON.stringify({ ...primary, oversize, control }));
}

await main().catch((error: unknown) => {
  console.error(error);
  process.exitCode = 1;
});
