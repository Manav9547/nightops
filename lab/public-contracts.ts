import { reviewDraft } from "../src/cloud-review.ts";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { z } from "zod";
import { githubBase, type Reader } from "../src/catalog.ts";
import { hash } from "../src/ledger.ts";
import { patchFor } from "../src/external.ts";
import { contractInfo, locate, boundedEdit } from "../src/contract-policy.ts";
import { probe } from "../src/contracts.ts";
import { readFleet } from "../src/fleet-policy.ts";
import { seventhArchive } from "./seventh.ts";

const summary = (name: string) =>
  JSON.parse(readFileSync("runs/" + name + "/handover.json", "utf8"));
const text = z.string().min(1);
const branch = z.object({ repo: z.object({ full_name: text }), ref: text, sha: text });
const pull = z.object({
  head: branch,
  base: branch,
  state: z.literal("open"),
  draft: z.literal(true),
  merged: z.literal(false),
  changed_files: z.literal(1),
  body: text,
});
const content = z.object({ type: z.literal("file"), encoding: z.literal("base64"), content: text });
async function file(read: Reader, base: string, path: string, ref: string) {
  const result = content.parse(await read(base + "/contents/" + path + "?ref=" + ref));
  return Buffer.from(result.content, "base64").toString("utf8");
}
export async function verifyContracts(read: Reader, offlineTests = false) {
  assert.deepEqual(seventhArchive(), []);
  const targets = readFleet(JSON.parse(readFileSync("fleet-contracts.json", "utf8")));
  const shift = summary("night-07");
  const recovery = summary("night-07-followup");
  assert.ok(Date.parse(recovery.meta.started) > Date.parse(shift.updated));
  assert.equal(recovery.meta.id, "night-07-followup");
  assert.equal(recovery.schedule, undefined);
  for (const t of targets) {
    if (!t.adapter) continue;
    const { path, id } = t.adapter;
    const name = id === "redundant" ? "night-07-followup" : "night-07";
    const report = id === "redundant" ? recovery : shift;
    const row = report.repos.find((item: { repo: string }) => item.repo === t.repo);
    const { repair, confirmed } = row;
    const { number, commit } = repair.draft;
    const base = githubBase + t.repo;
    const pr = pull.parse(await read(base + "/pulls/" + number));
    const sha = shift.repos.find((item: { repo: string }) => item.repo === t.repo).latest.sha;
    const marker = hash(JSON.stringify([t.repo, sha, repair.issue.rule, path, repair.issue.line]));
    assert.equal(pr.head.sha, commit);
    assert.equal(pr.head.repo.full_name, t.repo);
    assert.equal(pr.head.ref, "nightops/fix-" + marker);
    assert.equal(pr.base.sha, sha);
    assert.equal(pr.base.repo.full_name, t.repo);
    assert.equal(pr.base.ref, t.branch);
    assert.equal(pr.body.split("\n")[0]?.trim(), "<!-- nightops:incident:" + marker + " -->");
    const [before, after] = await Promise.all([
      file(read, base, path, sha),
      file(read, base, path, commit),
    ]);
    const ticket = locate(id, path, before);
    assert.deepEqual(ticket, repair.issue);
    assert.equal(
      boundedEdit(id, ticket, before, after.split(/\r?\n/)[ticket.line - 1] ?? ""),
      after,
    );
    assert.equal(hash(after), repair.digest);
    assert.equal(confirmed.digest, repair.digest);
    assert.equal(confirmed.commit, commit);
    assert.equal(confirmed.gate, "OK");
    assert.equal(confirmed.after, 0);
    assert.equal(confirmed.before, id === "redundant" ? 1 : 0);
    assert.equal(
      readFileSync("runs/" + name + "/" + hash(t.repo) + ".patch", "utf8"),
      patchFor(path, before, after),
    );
    if (id === "redundant") {
      const review = await reviewDraft(
        { repo: t.repo, branch: t.branch, key: t.key, base: sha, commit, number, ref: pr.head.ref },
        read,
      );
      assert.equal(review.newIssues, 0);
      console.log(
        "Company Brain",
        review.gate,
        review.newIssues,
        "new Cloud issues",
        review.analysis,
      );
    }
    if (offlineTests) {
      const a = await probe(id, before);
      const b = await probe(id, after);
      assert.deepEqual(a.failed, contractInfo(id).failures);
      assert.deepEqual(b.failed, []);
      assert.equal(b.tests, repair.tests);
      console.log(
        id,
        "before",
        a.failed.length,
        "failures · after",
        b.failed.length,
        "of",
        b.tests,
      );
    }
    console.log(name, t.repo, "draft #" + number, commit, "patch matches GitHub");
  }
}
