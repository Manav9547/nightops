import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";

test("Node's built-in SQLite is available without a third-party driver", () => {
  const database = new DatabaseSync(":memory:");
  try {
    const row = database.prepare("SELECT 1 AS ready").get();
    assert.equal(row?.ready, 1);
  } finally {
    database.close();
  }
});
