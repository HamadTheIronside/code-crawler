import assert from "node:assert/strict";
import test from "node:test";
import { createServer } from "node:http";
import { once } from "node:events";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, writeFileSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { prepareFixture } from "../evals/fixture.ts";
import { startWorker } from "../apps/worker/service.ts";
import { git } from "../packages/git/snapshot.ts";
import { sourceChecks } from "../packages/checks/index.ts";

test("a maintenance publication wakes package research at a fixed SHA, while unchanged metadata stays quiet", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  let versions = ["1.0.0", "2.0.0"];
  let requests = 0;
  const tags: Record<string, string> = { latest: "2.0.0" };
  const paths = new Set<string>();
  const packageDir = join(trial.root, "package");
  mkdirSync(packageDir);
  writeFileSync(join(packageDir, "CHANGELOG.md"), "# Changelog\n\n## [1.0.1]\nAdded `openAsync()` alongside `open()`.\n\n## 1.0.0\nInitial release.\n");
  const archive = execFileSync("tar", ["-czf", "-", "-C", trial.root, "package/CHANGELOG.md"]);
  const integrity = "sha512-" + createHash("sha512").update(archive).digest("base64");
  const registry = createServer((req, res) => {
    const name = decodeURIComponent(req.url!.slice(1));
    paths.add(name);
    if (name === "widget/-/widget-1.0.1.tgz") { res.end(archive); return; }
    if (name !== "widget") { res.writeHead(404).end(); return; }
    requests++;
    res.setHeader("content-type", "application/json");
    res.end(JSON.stringify({ name, "dist-tags": tags,
      versions: Object.fromEntries(versions.map(v => [v, { name, version: v, dist: v === "1.0.1" ?
        { integrity, tarball: `${origin}widget/-/widget-1.0.1.tgz` } : undefined }])) }));
  });
  registry.listen(0, "127.0.0.1"); await once(registry, "listening");
  const origin = `http://127.0.0.1:${(registry.address() as { port: number }).port}/`;
  const privatePaths = new Set<string>();
  const privateRegistry = createServer((req, res) => {
    privatePaths.add(decodeURIComponent(req.url!.slice(1)));
    res.writeHead(401).end("synthetic-private-registry-sentinel");
  });
  privateRegistry.listen(0, "127.0.0.1"); await once(privateRegistry, "listening");
  const privateOrigin = `http://127.0.0.1:${(privateRegistry.address() as { port: number }).port}/`;
  const put = (path: string, value: unknown) => writeFileSync(join(trial.directory, path), JSON.stringify(value));
  put("package.json", { name: "suite", private: true, workspaces: ["apps/*"], dependencies: { widget: "^1" },
    optionalDependencies: { "@internal/parts": "^1", store: "workspace:*" } });
  mkdirSync(join(trial.directory, "apps/store"), { recursive: true });
  put("apps/store/package.json", { name: "store", devDependencies: { widget: "^2" } });
  put("package-lock.json", { name: "suite", lockfileVersion: 3, packages: { "": { name: "suite" },
    "node_modules/widget": { version: "1.0.0" }, "apps/store/node_modules/widget": { version: "2.0.0" },
    "node_modules/transitive": { version: "1.0.0" } } });
  writeFileSync(join(trial.directory, ".npmrc"), `registry=${origin}\n@internal:registry=${privateOrigin}\n`);
  writeFileSync(join(trial.directory, "usage.ts"), 'import { open } from "widget";\nopen();\n');
  writeFileSync(join(trial.directory, "apps/store/use.ts"), 'export { open } from "widget";\n');
  git(trial.directory, ["add", "."]);
  git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Two workspaces"]);
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, sourceChecks);
  const api = async (path: string, data?: unknown, method = "POST") => {
    const res = await fetch(worker.url + "/v1/" + path, data ? { method, headers: { "content-type": "application/json" },
      body: JSON.stringify(data) } : {});
    assert.ok(res.ok); return res.json();
  };
  const until = async <T>(read: () => Promise<T | undefined>) => {
    const signal = AbortSignal.timeout(15000);
    for (;;) { const r = await read(); if (r !== undefined) return r; await delay(50, undefined, { signal }); }
  };
  try {
    await api("settings", { releasePollSeconds: 1 }, "PATCH");
    await api("repositories", { directory: trial.directory });
    const released = async () => {
      const [watch] = await api("watches");
      return watch.packages?.find((p: { name: string }) => p.name === "widget");
    };
    const first = await until(async () => { const r = await released(); return r?.status === "completed" ? r : undefined; });
    versions = [...versions, "1.0.1"];
    const second = await until(async () => { const r = await released(); return r && r.run !== first.run ? r : undefined; });
    const [finding] = await api("findings?run=" + second.run);
    assert.deepEqual(finding.claim.newVersions, ["1.0.1"]);
    assert.equal(finding.claim.latest, "2.0.0");
    const [note] = finding.claim.releaseNotes;
    assert.equal(note.version, "1.0.1");
    assert.match(note.text, /Added `openAsync\(\)` alongside `open\(\)`/);
    assert.ok(!note.text.includes("Initial release"));
    assert.equal(note.source, origin + "widget/-/widget-1.0.1.tgz");
    assert.deepEqual(finding.claim.workspaces.map((w: { resolved: string }) => w.resolved).sort(), ["1.0.0", "2.0.0"]);
    assert.ok(finding.evidence.some((e: { path: string }) => e.path === "usage.ts"));
    assert.ok(finding.evidence.some((e: { path: string }) => e.path === "apps/store/use.ts"));
    assert.equal((await api("check-runs/" + first.run)).revision, (await api("check-runs/" + second.run)).revision);
    const [prior] = await api("watches"), count = requests;
    await until(async () => (await api("watches"))[0].lastRelease > prior.lastRelease && requests > count ? true : undefined);
    assert.equal((await released()).run, second.run);
    tags.maintenance = "1.0.1";
    const tagOnly = await until(async () => { const r = await released(); return r && r.run !== second.run ? r : undefined; });
    const [tagged] = await api("findings?run=" + tagOnly.run);
    assert.deepEqual(tagged.claim.newVersions, []);
    assert.deepEqual([...paths], ["widget", "widget/-/widget-1.0.1.tgz"]);
    assert.deepEqual([...privatePaths], ["@internal/parts"]);
    const [watch] = await api("watches");
    assert.equal(watch.packages.find((p: { name: string }) => p.name === "@internal/parts").status, "incomplete");
    assert.ok(!readFileSync(join(trial.root, "worker.sqlite")).includes(Buffer.from("synthetic-private-registry-sentinel")));
  } finally {
    await worker.close();
    await Promise.all([registry, privateRegistry].map(async server => { server.close(); await once(server, "close"); }));
    trial.close();
  }
});
