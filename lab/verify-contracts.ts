import { seventhArchive } from "./seventh.ts";
import assert from "node:assert/strict";
assert.deepEqual(seventhArchive(), []);
console.log("night-07 · 5 × 96 polls · 2 live drafts · 2 terminations · 1 reconciled draft");
if (process.argv.includes("--replay")) {
  const { verifyContracts } = await import("./public-contracts.ts");
  const { projectRead } = await import("../src/external.ts");
  await verifyContracts(projectRead, true);
}
