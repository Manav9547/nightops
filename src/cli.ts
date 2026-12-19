import { audit } from "./audit.ts";
import { existingRun, runId } from "./run-id.ts";
import { resolveExecutable } from "./executable.ts";
import { parseArgs } from "node:util";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { shift, duration, type Settings } from "./shift.ts";
import { loadConfig } from "./config.ts";
import { observe } from "./observe.ts";
import { exportRun } from "./report.ts";
import { hash, type Meta, type Receipt } from "./ledger.ts";

const [command, ...args] = process.argv.slice(2);
const { values: v } = parseArgs({
  args,
  options: {
    mode: { type: "string" },
    "run-id": { type: "string" },
    duration: { type: "string" },
    interval: { type: "string" },
    once: { type: "boolean" },
    write: { type: "boolean" },
    "transport-draft": { type: "boolean" },
  },
});
const mode = v.mode ?? "dry-run";
if (mode !== "live" && mode !== "dry-run") throw Error("Expected live or dry-run");
const id = runId(v["run-id"] ?? randomUUID());

if (command === "shift") {
  if (v.once && v.duration) throw Error("Choose once or duration");
  await shift({
    id,
    mode,
    duration: v.duration ? duration(v.duration) : 0,
    interval: duration(v.interval ?? "5m"),
    write: v.write ?? false,
    ...(v["transport-draft"] ? { transportDraft: true } : {}),
  });
} else if (command === "doctor") {
  for (const [bin, arg] of [
    ["git", "--version"],
    ["docker", "info"],
    ["tirion", "--version"],
  ] as const) {
    let available = false;
    try {
      const proc = spawnSync(resolveExecutable(bin), [arg], {
        shell: false,
        encoding: "utf8",
        timeout: 20000,
      });
      available = proc.status === 0;
    } catch {
      // Missing or untrusted executables are unavailable, not a doctor crash.
    }
    console.log(bin, available ? "available" : "unavailable");
    if (!available) process.exitCode = 1;
  }
  try {
    const current = await observe(loadConfig());
    console.log(current);
    if (!["OK", "ERROR"].includes(current.gate)) process.exitCode = 1;
  } catch (error) {
    console.log(error instanceof Error ? error.message : "Observation unavailable");
    process.exitCode = 1;
  }
} else if (command === "audit") {
  if (!v["run-id"]) throw Error("Supply --run-id");
  const issues = audit(join(existingRun(mode, id), "report"));
  if (issues.length) {
    console.error(issues.join("\n"));
    process.exitCode = 1;
  } else
    console.log(
      "Continuity and checksums passed. Review Sonar coverage and the main gate separately.",
    );
} else if (command === "resume" || command === "report") {
  if (!v["run-id"]) throw Error("Supply --run-id");
  const dir = existingRun(mode, id);
  const db = new DatabaseSync(join(dir, "run.sqlite"), { readOnly: true });
  function fact<T>(key: string): T {
    const row = db.prepare("SELECT value,digest FROM facts WHERE k=?").get(key);
    if (!row || typeof row.value !== "string" || hash(row.value) !== row.digest)
      throw Error("Corrupt metadata");
    return JSON.parse(row.value);
  }
  const settings = fact<Settings>("settings");
  const meta = fact<Meta>("meta");
  if (settings.mode !== mode || settings.id !== id || meta.mode !== mode || meta.id !== id)
    throw Error("Wrong run");
  if (command === "report")
    exportRun(
      join(dir, "report"),
      meta,
      db.prepare("SELECT * FROM events ORDER BY seq").all() as unknown as Receipt[],
    );
  db.close();
  if (command === "resume") {
    if (settings.write && (!v.write || !!settings.transportDraft !== !!v["transport-draft"]))
      throw Error("Repeat original write permissions to resume");
    await shift(settings, true);
  }
} else
  console.log(
    "NightOps · doctor | shift [--mode dry-run|live] [--once | --duration 7h] [--interval 5m] [--write [--transport-draft]] | report | audit | resume --run-id ID",
  );
