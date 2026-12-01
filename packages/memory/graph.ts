import ts from "typescript";
import { programFor } from "./compiler.ts";
import type { Citation, Snapshot } from "../plugin-api/index.ts";
import type { Feature, GetMemory200 } from "../protocol/client.ts";

export type MemoryMap = Pick<GetMemory200, "nodes" | "edges" | "explanations" | "gaps">;

function span(role: string, n: ts.Node, revision: string): Citation {
  const f = n.getSourceFile();
  const start = f.getLineAndCharacterOfPosition(n.getStart()).line + 1;
  const end = f.getLineAndCharacterOfPosition(n.end - 1).line + 1;
  return { role, revision, path: f.fileName.slice(1), start, end, excerpt: f.text.split("\n").slice(start - 1, end).join("\n") };
}

export function indexSource(source: Snapshot): MemoryMap {
  const program = programFor(source), checker = program.getTypeChecker();
  const map: MemoryMap = { nodes: [], edges: [], explanations: [], gaps: [] };
  const byDeclaration = new Map<ts.Declaration, Feature>();
  const effects = new Map<string, string[]>();
  for (const file of program.getSourceFiles()) {
    for (const fn of file.statements.filter(ts.isFunctionDeclaration)) {
      if (!fn.name || !fn.body) continue;
      const path = file.fileName.slice(1), symbol = fn.name.text;
      const node = { id: `${path}#${symbol}`, path, symbol, evidence: span("definition", fn, source.revision) };
      byDeclaration.set(fn, node); map.nodes.push(node);
      effects.set(node.id, fn.body.statements.map(stmt => stmt.getText().replace(/;$/, "")));
    }
  }
  for (const diagnostic of program.getSyntacticDiagnostics()) map.gaps.push({
    path: diagnostic.file?.fileName.slice(1) ?? "", detail: ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
  });
  for (const [declaration, owner] of byDeclaration) {
    const visit = (n: ts.Node) => {
      if (ts.isFunctionLike(n) && n !== declaration) return;
      if (ts.isCallExpression(n)) {
        const callee = checker.getResolvedSignature(n)?.declaration;
        const target = callee && byDeclaration.get(callee);
        if (target) map.edges.push({ from: owner.id, to: target.id, evidence: span("call", n, source.revision) });
        else map.gaps.push({ path: owner.path, detail: `Unresolved call in ${owner.symbol}: ${n.expression.getText()}` });
      }
      ts.forEachChild(n, visit);
    };
    visit(declaration);
  }
  const nodes = new Map(map.nodes.map(n => [n.id, n]));
  for (const node of map.nodes) {
    const outgoing = map.edges.filter(e => e.from === node.id);
    const evidence = [node.evidence], clauses: string[] = [];
    for (const edge of outgoing) {
      const target = nodes.get(edge.to)!;
      clauses.push(`Calls ${target.symbol} (${target.path}), whose body contains: ${effects.get(target.id)!.join("; ") || "(empty)"}.`);
      evidence.push(edge.evidence, target.evidence);
    }
    if (!clauses.length) clauses.push(`The body of ${node.symbol} contains: ${effects.get(node.id)!.join("; ") || "(empty)"}.`);
    map.explanations.push({ feature: node.id, status: "Verified", basis: "source", text: clauses.join(" "), evidence });
  }
  if (!map.nodes.length) map.gaps.push({ path: "", detail: "No named top-level TypeScript function bodies indexed" });
  return map;
}
