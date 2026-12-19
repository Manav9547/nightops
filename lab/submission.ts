import { readFileSync } from "node:fs";
import { z } from "zod";
import { audit } from "../src/audit.ts";
import { loadConfig } from "../src/config.ts";
import { observe } from "../src/observe.ts";

// Prove an unauthenticated judge can inspect these results.
async function publicJson(url: string) {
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
const problems = audit("runs/night-01");
if (current.ci !== "success") problems.push("CI has not passed on main");
if (current.gate !== "OK" || !current.analysisId) problems.push("Missing passing gate on main");
const project = z
  .object({ private: z.boolean(), license: z.object({ spdx_id: z.string() }).nullable() })
  .parse(await publicJson(repo));
if (project.private !== false || project.license?.spdx_id !== "MIT")
  problems.push("Expected a public MIT repository");
const assets = {
  "index.html": "docs/index.html",
  "night.html": "runs/night-01/index.html",
  "unplug.html": "runs/unplug-01/index.html",
  "NightOps.mp4": "docs/NightOps.mp4",
};
for (const [file, path] of Object.entries(assets)) {
  const response = await fetch(site + file, {
    redirect: "error",
    signal: AbortSignal.timeout(30000),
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
    "Public CI, Sonar gate, license, local overnight audit and deployed demo files passed.",
  );
