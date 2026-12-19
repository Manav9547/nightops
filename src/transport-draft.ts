import { spawnSync } from "node:child_process";
import { lstatSync, readFileSync } from "node:fs";
import { resolveExecutable } from "./executable.ts";
import { loadConfig } from "./config.ts";
import { transportClient } from "./github.ts";
import { hash, type Ledger } from "./ledger.ts";
import { publish } from "./publish.ts";
import { verifyTransport } from "./repair.ts";
import { transportCandidate } from "../lab/transport.ts";

export const httpSource = "examples/rooms/src/http.ts";
export function transportSource() {
  if (!lstatSync(httpSource).isFile()) throw Error("Expected regular HTTP source");
  return readFileSync(httpSource, "utf8");
}

// No access token is requested from gh or sent to a model or container.
// Host-side API has no update, merge, close, settings or workflow operation.
const writes = new Set(["/git/trees", "/git/commits", "/git/refs", "/pulls"]);
async function host(route: string, body?: object, optional = false) {
  const endpoint = "repos/" + loadConfig().repo + route;
  const args = ["api", "--hostname", "github.com", endpoint];
  if (body) {
    if (!writes.has(route)) throw Error("Unapproved publish endpoint");
    args.push("--method", "POST", "--input", "-");
  }
  const result = spawnSync(resolveExecutable("gh"), args, {
    ...(body ? { input: JSON.stringify(body) } : {}),
    encoding: "utf8",
    timeout: 30000,
    windowsHide: true,
    env: {
      ...process.env,
      GH_PROMPT_DISABLED: "1",
      GH_NO_UPDATE_NOTIFIER: "1",
      GH_DEBUG: undefined,
      TIRION_OPENAI_CODEX_AUTH_FILE: undefined,
      OPENAI_API_KEY: undefined,
      TIRION_OPENAI_KEY: undefined,
    },
  });
  if (result.status !== 0) {
    if (optional && result.status === 1 && result.stderr.includes("HTTP 404")) return null;
    throw Error("Draft API request failed");
  }
  return JSON.parse(result.stdout);
}

export async function draftTransport(
  db: Ledger,
  incident: string,
  reply: string,
  guard: () => Promise<void>,
) {
  const base = db.meta.revision;
  if (db.meta.mode !== "live" || !/^[a-f0-9]{64}$/.test(incident))
    throw Error("Draft requires a live incident");
  const before = transportSource();
  const digest = hash(transportCandidate(before, reply));
  const client = transportClient(host);
  const key = "http-intent:" + incident;
  const previous = db.read<{ digest: string; commit: string }>(key);
  if (previous && previous.digest !== digest) throw Error("Changed transport proposal");
  let commit = previous?.commit;
  if (!commit) {
    const started = performance.now();
    const verified = await verifyTransport(reply, base);
    if (verified.before !== before || hash(verified.after) !== digest)
      throw Error("Candidate changed");
    db.event(
      "Inspector",
      "isolation",
      "passed",
      "2 failing baseline probes, 2 passing candidate probes, lint, types, build, tests and HTTP smoke · " +
        verified.image,
      performance.now() - started,
      digest,
    );
    await guard();
    db.event(
      "Publisher",
      "publish-intent",
      "pending",
      "One HTTP decoder change · human merge only",
      0,
      digest,
    );
    commit = await client.prepare(base, before, verified.after);
    db.save(key, { digest, commit });
  }
  await guard();
  const number = await publish(client.remote, base, commit, incident, "transport");
  const url = "https://github.com/" + loadConfig().repo + "/pull/" + number;
  db.atomic(() => {
    db.save("pending", { number, commit });
    db.event("Publisher", "draft", "pending", url, 0, commit);
  });
  return url;
}
