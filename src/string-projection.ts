import ts from "typescript";
import { safePath } from "./discovery.ts";

// A literal projection is eligible only if its array and mapped member both
// type-check against the pinned package. No repository config, plugins or disk resolution.
export function stringProjection(
  file: ts.SourceFile,
  expression: ts.Expression,
  files: Record<string, string>,
) {
  if (
    !ts.isNewExpression(expression) ||
    !ts.isIdentifier(expression.expression) ||
    expression.expression.text !== "Set" ||
    expression.arguments?.length !== 1 ||
    expression.typeArguments
  )
    return false;
  const map = expression.arguments[0];
  if (
    !map ||
    !ts.isCallExpression(map) ||
    !ts.isPropertyAccessExpression(map.expression) ||
    map.expression.name.text !== "map" ||
    map.arguments.length !== 1 ||
    map.questionDotToken ||
    map.typeArguments
  )
    return false;
  const array = map.expression.expression;
  const callback = map.arguments[0];
  if (
    !ts.isIdentifier(array) ||
    !callback ||
    !ts.isArrowFunction(callback) ||
    callback.parameters.length !== 1 ||
    !ts.isPropertyAccessExpression(callback.body)
  )
    return false;
  const param = callback.parameters[0];
  if (
    !param ||
    param.type ||
    !ts.isIdentifier(param.name) ||
    !ts.isIdentifier(callback.body.expression) ||
    param.name.text !== callback.body.expression.text
  )
    return false;
  const checker = project(file, files);
  const symbol = checker.getSymbolAtLocation(array);
  const declaration = symbol?.valueDeclaration;
  if (
    !declaration ||
    !(ts.isVariableDeclaration(declaration) || ts.isParameter(declaration)) ||
    !declaration.type ||
    !ts.isArrayTypeNode(declaration.type)
  )
    return false;
  const field = checker.getSymbolAtLocation(callback.body.name)?.valueDeclaration;
  if (
    !field ||
    !ts.isPropertySignature(field) ||
    field.type?.kind !== ts.SyntaxKind.StringKeyword ||
    field.questionToken
  )
    return false;
  const type = checker.getTypeAtLocation(callback.body);
  return (
    checker.isArrayType(checker.getTypeAtLocation(array)) && type.flags === ts.TypeFlags.String
  );
}

function project(file: ts.SourceFile, files: Record<string, string>) {
  const lib = "nightops-array.d.ts";
  const sources = new Map<string, ts.SourceFile>();
  const get = (path: string) => {
    if (path === file.fileName) return file;
    const prior = sources.get(path);
    if (prior) return prior;
    const text =
      path === lib
        ? "interface Array<T> { map<V>(f:(value:T)=>V):V[] }"
        : Object.hasOwn(files, path) &&
            safePath(path) &&
            /\.tsx?$/.test(path) &&
            !path.endsWith(".d.ts")
          ? files[path]
          : undefined;
    if (!text) return undefined;
    const parsed = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true);
    sources.set(path, parsed);
    return parsed;
  };
  const options = {
    noLib: true,
    types: [],
    strict: true,
    noEmit: true,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  };
  const host: ts.CompilerHost = {
    getSourceFile: get,
    getDefaultLibFileName: () => lib,
    writeFile: () => {},
    getCurrentDirectory: () => "",
    getDirectories: () => [],
    fileExists: (path) => !!get(path),
    readFile: (path) => get(path)?.text,
    getCanonicalFileName: (p) => p,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  };
  return ts.createProgram([lib, file.fileName], options, host).getTypeChecker();
}
