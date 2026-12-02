#!/usr/bin/env node
import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { parse } from "yaml";
import { processCommand } from "./process.mjs";
import { startupUnit } from "./startup.mjs";
import { processRequest } from "../../packages/core/control.mjs";

// Read the spec shipped with this installation, including when the worker is down.
const spec = parse(readFileSync(new URL("../../packages/protocol/openapi.yaml", import.meta.url), "utf8"));
const kebab = name => name.replace(/([a-z0-9])([A-Z])/g, "$1-$2").toLowerCase();
const operations = new Map();
for (const [path, methods] of Object.entries(spec.paths)) {
  for (const [method, operation] of Object.entries(methods)) {
    if (operation.operationId) operations.set(kebab(operation.operationId), { ...operation, method, path });
  }
}

function schema(value) {
  return value?.$ref ? value.$ref.slice(2).split("/").reduce((o, key) => o[key], spec) : value;
}

async function main([command, ...args]) {
  if (!command || command === "--help") {
    console.log([...operations].map(([name, op]) => `${name}\t${op.summary}`).join("\n"));
    console.log("start\tStart the local worker\nstatus\tRead local process status\nstop\tStop the local worker\nstartup-unit\tPrint this platform's user startup definition");
    return;
  }
  if (command === "startup-unit") { process.stdout.write(startupUnit()); return; }
  if (["start", "status", "stop"].includes(command)) {
    if (args.length) throw new Error(`${command} takes no arguments`);
    console.log(JSON.stringify(await processCommand(command)));
    return;
  }
  const op = operations.get(command);
  if (!op) throw new Error(`Unknown operation: ${command}`);
  const params = [...op.parameters ?? []];
  const bodySchema = schema(op.requestBody?.content?.["application/json"]?.schema);
  for (const [name, property] of Object.entries(bodySchema?.properties ?? {})) {
    params.push({ name, in: "body", required: bodySchema.required?.includes(name), schema: property });
  }
  if (args.includes("--help")) {
    console.log([op.summary, ...params.map(p => `--${kebab(p.name)} <${schema(p.schema).type}>${p.required ? " (required)" : ""}`)].join("\n"));
    return;
  }
  const options = Object.fromEntries(params.map(p => [kebab(p.name), { type: "string" }]));
  const { values } = parseArgs({ args, options });
  let base = `http://127.0.0.1:${process.env.CRAWLER_PORT ?? "43127"}`;
  if (!process.env.CRAWLER_PORT || process.env.CRAWLER_PORT === "0") {
    try { base = (await processRequest("status")).url; } catch { /* An explicit, foreground API has no control socket. */ }
  }
  let path = op.path;
  const query = new URLSearchParams(), body = {};
  for (const p of params) {
    let raw = values[kebab(p.name)];
    const fallback = p.in === "query" && spec["x-cli-query-defaults"]?.[p.name];
    if (raw === undefined && fallback) {
      const response = await fetch(new URL(fallback.path, base));
      if (response.ok) raw = (await response.json())[fallback.field];
    }
    if (raw == null) {
      if (p.required) throw new Error(`Missing --${kebab(p.name)}`);
      continue;
    }
    if (p.in === "path") path = path.replace(`{${p.name}}`, encodeURIComponent(raw));
    if (p.in === "query") query.set(p.name, raw);
    if (p.in === "body") {
      const type = schema(p.schema).type;
      if (type === "array") {
        try { body[p.name] = JSON.parse(raw); } catch { throw new Error(`Use a JSON array for --${kebab(p.name)}`); }
      } else body[p.name] = type === "integer" ? Number(raw) : raw;
    }
  }
  const url = new URL(path, base);
  url.search = query.toString();
  const response = await fetch(url, { method: op.method.toUpperCase(),
    ...(bodySchema ? { headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : {}) });
  const value = await response.text();
  if (!response.ok) throw new Error(`HTTP ${response.status}: ${value}`);
  console.log(value);
}
main(process.argv.slice(2)).catch(e => { console.error(e.message); process.exitCode = 1; });
