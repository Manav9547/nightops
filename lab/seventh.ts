import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

const revision = "5045c1af98e1f6b1a2de651acaeff47a28263d8b";
const names = ["nightops", "GlobalLaunchAI", "DALL-NEXUS", "company-brain", "AIOps-Guardian"].map(
  (n) => `Manav9547/${n}`,
);
const hash = (s: string) => createHash("sha256").update(s).digest("hex");
type Row = Record<string, unknown>;
function object(v: unknown): Row {
  if (!v || typeof v !== "object" || Array.isArray(v)) throw Error("Expected object");
  return v as Row;
}
function array(v: unknown): unknown[] {
  if (!Array.isArray(v)) throw Error("Expected array");
  return v;
}
function text(v: unknown): string {
  if (typeof v !== "string" || !v) throw Error("Expected nonempty string");
  return v;
}
function time(v: unknown): number {
  const s = text(v),
    t = Date.parse(s);
  if (!Number.isFinite(t) || new Date(t).toISOString() !== s) throw Error("Invalid UTC");
  return t;
}
function same(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

/** Independent, offline evidence checks. Malformed input is a failed audit, never a throw. */
export function checkSeventh(report: unknown, events: unknown[]): string[] {
  const errors: string[] = [];
  const require = (ok: boolean, why: string) => {
    if (!ok) errors.push(why);
  };
  try {
    const r = object(report),
      meta = object(r.meta),
      schedule = object(r.schedule);
    require(meta.id === "night-07" &&
      meta.mode === "live" &&
      meta.revision === revision, "Run identity/revision");
    const start = time(meta.started);
    require(schedule.boots === 1 &&
      schedule.missed === 0 &&
      schedule.failures === 0 &&
      schedule.complete === true &&
      schedule.uninterrupted === true, "Schedule continuity");
    for (const key of ["elapsedMs", "continuousMs"])
      require(typeof schedule[key] === "number" &&
        Number.isFinite(schedule[key]) &&
        schedule[key] >= 28_800_000, key);
    const repos = array(r.repos).map(object);
    require(same(
      repos.map((x) => x.repo),
      names,
    ), "Exact five repositories");
    const rows = array(events).map(object);
    require(r.receipts === rows.length, "Receipt count");
    let previous = start;
    for (const [i, e] of rows.entries()) {
      require(e.seq === i + 1, "Contiguous sequence");
      const utc = time(e.utc);
      require(utc >= previous, "Ordered UTC");
      previous = utc;
      for (const key of ["role", "action", "outcome"]) text(e[key]);
      require(typeof e.detail === "string" &&
        typeof e.digest === "string" &&
        typeof e.ms === "number" &&
        Number.isFinite(e.ms) &&
        e.ms >= 0, "Receipt shape");
    }
    require(!rows.some((e) =>
      ["failed", "unavailable", "missed", "unsupported"].includes(String(e.outcome)),
    ), "Unsupported or failed evidence");
    for (const repo of repos) {
      if (repo.repo !== names[1] && repo.repo !== names[2])
        require(repo.repair === undefined &&
          repo.confirmed === undefined, "Unexpected repair evidence");
    }
    require(rows.filter((e) => e.outcome === "poll").length === 480, "Poll total");
    const executions = new Set<string>();
    for (const name of names) {
      const polls = rows.filter((e) => e.action === name && e.outcome === "poll");
      require(polls.length === 96, `${name}: 96 polls`);
      let reserved = false;
      for (const [slot, e] of polls.entries()) {
        const d = object(JSON.parse(text(e.detail)));
        require(e.role === "Sentinel" &&
          e.digest === hash(text(e.detail)), `${name}: poll hash/role`);
        require(d.slot === slot &&
          slot < 96 &&
          time(e.utc) >= start + slot * 300_000 &&
          time(e.utc) < start + (slot + 1) * 300_000, `${name}: slot window`);
        require(/^[a-f0-9]{40}$/.test(text(d.sha)), `${name}: SHA`);
        const execution = text(d.execution);
        require(!executions.has(execution), "Unique poll execution");
        executions.add(execution);
        if (name === names[1] || name === names[2]) {
          require((slot !== 0 || d.policy === "enabled") &&
            (!reserved || d.policy === "reserved") &&
            (d.policy === "enabled" || d.policy === "reserved"), `${name}: policy`);
          if (d.policy === "reserved") reserved = true;
        } else if (name === names[3]) require(d.policy === "enabled", "Company Brain policy");
      }
      if (name === names[1] || name === names[2]) require(reserved, `${name}: reserved transition`);
    }
    const selected = (name: string, outcome: string) =>
      rows.filter((e) => e.action === name && e.outcome === outcome);
    require(selected(names[3]!, "blocked").length === 4, "Four Company Brain blocks");
    require(rows.filter((e) => e.outcome === "draft").length === 2, "Two new drafts only");
    require(rows.filter((e) => e.outcome === "rescanned").length === 2, "Two confirmed scans only");
    for (const index of [1, 2]) {
      const name = names[index]!;
      const repo = repos.find((x) => x.repo === name);
      const repair = object(repo?.repair),
        draft = object(repair.draft),
        confirmed = object(repo?.confirmed);
      const commit = text(draft.commit),
        digest = text(repair.digest);
      const failures = index === 1 ? ["negative", "negative-inverted"] : ["zinc", "syncorp"];
      const tests = index === 1 ? 8 : 7;
      require(/^[a-f0-9]{40}$/.test(commit) &&
        /^[a-f0-9]{64}$/.test(digest), `${name}: repair hashes`);
      require(same(repair.failures, failures) &&
        repair.tests === tests, `${name}: original failures`);
      require(confirmed.commit === commit &&
        confirmed.digest === digest &&
        confirmed.before === 0 &&
        confirmed.after === 0 &&
        confirmed.gate === "OK", `${name}: confirmed handover`);
      const drafts = selected(name, "draft"),
        scans = selected(name, "rescanned"),
        retests = selected(name, "retested");
      require(drafts.length === 1 && drafts[0]?.digest === commit, `${name}: matching draft`);
      require(scans.length === 1 &&
        scans[0]?.detail === JSON.stringify(confirmed) &&
        scans[0]?.digest === "", `${name}: matching confirmed scan`);
      if (scans[0])
        require(same(
          JSON.parse(text(scans[0].detail)),
          confirmed,
        ), `${name}: confirmed scan detail`);
      require(retests.length === 8, `${name}: eight retests`);
      for (const e of retests) {
        const d = object(JSON.parse(text(e.detail))),
          before = object(d.before),
          after = object(d.after);
        require(e.digest === commit &&
          before.tests === tests &&
          after.tests === tests &&
          same(before.failed, failures) &&
          same(after.failed, []), `${name}: retest evidence`);
        require(Number(e.seq) > Number(drafts[0]?.seq), `${name}: retest follows draft`);
      }
      if (index === 1) {
        const stages = (stage: string) =>
          rows.filter(
            (e) =>
              (e.action === name && e.outcome === `${stage}.completed`) ||
              (e.action === `${stage}:${name}` && e.outcome === "completed"),
          );
        require(stages("candidate").length === 1 &&
          stages("checks").length === 1, "Single candidate and checks");
        const killed = selected(name, "terminated"),
          resumed = stages("resume"),
          reconciled = selected(name, "reconciled");
        require(killed.length === 2 &&
          resumed.length === 2 &&
          reconciled.length === 1, "Recovery event counts");
        for (const [i, e] of killed.entries()) {
          const d = object(JSON.parse(text(e.detail)));
          require(e.role === "Supervisor" &&
            Number.isSafeInteger(d.pid) &&
            Number(d.pid) > 0 &&
            d.stage === (i === 0 ? "verified" : "published") &&
            d.code === null &&
            d.signal === "SIGKILL" &&
            e.digest === (i === 0 ? digest : commit), "Supervisor termination evidence");
          const resume = resumed[i];
          if (resume) {
            const detail = object(JSON.parse(text(resume.detail)));
            require(detail.digest === digest &&
              detail.execution === repair.execution &&
              Number(resume.seq) > Number(e.seq), "Stable resume evidence");
            if (i === 0) require(Number(resume.seq) < Number(killed[1]?.seq), "Ordered recoveries");
          }
        }
        require(reconciled[0]?.digest === commit &&
          Number(reconciled[0]?.seq) > Number(resumed[1]?.seq) &&
          Number(drafts[0]?.seq) > Number(reconciled[0]?.seq), "Reconcile before unique draft");
      }
    }
  } catch (error) {
    errors.push(`Malformed evidence: ${error instanceof Error ? error.message : "unknown"}`);
  }
  return errors;
}

/** This is the only entry point that opens the production archive. */
export function seventhArchive(): string[] {
  try {
    const root = new URL("../runs/night-07/", import.meta.url);
    const report: unknown = JSON.parse(readFileSync(new URL("handover.json", root), "utf8"));
    const body = readFileSync(new URL("events.jsonl", root), "utf8").trimEnd();
    return checkSeventh(
      report,
      body ? body.split(/\r?\n/).map((line: string): unknown => JSON.parse(line)) : [],
    );
  } catch (error) {
    return [
      `Archive unavailable or malformed: ${error instanceof Error ? error.message : "unknown"}`,
    ];
  }
}
