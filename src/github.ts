import { z } from "zod";
import type { Remote } from "./publish.ts";
import { verdict, publish } from "./publish.ts";
import { hash, type Ledger } from "./ledger.ts";
import { loadConfig } from "./config.ts";
import { readPublic } from "./observe.ts";
import { verify } from "./repair.ts";
import { readFileSync, lstatSync } from "node:fs";

const path = "examples/rooms/src/rooms.ts";
const sha = z.string().regex(/^[a-f0-9]{40}$/);
const ref = z.object({ object: z.object({ sha }) });
const git = z.object({ sha });
const pr = z.object({
  number: z.number().int(),
  body: z.string().nullable(),
  state: z.string(),
  head: z.object({ sha, repo: z.object({ full_name: z.string() }) }),
  base: z.object({ ref: z.string() }),
});

export function github(token: string) {
  const { repo } = loadConfig();
  const baseUrl = "https://api.github.com/repos/" + repo;
  const request = async (route: string, body?: object, optional = false) => {
    const result = await fetch(baseUrl + route, {
      method: body ? "POST" : "GET",
      redirect: "error",
      signal: AbortSignal.timeout(15000),
      headers: { Authorization: "Bearer " + token, "Content-Type": "application/json" },
      ...(body ? { body: JSON.stringify(body) } : {}),
    });
    if (optional && result.status === 404) return null;
    if (!result.ok) throw Error("GitHub publisher HTTP " + result.status);
    return result.json();
  };
  return client(request, false);
}

type Request = (route: string, body?: object, optional?: boolean) => Promise<unknown>;
type Target = { repo: string; branch: string; path: string; title: string; body: string };
export function projectClient(request: Request, target: Target) {
  return client(request, false, target);
}
function client(request: Request, transport: boolean, target?: Target) {
  const repo = target?.repo ?? loadConfig().repo;
  const baseBranch = target?.branch ?? "main";
  const filePath = target?.path ?? (transport ? "examples/rooms/src/http.ts" : path);
  const remote: Remote = {
    async base() {
      return ref.parse(await request("/git/ref/heads/" + baseBranch)).object.sha;
    },
    async head(branch) {
      const result = await request("/git/ref/heads/" + branch, undefined, true);
      return result === null ? null : ref.parse(result).object.sha;
    },
    async create(branch, commit) {
      await request("/git/refs", { ref: "refs/heads/" + branch, sha: commit });
    },
    async find(branch) {
      const rows = z
        .array(pr)
        .parse(
          await request(
            "/pulls?state=all&base=" +
              encodeURIComponent(baseBranch) +
              "&head=" +
              encodeURIComponent(repo.split("/")[0] + ":" + branch),
          ),
        );
      return rows.map((row) => {
        if (row.head.repo.full_name !== repo || row.base.ref !== baseBranch)
          throw Error("Unexpected PR scope");
        return {
          number: row.number,
          state: row.state,
          sha: row.head.sha,
          marker: row.body?.split("\n")[0]?.trim() ?? "",
        };
      });
    },
    async draft(branch, marker) {
      return pr.parse(
        await request("/pulls", {
          title: target
            ? target.title
            : transport
              ? "fix: preserve Unicode booking keys across HTTP chunks"
              : "NightOps · reservation regression (verification pending)",
          head: branch,
          base: baseBranch,
          draft: true,
          body: target
            ? marker + "\n\n" + target.body
            : transport
              ? `${marker}\n\nNightOps found a real retry mismatch on main. A POST with a split UTF-8 character in the booking key returned 201 with a corrupted key. The identical unsplit retry returned 409.\n\nOmega handed the failure to Tirion. The isolated HTTP probe reproduced it twice before and passed twice after the patch, with the same reservation on replay and a single audit entry. The body limit, smoke test, lint, types, build and suite passed locally. Review the one-file diff, CI and SonarQube on this exact head. Keep this runtime repair unmerged for human review.`
              : `${marker}\n\nThe isolated reservation oracle failed twice before the change and passed twice afterward. Lint, type checks, build, tests and HTTP smoke passed locally. Review the diff and wait for CI and SonarQube on this exact revision. Human merge only.`,
        }),
      ).number;
    },
  };
  async function prepare(base: string, before: string, after: string) {
    if ((await remote.base()) !== base) throw Error("Stale checkout");
    const file = z
      .object({ type: z.literal("file"), content: z.string() })
      .parse(await request("/contents/" + filePath + "?ref=" + base));
    if (Buffer.from(file.content, "base64").toString("utf8") !== before)
      throw Error("Remote source changed");
    const commit = z.object({ tree: git }).parse(await request("/git/commits/" + base));
    const tree = git.parse(
      await request("/git/trees", {
        base_tree: commit.tree.sha,
        tree: [{ path: filePath, mode: "100644", type: "blob", content: after }],
      }),
    );
    return git.parse(
      await request("/git/commits", {
        message: target
          ? target.title
          : transport
            ? "fix: decode booking requests across UTF-8 chunk boundaries"
            : "fix: restore reservation contract",
        tree: tree.sha,
        parents: [base],
      }),
    ).sha;
  }
  return { remote, prepare };
}
export function transportClient(request: Request) {
  return client(request, true);
}

export async function release(db: Ledger, incident: string, after: string) {
  const token = process.env.GITHUB_PUBLISH_TOKEN;
  const base = db.meta.revision;
  if (
    db.meta.mode !== "live" ||
    !token ||
    token === process.env.GITHUB_READ_TOKEN ||
    !lstatSync(path).isFile()
  )
    throw Error("Write preflight failed");
  if (!/^[0-9a-f]{64}$/.test(incident)) throw Error("Invalid incident");
  const before = readFileSync(path, "utf8");
  const { remote, prepare } = github(token);
  const key = "publish:" + incident;
  const existing = db.read<{ digest: string; sha: string }>(key);
  if (existing && existing.digest !== hash(after)) throw Error("Candidate changed");
  let commit = existing?.sha;
  if (!commit) {
    await verify(before, after);
    db.event("Publisher", incident, "intent", "Local verification passed", 0, hash(after));
    commit = await prepare(base, before, after);
    db.save(key, { sha: commit, digest: hash(after) });
  }
  const number = await publish(remote, base, commit, incident);
  db.save("pr:" + incident, { number, commit });
  return { number, commit };
}

export async function reconcile(number: number, commit: string, base: string) {
  const url = "https://api.github.com/repos/" + loadConfig().repo;
  const current = pr
    .extend({
      head: pr.shape.head.extend({ ref: z.string() }),
      base: pr.shape.base.extend({ sha }),
    })
    .parse(await readPublic(url + "/pulls/" + number));
  if (
    current.state !== "open" ||
    current.number !== number ||
    current.head.repo.full_name !== loadConfig().repo ||
    current.base.sha !== base ||
    current.head.sha !== commit ||
    current.base.ref !== "main" ||
    git.parse(await readPublic(url + "/commits/main")).sha !== base
  )
    return "stale";
  const workflow = z
    .object({
      workflow_runs: z.array(
        z.object({
          head_sha: sha,
          head_branch: z.string().nullable(),
          head_repository: z.object({ full_name: z.string() }).nullable(),
          check_suite_id: z.number().int().positive(),
          event: z.string(),
          conclusion: z.string().nullable(),
          pull_requests: z.array(
            z.object({ number: z.number(), head: z.object({ sha }), base: z.object({ sha }) }),
          ),
        }),
      ),
    })
    .parse(
      await readPublic(
        url + "/actions/workflows/ci.yml/runs?event=pull_request&head_sha=" + commit,
      ),
    );
  const ci = workflow.workflow_runs.find(
    (row) =>
      row.event === "pull_request" &&
      row.head_sha === commit &&
      row.head_repository?.full_name === current.head.repo.full_name &&
      row.head_branch === current.head.ref &&
      // GitHub sometimes omits PR associations. Still bind the run to this branch,
      // repository, pinned base, head, event, workflow and check suite.
      (row.pull_requests.length === 0 ||
        row.pull_requests.some(
          (item) => item.number === number && item.head.sha === commit && item.base.sha === base,
        )),
  );
  if (!ci || ci.conclusion !== "success")
    return ci?.conclusion === "failure" ? "failed" : "pending";
  const rows = z
    .object({
      check_runs: z.array(
        z.object({
          name: z.string(),
          head_sha: sha,
          conclusion: z.string().nullable(),
          check_suite: z.object({ id: z.number().int().positive() }),
          app: z.object({ slug: z.string() }),
        }),
      ),
    })
    .parse(await readPublic(url + "/commits/" + commit + "/check-runs?per_page=100"));
  const check = (app: string, name: string) => {
    const matches = rows.check_runs.filter((r) => r.app.slug === app && r.name === name);
    const row = matches.length === 1 ? matches[0] : undefined;
    if (app === "github-actions" && row?.check_suite.id !== ci.check_suite_id)
      return { sha: "", status: "pending" };
    return { sha: row?.head_sha ?? "", status: row?.conclusion ?? "pending" };
  };
  return verdict(
    commit,
    check("github-actions", "check"),
    check("sonarqubecloud", "SonarCloud Code Analysis"),
  );
}
