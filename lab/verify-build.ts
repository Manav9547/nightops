import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { z } from "zod";
import { safePath } from "../src/discovery.ts";
import { resolveExecutable } from "../src/executable.ts";

const oid = z.string().regex(/^[0-9a-f]{40}$/);
const receipt = z.object({
  phase: z.string().regex(/^\d+$/),
  pr: z.number().int().positive(),
  session: z.string().regex(/^sess_[a-f0-9]+$/),
  outcome: z.literal("completed"),
  approvalBypass: z.literal(false),
  steps: z.number().positive(),
  tools: z.object({ successes: z.number().positive() }),
  prompt: z.string().min(10),
  merged: oid,
  parent: oid,
  outputSHA256: z.string().regex(/^[a-f0-9]{64}$/),
  files: z
    .array(
      z.object({
        path: z.string().refine((p) => safePath(p) && !p.startsWith("-")),
        beforeReview: oid,
        afterReview: oid,
      }),
    )
    .nonempty(),
});
const records = z
  .array(receipt)
  .parse(JSON.parse(readFileSync("runs/build-receipts.json", "utf8")));
assert.deepEqual(
  records.map((r) => r.phase),
  ["28", "29", "30", "32", "33", "34"],
);
assert.equal(new Set(records.map((r) => r.session)).size, records.length);
const git = (...args: string[]) =>
  execFileSync(resolveExecutable("git"), args, {
    encoding: "utf8",
    timeout: 8000,
    windowsHide: true,
  }).trim();
if (git("rev-parse", "--is-shallow-repository") === "true")
  throw Error("Full Git history required. Run git fetch --unshallow");
for (const r of records) {
  const log = git("show", "-s", "--format=%P%n%s", r.merged).split("\n");
  assert.equal(log[0]?.split(" ")[0], r.parent);
  assert.ok(
    log[1]?.startsWith("Merge pull request #" + r.pr + " from Manav9547/solo/p" + r.phase + "-"),
  );
  for (const f of r.files)
    assert.equal(git("rev-parse", "--verify", r.merged + ":" + f.path), f.afterReview);
  console.log("Tirion", r.session, "PR #" + r.pr, r.files.length, "reviewed file hashes matched");
}
console.log("Git checks the integrated files. The local CLI receipts are unsigned.");
