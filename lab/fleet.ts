import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { resolveExecutable } from "../src/executable.ts";
import { readFleet } from "../src/fleet-policy.ts";
import { runFleet } from "../src/fleet.ts";
import { Ledger, hash } from "../src/ledger.ts";
import { runId } from "../src/run-id.ts";

if (process.argv.length !== 3) throw Error("Usage: npm run fleet -- <run-id>");
const id = runId(process.argv[2] ?? "");
const git = (...args: string[]) =>
  execFileSync(resolveExecutable("git"), args, {
    encoding: "utf8",
    windowsHide: true,
    timeout: 10000,
  }).trim();
if (git("status", "--porcelain")) throw Error("Use a clean, pinned checkout");
const revision = git("rev-parse", "HEAD");
const targets = readFleet(JSON.parse(readFileSync("fleet.json", "utf8")));
const configHash = hash(
  JSON.stringify([targets, process.env.NIGHTOPS_DRAFT_REPO, process.env.NIGHTOPS_DRAFT_BASE]),
);
const db = new Ledger(".nightops/fleet", {
  id,
  mode: "live",
  revision,
  started: new Date().toISOString(),
  configHash,
});
let stop = false;
const halt = () => {
  stop = true;
};
process.on("SIGINT", halt);
process.on("SIGTERM", halt);
try {
  console.log(JSON.stringify(db.meta));
  console.log(JSON.stringify(await runFleet(db, targets, () => stop)));
} finally {
  db.close();
}
