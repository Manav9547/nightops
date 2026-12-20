import ts from "typescript";

type Edit = readonly [number, number, string];
type Rule = (node: ts.Node, file: ts.SourceFile) => Edit | undefined;

function replace(node: ts.Node, file: ts.SourceFile, text: string): Edit {
  return [node.getStart(file), node.end, text];
}

function primitive(node: ts.Node): boolean {
  return (
    ts.isStringLiteral(node) ||
    ts.isNumericLiteral(node) ||
    node.kind === ts.SyntaxKind.TrueKeyword ||
    node.kind === ts.SyntaxKind.FalseKeyword ||
    node.kind === ts.SyntaxKind.NullKeyword
  );
}

function shorthand(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    ts.isPropertyAssignment(node) &&
    ts.isIdentifier(node.name) &&
    ts.isIdentifier(node.initializer) &&
    node.name.text !== "__proto__" &&
    node.name.getText(file) === node.initializer.getText(file)
  ) {
    return replace(node, file, node.name.getText(file));
  }
  return undefined;
}

function emptyStatement(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (!ts.isEmptyStatement(node) || !(ts.isBlock(node.parent) || ts.isSourceFile(node.parent)))
    return undefined;
  const statements = node.parent.statements;
  const previous = statements[statements.indexOf(node) - 1];
  if (previous && ts.isVariableStatement(previous) && file.text[previous.end - 1] === ";")
    return replace(node, file, "");
  return undefined;
}

function decimal(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    !ts.isNumericLiteral(node) ||
    (ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node)
  )
    return undefined;
  const text = node.getText(file);
  // This regex sees only a numeric-literal token, never freeform source.
  if (!/^(?:0|[1-9][0-9]*)\.[0-9]+$/.test(text) || !text.endsWith("0")) return;
  let end = text.length;
  while (text[end - 1] === "0") end--;
  const result = text.slice(0, text[end - 1] === "." ? end - 1 : end);
  return Number(text) === Number(result) ? replace(node, file, result) : undefined;
}

function union(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (!ts.isUnionTypeNode(node) || node.types.length !== 2) return undefined;
  const [a, b] = node.types;
  if (
    !a ||
    !b ||
    ![
      ts.SyntaxKind.StringKeyword,
      ts.SyntaxKind.NumberKeyword,
      ts.SyntaxKind.BooleanKeyword,
    ].includes(a.kind) ||
    a.kind !== b.kind
  )
    return undefined;
  return replace(node, file, a.getText(file));
}

function parentheses(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    ts.isParenthesizedExpression(node) &&
    primitive(node.expression) &&
    ts.isVariableDeclaration(node.parent) &&
    node.parent.initializer === node
  ) {
    return replace(node, file, node.expression.getText(file));
  }
  return undefined;
}

function doubleNot(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    !ts.isPrefixUnaryExpression(node) ||
    node.operator !== ts.SyntaxKind.ExclamationToken ||
    !ts.isIfStatement(node.parent) ||
    node.parent.expression !== node
  )
    return undefined;
  const inner = node.operand;
  if (
    ts.isPrefixUnaryExpression(inner) &&
    inner.operator === ts.SyntaxKind.ExclamationToken &&
    ts.isIdentifier(inner.operand)
  )
    return replace(node, file, inner.operand.getText(file));
  return undefined;
}

function booleanComparison(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    !ts.isBinaryExpression(node) ||
    node.operatorToken.kind !== ts.SyntaxKind.EqualsEqualsEqualsToken ||
    node.right.kind !== ts.SyntaxKind.TrueKeyword ||
    !ts.isParenthesizedExpression(node.left)
  )
    return undefined;
  const inner = node.left.expression;
  if (
    ts.isBinaryExpression(inner) &&
    [ts.SyntaxKind.EqualsEqualsEqualsToken, ts.SyntaxKind.ExclamationEqualsEqualsToken].includes(
      inner.operatorToken.kind,
    ) &&
    ts.isIdentifier(inner.left) &&
    ts.isIdentifier(inner.right)
  ) {
    return replace(node, file, node.left.getText(file));
  }
  return undefined;
}

function includes(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    !ts.isBinaryExpression(node) ||
    node.operatorToken.kind !== ts.SyntaxKind.ExclamationEqualsEqualsToken ||
    !ts.isPrefixUnaryExpression(node.right) ||
    node.right.operator !== ts.SyntaxKind.MinusToken ||
    !ts.isNumericLiteral(node.right.operand) ||
    node.right.getText(file) !== "-1"
  )
    return undefined;
  const call = node.left;
  if (
    !ts.isCallExpression(call) ||
    call.questionDotToken ||
    call.typeArguments?.length ||
    call.arguments.length !== 1 ||
    !ts.isPropertyAccessExpression(call.expression) ||
    call.expression.questionDotToken ||
    call.expression.name.getText(file) !== "indexOf" ||
    !ts.isStringLiteral(call.expression.expression)
  )
    return undefined;
  const argument = call.arguments[0];
  if (!argument || !ts.isStringLiteral(argument)) return undefined;
  return replace(
    node,
    file,
    `${call.expression.expression.getText(file)}.includes(${argument.getText(file)})`,
  );
}

function fallback(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    !ts.isSpreadAssignment(node) ||
    !ts.isObjectLiteralExpression(node.parent) ||
    node.parent.properties.length !== 1 ||
    !ts.isParenthesizedExpression(node.expression)
  )
    return undefined;
  const inner = node.expression.expression;
  if (
    ts.isBinaryExpression(inner) &&
    inner.operatorToken.kind === ts.SyntaxKind.QuestionQuestionToken &&
    ts.isIdentifier(inner.left) &&
    ts.isObjectLiteralExpression(inner.right) &&
    !inner.right.properties.length
  ) {
    return replace(node.expression, file, inner.left.getText(file));
  }
  return undefined;
}

function ternary(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    ts.isConditionalExpression(node) &&
    ts.isPrefixUnaryExpression(node.condition) &&
    node.condition.operator === ts.SyntaxKind.ExclamationToken &&
    ts.isIdentifier(node.condition.operand) &&
    ts.isIdentifier(node.whenTrue) &&
    ts.isIdentifier(node.whenFalse)
  ) {
    return replace(
      node,
      file,
      `${node.condition.operand.getText(file)} ? ${node.whenFalse.getText(file)} : ${node.whenTrue.getText(file)}`,
    );
  }
  return undefined;
}

function assertion(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    file.fileName.endsWith(".ts") &&
    !file.fileName.endsWith(".d.ts") &&
    ts.isTypeAssertionExpression(node) &&
    ts.isIdentifier(node.expression) &&
    ts.isTypeReferenceNode(node.type) &&
    ts.isIdentifier(node.type.typeName) &&
    !node.type.typeArguments &&
    ts.isVariableDeclaration(node.parent) &&
    node.parent.initializer === node
  ) {
    return replace(node, file, `${node.expression.getText(file)} as ${node.type.getText(file)}`);
  }
  return undefined;
}

function errorConstructor(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    !ts.isCallExpression(node) ||
    !ts.isIdentifier(node.expression) ||
    node.expression.getText(file) !== "Error" ||
    node.questionDotToken ||
    node.typeArguments?.length ||
    node.arguments.length !== 1 ||
    !node.arguments[0] ||
    !ts.isStringLiteral(node.arguments[0])
  )
    return undefined;
  let uncertain = false;
  const visit = (other: ts.Node): void => {
    if (
      ts.isWithStatement(other) ||
      ts.isModuleDeclaration(other) ||
      (ts.isIdentifier(other) &&
        (["eval", "Function", "globalThis", "window", "self", "global"].includes(other.text) ||
          (other.text === "Error" &&
            !(ts.isCallExpression(other.parent) && other.parent.expression === other))))
    ) {
      uncertain = true;
    }
    ts.forEachChild(other, visit);
  };
  visit(file);
  return uncertain ? undefined : replace(node, file, `new ${node.getText(file)}`);
}

function semicolon(node: ts.Node, file: ts.SourceFile): Edit | undefined {
  if (
    !ts.isVariableStatement(node) ||
    node.declarationList.getFirstToken(file)?.kind !== ts.SyntaxKind.ConstKeyword ||
    node.declarationList.declarations.length !== 1 ||
    file.text[node.end - 1] === ";"
  )
    return undefined;
  const declaration = node.declarationList.declarations[0];
  if (
    !declaration ||
    !ts.isIdentifier(declaration.name) ||
    !declaration.initializer ||
    !primitive(declaration.initializer)
  )
    return undefined;
  return replace(node, file, `${node.getText(file)};`);
}

const rules: Readonly<Record<string, Rule>> = {
  S3498: shorthand,
  S1116: emptyStatement,
  S7748: decimal,
  S4621: union,
  S1110: parentheses,
  S6509: doubleNot,
  S1125: booleanComparison,
  S7765: includes,
  S7744: fallback,
  S7735: ternary,
  S4137: assertion,
  S7723: errorConstructor,
  S1438: semicolon,
};

/** Match precisely one single-line AST edit; parsing and path policy belong to the caller. */
export function extraEdit(file: ts.SourceFile, code: string, line: number, after: string): boolean {
  if (!Object.hasOwn(rules, code) || !Number.isSafeInteger(line) || line < 1 || after === file.text)
    return false;
  const rule = rules[code];
  if (!rule) return false;
  let matches = 0;
  const visit = (node: ts.Node): void => {
    const edit = rule(node, file);
    if (edit) {
      const [start, end, text] = edit;
      const original = file.text.slice(start, end);
      const scanner = ts.createScanner(
        ts.ScriptTarget.Latest,
        false,
        ts.LanguageVariant.Standard,
        original,
      );
      let comments = false;
      for (
        let token = scanner.scan();
        token !== ts.SyntaxKind.EndOfFileToken;
        token = scanner.scan()
      ) {
        if (
          token === ts.SyntaxKind.SingleLineCommentTrivia ||
          token === ts.SyntaxKind.MultiLineCommentTrivia
        )
          comments = true;
      }
      if (
        !comments &&
        !original.includes("\n") &&
        !original.includes("\r") &&
        !original.includes("\u2028") &&
        !original.includes("\u2029") &&
        file.getLineAndCharacterOfPosition(start).line + 1 === line &&
        after === file.text.slice(0, start) + text + file.text.slice(end)
      )
        matches++;
    }
    ts.forEachChild(node, visit);
  };
  visit(file);
  return matches === 1;
}
