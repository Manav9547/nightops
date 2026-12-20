import { readFile, realpath } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { runId } from "./run-id.ts";

// A dashboard may follow another local worker checkout without acquiring its lease.
export async function fleetStatus(checkout: string) {
  const dir = join(await realpath(checkout), ".nightops", "fleet");
  const file = join(dir, "latest.json");
  if ((await realpath(file).catch(() => undefined)) !== file) return null;
  const report = JSON.parse(await readFile(file, "utf8"));
  const dbFile = join(dir, "live", runId(report.meta.id), "run.sqlite");
  if ((await realpath(dbFile)) !== dbFile) throw Error("Unsafe ledger path");
  const db = new DatabaseSync(dbFile, { readOnly: true });
  try {
    const samples = db
      .prepare(
        "SELECT action,outcome,detail,utc,ms FROM events WHERE role='Sentinel' AND outcome IN ('poll','unavailable') AND seq<=? ORDER BY seq",
      )
      .all(report.receipts);
    return { ...report, samples };
  } finally {
    db.close();
  }
}
