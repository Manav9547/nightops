import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { eligible, workTransport } from "../src/transport-watch.ts";
import { transportSource, httpSource } from "../src/transport-draft.ts";
import { adviser } from "../src/shift.ts";
import { hash, Ledger } from "../src/ledger.ts";
import { transportCandidate } from "../lab/transport.ts";
import { transportClient } from "../src/github.ts";
import { publish } from "../src/publish.ts";

const revision = "a".repeat(40);
const commit = "b".repeat(40);
const snapshot = {
  sha: revision,
  ci: "success",
  gate: "OK",
  analysisId: "analysis",
  findings: [],
  scanned: 1,
};
const incident = hash("Manav9547/nightops|" + revision + "|http-utf8-retry");
test("live repair requires clean checks and an exact, analyzed base", () => {
  assert.equal(eligible(snapshot, revision), true);
  for (const change of [
    { sha: commit },
    { ci: "pending" },
    { gate: "stale" },
    { gate: "ERROR" },
    { analysisId: "" },
    { findings: [{ id: "1", kind: "sonar" as const, ref: "url" }] },
  ]) {
    assert.equal(eligible({ ...snapshot, ...change }, revision), false);
  }
});

test("Omega carries the saved proposal into inspection without reissuing a draft", async () => {
  const root = mkdtempSync(join(tmpdir(), "nightops-test-"));
  const db = new Ledger(root, {
    id: "http-test",
    mode: "lab",
    started: new Date().toISOString(),
    revision,
    configHash: hash(""),
  });
  try {
    const source = transportSource();
    if (!source.includes("request.setEncoding")) {
      const old = "        for await (const chunk of request) {";
      const reply = JSON.stringify({
        old,
        replacement: '        request.setEncoding("utf8");\n' + old,
      });
      db.save("done:team:" + incident + ":Engineer", hash(transportCandidate(source, reply)));
      db.save("http-reply", reply);
      db.save("pending", { number: 42, commit });
    }
    const cycle = () =>
      workTransport(db, snapshot, adviser(db, false), async () => {
        throw Error("Unexpected write");
      });
    await cycle();
    await cycle();
    if (source.includes("request.setEncoding")) {
      assert.ok(
        db.events().every((row) => row.action === "http-probe" && row.outcome === "passed"),
      );
    } else {
      assert.equal(db.read("http-done"), true);
      assert.equal(
        db.events().filter((row) => row.action === "handover" && row.detail.includes("#42")).length,
        1,
      );
    }
  } finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});

test("transport publisher only creates a new HTTP branch and a draft for main", async () => {
  const branch = "nightops/fix-http-" + incident;
  const marker = "<!-- nightops:incident:" + incident + " -->";
  const row = {
    number: 42,
    body: marker,
    state: "open",
    head: { sha: commit, repo: { full_name: "Manav9547/nightops" } },
    base: { ref: "main" },
  };
  let created = false;
  let opened = false;
  const client = transportClient(async (route, body) => {
    if (route === "/git/ref/heads/main") return { object: { sha: revision } };
    if (route === "/git/ref/heads/" + branch) return created ? { object: { sha: commit } } : null;
    if (route === "/contents/" + httpSource + "?ref=" + revision)
      return { type: "file", content: Buffer.from("before").toString("base64") };
    if (route === "/git/commits/" + revision) return { tree: { sha: revision } };
    if (route === "/git/trees") {
      assert.deepEqual(body, {
        base_tree: revision,
        tree: [{ path: httpSource, mode: "100644", type: "blob", content: "after" }],
      });
      return { sha: commit };
    }
    if (route === "/git/commits") return { sha: commit };
    if (route === "/git/refs") {
      assert.equal(created, false);
      assert.deepEqual(body, { ref: "refs/heads/" + branch, sha: commit });
      created = true;
      return {};
    }
    if (route.startsWith("/pulls?")) return opened ? [row] : [];
    if (route === "/pulls") {
      assert.equal(opened, false);
      assert.ok(
        body &&
          "draft" in body &&
          body.draft === true &&
          "base" in body &&
          body.base === "main" &&
          "head" in body &&
          body.head === branch,
      );
      opened = true;
      return row;
    }
    throw Error(route);
  });
  await assert.rejects(client.prepare(revision, "wrong", "after"));
  const prepared = await client.prepare(revision, "before", "after");
  for (let i = 0; i < 2; i++)
    assert.equal(await publish(client.remote, revision, prepared, incident, "transport"), 42);
});
