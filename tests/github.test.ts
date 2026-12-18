import test from "node:test";
import assert from "node:assert/strict";
import { github } from "../src/github.ts";

test("GitHub prepares one fixed file against the pinned parent, never updates a ref in place", async (t) => {
  const sha = "a".repeat(40);
  const routes: string[] = [];
  t.mock.method(globalThis, "fetch", async (url: string, options: RequestInit) => {
    const path = url.split("/nightops")[1] ?? "";
    routes.push(path);
    assert.equal(options.redirect, "error");
    const body = JSON.parse(String(options.body ?? "{}"));
    if (path.startsWith("/git/ref/")) return Response.json({ object: { sha } });
    if (path.startsWith("/contents/"))
      return Response.json({ type: "file", content: Buffer.from("before").toString("base64") });
    if (path.startsWith("/git/commits/")) return Response.json({ tree: { sha } });
    if (path === "/git/trees")
      assert.deepEqual(body, {
        base_tree: sha,
        tree: [
          { path: "examples/rooms/src/rooms.ts", mode: "100644", type: "blob", content: "after" },
        ],
      });
    if (path === "/git/commits") assert.deepEqual(body.parents, [sha]);
    return Response.json({ sha });
  });
  const client = github("dummy");
  assert.equal(await client.prepare(sha, "before", "after"), sha);
  assert.deepEqual(routes.slice(-2), ["/git/trees", "/git/commits"]);
  await assert.rejects(client.prepare(sha, "wrong", "after"), /Remote source/);
  await assert.rejects(client.prepare("b".repeat(40), "before", "after"), /Stale/);
  assert.equal(routes.filter((route) => route === "/git/commits").length, 1);
});
test("Publisher stops on auth failure", async (t) => {
  t.mock.method(globalThis, "fetch", async () => new Response(null, { status: 403 }));
  await assert.rejects(github("dummy").remote.base(), /403/);
});
