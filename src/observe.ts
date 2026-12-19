import { z } from "zod";
import type { Config } from "./config.ts";
import { hash } from "./ledger.ts";

export class Outage extends Error {
  readonly wait: number;
  constructor(message: string, wait = 60) {
    super(message);
    this.wait = wait;
  }
}
export type Reader = (url: string) => Promise<unknown>;
export const readPublic: Reader = async (url) => {
  const host = new URL(url).hostname;
  if (host !== "api.github.com" && host !== "sonarcloud.io") throw Error("Untrusted origin");
  const token = host === "api.github.com" ? process.env.GITHUB_READ_TOKEN : process.env.SONAR_TOKEN;
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
    headers: token ? { Authorization: "Bearer " + token } : {},
  });
  if (!response.ok) {
    const delay =
      Number(response.headers.get("retry-after")) ||
      Number(response.headers.get("x-ratelimit-reset")) - Date.now() / 1000;
    throw new Outage(
      host + " HTTP " + response.status,
      Math.ceil(Math.max(60, Math.min(3600, delay || 60))),
    );
  }
  return response.json();
};
const revision = z.string().regex(/^[0-9a-f]{40}$/);
const run = z.object({
  id: z.number().int().positive(),
  head_sha: revision,
  event: z.string(),
  head_branch: z.string().nullable(),
  head_repository: z.object({ full_name: z.string() }).nullable(),
  conclusion: z.string().nullable(),
  status: z.string(),
});
const issue = z.object({
  key: z.string(),
  component: z.string(),
  rule: z.string(),
  line: z.number().optional(),
});
export type Finding = { id: string; kind: "actions" | "sonar"; ref: string };
export type Snapshot = {
  sha: string;
  ci: string;
  gate: string;
  findings: Finding[];
  scanned: number;
  analysisId?: string;
};

const sonar = "https://sonarcloud.io/api/";
async function latestAnalysis(read: Reader, key: string) {
  const result = z
    .object({
      analyses: z.array(z.object({ revision: z.string().nullish(), key: z.string().nullish() })),
    })
    .parse(await read(sonar + "project_analyses/search?project=" + key + "&branch=main&ps=1"));
  return result.analyses[0];
}

async function sonarFindings(
  config: Config,
  read: Reader,
  key: string,
  snapshot: Snapshot,
): Promise<Finding[]> {
  const findings = new Map<string, Finding>();
  for (let page = 1; page <= 10; page++) {
    const result = z
      .object({ issues: z.array(issue), paging: z.object({ total: z.number() }) })
      .parse(
        await read(
          sonar +
            "issues/search?componentKeys=" +
            key +
            "&branch=main&resolved=false&ps=100&p=" +
            page,
        ),
      );
    snapshot.scanned += result.issues.length;
    for (const item of result.issues) {
      const id = hash(
        [config.repo, snapshot.sha, "sonar", item.key, item.component, item.line, item.rule].join(
          "|",
        ),
      );
      findings.set(id, {
        id,
        kind: "sonar",
        ref:
          "https://sonarcloud.io/project/issues?id=" +
          key +
          "&open=" +
          encodeURIComponent(item.key),
      });
    }
    if (result.paging.total <= page * 100) break;
    if (page === 10) throw new Outage("Sonar pagination limit");
  }
  return [...findings.values()];
}

async function observeSonar(config: Config, read: Reader, snapshot: Snapshot): Promise<Snapshot> {
  const key = encodeURIComponent(config.sonarKey);
  try {
    const analysis = await latestAnalysis(read, key);
    if (analysis?.revision !== snapshot.sha || !analysis.key?.trim()) return snapshot;
    const gate = z
      .object({ projectStatus: z.object({ status: z.string() }) })
      .parse(
        await read(
          sonar + "qualitygates/project_status?analysisId=" + encodeURIComponent(analysis.key),
        ),
      ).projectStatus.status;
    const findings = await sonarFindings(config, read, key, snapshot);
    const latest = await latestAnalysis(read, key);
    if (latest?.key !== analysis.key || latest.revision !== snapshot.sha) return snapshot;
    return {
      ...snapshot,
      gate,
      analysisId: analysis.key,
      findings: [...snapshot.findings, ...findings],
    };
  } catch (error) {
    if (error instanceof Outage && error.message.endsWith("HTTP 404"))
      return { ...snapshot, gate: "unavailable (404)" };
    throw error;
  }
}

export async function observe(config: Config, read: Reader = readPublic): Promise<Snapshot> {
  const gh = "https://api.github.com/repos/" + config.repo;
  const sha = z.object({ sha: revision }).parse(await read(gh + "/commits/main")).sha;
  const findings = new Map<string, Finding>();
  let ci = "missing";
  let scanned = 0;
  for (let page = 1; page <= 10; page++) {
    const { workflow_runs: runs } = z
      .object({ workflow_runs: z.array(run) })
      .parse(
        await read(
          gh +
            "/actions/workflows/" +
            config.workflow +
            "/runs?branch=main&event=push&per_page=100&page=" +
            page,
        ),
      );
    scanned += runs.length;
    const current = runs.find(
      (r) =>
        r.event === "push" &&
        r.head_branch === "main" &&
        r.head_sha === sha &&
        r.head_repository?.full_name === config.repo,
    );
    if (current) {
      ci = current.status === "completed" ? (current.conclusion ?? "unknown") : "pending";
      if (ci === "failure") {
        const id = hash([config.repo, sha, "actions", config.workflow].join("|"));
        findings.set(id, {
          id,
          kind: "actions",
          ref: "https://github.com/" + config.repo + "/actions/runs/" + current.id,
        });
      }
      break;
    }
    if (runs.length < 100) break;
  }
  return observeSonar(config, read, {
    sha,
    ci,
    gate: "stale",
    findings: [...findings.values()],
    scanned,
  });
}
