import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { cpSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { fileURLToPath } from "node:url";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ledger, type Meta } from "../src/ledger.ts";

test("lab rejects root overrides and malformed run IDs before creating state", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "nightops-recovery-invalid-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const lab = fileURLToPath(new URL("../lab/recover.ts", import.meta.url));
  for (const args of [
    ["--root", cwd],
    ["--run-id", "../escape"],
    ["--run-id", "file:db?mode=memory"],
    ["--run-id", "valid\n"],
  ]) {
    const result = spawnSync(process.execPath, [lab, ...args], {
      cwd,
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(result.error, undefined);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Unknown option|Invalid run ID/);
    assert.equal(existsSync(join(cwd, ".nightops")), false);
  }
});

for (const stage of ["Detective", "Engineer"]) {
  test("resume after terminating the process following " + stage, async (t) => {
    const root = mkdtempSync(join(tmpdir(), "nightops-process-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    for (const path of ["examples/rooms/src", "tests/oracle.test.ts", "nightops.json"]) {
      cpSync(new URL(`../${path}`, import.meta.url), join(root, path), { recursive: true });
    }
    const args = [
      fileURLToPath(new URL("../lab/recover.ts", import.meta.url)),
      "--run-id",
      randomUUID(),
    ];
    // The isolated cwd is intentionally not a git checkout; pin both invocations identically.
    const options = { cwd: root, env: { ...process.env, NIGHTOPS_IMAGE_SHA: "recovery-test" } };
    const child = spawn(process.execPath, [...args, "--stop-after", stage], {
      ...options,
      stdio: ["ignore", "pipe", "inherit"],
    });
    const timer = setTimeout(() => child.kill("SIGKILL"), 30000);
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
      if (output.includes("INTERRUPT HERE")) child.kill("SIGKILL");
    });
    await once(child, "exit");
    clearTimeout(timer);
    assert.match(output, /INTERRUPT HERE/);
    const resumed = spawnSync(process.execPath, [...args, "--resume"], {
      ...options,
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(resumed.status, 0, resumed.stderr);
    const meta = JSON.parse(resumed.stdout.trim().split("\n").at(-1) ?? "") as Meta;
    const db = new Ledger(join(root, ".nightops"), meta);
    try {
      const events = db.events();
      assert.equal(events.filter((e) => e.action === "resume").length, 1);
      for (const role of ["Sentinel", "Detective", "Engineer", "Inspector", "Reporter"]) {
        assert.equal(
          events.filter((e) => e.role === role && e.outcome === "completed").length,
          1,
          role,
        );
      }
      assert.equal(db.read("finished"), true);
      assert.ok(db.read("execution"));
    } finally {
      db.close();
    }
  });
}
