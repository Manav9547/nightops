import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { strict as assert } from "node:assert";
import { exercise, mutate, target, digest } from "./boundary.ts";
import { propose } from "../src/worker.ts";

const before = mutate(readFileSync(target, "utf8"));
const proof = exercise(before);
assert.ok(!proof.passed);
assert.deepEqual(proof, exercise(before));
console.log("Lab baseline failed twice", proof);
const after = process.argv.includes("--verify-saved")
  ? readFileSync(".nightops/lab/proposed.txt", "utf8")
  : await propose(before, proof.failures.join(", "));
mkdirSync(".nightops/lab", { recursive: true });
writeFileSync(".nightops/lab/proposed.txt", after);
console.log("Tirion candidate", digest(after));
const { verifyIsolated } = await import("../src/repair.ts");
await verifyIsolated(before, after);
console.log("Lab candidate verified in Docker. No remote write.");
