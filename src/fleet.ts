import { confirmContract, contractState, retest, supervise } from "./contract-supervisor.ts";
import { renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { type Profile } from "./catalog.ts";
import { authenticatedRead } from "./project-github.ts";
import { reliable } from "./reliable.ts";
import { approved, type Target } from "./fleet-policy.ts";
import { attempt, confirmRemoval, type Published } from "./fleet-repair.ts";
import { checkDraft, replay, watched } from "./fleet-review.ts";
import { inspect, readProject } from "./inspection.ts";
import { hash, type Ledger } from "./ledger.ts";
import { redact } from "./report.ts";
import { candidates } from "./targets.ts";
import { schedule, type Outcome } from "./timetable.ts";

function replace(file: string, body: string) {
  const temp = file + ".tmp";
  writeFileSync(temp, body, "utf8");
  renameSync(temp, file);
}

export function handover(db: Ledger, targets: Target[]) {
  const schedule = db.read<Outcome>("schedule");
  const repos = targets.map((t) => {
    const repo = t.repo;
    const result = db.read<Published>("published:" + repo);
    const reviews = watched(t, result).map(
      (d) =>
        db.read("pr:" + repo + ":" + d.number) ?? {
          number: d.number,
          status: "pending",
          commit: d.commit,
        },
    );
    return {
      repo,
      root: t.root,
      mode: t.mode,
      latest: db.read("latest:" + repo),
      reviews,
      decision: db.read("plan:" + repo),
      replay: db.read("replay:" + repo),
      repair: result
        ? {
            issue: result.issue,
            failures: result.failures,
            draft: result.draft,
            ref: result.ref,
            tests: result.tests,
            build: result.build,
            scan: result.scan,
            execution: result.execution,
            digest: result.digest,
          }
        : undefined,
      confirmed: db.read("confirmed:" + repo),
    };
  });
  const events = db.events();
  return {
    meta: db.meta,
    schedule,
    repos,
    updated: new Date().toISOString(),
    receipts: events.length,
    recent: events.slice(-12),
  };
}

function record(db: Ledger, t: Target, p: Profile, slot: number, ms: number) {
  if (p.branch !== t.branch || p.repo !== t.repo || !p.execution)
    throw Error("Unexpected repository");
  const row = {
    slot,
    checked: p.checked,
    sha: p.sha,
    ci: p.ci,
    gate: p.gate,
    analysis: p.analysis,
    findings: p.analysis ? p.total : null,
    eligible: t.adapter ? null : candidates(p, t.root).length,
    policy: t.adapter ? contractState(t, p, !!db.read("published:" + p.repo)) : undefined,
    execution: p.execution,
  };
  const payload = JSON.stringify(row);
  db.atomic(() => {
    db.save("latest:" + p.repo, row);
    db.event("Sentinel", p.repo, "poll", payload, ms, hash(payload));
  });
}

export function withinFleetDeadline(started: string, stopping: boolean, now = Date.now()): boolean {
  const start = Date.parse(started);
  return !stopping && Number.isFinite(start) && now >= start && now - start < 8 * 60 * 60_000;
}

export async function runFleet(db: Ledger, targets: Target[], stopping: () => boolean) {
  const folder = join(".nightops", "fleet");
  const report = join(folder, "live", db.meta.id);
  const snapshot = () => {
    const summary = handover(db, targets);
    const body = JSON.stringify(summary, null, 2) + "\n";
    replace(join(report, "handover.json"), body);
    replace(join(folder, "latest.json"), body);
    if (summary.schedule?.complete || stopping()) {
      replace(
        join(report, "events.jsonl"),
        db
          .events()
          .map((e) => JSON.stringify(e) + "\n")
          .join(""),
      );
      for (const { repo } of targets) {
        const result = db.read<Published>("published:" + repo);
        if (result) replace(join(report, hash(repo) + ".patch"), result.patch);
      }
    }
  };
  const jobs = new Map<string, Promise<void>>();
  function queue(key: string, repo: string, work: () => Promise<void>) {
    if (jobs.has(key) || !beforeDeadline()) return;
    jobs.set(
      key,
      work()
        .catch((error) => {
          const reason =
            error instanceof Error ? redact(error.message.slice(0, 160)) : "Unknown failure";
          db.event("Fleet", repo, "blocked", key + " · " + reason);
        })
        .finally(() => {
          jobs.delete(key);
          try {
            snapshot();
          } catch {
            db.event("Fleet", repo, "blocked", "Could not refresh handover");
          }
        }),
    );
  }
  const beforeDeadline = () => withinFleetDeadline(db.meta.started, stopping());
  let serial = Promise.resolve();
  function serialized(work: () => Promise<void>) {
    const job = serial.then(work);
    serial = job.catch(() => undefined);
    return job;
  }
  function maintain(t: Target, p: Profile, slot: number) {
    const { repo } = t;
    const result = db.read<Published>("published:" + repo);
    if (slot % 12 === 0 && t.mode === "transport")
      queue("replay:" + repo, repo, () => replay(db, t, p));
    if (t.adapter && !result && contractState(t, p, false) === "enabled")
      queue("repair:" + repo, repo, () => serialized(() => supervise(db, t, p, beforeDeadline)));
    if (t.adapter && result && (slot % 12 === 0 || slot === 95))
      queue("retest:" + repo, repo, () => retest(db, t, p, result));
    if (!result && approved(t, p) && beforeDeadline())
      queue("repair:" + repo, repo, () => attempt(db, t, p, beforeDeadline));
    if (result && !db.read("confirmed:" + repo))
      queue("verify:" + repo, repo, () =>
        t.adapter ? serialized(() => confirmContract(db, result)) : confirmRemoval(db, result),
      );
    for (const draft of watched(t, result)) {
      const last = db.read<{ status: string }>("pr:" + repo + ":" + draft.number);
      if (slot % 6 === 0 || slot === 95 || !last || (!t.adapter && last.status !== "verified"))
        queue("review:" + repo + ":" + draft.number, repo, () => checkDraft(db, draft, p.sha));
    }
  }
  const polls = new Set<Promise<void>>();
  async function poll(t: Target, slot: number) {
    const start = performance.now();
    try {
      if (!beforeDeadline()) return;
      const read = reliable(authenticatedRead(readProject), (origin, attempt) => {
        db.event("Sentinel", t.repo, "retry", origin + " · attempt " + attempt);
      });
      const p = await inspect(t.repo, t.key, read);
      record(db, t, p, slot, performance.now() - start);
      maintain(t, p, slot);
    } catch {
      db.event("Sentinel", t.repo, "unavailable", String(slot), performance.now() - start);
      throw Error("Poll failed");
    }
  }
  try {
    return await schedule(
      db,
      targets.map((t) => t.repo),
      {
        snapshot,
        stopping,
        async poll(repo, slot) {
          const target = targets.find((t) => t.repo === repo);
          if (!target) throw Error("Unknown target");
          const work = poll(target, slot);
          polls.add(work);
          try {
            await work;
          } finally {
            polls.delete(work);
          }
        },
      },
    );
  } finally {
    await Promise.allSettled(polls);
    await Promise.allSettled(jobs.values());
    snapshot();
  }
}
