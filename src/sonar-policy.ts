import ts from "typescript";
import { family } from "./rule-book.ts";
import { extraEdit } from "./extra-rules.ts";
import { stringProjection } from "./string-projection.ts";
import type { Issue } from "./catalog.ts";
import { safePath } from "./discovery.ts";

function reject(): never {
  throw new Error("Change does not match the verified Sonar repair policy");
}

function source(path: string, text: string): ts.SourceFile {
  const file = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
  const host: ts.CompilerHost = {
    getSourceFile: (name) => (name === path ? file : undefined),
    getDefaultLibFileName: () => "lib.d.ts",
    writeFile: () => {},
    getCurrentDirectory: () => "",
    getDirectories: () => [],
    fileExists: (name) => name === path,
    readFile: (name) => (name === path ? text : undefined),
    getCanonicalFileName: (name) => name,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  };
  const program = ts.createProgram([path], { noLib: true, allowJs: true }, host);
  if (program.getSyntacticDiagnostics(file).length) reject();
  return file;
}

function allowedPath(path: string): boolean {
  return (
    safePath(path) &&
    /\.(?:tsx?|jsx?)$/.test(path) &&
    !/\.d\.(?:ts|tsx)$/.test(path) &&
    !path
      .split("/")
      .some(
        (part) =>
          /^(?:[._]|tests?$|__tests__$|specs?$|fixtures?$|__fixtures__$|node_modules$|vendors?$|dist$|build$|out$|target$|coverage$|generated$|docs?$|public$|assets$|runs$)/i.test(
            part,
          ) || /(?:^|[._-])(?:test|spec|stories|generated)(?:[._-]|$)/i.test(part),
      )
  );
}

function nodes(file: ts.SourceFile): ts.Node[] {
  const result: ts.Node[] = [];
  const visit = (node: ts.Node): void => {
    result.push(node);
    ts.forEachChild(node, visit);
  };
  visit(file);
  return result;
}

function line(file: ts.SourceFile, position: number): number {
  return file.getLineAndCharacterOfPosition(position).line + 1;
}

function jsx(expression: ts.Expression): boolean {
  if (ts.isParenthesizedExpression(expression)) return jsx(expression.expression);
  return (
    ts.isJsxElement(expression) ||
    ts.isJsxSelfClosingElement(expression) ||
    ts.isJsxFragment(expression)
  );
}

function component(node: ts.Node): node is ts.FunctionDeclaration {
  return (
    ts.isFunctionDeclaration(node) &&
    ts.isSourceFile(node.parent) &&
    !!node.name &&
    /^[A-Z]/.test(node.name.text) &&
    !node.asteriskToken &&
    !!node.body &&
    node.parameters.length === 1 &&
    node.body.statements.some(
      (statement) =>
        ts.isReturnStatement(statement) && !!statement.expression && jsx(statement.expression),
    )
  );
}

function readonlyEdits(file: ts.SourceFile, issue: Issue): string[] {
  const all = nodes(file);
  if (all.some((node) => ts.isIdentifier(node) && node.text === "Readonly")) reject();
  const edits: string[] = [];
  for (const node of all) {
    if (!component(node)) continue;
    const parameter = node.parameters[0];
    if (
      !parameter ||
      !ts.isObjectBindingPattern(parameter.name) ||
      !parameter.type ||
      !ts.isTypeLiteralNode(parameter.type) ||
      parameter.initializer ||
      parameter.dotDotDotToken ||
      parameter.questionToken ||
      parameter.modifiers?.length
    )
      continue;
    if (
      line(file, parameter.getStart(file)) > issue.line ||
      line(file, parameter.end - 1) < issue.line
    )
      continue;
    const start = parameter.type.getStart(file);
    edits.push(
      file.text.slice(0, start) +
        "Readonly<" +
        file.text.slice(start, parameter.type.end) +
        ">" +
        file.text.slice(parameter.type.end),
    );
  }
  return edits;
}

function uncertain(all: ts.Node[], name: string): boolean {
  return all.some((node) => {
    if (
      ts.isWithStatement(node) ||
      ts.isModuleDeclaration(node) ||
      ts.isElementAccessExpression(node) ||
      node.kind === ts.SyntaxKind.ThisKeyword
    )
      return true;
    if (!ts.isIdentifier(node)) return false;
    if (["eval", "Function", "globalThis", "window", "self", "global"].includes(node.text))
      return true;
    if (node.text !== name && node.text !== "Number") return false;
    // Only the unqualified invocation is known to resolve to the intrinsic.
    return !(
      node.text === name &&
      ts.isCallExpression(node.parent) &&
      node.parent.expression === node
    );
  });
}

function numberEdits(file: ts.SourceFile, issue: Issue): string[] {
  const all = nodes(file);
  const edits: string[] = [];
  for (const node of all) {
    if (
      !ts.isCallExpression(node) ||
      !ts.isIdentifier(node.expression) ||
      node.questionDotToken ||
      node.typeArguments?.length
    )
      continue;
    const name = node.expression.text;
    if (name !== "parseInt" && name !== "parseFloat") continue;
    if (line(file, node.getStart(file)) !== issue.line || uncertain(all, name)) continue;
    const start = node.expression.getStart(file);
    edits.push(file.text.slice(0, start) + "Number." + file.text.slice(start));
  }
  return edits;
}

function* sortOffsets(file: ts.SourceFile, issue: Issue, files: Record<string, string>) {
  for (const node of nodes(file)) {
    if (
      !ts.isCallExpression(node) ||
      node.arguments.length ||
      !ts.isPropertyAccessExpression(node.expression)
    )
      continue;
    if (
      node.expression.name.text !== "sort" ||
      line(file, node.expression.name.getStart(file)) !== issue.line
    )
      continue;
    const collection = node.expression.expression;
    if (!ts.isArrayLiteralExpression(collection) || collection.elements.length !== 1) continue;
    const spread = collection.elements[0];
    if (!spread || !ts.isSpreadElement(spread)) continue;
    if (ts.isIdentifier(spread.expression)) {
      const parent = node.parent;
      if (!ts.isReturnStatement(parent) || !ts.isBlock(parent.parent)) continue;
      const name = spread.expression.text;
      if (
        !parent.parent.statements.some(
          (statement) =>
            ts.isVariableStatement(statement) &&
            statement.getText(file) === "const " + name + " = new Set<string>();" &&
            statement.end < node.getStart(file),
        )
      )
        continue;
    } else if (!stringProjection(file, spread.expression, files)) continue;
    yield node.end - 1;
  }
}
export function typedSort(issue: Issue, files: Record<string, string>) {
  const text = files[issue.path];
  if (
    !text ||
    !allowedPath(issue.path) ||
    issue.rule !== "typescript:S2871" ||
    !/\.tsx?$/.test(issue.path)
  )
    return false;
  return [...sortOffsets(source(issue.path, text), issue, files)].length === 1;
}

function stringSort(
  file: ts.SourceFile,
  issue: Issue,
  after: string,
  files: Record<string, string>,
) {
  for (const offset of sortOffsets(file, issue, files)) {
    const insert = after.slice(offset, offset + after.length - file.text.length);
    const match = /^\(([A-Za-z]{1,20}), ([A-Za-z]{1,20})\) => \1\.localeCompare\(\2\)$/.exec(
      insert,
    );
    if (
      match &&
      match[1] !== match[2] &&
      after === file.text.slice(0, offset) + insert + file.text.slice(offset)
    )
      return [after];
  }
  return [];
}

/** Validate one exact, source-only edit without evaluating repository code. */
export function validateChange(
  issue: Issue,
  before: string,
  after: string,
  files: Record<string, string> = {},
): void {
  if (
    !allowedPath(issue.path) ||
    !Number.isSafeInteger(issue.line) ||
    issue.line < 1 ||
    before === after
  )
    reject();
  const file = source(issue.path, before);
  source(issue.path, after);
  let edits: string[];
  if (issue.rule === "typescript:S6759" && issue.path.endsWith(".tsx")) {
    edits = readonlyEdits(file, issue);
  } else if (issue.rule === "typescript:S2871" && /\.tsx?$/.test(issue.path)) {
    edits = stringSort(file, issue, after, files);
  } else if (issue.rule === "javascript:S7773" || issue.rule === "typescript:S7773") {
    edits = numberEdits(file, issue);
  } else {
    const id = family(issue.rule, issue.path);
    if (id && extraEdit(file, id, issue.line, after)) return;
    reject();
  }
  if (edits.filter((edit) => edit === after).length !== 1) reject();
}
