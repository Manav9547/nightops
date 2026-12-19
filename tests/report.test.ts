import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import type { Meta, Receipt } from "../src/ledger.ts";
import { exportRun, redact, render } from "../src/report.ts";

const meta: Meta = {
  id: "run-1",
  mode: "lab",
  revision: "a".repeat(40),
  configHash: "b".repeat(64),
  started: "2026-01-01T00:00:00.000Z",
};
const receipt = (extra: Partial<Receipt> = {}): Receipt => ({
  seq: 1,
  utc: "2026-01-01T00:00:02.000Z",
  role: "scout",
  action: "scan",
  outcome: "completed",
  ms: 125,
  detail: "Evidence collected",
  digest: "c".repeat(64),
  ...extra,
});

test("redaction removes credentials, assignments, emails and common token formats", () => {
  const secrets = [
    "Bearer private-value",
    "token: private-value",
    "api_key=private-value",
    "password='private value'",
    "person@example.com",
    "ghp_privatevalue",
    "sk-privatevalue",
    "eyJabc.abcdef.signature",
  ];
  for (const secret of secrets) {
    const result = redact(secret);
    assert.ok(result.includes("[REDACTED]"));
    assert.ok(!result.includes("private"));
    assert.equal(redact(result), result);
  }
  assert.equal(redact("scan completed in 125 ms"), "scan completed in 125 ms");
});

test("HTML escapes untrusted text and attributes without dynamic script interpolation", () => {
  const attack = '</script><img src=x onerror="alert(1)"><svg/onload=alert(2)>';
  const html = render({ ...meta, id: attack, revision: attack }, [
    receipt({
      role: attack,
      outcome: attack,
      action: attack,
      detail: attack,
      digest: attack,
      utc: attack,
    }),
  ]);
  assert.ok(!html.includes(attack));
  assert.ok(!html.includes("<img"));
  assert.ok(html.includes("&lt;/script&gt;"));
  assert.equal((html.match(/<script>/g) ?? []).length, 1);
  assert.equal((html.match(/<\/script>/g) ?? []).length, 1);
  assert.ok(!/<(?:link|img|iframe)\b/i.test(html));
  assert.ok(html.includes("default-src 'none'"));
});

test("report shows actual metrics, distinct incident IDs, modes and empty state", () => {
  const action = `incident-${"d".repeat(64)}`;
  const events = [
    receipt(),
    receipt({ seq: 2, action, outcome: "failed" }),
    receipt({ seq: 3, action }),
    receipt({ seq: 4, action: "incident-short" }),
  ];
  for (const mode of ["live", "lab", "dry-run"] as const) {
    const html = render({ ...meta, mode }, events);
    assert.ok(html.includes(`NightOps / ${mode}`));
    assert.ok(html.includes("Unique incidents<strong>1</strong>"));
    assert.ok(html.includes("Elapsed<strong>2.0s</strong>"));
    assert.ok(html.includes("scan: 125 ms"));
    assert.ok(html.includes(meta.revision));
    assert.ok(html.includes("<details data-role="));
  }
  const empty = render(meta, []);
  assert.ok(empty.includes("No receipts recorded. This run has no evidence yet."));
  assert.ok(empty.includes("No scan durations recorded."));
  assert.ok(empty.includes("No receipts need attention."));
});

test("inline filters combine role and outcome and expose no-match state", () => {
  const html = render(meta, [receipt()]);
  const script = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(script);
  const listeners: Record<string, () => void> = {};
  const control = (name: string) => ({
    value: "",
    addEventListener: (_event: string, fn: () => void) => {
      listeners[name] = fn;
    },
  });
  const role = control("role");
  const outcome = control("outcome");
  const empty = { hidden: true };
  const items = [
    { dataset: { role: "scout", outcome: "completed" }, hidden: false },
    { dataset: { role: "repair", outcome: "failed" }, hidden: false },
  ];
  runInNewContext(script, {
    document: {
      getElementById: (id: string) =>
        ({ role, outcome, empty })[id as "role" | "outcome" | "empty"],
      querySelectorAll: () => items,
    },
  });
  role.value = "scout";
  listeners.role?.();
  assert.deepEqual(
    items.map((item) => item.hidden),
    [false, true],
  );
  outcome.value = "failed";
  listeners.outcome?.();
  assert.equal(empty.hidden, false);
  role.value = "";
  listeners.role?.();
  assert.deepEqual(
    items.map((item) => item.hidden),
    [true, false],
  );
  outcome.value = "";
  listeners.outcome?.();
  assert.deepEqual(
    items.map((item) => item.hidden),
    [false, false],
  );
});

test("exports are sanitized, deterministic and integrity checked with no raw logs", () => {
  const root = mkdtempSync(join(tmpdir(), "nightops-report-"));
  try {
    const a = join(root, "a");
    const b = join(root, "b");
    const events = [
      receipt({ detail: "Bearer private-value person@example.com token=private-value" }),
    ];
    exportRun(a, meta, events);
    exportRun(b, meta, events);
    assert.deepEqual(readdirSync(a).sort(), [
      "events.jsonl",
      "index.html",
      "manifest.json",
      "morning.md",
      "summary.json",
    ]);
    const manifest = JSON.parse(readFileSync(join(a, "manifest.json"), "utf8")) as Record<
      string,
      string
    >;
    assert.deepEqual(Object.keys(manifest).sort(), [
      "events.jsonl",
      "index.html",
      "morning.md",
      "summary.json",
    ]);
    for (const file of readdirSync(a)) {
      const body = readFileSync(join(a, file), "utf8");
      assert.equal(body, readFileSync(join(b, file), "utf8"));
      assert.ok(!body.includes("private-value"));
      assert.ok(!body.includes("person@example.com"));
      if (file !== "manifest.json")
        assert.equal(manifest[file], createHash("sha256").update(body).digest("hex"));
    }
    const exported = JSON.parse(readFileSync(join(a, "events.jsonl"), "utf8"));
    assert.equal(exported.mode, meta.mode);
    assert.equal(exported.runId, meta.id);
    assert.equal(exported.revision, meta.revision);
    assert.equal(exported.ms, 125);
    assert.equal(events[0]?.detail, "Bearer private-value person@example.com token=private-value");
    assert.equal(render(meta, events), render(meta, events));
    exportRun(b, meta, []);
    assert.equal(readFileSync(join(b, "events.jsonl"), "utf8"), "");
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});

test("the standalone report permits only its exact script and stylesheet", () => {
  const html = render(meta, [receipt()]);
  assert.doesNotMatch(html, /unsafe-inline| style=/);
  for (const tag of ["style", "script"]) {
    const body = html.split("<" + tag + ">")[1]?.split("</" + tag + ">")[0];
    assert.ok(body);
    const digest = createHash("sha256").update(body).digest("base64");
    assert.ok(html.includes(tag + "-src 'sha256-" + digest + "'"));
  }
});
