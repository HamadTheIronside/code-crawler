import ts from "typescript";
import { programFor } from "../memory/compiler.ts";
import type { Check, Citation, Inspection, Snapshot } from "../plugin-api/index.ts";

function evidence(role: string, n: ts.Node, revision: string): Citation {
  const file = n.getSourceFile();
  const start = file.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const end = file.getLineAndCharacterOfPosition(n.end - 1).line + 1;
  return { role, revision, path: file.fileName.slice(1), start, end, excerpt: file.text.split("\n").slice(start - 1, end).join("\n") };
}
function inspection(program: ts.Program, detail: string): Inspection {
  const files = program.getSourceFiles();
  const diagnostics = program.getSyntacticDiagnostics().map(d => ts.flattenDiagnosticMessageText(d.messageText, "\n"));
  if (!files.length) diagnostics.push("No TypeScript source");
  return { status: diagnostics.length ? "incomplete" : "completed", diagnostics, findings: [],
    examined: files.map(f => ({ path: f.fileName.slice(1), detail })) };
}
function exported(fn: ts.FunctionDeclaration) {
  return fn.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword);
}
export const obsolete: Check = {
  apiVersion: 1, id: "obsolete-code", version: "1.0.0", triggers: ["snapshot"],
  inspect(s) {
    const program = programFor(s, { noUnusedLocals: true });
    const result = inspection(program, "Checked compiler unused-local diagnostics and module exports");
    for (const file of program.getSourceFiles()) {
      if (!ts.isExternalModule(file) || /\beval\b/.test(file.text)) continue;
      const unused = new Set(program.getSemanticDiagnostics(file).filter(d => d.code === 6133).map(d => d.start));
      for (const fn of file.statements.filter(ts.isFunctionDeclaration)) {
        if (!fn.body || !fn.name || exported(fn) || !unused.has(fn.name.getStart())) continue;
        const subject = { path: file.fileName.slice(1), symbol: fn.name.text };
        result.findings.push({ key: `${this.id}:${subject.path}:${subject.symbol}`, tags: ["obsolete code"],
          summary: `${subject.symbol} is private to the module and TypeScript reports no reads of its declaration.`,
          claim: { kind: "unused-private-function", subject }, evidence: [evidence("declaration", fn, s.revision)] });
      }
    }
    return result;
  },
};

function singleReturn(fn: ts.FunctionDeclaration) {
  if (fn.body?.statements.length !== 1) return;
  const [stmt] = fn.body.statements;
  if (ts.isReturnStatement(stmt)) return stmt.expression;
}

export const returnContract: Check = {
  apiVersion: 1, id: "return-contract", version: "1.0.0", triggers: ["snapshot"],
  inspect(s: Snapshot) {
    const program = programFor(s), checker = program.getTypeChecker();
    const result = inspection(program, "Compared property reads in typed returns with resolved local call contracts");
    for (const file of program.getSourceFiles()) {
      for (const fn of file.statements.filter(ts.isFunctionDeclaration)) {
        const access = singleReturn(fn);
        if (!fn.name || !fn.type || !access || !ts.isPropertyAccessExpression(access) || !ts.isCallExpression(access.expression)) continue;
        const called = checker.getResolvedSignature(access.expression)?.declaration;
        if (!called || !ts.isFunctionDeclaration(called) || !called.name) continue;
        const returned = singleReturn(called);
        if (!returned || !ts.isObjectLiteralExpression(returned) || !returned.properties.every(p =>
          ts.isPropertyAssignment(p) && (ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)))) continue;
        const missing = program.getSemanticDiagnostics(file).some(d =>
          [2339, 2551].includes(d.code) && d.start === access.name.getStart());
        if (!missing) continue;
        const subject = { path: file.fileName.slice(1), symbol: fn.name.text };
        const key = `${this.id}:${subject.path}:${subject.symbol}:${access.name.text}`;
        result.findings.push({ key, tags: ["broken contract"], summary:
          `${subject.symbol} reads ${access.name.text} from ${called.name.text}(), which does not return that property.`,
          claim: { kind: "missing-return-property", subject, property: access.name.text, callee: called.name.text },
          evidence: [evidence("intent", fn.type, s.revision), evidence("access", access, s.revision), evidence("contract", returned, s.revision)] });
        if (exported(fn) && !fn.parameters.length && ["number", "string", "boolean"].includes(fn.type.getText())) {
          (result.tests ??= []).push({ key, path: subject.path, symbol: subject.symbol, expectedType: fn.type.getText() });
        }
      }
    }
    return result;
  },
};
