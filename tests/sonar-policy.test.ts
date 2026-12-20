import assert from "node:assert/strict";
import test from "node:test";
import type { Issue } from "../src/catalog.ts";
import { typedSort, validateChange } from "../src/sonar-policy.ts";

function issue(rule = "typescript:S6759", path = "src/Card.tsx", line = 1): Issue {
  return { id: "verified", rule, path, line, severity: "MINOR" };
}

const before = "export function Card({ title }: { title: string }) { return <h1>{title}</h1>; }";
const after = before.replace("{ title: string }", "Readonly<{ title: string }>");

test("accepts only the exact Readonly wrapper", () => {
  assert.doesNotThrow(() => validateChange(issue(), before, after));
  for (const changed of [
    before,
    after + "\n",
    after.replace("h1", "h2"),
    after.replace("string", "number"),
  ]) {
    assert.throws(() => validateChange(issue(), before, changed));
  }
});

test("requires the exact component parameter and issue line", () => {
  const cases = [
    before.replace("Card", "card"),
    before.replace("{ title }: { title: string }", "props: { title: string }"),
    before.replace("{ title: string }", "Props"),
    before.replace("}) {", "}, other: number) {"),
    `function outer() { ${before.replace("export ", "")} }`,
    before.replace("return <h1>{title}</h1>", "return title"),
  ];
  for (const text of cases) {
    assert.throws(() =>
      validateChange(
        issue(),
        text,
        text.replace("{ title: string }", "Readonly<{ title: string }>"),
      ),
    );
  }
  assert.throws(() => validateChange(issue(undefined, undefined, 2), before, after));
  assert.throws(() => validateChange(issue(undefined, "src/Card.ts"), before, after));
  const shadow = "type Readonly<T> = T;\n";
  assert.throws(() =>
    validateChange(issue(undefined, undefined, 2), shadow + before, shadow + after),
  );
});

test("accepts an intersecting multiline parameter without reformatting", () => {
  const text = "function Card(\n  { title }: {\n    title: string;\n  }\n) { return <div />; }";
  assert.doesNotThrow(() =>
    validateChange(
      issue(undefined, undefined, 3),
      text,
      text.replace("{\n    title: string;\n  }", "Readonly<{\n    title: string;\n  }>"),
    ),
  );
});

test("accepts exact bare numeric parser calls for either rule", () => {
  for (const rule of ["javascript:S7773", "typescript:S7773"]) {
    for (const name of ["parseInt", "parseFloat"]) {
      const text = `export const value = ${name}("12", 10);`;
      assert.doesNotThrow(() =>
        validateChange(issue(rule, "src/value.ts"), text, text.replace(name, `Number.${name}`)),
      );
    }
  }
});

test("rejects shadowing declarations, imports, and uncertain runtime scopes", () => {
  for (const prefix of [
    "const parseInt = custom;",
    "const Number = custom;",
    "function parseInt() {}",
    "import { parseInt } from 'custom';",
    "import Number from 'custom';",
    "const { parseInt } = custom;",
    "const { value: Number } = custom;",
    "function other(Number: unknown) {}",
    "eval('var Number = custom');",
    "globalThis.Number = custom;",
    "namespace Scope {}",
  ]) {
    const text = `${prefix}\nconst value = parseInt('12');`;
    assert.throws(() =>
      validateChange(
        issue("typescript:S7773", "src/value.ts", 2),
        text,
        `${prefix}\nconst value = Number.parseInt('12');`,
      ),
    );
  }
  const text = "function f(parseFloat: unknown) { return parseFloat('1'); }";
  assert.throws(() =>
    validateChange(
      issue("typescript:S7773", "src/value.ts"),
      text,
      text.replace("return parseFloat", "return Number.parseFloat"),
    ),
  );
});

test("rejects other callees, wrong lines, multiple edits, and nested lookalikes", () => {
  for (const callee of ["isNaN", "isFinite", "obj.parseInt", "(parseInt)", "obj.parseFloat"]) {
    const text = `const value = ${callee}('12');`;
    assert.throws(() =>
      validateChange(
        issue("javascript:S7773", "src/value.js"),
        text,
        text.replace(callee, `Number.${callee}`),
      ),
    );
  }
  const text = "const a = parseInt('1');\nconst b = parseFloat('2');";
  assert.throws(() =>
    validateChange(
      issue("typescript:S7773", "src/value.ts", 2),
      text,
      text.replace("parseInt", "Number.parseInt"),
    ),
  );
  assert.throws(() =>
    validateChange(
      issue("typescript:S7773", "src/value.ts"),
      text,
      text.replace("parseInt", "Number.parseInt").replace("parseFloat", "Number.parseFloat"),
    ),
  );
  const nested = "const value = obj.parseInt(parseFloat('1'));";
  assert.throws(() =>
    validateChange(
      issue("typescript:S7773", "src/value.ts"),
      nested,
      nested.replace("obj.parseInt", "Number.parseInt"),
    ),
  );
});

test("rejects unsafe, test, generated, declaration, and non-source paths", () => {
  for (const path of [
    "../Card.tsx",
    "/Card.tsx",
    "src\\Card.tsx",
    "src//Card.tsx",
    "src/./Card.tsx",
    "src/%43ard.tsx",
    "tests/Card.tsx",
    "src/Card.test.tsx",
    "src/__tests__/Card.tsx",
    "node_modules/Card.tsx",
    "dist/Card.tsx",
    "src/Card.d.ts",
    "src/Card.json",
  ]) {
    assert.throws(() => validateChange(issue(undefined, path), before, after));
  }
});

test("rejects malformed input and unsupported rules", () => {
  assert.throws(() => validateChange(issue("typescript:unknown"), before, after));
  for (const line of [0, -1, 1.5, Number.NaN]) {
    assert.throws(() => validateChange(issue(undefined, undefined, line), before, after));
  }
  assert.throws(() => validateChange(issue(), before + " {", after + " {"));
  assert.throws(() => validateChange(issue(), before, after + " {"));
});
test("only the reported alphabetical string sort accepts a bounded comparator", () => {
  const issue = {
    id: "x",
    rule: "typescript:S2871",
    severity: "CRITICAL",
    line: 3,
    path: "app/src/a.ts",
  };
  const input =
    "function list(){\nconst labels = new Set<string>();\nreturn [...labels].sort();\n}";
  const edit = input.replace("sort()", "sort((a, b) => a.localeCompare(b))");
  validateChange(issue, input, edit);
  assert.throws(() => validateChange({ ...issue, line: 1 }, input, edit));
  assert.throws(() =>
    validateChange(issue, input, edit.replace("a.localeCompare(b)", "b.localeCompare(a)")),
  );
  assert.throws(() =>
    validateChange(issue, input.replace("string", "number"), edit.replace("string", "number")),
  );
});
test("sort requires evidence of string projection through the package's own types", () => {
  const problem = issue("typescript:S2871", "frontend/src/ui/List.tsx", 3);
  const before =
    'import type { Row } from "../types";\nconst items: Row[] = [];\nconst labels = [...new Set(items.map((item) => item.label))].sort();';
  const after = before.replace("sort()", "sort((a, b) => a.localeCompare(b))");
  const types = (member: string) => ({
    "frontend/src/types.ts": "export interface Row { " + member + " }",
  });
  assert.ok(typedSort(problem, { [problem.path]: before, ...types("label: string;") }));
  validateChange(problem, before, after, types("label: string;"));
  for (const files of [
    {},
    types("label: number;"),
    types("label: any;"),
    types("label?: string;"),
    types("label: string | null;"),
  ]) {
    assert.ok(!typedSort(problem, { [problem.path]: before, ...files }));
    assert.throws(() => validateChange(problem, before, after, files));
  }
  assert.throws(() =>
    validateChange(
      problem,
      before,
      after.replace("a.localeCompare(b)", "b.localeCompare(a)"),
      types("label: string;"),
    ),
  );
});
