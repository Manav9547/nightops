import { test } from "node:test";
import { once } from "node:events";
import assert from "node:assert/strict";
import { createConsole } from "../src/console.ts";

test("console streams state and only accepts same-origin, allowlisted job controls", async (t) => {
  const server = createConsole();
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  t.after(() => {
    server.close();
  });
  const address = server.address();
  assert(address && typeof address === "object");
  const origin = "http://127.0.0.1:" + address.port;
  const post = (action: string, source = origin) =>
    fetch(origin + "/api/control", {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: source },
      body: JSON.stringify({ action }),
    });
  assert.equal((await post("scan", "https://example.org")).status, 403);
  assert.equal((await post("write")).status, 400);
  assert.equal((await post("resume")).status, 409);
  assert.equal((await post("interrupt")).status, 409);
  assert.equal((await fetch(origin + "/.env")).status, 404);
  const repos = origin + "/api/repositories";
  assert.deepEqual(((await (await fetch(repos)).json()) as { jobs: unknown[] }).jobs, []);
  for (const record of [
    { action: "inspect", repo: "https://evil.test/a" },
    { action: "draft", repo: "ab/c", sha: "a".repeat(40) },
    { action: "scan", repo: "a/b", command: "foo" },
  ]) {
    assert.equal(
      (
        await fetch(repos, {
          method: "POST",
          headers: { Origin: origin, "content-type": "application/json" },
          body: JSON.stringify(record),
        })
      ).status,
      400,
    );
  }
  assert.equal(
    (
      await fetch(repos, {
        method: "POST",
        headers: { Origin: "https://example.com", "content-type": "application/json" },
        body: "{}",
      })
    ).status,
    403,
  );
  const stream = await fetch(origin + "/api/events");
  assert.match(stream.headers.get("Content-Type") ?? "", /text\/event-stream/);
  const reader = stream.body?.getReader();
  assert(reader);
  const read = async () => new TextDecoder().decode((await reader.read()).value);
  assert.match(await read(), /"status":"idle"/);
  assert.equal((await post("watch")).status, 202);
  assert.match(await read(), /"status":"running"/);
  assert.equal((await post("scan")).status, 409);
  assert.equal((await post("stop")).status, 202);
  await reader.cancel();
});
