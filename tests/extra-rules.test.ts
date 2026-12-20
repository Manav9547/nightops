import assert from "node:assert/strict";
import test from "node:test";
import ts from "typescript";
import { validateChange } from "../src/sonar-policy.ts";
import { extraEdit } from "../src/extra-rules.ts";

function check(
  code: string,
  before: string,
  after: string,
  line = 1,
  path = "src/value.ts",
): boolean {
  const file = ts.createSourceFile(path, before, ts.ScriptTarget.Latest, true);
  return extraEdit(file, code, line, after);
}

const cases = [
  [
    "S3498",
    "const o = { value: value };",
    "const o = { value };",
    "const o = { __proto__: __proto__ };",
    "const o = { __proto__ };",
  ],
  ["S1116", "const a = 1; ;", "const a = 1; ", "if (flag);", "if (flag)"],
  ["S7748", "const a = 12.300;", "const a = 12.3;", "const a = 1e00;", "const a = 1;"],
  [
    "S4621",
    "let a: string | string;",
    "let a: string;",
    "let a: string | number;",
    "let a: string;",
  ],
  ["S1110", "const a = (42);", "const a = 42;", "const a = (x + y);", "const a = x + y;"],
  ["S6509", "if (!!flag) run();", "if (flag) run();", "const a = !!flag;", "const a = flag;"],
  [
    "S1125",
    "const a = (x === y) === true;",
    "const a = (x === y);",
    "const a = x === true;",
    "const a = x;",
  ],
  [
    "S7765",
    'const a = "abc".indexOf("b") !== -1;',
    'const a = "abc".includes("b");',
    'const a = values.indexOf("b") !== -1;',
    'const a = values.includes("b");',
  ],
  [
    "S7744",
    "const a = {...(obj ?? {})};",
    "const a = {...obj};",
    "const a = {...(obj || {})};",
    "const a = {...obj};",
  ],
  [
    "S7735",
    "const a = !flag ? x : y;",
    "const a = flag ? y : x;",
    "const a = !flag ? x() : y;",
    "const a = flag ? y : x();",
  ],
  [
    "S4137",
    "const a = <Thing>value;",
    "const a = value as Thing;",
    "const a = <Thing>get();",
    "const a = get() as Thing;",
  ],
  [
    "S7723",
    'const a = Error("oops");',
    'const a = new Error("oops");',
    "const a = Error(message);",
    "const a = new Error(message);",
  ],
  ["S1438", "const a = 1", "const a = 1;", "let a = 1", "let a = 1;"],
] as const;

for (const [code, before, after, badBefore, badAfter] of cases) {
  test(`${code}: exact edit, unsafe subset, wrong line and extra changes`, () => {
    assert.equal(check(code, before, after), true);
    const issue = {
      line: 1,
      id: "example",
      severity: "MINOR",
      rule: "typescript:" + code,
      path: "src/entry.ts",
    };
    validateChange(issue, before, after);
    assert.throws(() => validateChange(issue, before, after + "alert()"));
    assert.throws(() => validateChange({ ...issue, path: "src/entry.test.ts" }, before, after));
    assert.equal(check(code, badBefore, badAfter), false);
    assert.equal(check(code, before, after, 2), false);
    assert.equal(check(code, before, after + "\n"), false);
    assert.equal(check(code, before, after + " const extra = 1;"), false);
    assert.equal(check(code, before, before), false);
    assert.equal(check(code, "\n" + before, "\n" + after, 2), true);
    assert.equal(
      check(code, before + "\nconst untouched = 1;", after + "\nconst untouched = 2;"),
      false,
    );
  });
}

test("rejects unknown codes and invalid line numbers", () => {
  for (const code of ["S9999", "typescript:S3498", "toString", "__proto__"]) {
    assert.equal(check(code, cases[0][1], cases[0][2]), false);
  }
  for (const line of [0, -1, 1.5, NaN, Infinity]) {
    assert.equal(check("S3498", cases[0][1], cases[0][2], line), false);
  }
});

test("preserves comments, multiline spans, and semicolon whitespace", () => {
  for (const [code, before, after] of [
    ["S3498", "const o = {x: /*keep*/ x};", "const o = {x};"],
    ["S4621", "let x: string | /*keep*/ string;", "let x: string;"],
    ["S1110", "const x = (/*keep*/ 1);", "const x = 1;"],
    ["S6509", "if (!/*keep*/!x) f();", "if (x) f();"],
    ["S7744", "const x = {...(obj ?? {/*keep*/})};", "const x = {...obj};"],
    ["S3498", "const o = {x:\nx};", "const o = {x};"],
    ["S1116", "const x = 1;  ;", "const x = 1;"],
  ])
    assert.equal(check(code!, before!, after!), false);
  assert.equal(check("S1116", "{ const x = 1; /*keep*/ ; }", "{ const x = 1; /*keep*/  }"), true);
});

test("rejects nonintrinsic Error bindings and uncertain scopes", () => {
  for (const prefix of [
    "const Error = custom;",
    "function Error() {}",
    "import Error from 'custom';",
    "import { Other as Error } from 'custom';",
    "const { Error } = custom;",
    "const { other: Error } = custom;",
    "function f(Error: unknown) {}",
    "try {} catch (Error) {}",
    "eval('anything');",
    "namespace N {}",
    "globalThis.Error = custom;",
  ]) {
    const before = `${prefix}\nconst a = Error("oops");`;
    assert.equal(
      check("S7723", before, before.replace('= Error("oops")', '= new Error("oops")'), 2),
      false,
    );
  }
});

test("rejects adjacent unsafe forms", () => {
  const negatives = [
    ["S1116", "for (;;);", "for (;;)"],
    ["S1116", "while (flag);", "while (flag)"],
    ["S7748", "const x = 1.00.toString();", "const x = 1.toString();"],
    ["S4621", "let x: string | string | string;", "let x: string | string;"],
    ["S1110", "(1).toString();", "1.toString();"],
    ["S6509", "if (!!get()) f();", "if (get()) f();"],
    ["S1125", "const x = (a + b) === true;", "const x = (a + b);"],
    ["S7765", 'const x = "abc".indexOf("b", 2) !== -1;', 'const x = "abc".includes("b");'],
    ["S7744", "const x = {...(obj ?? {a: 1})};", "const x = {...obj};"],
    ["S7735", "const x = !get() ? a : b;", "const x = get() ? b : a;"],
    ["S1438", "const x = f()\n(function () {})()", "const x = f();\n(function () {})()"],
    ["S1438", "const x = 1, y = 2", "const x = 1, y = 2;"],
  ] as const;
  for (const [code, before, after] of negatives) assert.equal(check(code, before, after), false);
  assert.equal(
    check("S4137", "const a = <Thing>value;", "const a = value as Thing;", 1, "src/a.tsx"),
    false,
  );
});

test("accepts decimal zero, safe ASI, and trailing comments without touching trivia", () => {
  assert.equal(check("S7748", "const x = 0.00;", "const x = 0;"), true);
  assert.equal(check("S1438", "const x = 1\nconst y = 2;", "const x = 1;\nconst y = 2;"), true);
  assert.equal(check("S1438", "const x = 1 // keep", "const x = 1; // keep"), true);
});
