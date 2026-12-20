import { discover, repository, safePath, type Project } from "./discovery.ts";

export type Issue = { id: string; rule: string; path: string; line: number; severity: string };
export type Checks = {
  ci: string;
  gate: string;
  analysis: string;
  findings: Issue[];
  total: number;
};
export type Profile = Checks & {
  repo: string;
  branch: string;
  sha: string;
  language: string;
  projects: Project[];
  sonar: string;
  checked: string;
  partial: boolean;
  execution?: string;
};
export type Reader = (url: string) => Promise<unknown>;
export const githubBase = "https://api.github.com/repos/";
export const cloudBase = "https://sonarcloud.io/api/";
export const localBase = "http://127.0.0.1:19000/api/";
const code = /^[a-f0-9]{40}$/;
export function projectKey(value: string) {
  if (!/^(?:local:)?[a-zA-Z0-9_][a-zA-Z0-9_.:-]{0,180}$/.test(value))
    throw Error("Invalid Sonar project key");
  return value;
}
export function object(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value))
    throw Error("Unexpected API response");
  return value as Record<string, unknown>;
}
function array(value: unknown): unknown[] {
  if (!Array.isArray(value)) throw Error("Missing list in API response");
  return value;
}
function str(value: unknown) {
  if (typeof value !== "string" || !value) throw Error("Missing text in API response");
  return value;
}
export type FileEntry = { path: string; sha: string; size: number };
export async function tree(repo: string, sha: string, read: Reader) {
  if (!code.test(sha)) throw Error("Invalid commit");
  const response = object(
    await read(githubBase + repository(repo) + "/git/trees/" + sha + "?recursive=1"),
  );
  const files: FileEntry[] = [];
  const blocked: string[] = [];
  for (const item of array(response.tree)) {
    const { mode, path, type, sha: blob, size } = object(item);
    if (type === "tree") continue;
    if (
      typeof path === "string" &&
      type === "blob" &&
      (mode === "100644" || mode === "100755") &&
      safePath(path) &&
      typeof blob === "string" &&
      code.test(blob) &&
      typeof size === "number"
    )
      files.push({ path, sha: blob, size });
    else blocked.push(str(path));
  }
  return { files, blocked, truncated: response.truncated !== false };
}
export async function blobText(repo: string, sha: string, read: Reader) {
  if (!code.test(sha)) throw Error("Invalid blob");
  const data = object(await read(githubBase + repository(repo) + "/git/blobs/" + sha));
  if (
    data.encoding !== "base64" ||
    data.sha !== sha ||
    typeof data.content !== "string" ||
    data.content.length > 3000000
  )
    throw Error("Unsupported Git blob");
  const raw = atob(data.content);
  return new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(
    Uint8Array.from(raw, (c) => c.charCodeAt(0)),
  );
}
export async function head(repo: string, branch: string, read: Reader) {
  const base = githubBase + repository(repo);
  const sha = str(object(await read(base + "/commits/" + encodeURIComponent(branch))).sha);
  if (!code.test(sha)) throw Error("Missing default branch revision");
  return sha;
}
async function actions(base: string, sha: string, read: Reader) {
  const response = object(await read(base + "/commits/" + sha + "/check-runs?per_page=100"));
  const rows = array(response.check_runs)
    .map(object)
    .filter((row) => row.head_sha === sha && object(row.app).slug === "github-actions");
  if (Number(response.total_count) > 100) return "partial";
  if (!rows.length) return "none";
  if (rows.some((r) => r.status !== "completed")) return "pending";
  return rows.every((r) => r.conclusion === "success") ? "success" : "attention";
}
function parseIssue(raw: unknown, prefix: string): Issue {
  const issue = object(raw),
    path = str(issue.component);
  if (!path.startsWith(prefix)) throw Error("Unexpected Sonar component");
  return {
    id: str(issue.key),
    rule: str(issue.rule),
    path: path.slice(prefix.length),
    line: Number.isSafeInteger(issue.line) ? Number(issue.line) : 0,
    severity: String(issue.severity ?? "unknown"),
  };
}
type Quality = Omit<Checks, "ci">;
function unconfirmed(gate: string): Quality {
  return { gate, analysis: "", findings: [], total: 0 };
}
export async function quality(
  input: string,
  branch: string,
  sha: string,
  read: Reader,
): Promise<Quality> {
  const local = projectKey(input).startsWith("local:");
  const base = local ? localBase : cloudBase;
  const name = local ? input.slice(6) : input;
  const key = encodeURIComponent(name);
  const filter = local ? "" : "&branch=" + encodeURIComponent(branch);
  const latest = async () => {
    const result = object(
      await read(base + "project_analyses/search?project=" + key + filter + "&ps=1"),
    );
    const first = array(result.analyses)[0];
    return first ? object(first) : {};
  };
  const current = await latest();
  if (current.revision !== sha) return unconfirmed("stale");
  const analysis = str(current.key);
  const result = object(
    await read(base + "qualitygates/project_status?analysisId=" + encodeURIComponent(analysis)),
  );
  const gate = str(object(result.projectStatus).status);
  const issues = object(
    await read(base + "issues/search?componentKeys=" + key + filter + "&resolved=false&ps=100"),
  );
  const findings = array(issues.issues).map((i) => parseIssue(i, name + ":"));
  const total = Number(object(issues.paging).total);
  if (!Number.isSafeInteger(total) || total < findings.length) throw Error("Invalid issue count");
  const again = await latest();
  if (again.key !== analysis || again.revision !== sha) return unconfirmed("stale");
  return { analysis, gate, findings, total };
}
export async function inspectRepo(input: string, sonar: string, read: Reader): Promise<Profile> {
  const normalized = repository(input);
  const info = object(await read(githubBase + normalized));
  const repo = repository(str(info.full_name));
  if (info.private !== false || repo.toLowerCase() !== normalized.toLowerCase())
    throw Error("Expected an exact public repository");
  const branch = str(info.default_branch);
  const sha = await head(repo, branch, read);
  const key = projectKey(sonar || repo.replace("/", "_"));
  const [listing, ci, q] = await Promise.all([
    tree(repo, sha, read),
    actions(githubBase + repo, sha, read).catch(() => "unavailable"),
    quality(key, branch, sha, read).catch((e) =>
      unconfirmed(e instanceof Error && e.message === "HTTP 404" ? "not connected" : "unavailable"),
    ),
  ]);
  const manifests: Record<string, string> = {};
  const candidates = listing.files
    .filter(
      (f) =>
        /(?:^|\/)(?:package.json|requirements.txt|pyproject.toml)$/u.test(f.path) &&
        f.path.split("/").length <= 4 &&
        f.size <= 128000,
    )
    .sort((a, b) => a.path.length - b.path.length);
  await Promise.all(
    candidates.slice(0, 10).map(async (f) => {
      manifests[f.path] = await blobText(repo, f.sha, read);
    }),
  );
  return {
    repo,
    sha,
    branch,
    language: String(info.language ?? "Unknown"),
    projects: discover(
      listing.files.map((f) => f.path),
      manifests,
    ),
    sonar: key,
    ci,
    ...q,
    partial: listing.truncated || candidates.length > 10,
    checked: new Date().toISOString(),
  };
}
export async function publicRead(url: string): Promise<unknown> {
  if (!url.startsWith(githubBase) && !url.startsWith(cloudBase))
    throw Error("Unsupported public origin");
  const result = await fetch(url, {
    credentials: "omit",
    redirect: "error",
    signal: AbortSignal.timeout(18000),
  });
  if (!result.ok) throw Error("HTTP " + result.status);
  return result.json();
}
