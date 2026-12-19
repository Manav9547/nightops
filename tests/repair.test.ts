import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { checkPatch, parseOracle } from "../src/repair.ts";

const source = readFileSync(new URL("../examples/rooms/src/rooms.ts", import.meta.url), "utf8");
const names = [
  "oracle: touching intervals are independently bookable",
  "oracle: repeated stale reads never authorize overlapping writes",
];
function tap(failures: number[] = []): string {
  return [
    "TAP version 13",
    ...names.flatMap((name, index) => [
      `# Subtest: ${name}`,
      `${failures.includes(index) ? "not ok" : "ok"} ${index + 1} - ${name}`,
      "  ---",
      "  duration_ms: 1.2",
      ...(failures.includes(index) ? ["  error: assertion failed", "  code: ERR_ASSERTION"] : []),
      "  ...",
    ]),
    "1..2",
    "# tests 2",
    "# suites 0",
    `# pass ${2 - failures.length}`,
    `# fail ${failures.length}`,
    "# cancelled 0",
    "# skipped 0",
    "# todo 0",
    "# duration_ms 10.5",
    "",
  ].join("\n");
}

test("repair hashes permitted rooms changes", () => {
  const after = source.replace("ends > ? AND starts < ?", "ends >= ? AND starts <= ?");
  assert.notEqual(source, after);
  assert.equal(checkPatch(source, after), createHash("sha256").update(after).digest("hex"));
});

test("repair rejects identical, binary and oversized sources", () => {
  assert.throws(() => checkPatch(source, source), /identical/);
  for (const suffix of ["\0", "\x01", "\ufffd"]) {
    assert.throws(() => checkPatch(source, source + suffix), /binary/);
  }
  assert.throws(() => checkPatch(source, source + "x".repeat(65536)), /oversized/);
  assert.throws(() => checkPatch("a\n".repeat(2001), "b"), /oversized/);
});

test("line budget counts actual insertions and deletions with repeats and moves", () => {
  const before = Array.from({ length: 60 }, (_, index) => `const v${index} = ${index};`).join("\n");
  const after = before.replaceAll("const", "let");
  assert.throws(() => checkPatch(before, after), /line budget/);
  const fifty = Array.from({ length: 50 }, (_, index) => `const v${index} = 1;`).join("\n");
  assert.equal(checkPatch(fifty, fifty.replaceAll("const", "let")).length, 64);
  assert.equal(checkPatch("a\nb\na\n", "a\na\nb\n").length, 64);
  assert.throws(() => checkPatch("a\n".repeat(101), "b\n".repeat(101)), /line budget/);
  assert.equal(checkPatch("a\n", "a").length, 64);
});

test("repair rejects added dependencies and ambient code capabilities", () => {
  for (const addition of [
    'import fs from "node:fs";',
    'const load = import("node:fs");',
    'require("fs");',
    'export * from "other";',
    "process.exit(0);",
    "globalThis.fetch('x');",
    "eval('x');",
    "new Function('x');",
    "const x = foo.constructor;",
    "const x = foo['constructor'];",
    "const x = \\u0070rocess;",
    "Object.prototype.x = 1;",
  ])
    assert.throws(() => checkPatch(source, `${source}\n${addition}\n`));
  assert.throws(() => checkPatch(source, source.replace("node:crypto", "node:fs")), /imports/);
});

test("static import policy preserves exact whitespace and rejects added loaders", () => {
  for (const whitespace of [" ", "\t", "\n", " \t\n", " ".repeat(20000)]) {
    const before = `import${whitespace}x from "allowed";\nconst a = 1;`;
    assert.equal(checkPatch(before, before.replace("a = 1", "a = 2")).length, 64);
    assert.throws(
      () => checkPatch(before, before.replace(whitespace, whitespace + " ")),
      /imports/,
    );
    assert.throws(() => checkPatch(before, before + '\nimport y from "added";'), /imports/);
  }
  for (const addition of ['import("other");', 'require("other");', 'export { x } from "other";']) {
    assert.throws(() => checkPatch("const a = 1;", `const a = 2;\n${addition}`), /dependencies/);
  }
});

test("oracle parser returns actual failing names, including valid diagnostics", () => {
  assert.deepEqual(parseOracle(tap(), 0), []);
  assert.deepEqual(parseOracle(tap([1]), 1), [names[1]]);
  assert.deepEqual(parseOracle(tap([0, 1]), 1), names);
  assert.deepEqual(parseOracle(tap().replaceAll("\n", "\r\n"), 0), []);
});

test("oracle parser fails closed on empty, missing, skipped or unexpected output", () => {
  for (const output of [
    "",
    tap().replace("1..2\n", ""),
    tap().replace("# tests 2\n", ""),
    tap().replace("ok 2 -", "ok 3 -"),
    tap().replace(names[0] ?? "", "unknown test"),
    tap().replace("# skipped 0", "# skipped 1"),
    tap().replace("# cancelled 0", "# cancelled 1"),
    tap().replace("# todo 0", "# todo 1"),
    tap().replace(`ok 1 - ${names[0]}`, `ok 1 - ${names[0]} # SKIP`),
    tap() + "# tests 2\n",
    tap() + "untrusted output\n",
    tap().replace("  ...\n", ""),
    tap().replace("# fail 0", "# fail 1"),
  ])
    assert.throws(() => parseOracle(output, 0));
  assert.throws(() => parseOracle(tap(), 1));
  assert.throws(() => parseOracle(tap([0]), 0));
  assert.throws(() => parseOracle(tap([0]), 125));
});
