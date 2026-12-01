import Config from "@npmcli/config";
import configDefinitions from "@npmcli/config/lib/definitions/index.js";
import npmFetch from "npm-registry-fetch";
import npa from "npm-package-arg";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { join, dirname } from "node:path";
import { tmpdir } from "node:os";
import { publishedNotes } from "./notes.ts";

/** Load npm's project/user/global hierarchy in a disposable, revision-pinned directory. */
export async function registryReader(npmrc) {
  const cwd = await mkdtemp(join(tmpdir(), "crawler-registry-"));
  const { definitions, flatten, shorthands } = configDefinitions;
  const conf = new Config({ definitions, flatten, shorthands, cwd, argv: [],
    npmPath: process.env.npm_execpath ? dirname(dirname(process.env.npm_execpath)) : join(dirname(process.execPath), "../lib/node_modules/npm") });
  try {
    await writeFile(join(cwd, "package.json"), "{}");
    if (npmrc !== undefined) await writeFile(join(cwd, ".npmrc"), npmrc, { mode: 0o600 });
    await conf.load();
    conf.validate();
  } finally { await rm(cwd, { recursive: true, force: true }); }
  return async (name, signal) => {
    const registry = new URL(npmFetch.pickRegistry(name, conf.flat));
    if (registry.username || registry.password || registry.search || registry.hash) throw new Error("Unsupported registry address");
    const url = new URL(npa(name).escapedName, registry.href.replace(/\/?$/, "/"));
    const credential = conf.getCredentialsByURI(registry.href);
    const headers = { accept: "application/json" };
    if (credential.token) headers.authorization = `Bearer ${credential.token}`;
    else if (credential.auth) headers.authorization = `Basic ${credential.auth}`;
    if (credential.certfile || credential.keyfile) throw new Error("Client-certificate registry not supported");
    const res = await fetch(url, { signal, headers, redirect: "error", cache: "no-store" });
    if (!res.ok) throw new Error(`Registry HTTP ${res.status}`);
    const pack = await res.json();
    if (pack.name !== name || !pack.versions || !pack["dist-tags"]) throw new Error("Invalid package metadata");
    return { url: url.href, versions: Object.keys(pack.versions), tags: pack["dist-tags"],
      notes: version => publishedNotes(version, pack.versions[version]?.dist, registry, headers, signal) };
  };
}
