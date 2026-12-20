import assert from "node:assert/strict";
import { test } from "node:test";
import { checkNight } from "../lab/night-evidence.ts";
import type { Receipt } from "../src/ledger.ts";

const sha = "a".repeat(40);
const other = "b".repeat(40);
const execution = "workflow_run_648b93cf-47f1-47d4-979e-9036e4d540ea";
const scan = `${sha} · CI success · Sonar OK · 0 findings · Omega ${execution}`;
const sonar = `OK · ${sha} · analysis 4a137ac6-3a33-4d41-b091-b32c2229ed84`;
function row(role: string, action: string, outcome: string, detail = "", hour = 0): Receipt {
  return {
    seq: 1,
    utc: new Date(Date.UTC(2026, 0, 1, hour)).toISOString(),
    role,
    action,
    outcome,
    detail,
    ms: 0,
    digest: "",
  };
}
function fixture(): Receipt[] {
  return [
    row("Omega", "start", "live", sha),
    row("Inspector", "contract", "passed"),
    row("Sentinel", "scan", "observed", scan),
    row("Sentinel", "sonar", "passed", sonar),
    row("Omega", "finish", "stopped", "", 8),
  ];
}
function at(events: Receipt[], index: number): Receipt {
  const event = events[index];
  assert.ok(event);
  return event;
}

test("accepts eight-hour evidence and genuine degraded outages", () => {
  const events = fixture();
  assert.deepEqual(checkNight(events), []);
  events.splice(4, 0, row("Omega", "outage", "degraded", "Service unavailable"));
  assert.deepEqual(checkNight(events), []);
  at(events, events.length - 1).utc = row("", "", "", "", 9).utc;
  assert.deepEqual(checkNight(events), []);
});

test("rejects missing, ambiguous or short shift evidence", () => {
  const cases: Array<(events: Receipt[]) => void> = [
    (e) => {
      e.length = 0;
    },
    (e) => {
      e.shift();
    },
    (e) => {
      e.push({ ...at(e, 0) });
    },
    (e) => {
      at(e, 0).detail = "abc123";
    },
    (e) => {
      at(e, 0).detail = `${sha} ${other}`;
    },
    (e) => {
      at(e, 0).detail = "g".repeat(40);
    },
    (e) => {
      e.pop();
    },
    (e) => {
      e.push({ ...at(e, 4) });
    },
    (e) => {
      at(e, 4).utc = "2026-01-01T07:59:59.999Z";
    },
    (e) => {
      at(e, 4).utc = "invalid";
    },
    (e) => {
      at(e, 0).utc = "invalid";
    },
    (e) => {
      at(e, 1).outcome = "failed";
    },
    (e) => {
      at(e, 1).role = "Sentinel";
    },
    (e) => {
      e.splice(2, 2, row("Omega", "outage", "degraded"));
    },
  ];
  for (const [i, change] of cases.entries()) {
    const events = fixture();
    change(events);
    assert.ok(checkNight(events).length, `shift case ${i}`);
  }
});

test("requires clean pinned scans and distinct Omega executions", () => {
  for (const detail of [
    scan.replace(sha, other),
    scan.replace("CI success", "CI failure"),
    scan.replace("Sonar OK", "Sonar ERROR"),
    scan.replace("0 findings", "1 findings"),
    scan.replace(` · Omega ${execution}`, ""),
    scan.replace(execution, "workflow_run_bad"),
    `${scan} extra`,
  ]) {
    const events = fixture();
    at(events, 2).detail = detail;
    assert.ok(checkNight(events).length, detail);
  }
  const events = fixture();
  at(events, 2).outcome = "pending";
  assert.ok(checkNight(events).length);
  at(events, 2).outcome = "observed";
  events.splice(4, 0, { ...at(events, 2) }, { ...at(events, 3) });
  assert.match(checkNight(events).join(" "), /duplicate Omega/);
  at(events, 4).detail = scan.replace("648b93cf", "748b93cf");
  assert.deepEqual(checkNight(events), []);
});

test("requires adjacent passed matching Sonar evidence and rejects orphans", () => {
  const cases: Array<(events: Receipt[]) => void> = [
    (e) => {
      e.splice(3, 1);
    },
    (e) => {
      e.splice(3, 0, row("Omega", "outage", "degraded"));
    },
    (e) => {
      at(e, 3).role = "Inspector";
    },
    (e) => {
      at(e, 3).action = "analysis";
    },
    (e) => {
      at(e, 3).outcome = "failed";
    },
    (e) => {
      at(e, 3).outcome = "degraded";
    },
    (e) => {
      at(e, 3).detail = sonar.replace(sha, other);
    },
    (e) => {
      at(e, 3).detail = `OK · ${sha}`;
    },
    (e) => {
      at(e, 3).detail = `OK · ${sha} · analysis   `;
    },
    (e) => {
      at(e, 3).detail = sonar.replace("OK", "ERROR");
    },
    (e) => {
      e.splice(4, 0, { ...at(e, 3) });
    },
    (e) => {
      e.splice(1, 0, { ...at(e, 3) });
    },
  ];
  for (const [i, change] of cases.entries()) {
    const events = fixture();
    change(events);
    assert.ok(checkNight(events).length, `Sonar case ${i}`);
  }
});
