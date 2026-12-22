import { strict as assert } from "node:assert";
import { readFileSync } from "node:fs";
import { hash } from "../src/ledger.ts";
import {
  apply,
  cases,
  challenge,
  compareReference,
  fetchInput,
  feedback,
  image,
  snapshots,
  suite,
  target,
  verified,
  type Case,
} from "./benchmark.ts";

const [filter, ...other] = process.argv.slice(2);
const selected = cases.filter((item) => !filter || item === filter);
if (!selected.length || other.length)
  throw Error("Choose one of " + cases.join(", ") + " or omit the case to replay all.");

async function replay(name: Case) {
  const archive = JSON.parse(
    readFileSync(new URL("../runs/replay-01/" + name + ".json", import.meta.url), "utf8"),
  );
  assert.deepEqual(archive.input, snapshots[name]);
  assert.equal(archive.image, image);
  console.log(name, "· Checking pinned source and test files");
  const input = await fetchInput(name);
  const source = input[target];
  assert.equal(archive.before.digest, hash(source));
  console.log(name, "· Running original implementation");
  const red = await suite(input);
  assert.deepEqual(red.failed, archive.failed);
  assert.equal(red.inventory, archive.inventory);
  assert.equal(red.tests, archive.tests);
  assert.equal(hash(challenge(source, red)), archive.promptDigest);
  let changed = apply(source, red, archive.proposal);
  assert.equal(hash(changed), archive.after.digest);
  console.log(name, "· Replaying the exact Tirion edit in a new container");
  let green = await suite({ ...input, [target]: changed });
  assert.deepEqual(green.failed, archive.remaining);
  if (archive.correction) {
    const prompt = feedback(source, red, green, archive.proposal);
    assert.equal(hash(prompt), archive.feedbackDigest);
    console.log(
      name,
      "· First proposal rejected with",
      green.failed.length,
      "failures. Testing correction from original source.",
    );
    changed = apply(source, red, archive.correction);
    assert.equal(hash(changed), archive.retryScan.digest);
    assert.notEqual(archive.retryScan.digest, archive.after.digest);
    green = await suite({ ...input, [target]: changed });
    assert.deepEqual(green.failed, archive.residual);
  }
  verified(red, green);
  console.log(
    name,
    "·",
    red.failed.length,
    "failures before, 0 after,",
    green.tests,
    "tests, 0 skipped",
  );
  const comparison = await compareReference(name, changed);
  assert.deepEqual(comparison, archive.reference);
  console.log(name, "· Upstream syntax tree", comparison.same ? "matches" : "differs");
}
for (const name of selected) await replay(name);
