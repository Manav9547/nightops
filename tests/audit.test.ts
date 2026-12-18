import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { audit } from "../src/audit.ts";
import type { Meta, Receipt } from "../src/ledger.ts";
import { exportRun } from "../src/report.ts";

const meta: Meta = {
  id: "audit-run",
  mode: "live",
  revision: "a".repeat(40),
  configHash: "b".repeat(64),
  started: "2020-01-01T00:00:00.000Z",
};
const utc = (seconds: number) => new Date(Date.parse(meta.started) + seconds * 1000).toISOString();
function at(events: Receipt[], index: number) {
  const event = events[index];
  assert.ok(event);
  return event;
}
function receipts(): Receipt[] {
  return Array.from({ length: 74 }, (_, i) => ({
    seq: i + 1,
    utc: utc(i === 73 ? 21600 : i * 300),
    role: "scout",
    action: i === 0 ? "start" : i === 73 ? "finish" : "scan",
    outcome: i === 0 || i === 73 ? "completed" : "observed",
    ms: 1,
    detail: "",
    digest: "c".repeat(64),
  }));
}
function fixture(work: (dir: string) => void) {
  const dir = mkdtempSync(join(tmpdir(), "nightops-audit-"));
  try {
    exportRun(dir, meta, receipts());
    work(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
function replace(dir: string, name: string, body: string, rehash = true) {
  writeFileSync(join(dir, name), body);
  if (rehash) {
    const manifest = JSON.parse(readFileSync(join(dir, "manifest.json"), "utf8"));
    manifest[name] = createHash("sha256").update(body).digest("hex");
    writeFileSync(join(dir, "manifest.json"), JSON.stringify(manifest));
  }
}

test("controlled six-hour evidence is eligible for manual review, independent of current time", () => {
  fixture((dir) => assert.deepEqual(audit(dir), []));
});

test("rejects invalid runs even with freshly generated reports and hashes", () => {
  const cases: Array<(m: Meta, e: Receipt[]) => void> = [
    (m) => {
      m.mode = "lab";
    },
    (m) => {
      m.mode = "dry-run";
    },
    (m) => {
      m.revision = "abc123";
    },
    (_, e) => {
      e.length = 0;
    },
    (_, e) => {
      at(e, 1).seq = 3;
    },
    (_, e) => {
      at(e, 2).utc = utc(1);
    },
    (_, e) => {
      at(e, 1).utc = "2020-02-30T00:00:00.000Z";
    },
    (_, e) => {
      at(e, 0).action = "scan";
    },
    (_, e) => {
      at(e, 73).action = "scan";
    },
    (_, e) => {
      at(e, 73).utc = utc(21599);
    },
    (_, e) => {
      at(e, 1).action = "resume";
    },
    (_, e) => {
      at(e, 1).action = "intervention";
    },
    (_, e) => {
      at(e, 1).role = "lab";
    },
    (_, e) => {
      at(e, 1).outcome = "failed";
    },
    (_, e) => {
      at(e, 1).digest = " ";
    },
    (_, e) => {
      at(e, 1).action = "scanner";
    },
    (_, e) => {
      at(e, 1).utc = utc(601);
      at(e, 2).utc = utc(601);
    },
    (_, e) => {
      at(e, 73).utc = utc(22201);
    },
    (_, e) => {
      at(e, 10).utc = utc(2100);
      at(e, 11).utc = utc(2100);
      at(e, 12).utc = utc(3301);
    },
  ];
  for (const [i, change] of cases.entries())
    fixture((dir) => {
      const m = { ...meta };
      const e = receipts();
      change(m, e);
      exportRun(dir, m, e);
      assert.ok(audit(dir).length, `case ${i}`);
    });
});

test("manifest, JSONL, metadata and generated presentations fail closed", () => {
  const cases: Array<(dir: string) => void> = [
    (d) => unlinkSync(join(d, "summary.json")),
    (d) => replace(d, "index.html", "tampered", false),
    (d) => replace(d, "index.html", "tampered"),
    (d) => replace(d, "morning.md", "tampered"),
    (d) => replace(d, "summary.json", "null"),
    (d) => replace(d, "events.jsonl", "{broken}\n"),
    (d) => replace(d, "events.jsonl", "null\n"),
    (d) => replace(d, "events.jsonl", ""),
    (d) => replace(d, "events.jsonl", readFileSync(join(d, "events.jsonl"), "utf8") + "\n"),
    (d) =>
      replace(d, "manifest.json", JSON.stringify({ "../events.jsonl": "a".repeat(64) }), false),
    (d) => {
      const s = JSON.parse(readFileSync(join(d, "summary.json"), "utf8"));
      s.eventCount++;
      replace(d, "summary.json", JSON.stringify(s));
    },
  ];
  for (const change of cases)
    fixture((dir) => {
      change(dir);
      assert.ok(audit(dir).length);
    });
  for (const field of ["runId", "mode", "revision", "digest", "ms", "utc"])
    fixture((dir) => {
      const rows = readFileSync(join(dir, "events.jsonl"), "utf8")
        .trimEnd()
        .split("\n")
        .map((line) => JSON.parse(line));
      delete rows[1][field];
      replace(dir, "events.jsonl", rows.map((e) => JSON.stringify(e)).join("\n") + "\n");
      assert.ok(audit(dir).length, field);
    });
});
