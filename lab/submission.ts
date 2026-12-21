import { readFileSync } from "node:fs";
import { z } from "zod";
import { resolveExecutable } from "../src/executable.ts";
import { execFileSync } from "node:child_process";
import { checkDraft } from "./draft-evidence.ts";
import { checkExternal } from "./external-evidence.ts";
import { verifyContracts } from "./public-contracts.ts";
import { reliable } from "../src/reliable.ts";
import { verifyShift } from "./shift-proof.ts";
import { checkNight } from "./night-evidence.ts";
import { audit } from "../src/audit.ts";
import { loadConfig } from "../src/config.ts";
import { observe } from "../src/observe.ts";

// Prove an unauthenticated judge can inspect these results.
const publicJson = reliable(fetchPublic);
async function fetchPublic(url: string) {
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(15000) });
  if (!response.ok) throw Error(`${url} returned HTTP ${response.status}`);
  return response.json() as Promise<unknown>;
}

const config = loadConfig();
const repo = "https://api.github.com/repos/" + config.repo;
const site = "https://manav9547.github.io/nightops/";
const current = await observe(config, publicJson);
console.log(
  "main",
  current.sha,
  "CI",
  current.ci,
  "Sonar",
  current.gate,
  current.analysisId ?? "(no matching analysis)",
);
console.log("https://sonarcloud.io/dashboard?id=" + config.sonarKey + "&branch=main");
const problems = [...audit("runs/night-01"), ...audit("runs/night-04")];
const receipts = (name: string) =>
  readFileSync("runs/" + name + "/events.jsonl", "utf8")
    .trim()
    .split("\n")
    .map((line) => JSON.parse(line));
const overnight = receipts("night-04");
problems.push(...checkNight(overnight));
const local = execFileSync(resolveExecutable("git"), ["rev-parse", "HEAD"], {
  encoding: "utf8",
}).trim();
if (current.sha !== local) problems.push("Check out public main before verifying the submission");
if (current.findings.length) problems.push("Unresolved issues on main");
const draft = receipts("night-02").find((row) => row.action === "draft");
const review = z
  .object({
    state: z.string(),
    draft: z.boolean(),
    merged: z.boolean(),
    head: z.object({ sha: z.string().regex(/^[0-9a-f]{40}$/) }),
  })
  .parse(await publicJson(repo + "/pulls/14"));
if (review.state !== "open" || review.merged || !review.draft || review.head.sha !== draft?.digest)
  problems.push("Runtime draft state or commit changed");
const file = z
  .object({ encoding: z.literal("base64"), type: z.literal("file"), content: z.string() })
  .parse(await publicJson(repo + "/contents/examples/rooms/src/http.ts?ref=" + review.head.sha));
problems.push(
  ...checkDraft(
    receipts("night-02"),
    review.head.sha,
    Buffer.from(file.content, "base64").toString("utf8"),
  ),
);
console.log("night-04", overnight.length, "receipts · draft #14", review.head.sha);
if (current.ci !== "success") problems.push("CI has not passed on main");
if (current.gate !== "OK" || !current.analysisId) problems.push("Missing passing gate on main");
const project = z
  .object({ private: z.boolean(), license: z.object({ spdx_id: z.string() }).nullable() })
  .parse(await publicJson(repo));
if (project.private !== false || project.license?.spdx_id !== "MIT")
  problems.push("Expected a public MIT repository");
const archive = (name: string) =>
  JSON.parse(readFileSync("runs/external-01/" + name + ".json", "utf8"));
const external = "https://api.github.com/repos/Manav9547/company-brain";
const externalHead = "1cef42c8e82aacd3ee2094988338b90120d6a295";
const externalSource = z
  .object({ encoding: z.literal("base64"), type: z.literal("file"), content: z.string() })
  .parse(
    await publicJson(
      external + "/contents/frontend/src/components/KnowledgeExplorerPage.tsx?ref=" + externalHead,
    ),
  );
problems.push(
  ...checkExternal(
    archive("repair"),
    archive("sonar"),
    archive("events"),
    await publicJson(external + "/pulls/1"),
    Buffer.from(externalSource.content, "base64").toString("utf8"),
  ),
);
problems.push(...(await verifyShift(publicJson)));
await verifyContracts(publicJson);
const assets = {
  "night-07.jsonl": "runs/night-07/events.jsonl",
  "night-07.json": "runs/night-07/handover.json",
  "followup.json": "runs/night-07-followup/handover.json",
  "index.html": "docs/index.html",
  "watch.html": "runs/night-04/index.html",
  "repair.html": "runs/night-02/index.html",
  "watch.jsonl": "runs/night-04/events.jsonl",
  "night.html": "runs/night-01/index.html",
  "unplug.html": "runs/unplug-01/index.html",
  "NightOps.mp4": "docs/NightOps.mp4",
  "night-06.jsonl": "runs/night-06/events.jsonl",
  "night-06.json": "runs/night-06/handover.json",
};
for (const [file, path] of Object.entries(assets)) {
  const response = await fetch(site + file, {
    redirect: "error",
    signal: AbortSignal.timeout(90000),
  });
  if (!response.ok || !readFileSync(path).equals(Buffer.from(await response.arrayBuffer()))) {
    problems.push("Missing or outdated deployment: " + file);
  }
}
if (
  z.object({ sha: z.string() }).parse(await publicJson(repo + "/commits/main")).sha !== current.sha
)
  problems.push("main changed during verification");
if (problems.length) {
  console.error(problems.join("\n"));
  process.exitCode = 1;
} else
  console.log(
    "Public CI, Sonar gate, license, published draft digest, overnight audit and deployed demo files passed.",
  );
