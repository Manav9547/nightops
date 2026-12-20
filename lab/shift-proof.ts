import { readFileSync } from "node:fs";
import { z } from "zod";
import { checkFleet } from "./fleet-evidence.ts";
import { githubBase, type Reader } from "../src/catalog.ts";
import { reviewDraft } from "../src/cloud-review.ts";
import { validateChange } from "../src/sonar-policy.ts";
import { patchFor } from "../src/external.ts";
import { readFleet } from "../src/fleet-policy.ts";
import { hash } from "../src/ledger.ts";

const directory = "runs/night-06/";
const load = (name: string) => readFileSync(directory + name, "utf8");
const repo = "Manav9547/company-brain";
const base = "6a67c1a0d3eff8db6851b97d90d6c12f3d15930a";
const head = "b69deef0c3c63d156faff527b265b5f3b1758180";
const path = "frontend/src/components/KnowledgeExplorerPage.tsx";
const content = z.object({
  type: z.literal("file"),
  encoding: z.literal("base64"),
  content: z.string(),
});

async function source(ref: string, read: Reader, file = path) {
  const response = await read(githubBase + repo + "/contents/" + file + "?ref=" + ref);
  return Buffer.from(content.parse(response).content, "base64").toString("utf8");
}

export function archiveCheck() {
  const report = JSON.parse(load("handover.json"));
  const rows = load("events.jsonl")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
  const problems = checkFleet(report, rows);
  const manifest = z.record(z.string(), z.string()).parse(JSON.parse(load("sha256.json")));
  for (const item of ["handover.json", "events.jsonl", "change.json", "deferral.json"]) {
    if (hash(load(item)) !== manifest[item]) problems.push("Changed artifact " + item);
  }
  if (
    report.meta.id !== "night-06" ||
    report.meta.revision !== "8e23437fd7cd1da809d32970fa0ccc4070ce08d3"
  )
    problems.push("Wrong runtime revision");
  const item = report.repos.find((entry: { repo: string }) => entry.repo === repo);
  const repair = item?.repair;
  if (
    repair?.draft?.commit !== head ||
    repair?.draft?.number !== 2 ||
    repair?.issue?.path !== path ||
    repair?.issue?.line !== 76 ||
    repair?.issue?.rule !== "typescript:S2871"
  )
    problems.push("Wrong external finding or draft");
  const screened = rows.find(
    (row) => row.role === "Guard" && row.outcome === "screened" && row.action === repo,
  );
  const verified = rows.find(
    (row) => row.role === "Publisher" && row.outcome === "reserved" && row.action === repo,
  );
  const incident = hash(JSON.stringify([repo, base, repair?.issue?.rule, path, 76]));
  if (
    !screened ||
    JSON.parse(screened.detail).sha !== base ||
    verified?.detail !== incident ||
    repair?.ref !== "nightops/fix-" + incident
  )
    problems.push("Missing approved scope or reservation");
  const progress = rows
    .filter((row) => row.role === "Fleet" && row.action === repo && row.outcome === "progress")
    .map((row) => row.detail);
  let index = -1;
  for (const stage of [
    "Engineer · TypeScript syntax policy passed",
    "Inspector · Baseline: 63 tests passed",
    "Inspector · Candidate: 63 tests passed",
    "Inspector · Both production builds passed",
    "Inspector · SonarQube confirmed removal · 2 → 1 findings",
    "Publisher · Reconciling the draft against GitHub",
  ]) {
    const next = progress.indexOf(stage, index + 1);
    if (next < 0) problems.push("Missing stage " + stage);
    index = next;
  }
  if (repair?.tests !== 63 || repair?.scan?.before !== 2 || repair?.scan?.after !== 1)
    problems.push("Changed verification totals");
  return { problems, report, repair };
}

export async function verifyShift(read: Reader) {
  const { problems, report, repair } = archiveCheck();
  if (problems.length) return problems;
  const types = "frontend/src/types.ts";
  const [before, after, schema] = await Promise.all([
    source(base, read),
    source(head, read),
    source(base, read, types),
  ]);
  validateChange(repair.issue, before, after, { [path]: before, [types]: schema });
  const patch = JSON.parse(load("change.json"));
  if (
    hash(after) !== repair.digest ||
    patchFor(path, before, after) !== patch.patch ||
    patch.sha !== base ||
    patch.commit !== head ||
    hash(before) !== patch.before ||
    hash(after) !== patch.after
  )
    problems.push("Published bytes differ from the recorded change");
  const diff = z
    .array(
      z.object({
        filename: z.literal(path),
        status: z.literal("modified"),
        additions: z.literal(1),
        deletions: z.literal(1),
      }),
    )
    .length(1);
  if (!diff.safeParse(await read(githubBase + repo + "/pulls/2/files")).success)
    problems.push("Unexpected PR scope");
  const targets = readFleet(JSON.parse(readFileSync("fleet.json", "utf8")));
  for (const target of targets) {
    const drafts = [...target.prior];
    if (target.repo === repo) drafts.push({ base, commit: head, ref: repair.ref, number: 2 });
    for (const draft of drafts) {
      const gate = await reviewDraft(
        { repo: target.repo, key: target.key, branch: target.branch, ...draft },
        read,
      );
      if (gate.newIssues !== 0)
        problems.push("New SonarCloud issues on " + target.repo + " #" + draft.number);
      console.log(
        target.repo,
        "#" + draft.number,
        gate.commit,
        "SonarCloud",
        gate.gate,
        "Actions",
        gate.ci,
      );
    }
  }
  console.log(
    "night-06",
    report.receipts,
    "receipts",
    report.schedule.elapsedMs,
    "ms",
    report.schedule.failures,
    "recorded failures",
  );
  return problems;
}
