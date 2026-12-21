import { strict as assert } from "node:assert";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { checkSeventh } from "../lab/seventh.ts";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const names = ["nightops", "GlobalLaunchAI", "DALL-NEXUS", "company-brain", "AIOps-Guardian"].map(
  (n) => `Manav9547/${n}`,
);
const revision = "5045c1af98e1f6b1a2de651acaeff47a28263d8b";
function fixture() {
  const start = Date.parse("2026-12-21T02:48:00.571Z");
  const events: {
    seq: number;
    utc: string;
    role: string;
    action: string;
    outcome: string;
    ms: number;
    detail: string;
    digest: string;
  }[] = [];
  const repos = names.map((repo) => ({
    repo,
    repair: undefined as undefined | Record<string, unknown>,
    confirmed: undefined as undefined | Record<string, unknown>,
  }));
  const report = {
    meta: { id: "night-07", mode: "live", revision, started: new Date(start).toISOString() },
    schedule: {
      boots: 1,
      missed: 0,
      failures: 0,
      elapsedMs: 28_800_000,
      continuousMs: 28_800_000,
      complete: true,
      uninterrupted: true,
    },
    repos,
    receipts: 0,
  };
  const add = (
    action: string,
    outcome: string,
    detail = "",
    digest = "",
    role = "Inspector",
    slot = 0,
  ) =>
    events.push({
      seq: events.length + 1,
      utc: new Date(start + slot * 300_000).toISOString(),
      role,
      action,
      outcome,
      ms: 0,
      detail,
      digest,
    });
  for (let slot = 0; slot < 96; slot++) {
    for (const [i, name] of names.entries()) {
      const detail = JSON.stringify({
        slot,
        sha: revision,
        execution: `${i}-${slot}`,
        ...(i === 1 || i === 2
          ? { policy: slot === 0 ? "enabled" : "reserved" }
          : i === 3
            ? { policy: "enabled" }
            : {}),
      });
      add(name, "poll", detail, hash(detail), "Sentinel", slot);
    }
    if (slot !== 0) continue;
    for (let i = 0; i < 4; i++) add(names[3]!, "blocked");
    for (const index of [1, 2]) {
      const name = names[index]!,
        commit = String(index).repeat(40),
        digest = String(index).repeat(64),
        execution = `repair-${index}`;
      const failures = index === 1 ? ["negative", "negative-inverted"] : ["zinc", "syncorp"],
        tests = index === 1 ? 8 : 7;
      const confirmed = {
        commit,
        digest,
        before: 0,
        after: 0,
        gate: "OK",
        analysis: `analysis-${index}`,
      };
      repos[index]!.repair = { draft: { commit, number: 1 }, digest, execution, failures, tests };
      repos[index]!.confirmed = confirmed;
      if (index === 1) {
        add(name, "candidate.completed");
        add(name, "checks.completed");
        for (const stage of ["verified", "published"]) {
          add(
            name,
            "terminated",
            JSON.stringify({ pid: 123, stage, code: null, signal: "SIGKILL" }),
            stage === "verified" ? digest : commit,
            "Supervisor",
          );
          add(name, "resume.completed", JSON.stringify({ digest, execution }));
        }
        add(name, "reconciled", "", commit);
      }
      add(name, "draft", "", commit);
      add(name, "rescanned", JSON.stringify(confirmed));
      for (let i = 0; i < 8; i++)
        add(
          name,
          "retested",
          JSON.stringify({ before: { tests, failed: failures }, after: { tests, failed: [] } }),
          commit,
        );
    }
  }
  report.receipts = events.length;
  return { report, events };
}

test("complete synthetic evidence passes without opening an archive", () => {
  const { report, events } = fixture();
  assert.deepEqual(checkSeventh(report, events), []);
});

test("malformed inputs return audit failures instead of throwing", () => {
  for (const value of [null, [], {}, "bad", { meta: null }])
    assert.ok(checkSeventh(value, []).length);
  const { report, events } = fixture();
  events[0]!.detail = "{";
  assert.ok(checkSeventh(report, events).length);
});

test("mutations reject missing, forged, duplicated and reordered evidence", () => {
  const mutations: ((f: ReturnType<typeof fixture>) => void)[] = [
    (f) => {
      f.report.meta.id = "night-08";
    },
    (f) => {
      f.report.meta.revision = "0".repeat(40);
    },
    (f) => {
      f.report.schedule.boots = 2;
    },
    (f) => {
      f.report.schedule.continuousMs--;
    },
    (f) => {
      f.report.schedule.elapsedMs--;
    },
    (f) => {
      f.report.schedule.complete = false;
    },
    (f) => {
      f.report.schedule.uninterrupted = false;
    },
    (f) => {
      f.report.schedule.failures++;
    },
    (f) => {
      f.report.schedule.missed++;
    },
    (f) => {
      f.report.receipts--;
    },
    (f) => {
      f.report.repos[0]!.repo = names[1]!;
    },
    (f) => {
      f.events[0]!.seq = 2;
    },
    (f) => {
      f.events[0]!.utc = "bad";
    },
    (f) => {
      f.events[0]!.digest = "forged";
    },
    (f) => {
      f.events[0]!.action = "unknown/repo";
    },
    (f) => {
      const e = f.events.find((e) => e.outcome === "poll" && JSON.parse(e.detail).slot === 1)!;
      e.utc = f.events[0]!.utc;
    },
    (f) => {
      const e = f.events[1]!;
      e.detail = JSON.stringify({ ...JSON.parse(e.detail), execution: "0-0" });
      e.digest = hash(e.detail);
    },
    (f) => {
      const e = f.events[1]!;
      e.detail = JSON.stringify({ ...JSON.parse(e.detail), policy: "reserved" });
      e.digest = hash(e.detail);
    },
    (f) => {
      f.events.find((e) => e.outcome === "draft")!.digest = "wrong";
    },
    (f) => {
      f.events.find((e) => e.outcome === "rescanned")!.digest = "wrong";
    },
    (f) => {
      f.events.find((e) => e.outcome === "blocked")!.outcome = "ignored";
    },
    (f) => {
      f.events.find((e) => e.outcome === "retested")!.detail = JSON.stringify({
        before: { tests: 8, failed: [] },
        after: { tests: 8, failed: [] },
      });
    },
    (f) => {
      f.events.find((e) => e.outcome === "terminated")!.role = "Other";
    },
    (f) => {
      f.events.find((e) => e.outcome === "terminated")!.detail = JSON.stringify({
        pid: 1,
        stage: "published",
        code: 0,
        signal: "SIGTERM",
      });
    },
    (f) => {
      f.events.find((e) => e.outcome === "resume.completed")!.detail = JSON.stringify({
        digest: "changed",
        execution: "changed",
      });
    },
    (f) => {
      f.events.find((e) => e.outcome === "reconciled")!.digest = "wrong";
    },
    (f) => {
      f.events.find((e) => e.outcome === "candidate.completed")!.outcome = "ignored";
    },
  ];
  for (const [i, mutate] of mutations.entries()) {
    const f = fixture();
    mutate(f);
    assert.ok(checkSeventh(f.report, f.events).length > 0, `mutation ${i}`);
  }
});
