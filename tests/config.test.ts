import assert from "node:assert/strict";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { test } from "node:test";
import { ZodError } from "zod";
import { loadConfig, parseConfig } from "../src/config.ts";

const valid = {
  repo: "Manav9547/nightops",
  base: "main",
  workflow: "ci.yml",
  sonarKey: "Manav9547_nightops",
  editableRoot: "examples/rooms/src/",
  maxFiles: 3,
  maxLines: 100,
  maxAttempts: 3,
  maxShiftAttempts: 10,
};

test("accepts the exact phase-one configuration without mutating input", () => {
  const input = Object.freeze({ ...valid });
  assert.deepEqual(parseConfig(input), valid);
  assert.notEqual(parseConfig(input), input);
});

test("checked-in nightops.json matches the phase-one configuration", () => {
  assert.deepEqual(loadConfig(new URL("../nightops.json", import.meta.url)), valid);
});

test("rejects every missing field", () => {
  for (const key of Object.keys(valid)) {
    const input: Record<string, unknown> = { ...valid };
    delete input[key];
    assert.throws(() => parseConfig(input), ZodError, key);
  }
});

test("rejects changes to fixed targets, including root traversal", () => {
  const alternatives = {
    repo: ["other/repo", "Manav9547/nightops ", "https://github.com/Manav9547/nightops"],
    base: ["develop", "refs/heads/main"],
    workflow: ["other.yml", ".github/workflows/ci.yml"],
    sonarKey: ["other_key"],
    editableRoot: ["examples/rooms/src", "examples/rooms/src/../", "/", "examples\\rooms\\src\\"],
  };
  for (const [key, values] of Object.entries(alternatives)) {
    for (const value of values) {
      assert.throws(() => parseConfig({ ...valid, [key]: value }), ZodError);
    }
  }
});

test("allows only positive integer budgets at or below each cap", () => {
  for (const key of ["maxFiles", "maxLines", "maxAttempts", "maxShiftAttempts"] as const) {
    assert.equal(parseConfig({ ...valid, [key]: 1 })[key], 1);
    assert.equal(parseConfig(valid)[key], valid[key]);
    for (const value of [0, -1, 1.5, valid[key] + 1, NaN, Infinity, -Infinity, "1", null, true]) {
      assert.throws(() => parseConfig({ ...valid, [key]: value }), ZodError);
    }
  }
});

test("rejects unknown properties and arbitrary command configuration", () => {
  for (const key of ["extra", "testCommand", "commands", "__proto__"]) {
    assert.throws(() => parseConfig({ ...valid, [key]: "npm test" }), ZodError);
  }
});

test("rejects non-object input and wrong types for all fixed fields", () => {
  for (const input of [null, undefined, [], "{}", 1, true]) {
    assert.throws(() => parseConfig(input), ZodError);
  }
  for (const key of ["repo", "base", "workflow", "sonarKey", "editableRoot"]) {
    for (const value of [null, 1, true, [], {}, ""]) {
      assert.throws(() => parseConfig({ ...valid, [key]: value }), ZodError);
    }
  }
});

test("loads paths and URLs and preserves distinct failure classes", () => {
  const directory = mkdtempSync(join(tmpdir(), "nightops-config-"));
  const path = join(directory, "nightops.json");
  try {
    writeFileSync(path, JSON.stringify(valid));
    assert.deepEqual(loadConfig(path), valid);
    assert.deepEqual(loadConfig(pathToFileURL(path)), valid);
    writeFileSync(path, "{");
    assert.throws(() => loadConfig(path), SyntaxError);
    writeFileSync(path, JSON.stringify({ ...valid, testCommand: "arbitrary" }));
    assert.throws(() => loadConfig(path), ZodError);
    assert.throws(() => loadConfig(join(directory, "missing.json")), { code: "ENOENT" });
    assert.throws(() => loadConfig(directory), { code: "EISDIR" });
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
});
