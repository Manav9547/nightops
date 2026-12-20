import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { test } from "node:test";
import { checkFleet } from "../lab/fleet-evidence.ts";

const hash = (s: string) => createHash("sha256").update(s).digest("hex");
const base = "a".repeat(40),
  head = "b".repeat(40);
const start = Date.parse("2026-01-01T00:00:00.000Z");
const time = (ms: number) => new Date(start + ms).toISOString();
type Row = {
  seq: number;
  utc: string;
  role: string;
  action: string;
  outcome: string;
  detail: string;
  ms: number;
  digest: string;
};

// Entirely synthetic handover and receipts: no filesystem or real run artifacts.
function fixture(outage = false) {
  const rows: Row[] = [];
  const add = (
    role: string,
    action: string,
    outcome: string,
    detail: string,
    digest = "",
    ms = 0,
  ) => {
    rows.push({
      seq: rows.length + 1,
      utc: time(ms),
      role,
      action,
      outcome,
      detail,
      digest,
      ms: 0,
    });
  };
  const issue = { id: "synthetic", path: "src/a.ts", rule: "typescript:S2871", line: 5 };
  const decision = {
    execution: "omega-decision",
    selected: { ...issue, severity: "MAJOR", goal: "sort strings" },
    plan: "test and rescan",
    review: "Scoped attempt",
  };
  const draft = { number: 7, commit: head };
  const repair = {
    issue,
    draft,
    execution: "omega-repair",
    tests: 4,
    build: true,
    digest: hash("synthetic replacement"),
    ref: "nightops/fix-" + hash("incident"),
    scan: { revision: "c".repeat(40), analysis: "preview", gate: "NONE", before: 4, after: 3 },
  };
  const confirmed = {
    commit: head,
    digest: repair.digest,
    before: 4,
    after: 3,
    analysis: "independent",
    gate: "NONE",
  };
  const review = {
    number: 7,
    base,
    commit: head,
    observed: time(0),
    currentBase: true,
    status: "verified",
    analysis: "remote-analysis",
    gate: "OK",
    newIssues: 0,
    ci: "success",
  };
  const replay = {
    number: 3,
    commit: "d".repeat(40),
    base,
    current: base,
    digest: hash("transport replacement"),
    retry: 409,
    control: true,
  };
  const repos = [
    {
      repo: "synthetic/app",
      mode: "draft",
      latest: {},
      decision,
      repair,
      confirmed,
      reviews: [review],
    },
    {
      repo: "synthetic/transport",
      mode: "transport",
      latest: {},
      replay,
      reviews: [{ number: 3, commit: replay.commit, base }],
    },
  ];
  add("Omega", "decision", "checkpoint", "Planner → Guard → Skeptic", hash("workflow"));
  add("Skeptic", "decision", "accepted", decision.execution, hash(JSON.stringify(decision)));
  add("Publisher", repos[0]!.repo, "draft", "7", head);
  add("Inspector", repos[0]!.repo, "rescanned", JSON.stringify(confirmed));
  add("Reviewer", repos[0]!.repo, "verified", JSON.stringify(review));
  add("Sentinel", repos[1]!.repo, "fragmented", JSON.stringify({ retry: 409, control: true }));
  add("Inspector", repos[1]!.repo, "replayed", JSON.stringify(replay));
  for (let slot = 0; slot < 96; slot++) {
    for (const repo of repos) {
      if (outage && slot === 4 && repo === repos[0]) {
        add("Sentinel", repo.repo, "unavailable", String(slot), "", slot * 300_000);
        add("scheduler", "error", "failed", "poll hook failed", "", slot * 300_000);
      } else {
        const value = {
          slot,
          checked: time(slot * 300_000),
          sha: base,
          ci: "success",
          gate: "ERROR",
          analysis: "baseline",
          findings: 4,
          eligible: 1,
          execution: `${repo.repo}-${slot}`,
        };
        repo.latest = value;
        const detail = JSON.stringify(value);
        add("Sentinel", repo.repo, "poll", detail, hash(detail), slot * 300_000);
      }
    }
  }
  const summary = {
    meta: {
      id: "synthetic",
      mode: "live",
      revision: base,
      configHash: hash("config"),
      started: time(0),
    },
    schedule: {
      boots: 1,
      missed: 0,
      failures: outage ? 1 : 0,
      elapsedMs: 28_810_000,
      continuousMs: 28_810_000,
      complete: true,
      uninterrupted: true,
    },
    repos,
    updated: time(28_810_000),
    receipts: rows.length,
  };
  return { summary, rows };
}

function reject(change: (f: ReturnType<typeof fixture>) => void, outage = false) {
  const f = fixture(outage);
  change(f);
  assert.ok(checkFleet(f.summary, f.rows).length > 0);
}

test("synthetic complete two-repo shift and recorded outage; local NONE is distinct from remote gate", () => {
  for (const outage of [false, true]) {
    const f = fixture(outage);
    assert.deepEqual(checkFleet(f.summary, f.rows), []);
  }
});

test("completion timestamps allow one poll interval plus five seconds drift", () => {
  const f = fixture();
  for (const row of f.rows) {
    if (row.outcome === "poll") {
      row.utc = new Date(Date.parse(row.utc) + 305_000).toISOString();
      row.ms = 305_000;
    }
  }
  assert.deepEqual(checkFleet(f.summary, f.rows), []);
  f.rows.at(-1)!.utc = time(95 * 300_000 + 305_001);
  assert.ok(checkFleet(f.summary, f.rows).length);
});

test("malformed and missing evidence never throws", () => {
  for (const value of [null, undefined, true, 1, "bad", [], {}, { repos: [null] }]) {
    assert.ok(checkFleet(value, value).length);
  }
  reject((f) => {
    delete (f.summary as Partial<typeof f.summary>).schedule;
  });
  reject((f) => {
    f.summary.repos[0]!.latest = {};
  });
  for (const key of ["decision", "repair", "confirmed", "reviews"]) {
    reject((f) => {
      Reflect.deleteProperty(f.summary.repos[0]!, key);
    });
  }
  reject((f) => {
    Reflect.deleteProperty(f.summary.repos[1]!, "replay");
  });
});

test("duration, metadata, UTC order, contiguous receipts and unique repositories", () => {
  reject((f) => {
    f.summary.meta.mode = "lab";
  });
  reject((f) => {
    f.summary.schedule.boots = 2;
  });
  reject((f) => {
    f.summary.schedule.continuousMs = 100;
  });
  reject((f) => {
    f.summary.updated = time(100);
  });
  reject((f) => {
    f.summary.schedule.complete = false;
  });
  reject((f) => {
    f.summary.schedule.uninterrupted = false;
  });
  reject((f) => {
    f.summary.schedule.missed = 1;
  });
  reject((f) => {
    f.rows[0]!.seq = 2;
  });
  reject((f) => {
    f.rows[3]!.utc = "bad";
  });
  reject((f) => {
    f.rows[3]!.utc = time(-1);
  });
  reject((f) => {
    f.summary.repos[1]!.repo = f.summary.repos[0]!.repo;
  });
});

test("slots, compression, hashes, executions, sha and failures cannot be forged", () => {
  reject((f) => {
    f.rows.splice(12, 1);
    f.summary.receipts--;
  });
  reject((f) => {
    for (const row of f.rows) row.utc = time(0);
  });
  reject((f) => {
    f.rows.find((r) => r.outcome === "poll")!.digest = "forged";
  });
  for (const patch of [
    { slot: 96 },
    { slot: 1 },
    { execution: "" },
    { sha: "" },
    { findings: null },
    { checked: "bad" },
  ]) {
    reject((f) => {
      const row = f.rows.find((r) => r.outcome === "poll")!;
      row.detail = JSON.stringify({ ...JSON.parse(row.detail), ...patch });
      row.digest = hash(row.detail);
    });
  }
  reject((f) => {
    const polls = f.rows.filter((r) => r.outcome === "poll");
    const row = polls[1]!;
    row.detail = JSON.stringify({
      ...JSON.parse(row.detail),
      execution: JSON.parse(polls[0]!.detail).execution,
    });
    row.digest = hash(row.detail);
  });
  reject((f) => {
    f.summary.schedule.failures = 0;
  }, true);
  reject((f) => {
    f.rows.find((r) => r.role === "scheduler")!.detail = "snapshot hook failed";
  }, true);
  reject((f) => {
    f.rows.find((r) => r.outcome === "unavailable")!.detail = "0";
  }, true);
});

test("exact decision, selected location, publication, independent scan and remote review", () => {
  reject((f) => {
    f.summary.repos[0]!.decision!.plan = "forged";
  });
  reject((f) => {
    f.rows.find((r) => r.role === "Omega")!.role = "Other";
  });
  reject((f) => {
    f.summary.repos[0]!.repair!.issue.line++;
  });
  reject((f) => {
    f.rows.find((r) => r.role === "Publisher")!.digest = base;
  });
  reject((f) => {
    f.summary.repos[0]!.confirmed!.commit = base;
  });
  reject((f) => {
    f.summary.repos[0]!.confirmed!.analysis = "preview";
  });
  reject((f) => {
    f.rows.find((r) => r.outcome === "rescanned")!.detail = "{}";
  });
  reject((f) => {
    f.summary.repos[0]!.reviews[0]!.commit = base;
  });
  reject((f) => {
    const r = f.rows.find((r) => r.role === "Reviewer")!;
    r.detail = "{}";
  });
  reject((f) => {
    Object.assign(f.summary.repos[0]!.reviews[0]!, { gate: "ERROR" });
  });
  reject((f) => {
    Object.assign(f.summary.repos[0]!.reviews[0]!, { newIssues: 1 });
  });
  reject((f) => {
    Object.assign(f.summary.repos[0]!.reviews[0]!, { status: "unconfirmed" });
  });
});

test("transport replay binds prior draft and host revision", () => {
  reject((f) => {
    f.summary.repos[1]!.replay!.current = head;
  });
  reject((f) => {
    f.summary.repos[1]!.replay!.commit = head;
  });
  reject((f) => {
    f.summary.repos[1]!.replay!.control = false;
  });
  reject((f) => {
    f.rows.find((r) => r.outcome === "replayed")!.detail = "{}";
  });
});
test("unavailable Sonar is recorded explicitly and cannot count as hourly evidence", () => {
  const f = fixture();
  const rows = f.rows
    .filter((r) => r.outcome === "poll" && r.action === "synthetic/app")
    .slice(0, 12);
  for (const [index, row] of rows.entries()) {
    row.detail = JSON.stringify({
      ...JSON.parse(row.detail),
      gate: "unavailable",
      analysis: "",
      findings: null,
      eligible: 0,
    });
    row.digest = hash(row.detail);
    if (index === 0) assert.deepEqual(checkFleet(f.summary, f.rows), []);
  }
  assert.ok(checkFleet(f.summary, f.rows).some((msg) => msg.includes("coverage")));
});
