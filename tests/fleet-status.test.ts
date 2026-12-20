import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { Ledger } from "../src/ledger.ts";
import { fleetStatus } from "../src/fleet-status.ts";

test("fleet report is read-only, bounded to the snapshot and excludes other roles and private facts", async () => {
  const root = mkdtempSync(join(tmpdir(), "fleet-report-"));
  const directory = join(root, ".nightops", "fleet");
  const db = new Ledger(directory, {
    id: "unit",
    mode: "live",
    revision: "test",
    configHash: "test",
    started: "now",
  });
  try {
    assert.equal(await fleetStatus(root), null);
    db.save("private", "secret");
    db.event("Sentinel", "demo/a", "poll", "one");
    db.event("Inspector", "demo/a", "poll", "two");
    db.event("Sentinel", "demo/b", "unavailable", "3");
    const file = join(directory, "latest.json");
    writeFileSync(file, JSON.stringify({ meta: db.meta, receipts: 3 }));
    db.event("Sentinel", "demo/b", "poll", "newer");
    const report = await fleetStatus(root);
    assert.deepEqual(
      report.samples.map((row: { detail: string }) => row.detail),
      ["one", "3"],
    );
    assert.doesNotMatch(JSON.stringify(report), /secret/);
    writeFileSync(file, JSON.stringify({ meta: { id: "../other" }, receipts: 4 }));
    await assert.rejects(fleetStatus(root), /Invalid run ID/);
  } finally {
    db.close();
    rmSync(root, { recursive: true, force: true });
  }
});
