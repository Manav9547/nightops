import { z } from "zod";
import { hash } from "../src/ledger.ts";

const repo = "Manav9547/company-brain";
const base = "6a67c1a0d3eff8db6851b97d90d6c12f3d15930a";
const head = "1cef42c8e82aacd3ee2094988338b90120d6a295";
const analysis = "290e992c-4cd0-4958-ab4e-4ffa5bc2de1d";
const issue = {
  id: "c7b8326c-e012-4b26-a285-54c0183d2f2c",
  rule: "typescript:S2871",
  path: "frontend/src/components/KnowledgeExplorerPage.tsx",
  line: 72,
  severity: "CRITICAL",
} as const;
const finding = z.object({
  id: z.string().min(1),
  rule: z.string().min(1),
  path: z.string().min(1),
  line: z.number().int().positive(),
  severity: z.string().min(1),
});
const scan = z.object({
  sha: z.string(),
  analysis: z.string(),
  gate: z.literal("OK"),
  findings: z.array(finding),
  total: z.number().int().nonnegative(),
});
const timestamp = z.iso.datetime();
const jobSchema = z.object({
  repo: z.literal(repo),
  sha: z.literal(base),
  status: z.literal("complete"),
  log: z.array(z.object({ utc: timestamp, message: z.string() })),
  result: z.object({
    repo: z.literal(repo),
    sha: z.literal(base),
    issue: finding,
    root: z.literal("frontend"),
    execution: z.literal("workflow_run_0697e9d7-803e-47f3-8f16-53426d78d7ec"),
    analysis: z.literal(analysis),
    digest: z.string().regex(/^[a-f0-9]{64}$/),
    tests: z.number().int().positive(),
    build: z.literal(true),
    scan: z.object({
      analysis: z.literal("2b56c4f4-f68a-4060-a8e5-efc16a53a01c"),
      revision: z.literal("96dc659c9ac5a3780aded163fb6f2857d6442ec9"),
      gate: z.literal("OK"),
      before: z.literal(2),
      after: z.literal(1),
    }),
    draft: z.object({ number: z.literal(1), commit: z.literal(head) }),
  }),
});
const sonarSchema = z.object({ base: scan, draft: scan });
const eventsSchema = z.array(
  z.object({
    seq: z.number().int().positive(),
    utc: timestamp,
    role: z.string(),
    action: z.string(),
    outcome: z.string(),
    detail: z.string(),
    ms: z.number().int().nonnegative(),
    digest: z.string(),
  }),
);
const prSchema = z.object({
  number: z.literal(1),
  state: z.literal("open"),
  draft: z.literal(true),
  merged: z.literal(false),
  merged_at: z.null(),
  changed_files: z.literal(1),
  additions: z.literal(1),
  deletions: z.literal(1),
  head: z.object({ sha: z.literal(head), repo: z.object({ full_name: z.literal(repo) }) }),
  base: z.object({ sha: z.literal(base), repo: z.object({ full_name: z.literal(repo) }) }),
});

// Archive consistency only: local scans/receipts do not establish remote checks or approval.
export function checkExternal(
  job: unknown,
  sonar: unknown,
  events: unknown,
  pr: unknown,
  source: string,
): string[] {
  const j = jobSchema.safeParse(job);
  const s = sonarSchema.safeParse(sonar);
  const e = eventsSchema.safeParse(events);
  const p = prSchema.safeParse(pr);
  const errors: string[] = [];
  if (!j.success) errors.push("Malformed or unbound repair evidence.");
  if (!s.success) errors.push("Malformed local Sonar evidence.");
  if (!e.success) errors.push("Malformed receipts.");
  if (!p.success) errors.push("PR must be the pinned open, unmerged draft with a one-line change.");
  if (typeof source !== "string") errors.push("Require decoded head source text.");
  if (!j.success || !s.success || !e.success || !p.success || typeof source !== "string")
    return errors;
  const result = j.data.result;
  const exact = (value: z.infer<typeof finding>) =>
    Object.entries(issue).every(([key, expected]) => value[key as keyof typeof issue] === expected);
  if (!exact(result.issue)) errors.push("Repair issue differs from the archived finding.");
  if (hash(source) !== result.digest)
    errors.push("Head source digest differs from repair evidence.");
  const before = s.data.base;
  const after = s.data.draft;
  if (
    before.sha !== base ||
    before.analysis !== analysis ||
    before.total !== 2 ||
    before.findings.length !== before.total ||
    before.findings.filter(exact).length !== 1
  )
    errors.push("Require the exact issue and analysis at the pinned base.");
  if (
    after.sha !== head ||
    after.analysis !== "b8058d40-e272-415e-a81e-a61850fb2dca" ||
    after.total !== 1 ||
    after.findings.length !== after.total ||
    after.findings.some(
      (f) =>
        f.id === issue.id ||
        (f.rule === issue.rule && f.path === issue.path && f.line === issue.line),
    )
  )
    errors.push("Require the pinned draft analysis with the target finding absent.");
  // The repair's intermediate scan is not the later, head-bound draft analysis.
  const stages = [
    ["Inspector", `Baseline: ${result.tests} tests passed`],
    ["Inspector", `Candidate: ${result.tests} tests passed`],
    ["Inspector", "Both production builds passed"],
    ["Inspector", "SonarQube confirmed removal · 2 → 1 findings"],
    ["Reporter", "Draft pending remote checks and human review"],
  ] as const;
  let previous = -1;
  let logPrevious = -1;
  for (const [role, detail] of stages) {
    const matches = e.data.flatMap((row, index) =>
      row.role === role && row.detail === detail ? [{ row, index }] : [],
    );
    const match = matches[0];
    if (
      matches.length !== 1 ||
      !match ||
      match.index <= previous ||
      match.row.action !== "project" ||
      match.row.outcome !== "progress"
    )
      errors.push(`Require ordered local receipt: ${detail}.`);
    if (match) previous = match.index;
    const logs = j.data.log.flatMap((row, index) =>
      row.message === `${role} · ${detail}` ? [index] : [],
    );
    const index = logs[0];
    if (logs.length !== 1 || index === undefined || index <= logPrevious)
      errors.push(`Require matching repair log: ${detail}.`);
    if (index !== undefined) logPrevious = index;
  }
  for (const [index, row] of e.data.entries()) {
    const prior = e.data[index - 1];
    if (prior && (row.seq <= prior.seq || Date.parse(row.utc) < Date.parse(prior.utc)))
      errors.push("Receipts must be strictly sequenced and chronological.");
  }
  if (
    e.data.at(-1)?.detail !== stages[4][1] ||
    j.data.log.at(-1)?.message !== `Reporter · ${stages[4][1]}`
  )
    errors.push("Human review and remote checks must remain pending.");
  return errors;
}
