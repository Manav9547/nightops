import { test } from "node:test";
import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Ledger } from "../src/ledger.ts";

test("lease, rollback, replay, revision binding and artifact corruption", async (t) => {
  const root = mkdtempSync(join(tmpdir(), "nightops-ledger-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const meta = {
    mode: "lab" as const,
    id: "one",
    started: new Date().toISOString(),
    revision: "abc",
    configHash: "def",
  };
  const db = new Ledger(root, meta);
  assert.throws(() => new Ledger(root, { ...meta, id: "two" }), /locked/);
  assert.throws(() =>
    db.atomic(() => {
      db.save("bad", 1);
      throw Error("disk full");
    }),
  );
  assert.equal(db.read("bad"), undefined);
  await db.step("Engineer", "patch", async () => "candidate");
  db.close();
  const next = new Ledger(root, meta);
  assert.equal(await next.step("Engineer", "patch", async () => assert.fail()), "candidate");
  assert.equal(next.events().length, 1);
  next.db.exec("UPDATE facts SET value='0' WHERE k='done:patch'");
  assert.throws(() => next.read("done:patch"), /Corrupt/);
  next.close();
  assert.throws(
    () => new Ledger(root, { ...meta, revision: "different" }),
    /changed configuration/,
  );
  assert.throws(() => new Ledger(root, { ...meta, id: "../escape" }));
});
