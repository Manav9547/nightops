import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Ledger, hash } from "../src/ledger.ts";
import { exercise, mutate, target } from "./boundary.ts";
import { join } from "node:path";
import { checkPatch, verifyIsolated } from "../src/repair.ts";
import { propose } from "../src/worker.ts";
import { exportRun } from "../src/report.ts";
import { runId } from "../src/run-id.ts";
import { resolveExecutable } from "../src/executable.ts";

const { values } = parseArgs({
  options: {
    "run-id": { type: "string" },
    resume: { type: "boolean" },
    tirion: { type: "boolean" },
    "stop-after": { type: "string" },
  },
});
const id = runId(values["run-id"] ?? randomUUID());
// Reject invalid CLI input before loading Omega and the provider SDK.
const [{ adviser }, { runTeam }] = await Promise.all([
  import("../src/shift.ts"),
  import("../src/team.ts"),
]);
const source = readFileSync(target, "utf8");
const ledger = new Ledger(".nightops", {
  id,
  mode: "lab",
  revision:
    process.env.NIGHTOPS_IMAGE_SHA ??
    execFileSync(resolveExecutable("git"), ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  configHash: hash(String(Boolean(values.tirion)) + source + readFileSync("nightops.json", "utf8")),
  started: new Date().toISOString(),
});
async function roleWork(role: string) {
  if (role === "Sentinel") return "Boundary regression in isolated sample";
  if (role === "Detective") {
    const one = exercise(mutate(source));
    assert.ok(!one.passed);
    assert.deepEqual(one, exercise(mutate(source)));
    console.log("Matched twice:", one.failures.join(", "));
    return JSON.stringify(one.failures);
  }
  if (role === "Engineer") {
    const broken = mutate(source);
    const after = values.tirion
      ? await propose(broken, ledger.read<string>("done:Detective") ?? "")
      : source;
    const digest = checkPatch(broken, after);
    ledger.save("candidate", after);
    console.log(values.tirion ? "Tirion proposal" : "Controlled restoration", digest);
    return digest;
  }
  if (role === "Inspector") {
    const saved = ledger.read<string>("candidate");
    assert.ok(saved && hash(saved) === ledger.read("done:Engineer"), "Missing or changed patch");
    console.log("Verifying", hash(saved));
    if (values.tirion) {
      await verifyIsolated(mutate(source), saved);
      return "Docker verification passed";
    }
    assert.ok(exercise(saved).passed);
    return "Protected oracle passed on controlled restoration";
  }
  return "Lab only. No publication.";
}

try {
  console.log("LAB", id, "PID", process.pid);
  assert.ok(!ledger.read("finished"), "Already completed");
  const checkpoint =
    ledger.read<import("@future-agi/omega-core").AgentWorkflowCheckpoint>("checkpoint");
  assert.equal(
    Boolean(checkpoint),
    Boolean(values.resume),
    "Use --resume with the original run ID",
  );
  if (checkpoint) {
    console.log("Resuming", ledger.read("execution"), "next", checkpoint.nextNodeIds);
    ledger.event("control", "resume", "resumed");
  } else
    ledger.event(
      "control",
      "start",
      "lab",
      values.tirion ? "Tirion + Docker" : "Controlled restoration",
    );
  const act = async (role: string) => {
    if (
      values["stop-after"] ===
        ({ Engineer: "Detective", Inspector: "Engineer" } as Record<string, string>)[role] &&
      values["stop-after"]
    ) {
      console.log("INTERRUPT HERE", role, "pending", ledger.read("done:Engineer") ?? "");
      await new Promise(() => setInterval(() => {}, 10000));
    }
    console.log(role);
    const fact = await ledger.step(role, role, () => roleWork(role));
    ledger.event(role, "evidence", "passed", fact, 0, hash(fact));
    return fact;
  };
  const result = await runTeam({
    input: "boundary",
    provider: values.tirion
      ? adviser(ledger, true)
      : {
          id: "controlled",
          supports: ["text"],
          async generate() {
            return { content: "Controlled lab advisory only." };
          },
        },
    runRole: act,
    ...(checkpoint ? { checkpoint } : {}),
    async onCheckpoint(execution, cp) {
      ledger.atomic(() => {
        ledger.save("execution", execution);
        ledger.save("checkpoint", cp);
      });
    },
  });
  assert.equal(result.status, "succeeded");
  ledger.save("finished", true);
  ledger.event("control", "finish", "stopped", "No publication");
  exportRun(join(".nightops", "lab", id, "report"), ledger.meta, ledger.events());
  console.log(
    "Verified ·",
    ledger.events().filter((e) => e.outcome === "completed" && e.action !== "advisory").length,
    "role receipts · 0 remote writes",
  );
  console.log(JSON.stringify(ledger.meta));
} finally {
  ledger.close();
}
