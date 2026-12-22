import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

/** Render a human-readable morning report from a published shift archive. */
type Event = {
  seq: number;
  utc: string;
  role: string;
  action: string;
  outcome: string;
  ms: number;
  detail: string;
};
type Repo = {
  repo: string;
  mode: string;
  latest: { sha: string; ci: string; gate: string; findings: number | null };
  reviews: { number: number; status: string; gate?: string }[];
  repair?: {
    issue: { rule: string; path: string; line: number; goal: string };
    failures: string[];
    draft: { number: number; commit: string };
    tests: number;
    scan: { gate: string; before: number; after: number };
  };
  replay?: { number: number; retry: number };
};
type Handover = {
  meta: { id: string; revision: string; started: string };
  schedule: {
    boots: number;
    missed: number;
    failures: number;
    elapsedMs: number;
  };
  repos: Repo[];
  receipts: number;
};

const IST = 330 * 60_000;
export const ist = (utc: string) => new Date(Date.parse(utc) + IST).toISOString().slice(11, 19);
const short = (name: string) => name.split("/").at(-1) ?? name;
const parse = (text: string): Record<string, unknown> => {
  try {
    const value: unknown = JSON.parse(text);
    return typeof value === "object" && value !== null ? (value as Record<string, unknown>) : {};
  } catch {
    return {};
  }
};

export function load(dir: string): {
  handover: Handover;
  events: Event[];
  notes: string;
} {
  const handover = JSON.parse(readFileSync(join(dir, "handover.json"), "utf8")) as Handover;
  const events = readFileSync(join(dir, "events.jsonl"), "utf8")
    .split("\n")
    .filter(Boolean)
    .map((line) => JSON.parse(line) as Event);
  const notes = existsSync(join(dir, "notes.md"))
    ? readFileSync(join(dir, "notes.md"), "utf8")
    : "";
  return { handover, events, notes };
}

function count(events: Event[], test: (e: Event) => boolean) {
  return events.filter(test).length;
}

function queue(handover: Handover, events: Event[]): string[] {
  const lines: string[] = [];
  for (const repo of handover.repos) {
    const url = `https://github.com/${repo.repo}`;
    if (repo.repair) {
      const r = repo.repair;
      const kills = count(
        events,
        (e) => e.action === repo.repo && e.role === "Supervisor" && e.outcome === "terminated",
      );
      const rechecks = count(events, (e) => e.action === repo.repo && e.outcome === "retested");
      lines.push(
        `- **Review [${short(repo.repo)} draft #${r.draft.number}](${url}/pull/${r.draft.number}/files)** · ${r.issue.path}:${r.issue.line} · ` +
          `${r.failures.length} failing checks before, 0 of ${r.tests} after · local Sonar gate ${r.scan.gate} (${r.scan.before} → ${r.scan.after} findings) · ` +
          `${rechecks} later rechecks passed${kills ? ` · survived ${kills} forced kills` : ""}.`,
      );
    }
  }
  const blocked = events.filter((e) => e.role === "Fleet" && e.outcome === "blocked");
  for (const repo of new Set(blocked.map((e) => e.action))) {
    const hits = blocked.filter((e) => e.action === repo);
    lines.push(
      `- **Decide on ${short(repo)}** · no draft. The repair job was blocked ${hits.length} times between ${ist(hits[0]?.utc ?? "")} and ${ist(hits.at(-1)?.utc ?? "")} IST: \`${hits[0]?.detail ?? ""}\`. NightOps stopped instead of retrying blindly.`,
    );
  }
  for (const repo of handover.repos.filter((r) => r.replay)) {
    const n = count(events, (e) => e.action === repo.repo && e.outcome === "fragmented");
    lines.push(
      `- **Still open: [${short(repo.repo)} #${repo.replay?.number}](https://github.com/${repo.repo}/pull/${repo.replay?.number}/files)** · main still returns HTTP ${repo.replay?.retry} on a fragmented retry (${n} reproductions). The existing draft was rechecked, not duplicated.`,
    );
  }
  return lines;
}

function notable(e: Event): string | undefined {
  const d = parse(e.detail);
  const who = short(e.action);
  if (e.role === "Supervisor" && e.outcome === "terminated")
    return `${who}: deliberate SIGKILL at stage \`${String(d.stage)}\``;
  if (e.role === "Omega" && e.outcome === "resume.completed")
    return `${who}: Omega resumed the saved candidate ${String(d.digest).slice(0, 12)}`;
  if (e.role === "Supervisor" && e.outcome === "reconciled")
    return `${who}: found the existing draft, no duplicate`;
  if (e.role === "Publisher" && e.outcome === "draft") return `${who}: draft #${e.detail} opened`;
  if (e.role === "Detective" && e.outcome === "baseline.completed")
    return `${who}: reproduced ${(d.failures as unknown[] | undefined)?.length ?? 0} of ${String(d.tests)} checks failing`;
  if (e.role === "Fleet" && e.outcome === "blocked") return `${who}: blocked`;
  return undefined;
}

function hours(events: Event[]): string[] {
  const rows = new Map<string, { polls: number; notes: Map<string, number> }>();
  for (const e of events) {
    const hour = `${ist(e.utc).slice(0, 2)}:00`;
    const row = rows.get(hour) ?? {
      polls: 0,
      notes: new Map<string, number>(),
    };
    rows.set(hour, row);
    if (e.outcome === "poll") row.polls++;
    const note = notable(e);
    if (note) row.notes.set(note, (row.notes.get(note) ?? 0) + 1);
  }
  return [...rows].map(([hour, row]) => {
    const notes = [...row.notes].map(([text, n]) => (n > 1 ? `${text} (×${n})` : text));
    return `| ${hour} | ${row.polls} | ${notes.join("; ") || "Routine polls and rechecks"} |`;
  });
}

function handoffs(events: Event[], repo: string): string {
  const chain = events
    .filter((e) => e.action === repo && e.role === "Omega" && e.outcome === "decision.checkpoint")
    .at(-1)?.detail;
  const steps = events.filter((e) => e.action === repo);
  const at = (role: string, outcome: string) =>
    steps.find((e) => e.role === role && e.outcome === outcome)?.utc;
  const parts = [
    ["Detective reproduced", at("Detective", "baseline.completed")],
    [`Omega decision ${chain ?? ""}`, at("Skeptic", "decision.accepted")],
    ["Tirion proposed the edit", at("Engineer", "candidate.completed")],
    ["Inspector ran tests and local Sonar", at("Inspector", "checks.completed")],
    ["Publisher opened the draft", at("Publisher", "draft")],
  ].filter((p): p is [string, string] => Boolean(p[1]));
  return parts.map(([label, utc]) => `${ist(utc)} ${label}`).join(" → ");
}

export function render(handover: Handover, events: Event[], notes = ""): string {
  const { meta, schedule } = handover;
  const polls = count(events, (e) => e.outcome === "poll");
  const expected = handover.repos.length * 96;
  const drafts = count(events, (e) => e.role === "Publisher" && e.outcome === "draft");
  const kills = count(events, (e) => e.role === "Supervisor" && e.outcome === "terminated");
  const end = new Date(Date.parse(meta.started) + schedule.elapsedMs).toISOString();
  const repaired = handover.repos.filter((r) => r.repair);
  const repoRows = handover.repos.map((r) => {
    const n = count(events, (e) => e.action === r.repo && e.outcome === "poll");
    let outcome = "Watched only";
    if (r.repair) outcome = `Draft #${r.repair.draft.number} opened`;
    else if (events.some((e) => e.action === r.repo && e.outcome === "blocked"))
      outcome = "Blocked, no draft";
    else if (r.replay) outcome = `Existing draft #${r.replay.number} rechecked`;
    return `| [${r.repo}](https://github.com/${r.repo}) | ${r.mode} | ${n} | \`${r.latest.sha.slice(0, 7)}\` | ${r.latest.ci} | ${r.latest.gate} | ${outcome} |`;
  });
  return [
    `# ${meta.id} · morning report`,
    "",
    `**While you slept:** NightOps watched ${handover.repos.length} repositories for ${(schedule.elapsedMs / 3_600_000).toFixed(2)} hours (${ist(meta.started)}–${ist(end)} IST), ` +
      `answered ${polls} of ${expected} scheduled polls, opened ${drafts} draft pull requests and survived ${kills} deliberate process kills without a duplicate. ` +
      `Scheduler boots: ${schedule.boots}. Missed slots: ${schedule.missed}. Nothing was merged.`,
    "",
    `Generated by \`node lab/morning.ts runs/${meta.id}\` from [${events.length} receipts](events.jsonl) and the [handover](handover.json). Runtime [\`${meta.revision.slice(0, 7)}\`](https://github.com/Manav9547/nightops/tree/${meta.revision}).`,
    "",
    "## Your review queue",
    "",
    ...queue(handover, events),
    "",
    "## How each draft was made",
    "",
    ...repaired.map((r) => `- **${short(r.repo)}** · ${handoffs(events, r.repo)}`),
    "",
    "## Hour by hour (IST)",
    "",
    "| Hour | Polls | What happened |",
    "| --- | ---: | --- |",
    ...hours(events),
    "",
    ...(notes ? ["## What went wrong, and what changed after", "", notes.trim(), ""] : []),
    "## Repositories",
    "",
    "| Repository | Mode | Polls | Last commit | CI | Sonar gate | Outcome |",
    "| --- | --- | ---: | --- | --- | --- | --- |",
    ...repoRows,
    "",
    "## Verify this report",
    "",
    "```sh",
    "npm ci --ignore-scripts",
    "npm run verify:fleet",
    `node lab/morning.ts runs/${meta.id} --check`,
    "```",
    "",
  ].join("\n");
}

if (import.meta.filename === resolve(process.argv[1] ?? "")) {
  const [dir, flag] = process.argv.slice(2);
  if (!dir) throw Error("Usage: node lab/morning.ts <run directory> [--check]");
  const { handover, events, notes } = load(dir);
  const report = render(handover, events, notes);
  const target = join(dir, "README.md");
  if (flag === "--check") {
    if (readFileSync(target, "utf8").replaceAll("\r\n", "\n") !== report) {
      console.error(`${target} does not match its receipts`);
      process.exitCode = 1;
    } else console.log(`${target} matches ${events.length} receipts`);
  } else {
    writeFileSync(target, report);
    console.log(`Wrote ${target}`);
  }
}
