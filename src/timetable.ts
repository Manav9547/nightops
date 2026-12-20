import { setTimeout } from "node:timers/promises";
import type { Ledger } from "./ledger.ts";

export type Outcome = {
  boots: number;
  missed: number;
  failures: number;
  elapsedMs: number;
  continuousMs: number;
  complete: boolean;
  uninterrupted: boolean;
};
type Lane = { repo: string; through: number; completed: number; pending: number | null };
type State = { lanes: Lane[]; anomaly: boolean };
const SLOT = 300_000;
const HOURS = 96 * SLOT;
const DEADLINE = HOURS + 10_000;

const systemClock = {
  utc: () => Date.now(),
  mono: () => performance.now(),
  sleep: (ms: number) => setTimeout(ms),
};
// Claims are committed before invoking external work. An interrupted claim is
// never replayed: exactly-once external side effects cannot be guaranteed.
export async function schedule(
  db: Ledger,
  repos: string[],
  hooks: {
    poll: (repo: string, slot: number) => Promise<void>;
    snapshot: () => void;
    stopping: () => boolean;
  },
  clock = systemClock,
): Promise<Outcome> {
  const previous = db.read<Outcome>("schedule");
  if (previous?.complete) return previous;
  const start = Date.parse(db.meta.started);
  if (!Number.isFinite(start)) throw new Error("Invalid schedule start");
  const names = [...new Set(repos)];
  const state = db.read<State>("schedule:state") ?? {
    lanes: names.map((repo) => ({ repo, through: -1, completed: -1, pending: null })),
    anomaly: false,
  };
  if (JSON.stringify(state.lanes.map((lane) => lane.repo)) !== JSON.stringify(names)) {
    throw new Error("Schedule repositories changed");
  }
  const bootMono = clock.mono();
  let lastMono = bootMono;
  let lastUtc = clock.utc();
  let active = true;
  const busy = new Set<string>();
  const outcome: Outcome = {
    boots: (previous?.boots ?? 0) + 1,
    missed: previous?.missed ?? 0,
    failures: previous?.failures ?? 0,
    elapsedMs: Math.max(0, lastUtc - start),
    continuousMs: 0,
    complete: false,
    uninterrupted: false,
  };
  const save = () =>
    db.atomic(() => {
      db.save("schedule:state", state);
      db.save("schedule", outcome);
    });
  const event = (action: string, detail: string) =>
    db.event("scheduler", action, action === "error" ? "failed" : "missed", detail);
  const failure = (kind: string) => {
    outcome.failures++;
    // Never persist exception messages, stacks, repository URLs or credentials.
    event("error", kind);
    save();
  };
  const snapshot = () => {
    try {
      hooks.snapshot();
    } catch {
      failure("snapshot hook failed");
    }
  };
  const missed = (lane: Lane, first: number, last: number, reason: string) => {
    if (last < first) return;
    outcome.missed += last - first + 1;
    event("missed", JSON.stringify({ lane: state.lanes.indexOf(lane), first, last, reason }));
  };
  for (const lane of state.lanes) {
    if (lane.pending !== null) {
      missed(lane, lane.pending, lane.pending, "interrupted poll");
      lane.pending = null;
    }
  }
  save();
  try {
    for (;;) {
      const utc = clock.utc();
      const mono = clock.mono();
      const wallStep = utc - lastUtc;
      const monoStep = mono - lastMono;
      if (
        wallStep < 0 ||
        monoStep < 0 ||
        monoStep > SLOT ||
        Math.abs(wallStep - monoStep) > 5_000
      ) {
        if (!state.anomaly) event("clock", "large clock anomaly");
        state.anomaly = true;
      }
      lastUtc = utc;
      lastMono = mono;
      outcome.elapsedMs = Math.max(0, utc - start);
      outcome.continuousMs = Math.max(0, mono - bootMono);
      if (hooks.stopping()) {
        save();
        break;
      }
      const current = Math.floor((utc - start) / SLOT);
      for (const lane of state.lanes) {
        const past = Math.min(95, current - 1);
        missed(lane, lane.through + 1, past, "late slot");
        lane.through = Math.max(lane.through, past);
        if (current < 0 || current > 95 || current <= lane.through) continue;
        lane.through = current;
        if (busy.has(lane.repo)) {
          missed(lane, current, current, "lane busy");
          continue;
        }
        lane.pending = current;
        busy.add(lane.repo);
        save();
        void (async () => {
          try {
            await hooks.poll(lane.repo, current);
          } catch {
            if (active) failure("poll hook failed");
          } finally {
            if (active) {
              lane.completed = current;
              lane.pending = null;
              busy.delete(lane.repo);
              save();
              snapshot();
            }
          }
        })();
      }
      outcome.complete = outcome.elapsedMs >= DEADLINE;
      outcome.uninterrupted =
        outcome.complete &&
        outcome.boots === 1 &&
        outcome.continuousMs >= HOURS &&
        outcome.missed === 0 &&
        !state.anomaly;
      if (outcome.complete) break;
      const deadline = start + DEADLINE;
      const next = Math.min(deadline, start + (current + 1) * SLOT);
      await clock.sleep(Math.max(1, Math.min(15_000, (next > utc ? next : deadline) - utc)));
    }
  } finally {
    active = false;
    for (const lane of state.lanes) {
      if (lane.pending !== null) {
        missed(lane, lane.pending, lane.pending, "unfinished poll");
        lane.pending = null;
      }
    }
    if (outcome.missed) outcome.uninterrupted = false;
    save();
    snapshot();
  }
  return outcome;
}
