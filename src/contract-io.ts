import { execFileSync } from "node:child_process";
import {
  blobText,
  githubBase,
  object,
  tree,
  type Profile,
  type Reader,
  type Issue,
  type Checks,
} from "./catalog.ts";
import { projectRead } from "./external.ts";
import { resolveExecutable } from "./executable.ts";
import { verifiedScan } from "./contract-policy.ts";
import { localScan } from "./local-scan.ts";
import { hash } from "./ledger.ts";

export async function sourceAt(
  repo: string,
  sha: string,
  path: string,
  read: Reader = projectRead,
) {
  const files = await tree(repo, sha, read);
  const file = files.files.find((f) => f.path === path);
  if (!file || files.truncated || file.size > 100000) throw Error("Missing pinned Python source");
  const text = await blobText(repo, file.sha, read);
  const digest = execFileSync(
    resolveExecutable("git"),
    ["hash-object", "--no-filters", "--stdin"],
    { input: text, encoding: "utf8", timeout: 8000, windowsHide: true },
  ).trim();
  if (Buffer.byteLength(text) !== file.size || digest !== file.sha)
    throw Error("Source hash mismatch");
  return text;
}

export async function noDuplicate(profile: Profile, ref: string, read: Reader = projectRead) {
  const pulls = await read(
    githubBase +
      profile.repo +
      "/pulls?state=all&base=" +
      encodeURIComponent(profile.branch) +
      "&per_page=100",
  );
  if (
    !Array.isArray(pulls) ||
    pulls.length >= 100 ||
    pulls.some((p) => object(object(p).head).ref === ref)
  )
    throw Error("Duplicate or incomplete PR listing");
}

export function ready(p: Profile, requireCloud: boolean) {
  return (
    !p.partial &&
    ["success", "none"].includes(p.ci) &&
    ((!!p.analysis && ["OK", "NONE", "WARN", "ERROR"].includes(p.gate)) ||
      (!requireCloud && p.gate === "not connected"))
  );
}

export function validateBaseline(p: Profile, local: Checks, ticket: Issue) {
  if (
    !local.analysis ||
    local.findings.length !== local.total ||
    !["OK", "NONE"].includes(local.gate)
  )
    throw Error("Incomplete local baseline");
  const matches = (issue: Issue) =>
    issue.path === ticket.path && issue.rule === ticket.rule && issue.line === ticket.line;
  if (
    ticket.rule === "python:S3923" &&
    (!p.analysis || !local.findings.some(matches) || !p.findings.some(matches))
  )
    throw Error("Unconfirmed Sonar issue");
}

export async function confirmFile(
  repo: string,
  commit: string,
  digest: string,
  issue: Issue,
  baseline: Checks,
) {
  const text = await sourceAt(repo, commit, issue.path);
  if (hash(text) !== digest) throw Error("Draft content mismatch");
  const scan = await localScan(
    "nightops_contract_" + commit,
    "",
    commit,
    { [issue.path]: text },
    "python",
  );
  if (!scan.analysis || scan.total !== scan.findings.length || !["OK", "NONE"].includes(scan.gate))
    throw Error("Incomplete draft scan");
  verifiedScan(issue, baseline.findings, scan.findings);
  return {
    commit,
    digest,
    before: baseline.total,
    after: scan.total,
    gate: scan.gate,
    analysis: scan.analysis,
  };
}
