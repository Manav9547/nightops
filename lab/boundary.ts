import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { strict as assert } from "node:assert";

export const target = "examples/rooms/src/rooms.ts";
export const digest = (data: string) => createHash("sha256").update(data).digest("hex");

export function mutate(source: string) {
  const broken = source.replace(/ends > \?/, "ends >= ?");
  assert.notEqual(broken, source, "Boundary mutation no longer matches the sample");
  return broken;
}

export function exercise(source: string) {
  const dir = mkdtempSync(join(tmpdir(), "nightops-boundary-"));
  try {
    mkdirSync(join(dir, "tests"));
    cpSync("examples/rooms/src", join(dir, "examples/rooms/src"), { recursive: true });
    cpSync("tests/oracle.test.ts", join(dir, "tests/oracle.test.ts"));
    writeFileSync(join(dir, target), source);
    const result = spawnSync(
      process.execPath,
      [
        "--disable-warning=ExperimentalWarning",
        "--test",
        "--test-reporter=tap",
        "tests/oracle.test.ts",
      ],
      { cwd: dir, timeout: 15000, encoding: "utf8", env: { SystemRoot: process.env.SystemRoot } },
    );
    if (result.error) throw result.error;
    const failures = Array.from(result.stdout.matchAll(/^not ok \d+ - (.+)$/gm), (m) => m[1]);
    const tests = Array.from(result.stdout.matchAll(/^(?:not )?ok \d+ - (.+)$/gm), (m) => m[1]);
    assert.ok(
      tests.length && !result.stderr && (result.status === 0 || failures.length),
      "Oracle failed to execute",
    );
    return { sha256: digest(source), passed: result.status === 0, tests, failures };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export function boundary() {
  const clean = readFileSync(target, "utf8");
  const baseline = exercise(clean);
  assert.ok(baseline.passed);
  const broken = mutate(clean);
  const first = exercise(broken);
  assert.ok(!first.passed);
  assert.deepEqual(first.tests, baseline.tests);
  assert.deepEqual(first, exercise(broken));
  assert.deepEqual(exercise(clean), baseline);
  return {
    mode: "lab",
    scenario: "boundary",
    baseline,
    mutation: first,
    reproductions: 2,
    restored: true,
  };
}
