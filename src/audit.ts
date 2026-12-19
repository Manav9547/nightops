import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import type { Meta, Receipt } from "./ledger.ts";
import { render, markdown, needsAttention } from "./report.ts";

const names = ["events.jsonl", "index.html", "morning.md", "summary.json"];
const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const iso = (v: unknown): v is string =>
  typeof v === "string" &&
  /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/.test(v) &&
  Number.isFinite(Date.parse(v)) &&
  new Date(v).toISOString() === v;

/** Local consistency evidence only: an empty result permits manual review, not certification. */
export function audit(dir: string): string[] {
  const problems: string[] = [];
  try {
    const manifest: unknown = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    if (
      !object(manifest) ||
      Object.keys(manifest).length !== names.length ||
      !names.every((name) => Object.hasOwn(manifest, name))
    )
      return ["Invalid manifest names"];
    const files: Record<string, string> = {};
    for (const name of names) {
      const bytes = readFileSync(join(dir, name));
      if (
        typeof manifest[name] !== "string" ||
        !/^[a-f0-9]{64}$/.test(manifest[name]) ||
        createHash("sha256").update(bytes).digest("hex") !== manifest[name]
      )
        problems.push(`SHA-256 mismatch: ${name}`);
      files[name] = bytes.toString("utf8");
    }
    const summary: unknown = JSON.parse(files["summary.json"] ?? "");
    if (
      !object(summary) ||
      summary.mode !== "live" ||
      !text(summary.runId) ||
      !/^[a-zA-Z0-9-]{1,80}$/.test(summary.runId) ||
      typeof summary.revision !== "string" ||
      !/^[a-f0-9]{40}$/i.test(summary.revision) ||
      !iso(summary.started)
    )
      return [...problems, "Invalid live summary metadata"];
    const lines = (files["events.jsonl"] ?? "").split("\n");
    if (lines.at(-1) === "") lines.pop();
    const events: Receipt[] = [];
    for (const [i, line] of lines.entries()) {
      const e: unknown = JSON.parse(line);
      if (
        !object(e) ||
        e.mode !== "live" ||
        e.runId !== summary.runId ||
        e.revision !== summary.revision ||
        e.seq !== i + 1 ||
        !iso(e.utc) ||
        !text(e.role) ||
        !text(e.action) ||
        !text(e.outcome) ||
        typeof e.detail !== "string" ||
        typeof e.digest !== "string" ||
        typeof e.ms !== "number" ||
        !Number.isFinite(e.ms) ||
        e.ms < 0
      )
        return [...problems, `Invalid receipt ${i + 1}`];
      events.push(e as unknown as Receipt);
    }
    if (!events.length) return [...problems, "Missing receipts"];
    const start = Date.parse(summary.started);
    let previous = start;
    let scanTime = start;
    let scans = 0;
    for (const e of events) {
      const time = Date.parse(e.utc);
      if (time < previous) problems.push("Decreasing receipt time");
      previous = time;
      if (
        /\b(?:resume\w*|intervention\w*|lab)\b/i.test(
          `${e.role} ${e.action} ${e.outcome} ${e.detail}`,
        )
      )
        problems.push("Resume, intervention or lab evidence");
      if (e.action === "scan" && e.outcome === "observed" && /^[a-f0-9]{64}$/.test(e.digest)) {
        if (time - scanTime > 600_000) problems.push("Scan gap exceeds 600 seconds");
        scanTime = time;
        scans++;
      }
    }
    const finish = Date.parse(events.at(-1)?.utc ?? "");
    if (
      events[0]?.action !== "start" ||
      events[0]?.utc !== summary.started ||
      events.at(-1)?.action !== "finish"
    )
      problems.push("Missing start/finish boundaries");
    if (finish - start < 21_600_000) problems.push("Elapsed time below 21600 seconds");
    if (scans < 72) problems.push("Fewer than 72 successful observed scans");
    if (finish - scanTime > 600_000) problems.push("Final scan gap exceeds 600 seconds");
    if (events.some((e) => e.action === "pause")) problems.push("Paused run");
    if (events.filter((e) => e.action === "start" || e.action === "finish").length !== 2)
      problems.push("Duplicate boundaries");
    const expected = {
      mode: "live",
      runId: summary.runId,
      revision: summary.revision,
      started: summary.started,
      elapsedMs: finish - start,
      eventCount: events.length,
      incidentCount: new Set(
        events
          .filter((e) => /^incident-[a-f0-9]{64}$/i.test(e.action))
          .map((e) => e.action.toLowerCase()),
      ).size,
      attentionCount: events.filter(needsAttention).length,
    };
    if (!isDeepStrictEqual(summary, expected)) problems.push("Summary disagrees with receipts");
    const meta: Meta = {
      id: summary.runId,
      mode: "live",
      revision: summary.revision,
      started: summary.started,
      configHash: "",
    };
    if (files["index.html"] !== render(meta, events))
      problems.push("HTML report disagrees with receipts");
    if (files["morning.md"] !== markdown(meta, events))
      problems.push("Markdown report disagrees with receipts");
  } catch {
    problems.push("Missing, unreadable or malformed evidence");
  }
  return problems;
}
