import ts from "typescript";
import path from "node:path/posix";
import type { Check, Citation, Inspection, Snapshot } from "../plugin-api/index.ts";

// Give the type checker a closed file system. Never fall back to the compiler's host FS.
function programFor(snapshot: Snapshot) {
  const files = new Map<string, ts.SourceFile>();
  for (const name of snapshot.files().filter(n => /\.tsx?$/.test(n) && !n.endsWith(".d.ts"))) {
    files.set("/" + name, ts.createSourceFile("/" + name, snapshot.read(name), ts.ScriptTarget.Latest, true));
  }
  const options: ts.CompilerOptions = {
    module: ts.ModuleKind.NodeNext, moduleResolution: ts.ModuleResolutionKind.NodeNext,
    allowImportingTsExtensions: true, noLib: true, types: [], noEmit: true,
  };
  const host: ts.CompilerHost = {
    fileExists: n => files.has(n), readFile: n => files.get(n)?.text,
    getSourceFile: n => files.get(n), getDefaultLibFileName: () => "",
    getCurrentDirectory: () => "/", getCanonicalFileName: n => n,
    getNewLine: () => "\n", useCaseSensitiveFileNames: () => true, writeFile() {},
  };
  return ts.createProgram([...files.keys()], options, host);
}

function importOrigin(expr: ts.Expression, checker: ts.TypeChecker): [string, string] | undefined {
  const name = ts.isPropertyAccessExpression(expr) ? expr.expression : expr;
  const declaration = checker.getSymbolAtLocation(name)?.declarations?.[0];
  if (!declaration) return;
  const imported = ts.isImportSpecifier(declaration) ? (declaration.propertyName ?? declaration.name).text :
    ts.isImportClause(declaration) ? "default" : ts.isNamespaceImport(declaration) ? "*" : null;
  if (!imported) return;
  let node: ts.Node = declaration;
  while (node.parent && !ts.isImportDeclaration(node)) node = node.parent;
  if (!ts.isImportDeclaration(node) || !ts.isStringLiteral(node.moduleSpecifier)) return;
  const member = ts.isPropertyAccessExpression(expr) ? expr.name.text : imported;
  return [node.moduleSpecifier.text, member];
}

function examples(file: ts.SourceFile, checker: ts.TypeChecker) {
  const results: { fn: ts.FunctionDeclaration; input: number; expected: number; intent: ts.Node }[] = [];
  for (const stmt of file.statements) {
    if (!ts.isExpressionStatement(stmt) || !ts.isCallExpression(stmt.expression)) continue;
    const call = stmt.expression;
    const origin = importOrigin(call.expression, checker);
    if (origin?.[0] !== "node:test" || !["default", "test", "it"].includes(origin[1])) continue;
    const callback = call.arguments.at(-1);
    if (!callback || !(ts.isArrowFunction(callback) || ts.isFunctionExpression(callback)) || !ts.isBlock(callback.body)) continue;
    for (const item of callback.body.statements) {
      if (!ts.isExpressionStatement(item) || !ts.isCallExpression(item.expression)) continue;
      const assertion = item.expression;
      const assertOrigin = importOrigin(assertion.expression, checker);
      if (assertOrigin?.[0] !== "node:assert/strict" || !["equal", "strictEqual"].includes(assertOrigin[1])) continue;
      const [subject, expected] = assertion.arguments;
      if (!subject || !expected || !ts.isCallExpression(subject) || !ts.isNumericLiteral(expected)) continue;
      const [input] = subject.arguments;
      if (subject.arguments.length !== 1 || !ts.isNumericLiteral(input)) continue;
      let symbol = checker.getSymbolAtLocation(subject.expression);
      if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
      const fn = symbol?.valueDeclaration;
      if (fn && ts.isFunctionDeclaration(fn)) {
        results.push({ fn, input: Number(input.text), expected: Number(expected.text), intent: item });
      }
    }
  }
  return results;
}

function cite(role: string, file: ts.SourceFile, from: number, to: number, revision: string): Citation {
  const start = file.getLineAndCharacterOfPosition(from).line + 1;
  const end = file.getLineAndCharacterOfPosition(to - 1).line + 1;
  return { role, path: file.fileName.slice(1), revision, start, end,
    excerpt: file.text.split("\n").slice(start - 1, end).join("\n") };
}

function policy(comment: string) {
  const percentage = /\b(?:charge|return)s?\s+(\d+(?:\.\d+)?)%\s+of\s+(?:the\s+)?(\w+)\b/i.exec(comment);
  if (percentage) return { unit: "percent", value: Number(percentage[1]), base: percentage[2] };
  const flat = /\b(?:charge|return)s?\s+(?:a flat\s+)?(\d+(?:\.\d+)?)\s+cents\b/i.exec(comment);
  if (flat) return { unit: "cents", value: Number(flat[1]), base: null };
}

function numericReturn(expression: ts.Expression, checker: ts.TypeChecker) {
  if (ts.isNumericLiteral(expression)) return { value: Number(expression.text), definition: undefined };
  if (!ts.isIdentifier(expression)) return;
  let symbol = checker.getSymbolAtLocation(expression);
  if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
  const definition = symbol?.valueDeclaration;
  if (!definition || !ts.isVariableDeclaration(definition) || !ts.isIdentifier(definition.name) ||
      !ts.isVariableDeclarationList(definition.parent) || !(definition.parent.flags & ts.NodeFlags.Const) ||
      !definition.initializer || !ts.isNumericLiteral(definition.initializer)) return;
  return { value: Number(definition.initializer.text), definition };
}

export const documentedCharge: Check = {
  id: "documented-charge", version: "1.1.0", apiVersion: 1, triggers: ["snapshot"],
  inspect(snapshot) {
    const program = programFor(snapshot);
    const checker = program.getTypeChecker();
    const result: Inspection = { status: "completed", examined: [], diagnostics: [], findings: [] };
    const files = program.getSourceFiles();
    if (!files.length) return { ...result, status: "incomplete", diagnostics: ["No TypeScript sources"] };
    for (const diagnostic of program.getSyntacticDiagnostics()) {
      result.status = "incomplete";
      result.diagnostics.push(`${diagnostic.file?.fileName}: ${ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n")}`);
    }
    const assertions = files.flatMap(f => examples(f, checker));
    for (const file of files) {
      const name = path.relative("/", file.fileName);
      result.examined.push({ path: name, detail: "Parsed TypeScript and searched for contract assertions and documented functions" });
      for (const fn of file.statements.filter(ts.isFunctionDeclaration)) {
        if (!fn.name || !fn.body || fn.parameters.length !== 1) continue;
        const subject = { path: name, symbol: fn.name.text };
        const doc = ts.getJSDocCommentsAndTags(fn).find(ts.isJSDoc);
        const terms = doc && typeof doc.comment === "string" && policy(doc.comment);
        if (!doc || !terms || (terms.base && terms.base !== fn.parameters[0].name.getText())) continue;
        const examined = { ...subject, detail: "Read documented policy and function body" };
        result.examined.push(examined);
        const [ret] = fn.body.statements;
        const returned = fn.body.statements.length === 1 && ts.isReturnStatement(ret) && ret.expression &&
          numericReturn(ret.expression, checker);
        if (!returned) {
          examined.detail += "; could not establish a numeric constant return";
          continue;
        }
        const actual = returned.value;
        const contracts = assertions.filter(a => a.fn === fn && a.expected === actual);
        examined.detail += `; return ${actual}; ${contracts.length} corroborating contract assertion(s)`;
        for (const assertion of contracts) {
          const promised = terms.unit === "percent" ? assertion.input * terms.value / 100 : terms.value;
          if (actual === promised) continue;
          const key = `${this.id}:${name}:${subject.symbol}`;
          result.findings.push({
            key, summary: `${subject.symbol} documents ${terms.value}${terms.unit === "percent" ? "%" : " cents"}, but returns ${actual}, as its contract test expects.`,
            tags: ["stale comment"], claim: { kind: "stale-comment", subject,
              documented: { unit: terms.unit, value: terms.value },
              example: { input: assertion.input, documentedResult: promised, implementedResult: actual } },
            evidence: [cite("comment", file, doc.getStart(), doc.end, snapshot.revision),
              cite("implementation", file, ret.getStart(), ret.end, snapshot.revision),
              ...(returned.definition ? [cite("definition", returned.definition.getSourceFile(),
                returned.definition.getStart(), returned.definition.end, snapshot.revision)] : []),
              cite("intent", assertion.intent.getSourceFile(), assertion.intent.getStart(), assertion.intent.end, snapshot.revision)],
          });
          break;
        }
      }
    }
    return result;
  },
};
