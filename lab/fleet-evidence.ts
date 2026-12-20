import { createHash } from "node:crypto";

type Obj = Record<string, unknown>;
const obj = (v: unknown): Obj =>
  v !== null && typeof v === "object" && !Array.isArray(v) ? (v as Obj) : {};
const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const text = (v: unknown): v is string => typeof v === "string" && v.trim().length > 0;
const count = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
const sha = (v: unknown) => typeof v === "string" && /^[a-f0-9]{40}$/.test(v);
const digest = (v: unknown) => typeof v === "string" && /^[a-f0-9]{64}$/.test(v);
const hash = (v: string) => createHash("sha256").update(v).digest("hex");
const utc = (v: unknown): number =>
  typeof v === "string" && /^\d{4}-\d\d-\d\dT.*Z$/.test(v) ? Date.parse(v) : Number.NaN;
const parse = (v: unknown): Obj => {
  try {
    return typeof v === "string" ? obj(JSON.parse(v)) : {};
  } catch {
    return {};
  }
};
const SLOT = 300_000;
const HOURS = 96 * SLOT;

/** Offline consistency checks, not authentication of the supplied artifacts.
 * Account for every scheduled slot, including explicit failures. Check that each
 * repository has revision-matched analysis evidence in every hour.
 * Receipt time is poll completion: permit one interval of work and 5s clock drift.
 */
export function checkFleet(summary: unknown, rows: unknown): string[] {
  const problems: string[] = [];
  const require = (ok: unknown, message: string) => {
    if (!ok) problems.push(message);
  };
  try {
    const s = obj(summary),
      meta = obj(s.meta),
      schedule = obj(s.schedule);
    const start = utc(meta.started),
      end = utc(s.updated);
    require(meta.mode === "live" &&
      text(meta.id) &&
      sha(meta.revision) &&
      digest(meta.configHash), "Invalid live metadata");
    require(Number.isFinite(start) && end - start >= HOURS, "Handover is earlier than eight hours");
    require(schedule.boots === 1 &&
      schedule.missed === 0 &&
      schedule.complete === true &&
      schedule.uninterrupted === true, "Shift was not continuously completed");
    require(typeof schedule.elapsedMs === "number" &&
      schedule.elapsedMs >= HOURS &&
      typeof schedule.continuousMs === "number" &&
      schedule.continuousMs >= HOURS &&
      Math.abs(schedule.elapsedMs - schedule.continuousMs) <= 5_000 &&
      schedule.elapsedMs <= end - start + 5_000, "Invalid wall or monotonic duration");
    const repos = list(s.repos).map(obj),
      events = list(rows).map(obj);
    require(Array.isArray(rows) &&
      s.receipts === events.length &&
      events.length > 0, "Receipt count mismatch");
    require(repos.length === 2 &&
      repos.every((r) => typeof r.repo === "string" && /^[\w.-]+\/[\w.-]+$/.test(r.repo)) &&
      new Set(repos.map((r) => String(r.repo).toLowerCase())).size ===
        2, "Expected two unique repositories");
    checkSequence(events, start, end, require);
    checkObservations(events, repos, schedule, start, require);
    checkPublication(events, repos, end, require);
    checkReplay(events, repos, meta, require);
  } catch {
    problems.push("Malformed fleet evidence");
  }
  return [...new Set(problems)];
}
type Check = (ok: unknown, message: string) => void;
function checkSequence(events: Obj[], start: number, end: number, require: Check) {
  let previous = start;
  for (const [index, row] of events.entries()) {
    const time = utc(row.utc);
    require(row.seq === index + 1 &&
      Number.isFinite(time) &&
      time >= previous &&
      time >= start &&
      time <= end &&
      text(row.role) &&
      text(row.action) &&
      text(row.outcome) &&
      typeof row.detail === "string" &&
      typeof row.ms === "number" &&
      Number.isFinite(row.ms) &&
      row.ms >= 0, `Invalid receipt ${index + 1}`);
    previous = time;
  }
}

function checkObservations(
  events: Obj[],
  repos: Obj[],
  schedule: Obj,
  start: number,
  require: Check,
) {
  const failures = events.filter(
    (r) => r.role === "scheduler" && r.action === "error" && r.outcome === "failed",
  );
  require(count(schedule.failures) &&
    schedule.failures === failures.length, "Scheduler failure count mismatch");
  const unavailable = events.filter((r) => r.role === "Sentinel" && r.outcome === "unavailable");
  require(failures.length === unavailable.length &&
    failures.every((r) => r.detail === "poll hook failed"), "Unaccounted scheduler failures");
  const usedFailures = new Set<Obj>(),
    executions = new Set<unknown>();
  for (const repo of repos) {
    const polls = events.filter(
      (r) =>
        r.role === "Sentinel" &&
        r.action === repo.repo &&
        (r.outcome === "poll" || r.outcome === "unavailable"),
    );
    const slots = new Set<number>();
    const covered = new Set<number>();
    for (const row of polls) {
      const value = parse(row.detail);
      const slot =
        row.outcome === "poll"
          ? value.slot
          : typeof row.detail === "string" && /^(0|[1-9]\d*)$/.test(row.detail)
            ? Number(row.detail)
            : Number.NaN;
      const valid = count(slot) && slot < 96;
      require(valid && !slots.has(slot as number), `${repo.repo}: missing or duplicate poll slot`);
      if (valid) slots.add(slot);
      const due = start + Number(slot) * SLOT,
        time = utc(row.utc);
      require(time >= due - 5_000 &&
        time <= due + SLOT + 5_000 &&
        typeof row.ms === "number" &&
        row.ms <= SLOT + 5_000 &&
        time - row.ms >= due - 5_000, `${repo.repo}: poll outside slot`);
      if (row.outcome === "poll") {
        const checked = utc(value.checked);
        require(typeof row.detail === "string" &&
          row.digest === hash(row.detail) &&
          sha(value.sha) &&
          text(value.execution) &&
          !executions.has(value.execution), `${repo.repo}: invalid poll identity or digest`);
        executions.add(value.execution);
        const confirmed =
          text(value.analysis) &&
          count(value.findings) &&
          count(value.eligible) &&
          value.eligible <= value.findings &&
          ["OK", "ERROR", "WARN", "NONE"].includes(String(value.gate));
        const unknown =
          value.analysis === "" &&
          value.findings === null &&
          value.eligible === 0 &&
          ["stale", "unavailable", "not connected"].includes(String(value.gate));
        if (confirmed) covered.add(Math.floor(Number(slot) / 12));
        require(checked >= due - 5_000 &&
          checked <= time + 5_000 &&
          (confirmed || unknown) &&
          ["success", "attention", "pending", "none", "partial", "unavailable"].includes(
            String(value.ci),
          ), `${repo.repo}: incomplete poll evidence`);
      } else {
        const failure = failures.find(
          (f) =>
            !usedFailures.has(f) &&
            (f.seq as number) > (row.seq as number) &&
            utc(f.utc) >= time &&
            utc(f.utc) <= time + 5_000,
        );
        require(failure, `${repo.repo}: unavailable poll lacks scheduler failure`);
        if (failure) usedFailures.add(failure);
      }
    }
    require(polls.length === 96 &&
      slots.size === 96 &&
      covered.size === 8, `${repo.repo}: insufficient poll coverage`);
    const last = polls.filter((r) => r.outcome === "poll").at(-1);
    require(last &&
      JSON.stringify(repo.latest) === last.detail, `${repo.repo}: latest poll mismatch`);
  }
  require(events
    .filter((r) => r.role === "Sentinel" && ["poll", "unavailable"].includes(String(r.outcome)))
    .every((r) => repos.some((p) => p.repo === r.action)), "Poll for unknown repository");
}

function checkPublication(events: Obj[], repos: Obj[], end: number, require: Check) {
  const accepted = events.filter(
    (r) => r.role === "Skeptic" && r.action === "decision" && r.outcome === "accepted",
  );
  const repaired = repos.filter((r) => r.repair !== undefined && r.repair !== null);
  require(accepted.length === 1 &&
    repaired.length === 1, "Expected one accepted decision and one draft");
  const issued = events.filter((r) => r.role === "Publisher" && r.outcome === "draft");
  require(issued.length === 1, "Expected one issued draft receipt");
  for (const repo of repaired) {
    const decision = obj(repo.decision),
      selected = obj(decision.selected),
      repair = obj(repo.repair),
      issue = obj(repair.issue),
      draft = obj(repair.draft),
      confirmed = obj(repo.confirmed),
      scan = obj(repair.scan);
    const receipt = accepted[0],
      publication = issued[0];
    require(text(decision.execution) &&
      text(decision.plan) &&
      text(decision.review) &&
      receipt?.detail === decision.execution &&
      receipt?.digest === hash(JSON.stringify(repo.decision)) &&
      events.some(
        (r) =>
          r.role === "Omega" &&
          r.action === "decision" &&
          r.outcome === "checkpoint" &&
          text(r.detail) &&
          digest(r.digest) &&
          (r.seq as number) < (receipt?.seq as number),
      ), "Decision lacks exact Omega evidence");
    require(text(selected.path) &&
      text(selected.rule) &&
      count(selected.line) &&
      selected.line > 0 &&
      selected.path === issue.path &&
      selected.rule === issue.rule &&
      selected.line === issue.line, "Selected issue differs from repair");
    require(repo.mode === "draft" &&
      count(draft.number) &&
      draft.number > 0 &&
      sha(draft.commit) &&
      draft.merged !== true &&
      publication?.action === repo.repo &&
      publication?.detail === String(draft.number) &&
      publication?.digest === draft.commit &&
      (publication?.seq as number) > (receipt?.seq as number), "Draft receipt mismatch");
    require(text(repair.execution) &&
      repair.execution !== decision.execution &&
      count(repair.tests) &&
      repair.tests > 0 &&
      repair.build === true &&
      digest(repair.digest) &&
      typeof repair.ref === "string" &&
      /^nightops\/fix-[a-f0-9]{64}$/.test(repair.ref), "Incomplete repair verification");
    require(sha(scan.revision) &&
      scan.revision !== draft.commit &&
      text(scan.analysis) &&
      count(scan.before) &&
      count(scan.after) &&
      scan.after < scan.before &&
      ["OK", "NONE"].includes(String(scan.gate)), "Missing local repair scan");
    require(confirmed.commit === draft.commit &&
      confirmed.digest === repair.digest &&
      text(confirmed.analysis) &&
      confirmed.analysis !== scan.analysis &&
      count(confirmed.before) &&
      count(confirmed.after) &&
      confirmed.after < confirmed.before &&
      ["OK", "NONE"].includes(String(confirmed.gate)) &&
      scan.before === confirmed.before &&
      scan.after === confirmed.after &&
      events.some(
        (r) =>
          r.role === "Inspector" &&
          r.action === repo.repo &&
          r.outcome === "rescanned" &&
          r.detail === JSON.stringify(repo.confirmed) &&
          (r.seq as number) > (publication?.seq as number),
      ), "Missing independent head rescan");
    const reviews = list(repo.reviews)
      .map(obj)
      .filter((r) => r.number === draft.number);
    require(reviews.length === 1 &&
      reviews.every(
        (r) =>
          r.status === "verified" &&
          r.commit === draft.commit &&
          sha(r.base) &&
          r.currentBase === true &&
          text(r.analysis) &&
          r.gate === "OK" &&
          r.newIssues === 0 &&
          ["success", "none"].includes(String(r.ci)) &&
          utc(r.observed) >= utc(publication?.utc) &&
          utc(r.observed) <= end &&
          events.some(
            (e) =>
              e.role === "Reviewer" &&
              e.action === repo.repo &&
              e.outcome === "verified" &&
              e.detail === JSON.stringify(r) &&
              (e.seq as number) > (publication?.seq as number),
          ),
      ), "Missing exact verified remote draft review");
  }
}

function checkReplay(events: Obj[], repos: Obj[], meta: Obj, require: Check) {
  const transports = repos.filter((r) => r.mode === "transport");
  require(transports.length === 1, "Expected one transport repository");
  for (const repo of transports) {
    const replay = obj(repo.replay);
    require(count(replay.number) &&
      replay.number > 0 &&
      sha(replay.commit) &&
      sha(replay.base) &&
      replay.current === meta.revision &&
      digest(replay.digest) &&
      replay.retry === 409 &&
      replay.control === true &&
      replay.commit !== meta.revision &&
      events.some(
        (r) =>
          r.role === "Sentinel" &&
          r.action === repo.repo &&
          r.outcome === "fragmented" &&
          parse(r.detail).retry === replay.retry &&
          parse(r.detail).control === replay.control,
      ) &&
      events.some(
        (r) =>
          r.role === "Inspector" &&
          r.action === repo.repo &&
          r.outcome === "replayed" &&
          r.detail === JSON.stringify(repo.replay),
      ) &&
      list(repo.reviews)
        .map(obj)
        .some(
          (r) => r.number === replay.number && r.commit === replay.commit && r.base === replay.base,
        ), "Missing pinned prior transport replay");
  }
}
