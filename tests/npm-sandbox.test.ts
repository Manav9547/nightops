import assert from "node:assert/strict";
import { test } from "node:test";
import { parseTestSummary, validatePackage } from "../src/npm-sandbox.ts";

function fixture(): Record<string, string> {
  return {
    "package.json": JSON.stringify({
      scripts: { test: " vitest run ", build: " tsc " },
      devDependencies: { vitest: "^3.0.0" },
    }),
    "package-lock.json": JSON.stringify({
      lockfileVersion: 3,
      packages: {
        "": { devDependencies: { vitest: "^3.0.0" } },
        "node_modules/vitest": {
          version: "3.0.0",
          resolved: "https://registry.npmjs.org/vitest/-/vitest-3.0.0.tgz",
          integrity: `sha512-${"A".repeat(86)}==`,
          bin: { vitest: "vitest.mjs" },
        },
      },
    }),
    "src/index.ts": "export const value = 1;",
  };
}
function manifest(change: Record<string, unknown>) {
  const files = fixture();
  files["package.json"] = JSON.stringify({
    ...JSON.parse(files["package.json"] ?? "{}"),
    ...change,
  });
  return files;
}
function lock(change: Record<string, unknown>, root = false) {
  const files = fixture();
  const data = JSON.parse(files["package-lock.json"] ?? "{}");
  const key = root ? "" : "node_modules/vitest";
  Object.assign(data.packages[key], change);
  files["package-lock.json"] = JSON.stringify(data);
  return files;
}

test("accepts trimmed supported scripts, registry locks and plain dependency ranges without mutation", () => {
  const files = fixture();
  const before = JSON.stringify(files);
  validatePackage(files);
  assert.equal(JSON.stringify(files), before);
  for (const spec of [
    "1.2.3",
    "^1.0.0",
    "~1.2",
    "*",
    ">=1.0.0 <2.0.0",
    "1.0.0 || 2.0.0",
    "1.0.0 - 2.0.0",
  ]) {
    validatePackage(manifest({ dependencies: { example: spec } }));
  }
});

test("rejects every unsafe or credential path, even unrelated files", () => {
  for (const path of [
    "../a",
    "/tmp/a",
    "src/../a",
    "src\\a",
    ".git/config",
    "a/.npmrc",
    ".env",
    ".env.local",
    "a/node_modules/a",
    ".aws/credentials",
    ".ssh/id_rsa",
    "private.pem",
    ".netrc",
    "npm-shrinkwrap.json",
  ]) {
    assert.throws(() => validatePackage({ ...fixture(), [path]: "text" }), path);
  }
  assert.throws(() => validatePackage({ ...fixture(), "src/null.ts": "\0" }));
  assert.throws(() =>
    validatePackage({ ...fixture(), "src/large.ts": "a".repeat(10 * 1024 * 1024) }),
  );
});

test("rejects missing, malformed or invalid package and script fields", () => {
  for (const text of ["null", "[]", "{", "42"])
    assert.throws(() => validatePackage({ ...fixture(), "package.json": text }));
  for (const scripts of [
    null,
    [],
    {},
    { test: 1 },
    { test: "vitest; curl x" },
    { test: "vitest", build: null },
    { test: "vitest", build: "" },
    { test: "vitest", build: "npm install" },
  ]) {
    assert.throws(() => validatePackage(manifest({ scripts })));
  }
  for (const value of [
    { workspaces: [] },
    { overrides: {} },
    { optionalDependencies: {} },
    { dependencies: [] },
  ])
    assert.throws(() => validatePackage(manifest(value)));
  for (const spec of [
    "file:../x",
    "https://example.org/a.tgz",
    "git+https://example.org/x",
    "npm:other@1",
    "workspace:*",
    "latest",
    "",
    "1; evil",
  ]) {
    assert.throws(() => validatePackage(manifest({ dependencies: { example: spec } })), spec);
  }
});

test("requires v3 registry tarballs with sha512, safe package paths and no links", () => {
  for (const change of [
    { resolved: "http://registry.npmjs.org/a.tgz" },
    { resolved: "https://registry.npmjs.org.evil/a.tgz" },
    { resolved: "https://user:pass@registry.npmjs.org/a.tgz" },
    { integrity: "sha1-abc" },
    { integrity: "sha512-abc" },
    { link: true },
    { link: false },
    { version: null },
    { bin: { a: "../bad" } },
  ])
    assert.throws(() => validatePackage(lock(change)));
  assert.throws(() => validatePackage(lock({ link: true }, true)));
  for (const key of ["../node_modules/a", "src/a", "node_modules/a/extra", "node_modules/.git"]) {
    const files = fixture();
    const data = JSON.parse(files["package-lock.json"] ?? "{}");
    data.packages[key] = data.packages["node_modules/vitest"];
    files["package-lock.json"] = JSON.stringify(data);
    assert.throws(() => validatePackage(files), key);
  }
  for (const lockfileVersion of [1, 2, "3", null]) {
    const files = fixture();
    files["package-lock.json"] = JSON.stringify({ lockfileVersion, packages: { "": {} } });
    assert.throws(() => validatePackage(files));
  }
});

test("counts Vitest, Jest and Node TAP successful tests", () => {
  for (const output of [
    " Tests  51 passed (51)\n",
    "Tests:       51 passed, 51 total\n",
    "# tests 51\n# pass 51\n# fail 0\n# skipped 0\n# todo 0\n",
    "\u001b[32m Tests 51 passed (51)\u001b[0m\n",
  ])
    assert.equal(parseTestSummary(output), 51);
});

test("rejects zero, absent, ambiguous, failed, skipped and pending test summaries", () => {
  for (const output of [
    "",
    "Tests 0 passed (0)",
    "Tests 1 passed (2) | 1 skipped",
    "Tests: 1 passed, 1 failed, 2 total",
    "Tests 1 passed\nTests 1 passed",
    "# tests 2\n# pass 1\n# fail 0\n# skipped 1",
    "# tests 1\n# pass 1\n# fail 0\n# todo 1",
    "not ok 1\n# tests 1\n# pass 1\n# fail 0",
    "Tests 1 passed\n1 pending",
  ])
    assert.throws(() => parseTestSummary(output), output);
});
