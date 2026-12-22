import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { ist, load, render } from "../lab/morning.ts";

test("the night-07 morning report is regenerated exactly from its receipts", () => {
  const { handover, events, notes } = load("runs/night-07");
  const report = render(handover, events, notes);
  assert.equal(readFileSync("runs/night-07/README.md", "utf8").replaceAll("\r\n", "\n"), report);
  assert.match(report, /answered 480 of 480 scheduled polls/);
  assert.match(report, /opened 2 draft pull requests and survived 2 deliberate process kills/);
  assert.match(report, /blocked 4 times/);
  assert.match(report, /08:18:00–16:18:10 IST/);
});

test("report times are shown in IST", () => {
  assert.equal(ist("2026-12-21T02:48:00.000Z"), "08:18:00");
  assert.equal(ist("2026-12-21T18:45:00.000Z"), "00:15:00");
});
