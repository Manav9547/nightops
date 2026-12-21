import { test } from "node:test";
import assert from "node:assert/strict";
import { boundedEdit, contractInfo, locate, verifiedScan } from "../src/contract-policy.ts";
import { sources } from "../src/local-scan.ts";
import { patchFor } from "../src/external.ts";

test("a score edit preserves all Windows line endings and refuses drift, extra statements and wrong files", () => {
  const line = contractInfo("score").line;
  const source = ["def safe_norm(val, max_val):", line, "    return norm", ""].join("\r\n");
  const replacement = "    norm = max(0.0, min(val / max_val, 1.0))";
  const ticket = locate("score", "backend/rank.py", source);
  const result = boundedEdit("score", ticket, source, replacement);
  assert.equal(result, source.replace(line, replacement));
  assert.ok(patchFor(ticket.path, source, result).includes("+" + replacement + "\r\n"));
  for (const bad of [replacement + "\n", replacement + "; print(val)", line])
    assert.throws(() => boundedEdit("score", ticket, source, bad));
  assert.throws(() => boundedEdit("score", ticket, source + " ", replacement));
  assert.throws(() => locate("score", "../rank.py", source));
  assert.throws(() => locate("score", "rank.py", source + line));
  assert.throws(() => locate("score", "rank.py", source + "\n"));
});
test("only explicit Python scans accept Python sources and unsafe archive paths are refused", () => {
  const files = { "pkg/mod.py": "x=1", "src/index.ts": "ignored" };
  assert.equal(sources("", files, "python").subarray(0, 10).toString(), "pkg/mod.py");
  assert.equal(sources("", files).subarray(0, 12).toString(), "src/index.ts");
  assert.throws(() => sources("", { "../a.py": "" }, "python"));
  assert.throws(() => sources("", { "a.py": "" }));
});
test("a verified removal cannot mask a new issue with an equal total", () => {
  const issue = { id: "1", rule: "python:S3923", path: "p.py", line: 9, severity: "MINOR" };
  const other = { ...issue, id: "2", line: 10 };
  verifiedScan(issue, [issue, other], [other]);
  assert.throws(() => verifiedScan(issue, [issue], [other]));
  assert.throws(() => verifiedScan(issue, [issue], [issue]));
  assert.throws(() => verifiedScan(issue, [], []));
  assert.throws(() => verifiedScan({ ...issue, rule: "contract:bounded-score" }, [], [other]));
});
test("a display simplification cannot edit the redaction call or disturb a used import", () => {
  const source = [
    "from app_config import SECRET_VARS, load_config, load_env, missing_required  # noqa: E402",
    "    for name, value in config.redacted().items():",
    contractInfo("redundant").line,
  ].join("\n");
  const ticket = locate("redundant", "scripts/c.py", source);
  assert.throws(() => locate("redundant", ticket.path, source + "\nprint(SECRET_VARS)"));
  assert.throws(() => locate("redundant", ticket.path, source.replace(".redacted()", "")));
  const result = boundedEdit("redundant", ticket, source, "        shown = value");
  assert.ok(!result.includes("SECRET_VARS") && result.includes("config.redacted()"));
});
