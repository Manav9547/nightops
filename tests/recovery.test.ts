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

const lab = fileURLToPath(new URL("../lab/recover.ts", import.meta.url));

test("lab rejects root overrides and malformed run IDs before creating state", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "nightops-recovery-invalid-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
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

// Cold Omega imports can take longer than the workflow itself. Give each
// process a bounded startup, then time the actual work from its LAB banner.
async function runLab(cwd: string, id: string, stopAfter?: string) {
  const args = stopAfter ? ["--stop-after", stopAfter] : ["--resume"];
  return spawnLab(cwd, id, args, stopAfter ? "INTERRUPT HERE" : undefined);
}

/** Run the lab; when killOn appears on stdout, terminate it as a pulled plug. */
async function spawnLab(cwd: string, id: string, args: string[], killOn?: string) {
  const stopAfter = killOn;
  const child = spawn(process.execPath, [lab, "--run-id", id, ...args], {
    cwd,
    // Pin both invocations identically outside the Git checkout.
    env: { ...process.env, NIGHTOPS_IMAGE_SHA: "recovery-test" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  let output = "";
  let errors = "";
  let ready = false;
  let interrupted = false;
  let timeout = "";
  function deadline(phase: string, ms: number) {
    return setTimeout(() => {
      timeout = `Timed out during ${phase} after ${ms}ms`;
      child.kill("SIGKILL");
    }, ms);
  }
  let timer = deadline("startup", 120_000);
  child.stderr.setEncoding("utf8").on("data", (text) => {
    errors += text;
  });
  child.stdout.setEncoding("utf8").on("data", (text) => {
    output += text;
    if (!ready && output.includes(`LAB ${id} PID ${child.pid}\n`)) {
      ready = true;
      clearTimeout(timer);
      timer = deadline(stopAfter ? "checkpoint" : "resume", 30_000);
    }
    if (stopAfter && !interrupted && output.includes(stopAfter)) {
      interrupted = child.kill("SIGKILL");
    }
  });
  try {
    const [code, signal] = await once(child, "close");
    const diagnostic = `${timeout} (exit ${code}, signal ${signal})\n${output}\n${errors}`;
    assert.ok(ready && !timeout, diagnostic);
    if (stopAfter) {
      assert.ok(interrupted, diagnostic);
      assert.equal(signal, "SIGKILL", diagnostic);
    } else {
      assert.equal(code, 0, diagnostic);
    }
    return output;
  } finally {
    clearTimeout(timer);
  }
}

function fixture(t: { after: (fn: () => void) => void }) {
  const root = mkdtempSync(join(tmpdir(), "nightops-process-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  for (const path of ["examples/rooms/src", "tests/oracle.test.ts", "nightops.json"]) {
    cpSync(new URL(`../${path}`, import.meta.url), join(root, path), {
      recursive: true,
    });
  }
  return root;
}

test("a paced run killed mid-step resumes from the same command without repeating work", async (t) => {
  const root = fixture(t);
  const id = randomUUID();
  const args = ["--pace", "1"];
  const stopped = await spawnLab(root, id, args, "working · Engineer");
  assert.ok(!stopped.includes("Controlled restoration"), stopped);
  const resumed = await spawnLab(root, id, args);
  assert.match(resumed, /Found saved Omega checkpoint/);
  assert.match(resumed, /Restored without re-running: Sentinel, Detective$/m);
  assert.match(
    resumed,
    /each role executed once: Sentinel 1, Detective 1, Engineer 1, Inspector 1, Reporter 1/,
  );
  assert.match(resumed, /PASS no completed step was repeated/);
  const again = await spawnLab(root, id, args);
  assert.match(again, /already finished/);
  assert.match(again, /2 process starts/);
});

test("pace rejects out-of-range values before creating state", (t) => {
  const cwd = mkdtempSync(join(tmpdir(), "nightops-pace-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  for (const pace of ["-1", "31", "abc"]) {
    const result = spawnSync(process.execPath, [lab, `--pace=${pace}`], {
      cwd,
      encoding: "utf8",
      timeout: 30000,
    });
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /Invalid --pace/);
    assert.equal(existsSync(join(cwd, ".nightops")), false);
  }
});

for (const stage of ["Detective", "Engineer"]) {
  test("resume after terminating the process following " + stage, async (t) => {
    const root = fixture(t);
    const id = randomUUID();
    const stopped = await runLab(root, id, stage);
    const next = stage === "Detective" ? "Engineer" : "Inspector";
    assert.ok(stopped.includes(`INTERRUPT HERE ${next} pending`), stopped);
    const resumed = await runLab(root, id);
    const meta = JSON.parse(resumed.trim().split("\n").at(-1) ?? "") as Meta;
    assert.equal(meta.id, id);
    const db = new Ledger(join(root, ".nightops"), meta);
    try {
      const events = db.events();
      const completed = events.filter((e) => e.outcome === "completed" || e.action === "resume");
      const roles = ["Sentinel", "Detective", "Engineer", "Inspector", "Reporter"];
      roles.splice(roles.indexOf(stage) + 1, 0, "resume");
      assert.deepEqual(
        completed.map((e) => e.action),
        roles,
      );
      assert.equal(db.read("finished"), true);
      assert.ok(db.read("execution"));
    } finally {
      db.close();
    }
  });
}
