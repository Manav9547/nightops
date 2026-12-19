import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ledger } from "../src/ledger.ts";
import { existingRun, runId } from "../src/run-id.ts";

test("run IDs return only complete allowlisted values", () => {
  for (const value of [randomUUID(), "trial-1", "A".repeat(80)]) assert.equal(runId(value), value);
  for (const value of [
    "",
    "a".repeat(81),
    "../escape",
    "..\\escape",
    "/tmp/run",
    "C:\\run",
    "a/b",
    "a_b",
    "a\n",
    "a\r\n",
    "a\0",
    "file:db?mode=memory",
    ":memory:",
    "a%2fb",
  ]) {
    assert.throws(() => runId(value), /Invalid run ID/);
  }
});

test("ledger rejects unsafe IDs before creating state or opening SQLite", (t) => {
  const temp = mkdtempSync(join(tmpdir(), "nightops-run-id-"));
  t.after(() => rmSync(temp, { recursive: true, force: true }));
  const root = join(temp, "not-created");
  for (const id of ["../escape", "a\n", "file:db?mode=memory", ":memory:"]) {
    assert.throws(
      () =>
        new Ledger(root, {
          id,
          mode: "lab",
          revision: "test",
          configHash: "test",
          started: "test",
        }),
      /Invalid run ID/,
    );
    assert.equal(existsSync(root), false);
  }
});

test("report selects a real local run and refuses links outside its directory", (t) => {
  const root = mkdtempSync(join(tmpdir(), "nightops-inventory-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, "live", "trial");
  mkdirSync(dir, { recursive: true });
  assert.equal(existingRun("live", "trial", root), dir);
  assert.throws(() => existingRun("live", "unknown", root), /Unknown/);
  assert.throws(() => existingRun("live", "../trial", root), /Invalid/);
  const outside = join(root, "other");
  mkdirSync(outside);
  const kind = process.platform === "win32" ? "junction" : "dir";
  symlinkSync(outside, join(root, "live", "link"), kind);
  assert.throws(() => existingRun("live", "link", root), /Unknown/);
  symlinkSync(outside, join(dir, "report"), kind);
  assert.throws(() => existingRun("live", "trial", root), /Unsafe/);
});
