import assert from "node:assert/strict";
import { spawn, spawnSync } from "node:child_process";
import { once } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { Ledger, type Meta } from "../src/ledger.ts";

for (const stage of ["Detective", "Engineer"]) {
  test("resume after terminating the process following " + stage, async (t) => {
    const root = mkdtempSync(join(tmpdir(), "nightops-process-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    const args = ["lab/recover.ts", "--run-id", "trial", "--root", root];
    const child = spawn(process.execPath, [...args, "--stop-after", stage], {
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
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(resumed.status, 0, resumed.stderr);
    const meta = JSON.parse(resumed.stdout.trim().split("\n").at(-1) ?? "") as Meta;
    const db = new Ledger(root, meta);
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
