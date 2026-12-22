import type { AgentWorkflowCheckpoint } from "@future-agi/omega-core";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { hash, Ledger } from "../src/ledger.ts";
import { runId } from "../src/run-id.ts";
import { runTeam, type TeamRole } from "../src/team.ts";
import { adviser } from "../src/shift.ts";
import { ask } from "../src/worker.ts";
import { localScan } from "../src/local-scan.ts";
import {
  image,
  apply,
  cases,
  challenge,
  fetchInput,
  feedback,
  localize,
  snapshots,
  suite,
  target,
  verified,
  type Case,
  type Suite,
} from "./benchmark.ts";

const [label, attempt, ...rest] = process.argv.slice(2);
const selected = cases.find((c) => c === label);
if (!selected || !attempt || rest.length)
  throw Error("Expected a case name and unique attempt ID.");
const name = selected;
const id = runId("historical-" + name + "-" + attempt);
const pin = snapshots[name];
const input = await fetchInput(name);
const original = input[target];
const root = ".nightops/replay";
const ledger = new Ledger(root, {
  id,
  mode: "lab",
  revision: pin.base,
  configHash: pin.digest,
  started: new Date().toISOString(),
});
function saved<T>(key: string): T {
  const value = ledger.read<T>(key);
  if (value === undefined) throw Error("Missing " + key);
  return value;
}
async function scan(name: Case, text: string) {
  const digest = hash(text);
  const { analysis, gate, total, findings } = await localScan(
    "nightops_history_" + name,
    "",
    digest.slice(0, 40),
    { [target]: text },
    "python",
  );
  if (!analysis || total !== findings.length) throw Error("Need complete local analysis");
  return { analysis, gate, total, digest, findings };
}
type Scan = Awaited<ReturnType<typeof scan>>;
function record(role: TeamRole, key: string, fn: () => Promise<unknown>) {
  return ledger.step(role, key, async () => {
    const value = await fn();
    ledger.save(key, value);
    return hash(JSON.stringify(value));
  });
}
async function inspectProposal() {
  const red = saved<Suite>("red");
  const proposal = saved("proposal");
  const changed = apply(original, red, proposal);
  await record("Inspector", "green", () => suite({ ...input, [target]: changed }));
  await record("Inspector", "after", () => scan(name, changed));
  const first = saved<Suite>("green");
  if (first.failed.length) {
    const prompt = feedback(original, red, first, proposal);
    ledger.save("feedbackDigest", hash(prompt));
    await record("Engineer", "correction", async () => JSON.parse(await ask(prompt)));
    const corrected = apply(original, red, saved("correction"));
    if (corrected === changed) throw Error("Repeated rejected proposal");
    await record("Inspector", "retrySuite", () => suite({ ...input, [target]: corrected }));
    await record("Inspector", "retryScan", () => scan(name, corrected));
  }
  const before = saved<Scan>("before");
  const after = saved<Scan>(first.failed.length ? "retryScan" : "after");
  const final = first.failed.length ? saved<Suite>("retrySuite") : first;
  verified(red, final);
  const added = after.findings.filter((f) => !before.findings.some((b) => b.id === f.id));
  if (added.length || after.gate !== "OK") throw Error("Local quality review required");
  return final.tests + " checks passed, no new local findings.";
}

async function act(role: TeamRole) {
  console.log(new Date().toISOString(), name, role);
  switch (role) {
    case "Sentinel":
      await record(role, "before", () => scan(name, original));
      return "Pinned source and regression tests " + pin.digest;
    case "Detective": {
      await record(role, "red", () => suite(input));
      const red = saved<Suite>("red");
      if (!red.failed.length || red.skipped) throw Error("No valid regression");
      const scope = localize(original, red)
        .map((x) => x.name)
        .join(", ");
      return (
        red.failed.length + " failures in " + scope + " out of " + red.tests + " discovered tests"
      );
    }
    case "Engineer": {
      const red = saved<Suite>("red");
      const prompt = challenge(original, red);
      ledger.save("promptDigest", hash(prompt));
      await record(role, "proposal", async () => JSON.parse(await ask(prompt)));
      const changed = apply(original, red, saved("proposal"));
      return "Tirion proposal " + hash(changed);
    }
    case "Inspector":
      return inspectProposal();
    case "Reporter":
      return "Local historical reconstruction only. No publication.";
  }
}
function exportEvidence(name: Case, dir: string) {
  const red = saved<Suite>("red");
  const green = saved<Suite>("green");
  const trace = ledger.events().map(({ seq, utc, role, action, outcome, ms, digest }) => ({
    seq,
    utc,
    role,
    action,
    outcome,
    ms,
    digest,
  }));
  const proof = {
    meta: ledger.meta,
    execution: saved("execution"),
    input: snapshots[name],
    image,
    scope: localize(original, red).map(({ name, example }) => ({ name, example: example.id })),
    tests: red.tests,
    inventory: red.inventory,
    skipped: red.skipped,
    failed: red.failed,
    promptDigest: saved("promptDigest"),
    proposal: saved("proposal"),
    before: saved("before"),
    after: saved("after"),
    remaining: green.failed,
    ...(green.failed.length
      ? {
          priorExecution: ledger.read("correctionRun"),
          feedbackDigest: saved("feedbackDigest"),
          correction: saved("correction"),
          retryScan: saved("retryScan"),
          residual: saved<Suite>("retrySuite").failed,
        }
      : {}),
    trace,
  };
  writeFileSync(join(dir, "evidence.json"), JSON.stringify(proof, null, 2) + "\n");
  console.log("Evidence saved under", dir);
}
try {
  const checkpoint = ledger.read<AgentWorkflowCheckpoint>("checkpoint");
  // A terminal workflow has no next node. Re-enter once for feedback, reusing
  // the recorded baseline, proposal and verification through the same ledger.
  const correctionRun =
    !checkpoint?.nextNodeIds.length &&
    ledger.read<Suite>("green")?.failed.length &&
    !ledger.read("correction") &&
    !ledger.read("correctionRun") &&
    !ledger.read("finished");
  if (correctionRun) ledger.save("correctionRun", saved("execution"));
  if (!ledger.read("finished")) {
    const result = await runTeam({
      input: pin.digest,
      provider: adviser(ledger, true),
      runRole: act,
      ...(checkpoint && !correctionRun ? { checkpoint } : {}),
      async onCheckpoint(execution, cp) {
        ledger.atomic(() => {
          ledger.save("execution", execution);
          ledger.save("checkpoint", cp);
        });
      },
    });
    if (result.status !== "succeeded") throw Error("Incomplete historical replay");
    ledger.save("finished", true);
  }
  const dir = join(root, "lab", id);
  mkdirSync(dir, { recursive: true });
  exportEvidence(name, dir);
} finally {
  ledger.close();
}
