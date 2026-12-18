import assert from "node:assert/strict";
import { parseArgs } from "node:util";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { Ledger, hash } from "../src/ledger.ts";
import { exercise, mutate, target } from "./boundary.ts";
import { runTeam } from "../src/team.ts";

const { values } = parseArgs({
  options: {
    "run-id": { type: "string" },
    root: { type: "string" },
    resume: { type: "boolean" },
    "stop-after": { type: "string" },
  },
});
const id = values["run-id"] ?? randomUUID();
const source = readFileSync(target, "utf8");
const ledger = new Ledger(values.root ?? ".nightops", {
  id,
  mode: "lab",
  revision:
    process.env.NIGHTOPS_IMAGE_SHA ??
    execFileSync("git", ["rev-parse", "HEAD"], { encoding: "utf8" }).trim(),
  configHash: hash(source + readFileSync("nightops.json", "utf8")),
  started: new Date().toISOString(),
});
async function roleWork(role: string) {
  if (role === "Sentinel") return "Boundary regression in isolated sample";
  if (role === "Detective") {
    const one = exercise(mutate(source));
    assert.ok(!one.passed);
    assert.deepEqual(one, exercise(mutate(source)));
    return JSON.stringify(one.failures);
  }
  if (role === "Engineer") {
    ledger.save("candidate", source);
    return hash(source);
  }
  if (role === "Inspector") {
    const saved = ledger.read<string>("candidate");
    assert.ok(saved && hash(saved) === ledger.read("done:Engineer"), "Missing or changed patch");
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
  if (checkpoint) ledger.event("control", "resume", "resumed");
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
    return ledger.step(role, role, () => roleWork(role));
  };
  const result = await runTeam({
    input: "boundary",
    provider: {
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
  console.log(JSON.stringify(ledger.meta));
} finally {
  ledger.close();
}
