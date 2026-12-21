import { join } from "node:path";
import { readFileSync } from "node:fs";
import { hash, Ledger } from "../src/ledger.ts";
import { inspect } from "../src/inspection.ts";
import { projectRead, patchFor } from "../src/external.ts";
import { incident, readFleet, type Target } from "../src/fleet-policy.ts";
import { sourceAt, noDuplicate, ready, validateBaseline } from "../src/contract-io.ts";
import { contractFlow } from "../src/contract-flow.ts";
import { localScan } from "../src/local-scan.ts";
import { allows, type Adapter } from "../src/capability.ts";
import { boundedEdit, locate, contractInfo } from "../src/contract-policy.ts";
import type { Checks, Profile } from "../src/catalog.ts";
import { writer } from "../src/project-github.ts";
import { publish } from "../src/publish.ts";
import { runId } from "../src/run-id.ts";
import type { Decision } from "../src/adjudicate.ts";
import { redact } from "../src/report.ts";

const [repo, run, started, drill] = process.argv.slice(2);
const valid = () =>
  process.connected &&
  !!started &&
  Date.now() >= Date.parse(started) &&
  Date.now() < Date.parse(started) + 28_800_000;
async function interrupt(stage: string, digest: string) {
  if (drill !== stage) return;
  await new Promise<never>((_, reject) => {
    const timeout = setTimeout(() => reject(Error("Supervisor unavailable")), 30000);
    process.send?.({ type: "checkpoint", stage, digest }, (error: Error | null) => {
      if (error) {
        clearTimeout(timeout);
        reject(Error("Supervisor disconnected"));
      }
    });
  });
}
async function profile(t: Target, spec: Adapter) {
  if (!valid()) throw Error("Repair window closed");
  const p = await inspect(t.repo, t.key, projectRead);
  if (
    p.repo !== t.repo ||
    p.branch !== t.branch ||
    !allows(p, spec) ||
    !ready(p, spec.id === "redundant")
  )
    throw Error("Unapproved or incomplete profile");
  return p;
}
function description(spec: Adapter, p: Profile, result: Awaited<ReturnType<typeof contractFlow>>) {
  const reason = result.failures.length
    ? "On the pinned source the following checks failed twice: " + result.failures.join(", ") + "."
    : "Local Sonar and Cloud both reported S3923. All redacted and public examples passed before the change.";
  return [
    "NightOps · human review required. Leave this runtime repair unmerged.",
    reason,
    "Omega and Tirion proposed a bounded edit in `" +
      spec.path +
      "` at `" +
      p.sha +
      "`. All " +
      result.tests +
      " focused checks passed twice offline. The isolated file passed a local Sonar rescan without new findings.",
    "Review the [regression harness](https://github.com/Manav9547/nightops/blob/" +
      process.env.NIGHTOPS_REVISION +
      "/lab/contracts.py). " +
      (spec.id === "suffix" ? "Phonetic encoders were stubbed. " : "") +
      "This tests the selected behavior only. Full application tests and remote checks are separate.",
  ].join("\n\n");
}
async function repair(t: Target, spec: Adapter, p: Profile, db: Ledger, source: string) {
  const { path, id } = spec;
  const ticket = locate(id, path, source);
  const ref = "nightops/fix-" + db.meta.id;
  const intent = db.read<{ commit: string; digest: string }>("intent");
  if (!intent) await noDuplicate(p, ref);
  const baseline = db.read<Checks>("local-scan") ?? {
    ...(await localScan(
      "nightops_original_" + db.meta.id.slice(0, 24),
      "",
      p.sha,
      { [path]: source },
      "python",
    )),
    ci: p.ci,
  };
  validateBaseline(p, baseline, ticket);
  db.save("local-scan", baseline);
  const result = await contractFlow(db, {
    profile: p,
    id,
    path,
    source,
    baseline,
    ticket,
    checkpoint: () =>
      interrupt("verified", db.read<{ digest: string }>("contract-flow:verified")?.digest ?? ""),
  });
  const after = boundedEdit(
    id,
    ticket,
    source,
    db.read<{ line: string }>("contract-flow:candidate")?.line ?? "",
  );
  if (
    hash(after) !== result.digest ||
    result.patch !== patchFor(path, source, after) ||
    result.sha !== p.sha ||
    result.repo !== p.repo ||
    !result.scan ||
    result.analysis !== baseline.analysis
  )
    throw Error("Verification identity mismatch");
  const fresh = await profile(t, spec);
  if (p.sha !== fresh.sha || fresh.analysis !== p.analysis)
    throw Error("Stale revision or analysis");
  validateBaseline(fresh, baseline, ticket);
  if (!intent) await noDuplicate(fresh, ref);
  const { remote, prepare } = await writer(
    p,
    path,
    "fix: " + contractInfo(id).title,
    description(spec, p, result),
    spec,
    valid,
  );
  if (intent && intent.digest !== result.digest) throw Error("Changed candidate");
  const commit = intent?.commit ?? (await prepare(p.sha, source, after));
  db.save("intent", { commit, digest: result.digest });
  // The fault boundary is the actual GitHub acknowledgement, before publish() records a receipt.
  const number = await publish(
    {
      ...remote,
      async draft(branch, marker) {
        const n = await remote.draft(branch, marker);
        await interrupt("published", commit);
        return n;
      },
    },
    p.sha,
    commit,
    db.meta.id,
  );
  db.save("draft", { number, commit });
  return {
    result: { ...result, ref, draft: { number, commit } },
    plan: db.read<Decision>("contract-flow:decision"),
    baseline,
    restored: Boolean(intent),
    attempts: db.read<number>("contract-flow:attempts"),
  };
}
async function main() {
  const targets = readFleet(JSON.parse(readFileSync("fleet-contracts.json", "utf8")));
  const target = targets.find((t) => t.repo === repo);
  if (
    !target?.adapter ||
    !run ||
    !started ||
    !process.env.NIGHTOPS_REVISION?.match(/^[a-f0-9]{40}$/)
  )
    throw Error("Invalid job");
  const spec = target.adapter;
  const p = await profile(target, spec);
  const source = await sourceAt(p.repo, p.sha, spec.path);
  const id = incident(p, locate(spec.id, spec.path, source));
  const db = new Ledger(join(".nightops", "contracts", runId(run), hash(p.repo)), {
    mode: "live",
    id,
    revision: p.sha,
    started,
    configHash: hash(JSON.stringify([target, hash(source), process.env.NIGHTOPS_REVISION])),
  });
  try {
    const value = await repair(target, spec, p, db, source);
    process.send?.({ type: "published", value });
  } finally {
    db.close();
  }
}
try {
  await main();
} catch (error) {
  process.send?.({
    type: "blocked",
    reason: error instanceof Error ? redact(error.message.slice(0, 120)) : "Unknown error",
  });
  process.exitCode = 1;
}
