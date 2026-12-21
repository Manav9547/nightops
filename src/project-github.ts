import { allows, type Adapter } from "./capability.ts";
import { execFile } from "node:child_process";
import { execFileSync } from "node:child_process";
import { blobText, githubBase, object, tree, type Profile, type Reader } from "./catalog.ts";
import { repository, safePath } from "./discovery.ts";
import { resolveExecutable } from "./executable.ts";
import { projectClient } from "./github.ts";
import { ReadFailure } from "./reliable.ts";

// gh owns the local login. No token is passed to a model, repository or verifier.
function api(route: string, body?: object, optional = false): Promise<unknown> {
  const args = ["api", "--hostname", "github.com", route];
  if (body) args.push("--method", "POST", "--input", "-");
  return new Promise((resolve, reject) => {
    const child = execFile(
      resolveExecutable("gh"),
      args,
      {
        timeout: 30000,
        maxBuffer: 12 * 1024 * 1024,
        windowsHide: true,
        env: {
          ...process.env,
          GH_DEBUG: "",
          GH_PROMPT_DISABLED: "1",
          GH_PAGER: "",
          GH_FORCE_TTY: "",
        },
      },
      (error, stdout, stderr) => {
        if (error) {
          if (optional && stderr.includes("HTTP 404")) return resolve(null);
          const status = /\bHTTP (\d{3})\b/.exec(stderr);
          if (status) return reject(new ReadFailure(Number(status[1])));
          const transport =
            error.killed ||
            /\b(?:connection reset|connection refused|network is unreachable|i\/o timeout|TLS handshake timeout|temporary failure in name resolution|no such host|unexpected EOF)\b/i.test(
              stderr,
            );
          return reject(
            transport
              ? new ReadFailure(undefined, true)
              : Error("GitHub request failed. Check repository access and gh auth status."),
          );
        }
        try {
          resolve(JSON.parse(stdout));
        } catch {
          reject(Error("Unexpected GitHub response"));
        }
      },
    );
    child.stdin?.on("error", () => {}).end(body ? JSON.stringify(body) : "");
  });
}
export function authenticatedRead(read: Reader): Reader {
  return (url) =>
    url.startsWith(githubBase) ? api("repos/" + url.slice(githubBase.length)) : read(url);
}
export function prefix(root: string) {
  if (root && !safePath(root)) throw Error("Unsafe package root");
  return root ? root + "/" : "";
}

export async function snapshot(profile: Pick<Profile, "repo" | "sha">, root: string, read: Reader) {
  const base = prefix(root);
  const { repo, sha } = profile;
  const { files, blocked, truncated } = await tree(repo, sha, read);
  if (truncated || blocked.some((p) => p.startsWith(base)))
    throw Error("Incomplete or unsafe project tree");
  const selected = files.filter(
    (f) =>
      f.path.startsWith(base) &&
      !/(?:^|\/)\.[^/]+|\.tsbuildinfo$|\.(?:md|txt)$/i.test(f.path.slice(base.length)),
  );
  if (
    !selected.length ||
    selected.length > 200 ||
    selected.some((f) => f.size < 0 || f.size > 2000000) ||
    selected.reduce((n, f) => n + f.size, 0) > 10000000
  )
    throw Error("Expected up to 200 files and 10 MB in the selected package");
  const result: Record<string, string> = Object.create(null);
  async function next() {
    for (let file = selected.pop(); file; file = selected.pop()) {
      const text = await blobText(repo, file.sha, read);
      const digest = execFileSync(
        resolveExecutable("git"),
        ["hash-object", "--no-filters", "--stdin"],
        { input: text, encoding: "utf8", timeout: 8000, windowsHide: true },
      ).trim();
      if (Buffer.byteLength(text) !== file.size || digest !== file.sha)
        throw Error("Git blob mismatch");
      result[file.path.slice(base.length)] = text;
    }
  }
  await Promise.all(Array.from({ length: 4 }, next));
  return result;
}

export function scope(profile: Profile) {
  const repo = repository(profile.repo);
  if (
    repo !== process.env.NIGHTOPS_DRAFT_REPO ||
    !safePath(profile.branch) ||
    profile.branch.startsWith("-")
  )
    throw Error("Draft access is disabled for this repository");
  return repo;
}
export async function writer(
  profile: Profile,
  path: string,
  title: string,
  body: string,
  spec?: Adapter,
  stillAllowed?: () => boolean,
) {
  if (spec && (!allows(profile, spec) || spec.path !== path || !stillAllowed?.()))
    throw Error("Invalid draft capability");
  const repo = spec ? repository(profile.repo) : scope(profile);
  const base = "repos/" + repo;
  const info = object(await api(base));
  const user = object(await api("user"));
  if (
    info.private !== false ||
    info.archived !== false ||
    info.full_name !== repo ||
    info.default_branch !== profile.branch ||
    user.login !== repo.split("/")[0] ||
    object(info.permissions).admin !== true ||
    !safePath(path)
  )
    throw Error("Drafts require an owned public repository with admin access");
  return projectClient(
    (route, data, optional) => {
      if (data && spec && (!stillAllowed?.() || !allows(profile, spec)))
        throw Error("Draft authorization expired");
      if (data && !["/git/trees", "/git/commits", "/git/refs", "/pulls"].includes(route))
        throw Error("Write route denied");
      return api(base + route, data, optional);
    },
    { repo, branch: profile.branch, path, title, body },
  );
}
