import { lstatSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";

/** Return the allowlisted value, never the unchecked input used to construct paths. */
export function runId(value: string): string {
  const matched = /^[a-zA-Z0-9-]{1,80}$/u.exec(value);
  if (!matched || matched[0] !== value) throw Error("Invalid run ID");
  return matched[0];
}

/** A command can reopen only an existing run, selected from the local ledger inventory. */
export function existingRun(mode: "live" | "dry-run", id: string, root = ".nightops") {
  const base = resolve(root, mode === "live" ? "live" : "dry-run");
  for (const path of [root, base]) {
    if (!lstatSync(path).isDirectory()) throw Error("Unsafe ledger directory");
  }
  const selected = runId(id);
  const entry = readdirSync(base, { withFileTypes: true }).find(
    (file) => file.isDirectory() && file.name === selected,
  );
  if (!entry) throw Error("Unknown run ID");
  const dir = join(base, entry.name);
  const report = join(dir, "report");
  for (const path of [
    join(dir, "run.sqlite"),
    report,
    ...["events.jsonl", "summary.json", "index.html", "morning.md", "manifest.json"].map((name) =>
      join(report, name),
    ),
  ]) {
    if (lstatSync(path, { throwIfNoEntry: false })?.isSymbolicLink())
      throw Error("Unsafe run link");
  }
  return dir;
}
