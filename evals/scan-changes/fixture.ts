import { cpSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { prepareFixture } from "../fixture.ts";
import { git } from "../../packages/git/snapshot.ts";
import { documentedCharge } from "../../packages/checks/documented-charge.ts";
import { startWorker } from "../../apps/worker/service.ts";
import type { Check } from "../../packages/plugin-api/index.ts";

export async function chargeHistory() {
  const subject = prepareFixture("evals/cases/fee-policy/snapshot");
  const duplicate = (name: string) => cpSync("evals/cases/fee-policy/snapshot", join(subject.directory, name), { recursive: true });
  duplicate("omitted"); duplicate("unchanged");
  function commit(message: string) {
    git(subject.directory, ["add", "."]);
    git(subject.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", message]);
    return git(subject.directory, ["rev-parse", "HEAD"]).trim();
  }
  const first = commit("Three tariff policies");
  const state = mkdtempSync(join(tmpdir(), "crawler-change-proof-"));
  const database = join(state, "worker.sqlite");
  let entries = 0, incomplete = false;
  const check: Check = { ...documentedCharge, async inspect(s) {
    entries++;
    const r = await documentedCharge.inspect(s);
    if (incomplete) r.status = "incomplete";
    return r;
  } };
  let worker = await startWorker(database, 0, [check], false);
  const api = async (path: string, value?: unknown) => {
    const res = await fetch(worker.url + "/v1/" + path, value === undefined ? {} :
      { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(value) });
    return { status: res.status, data: await res.json() };
  };
  const poll = () => api("repositories", { directory: subject.directory });
  try {
    const { data: { id: repo } } = await poll();
    return { first, repo, poll, api, database, entries: () => entries, url: () => worker.url,
      async next(partial = false) {
        writeFileSync(join(subject.directory, "pricing.ts"), readFileSync("evals/cases/fee-clean/snapshot/pricing.ts"));
        unlinkSync(join(subject.directory, "omitted", "pricing.ts"));
        duplicate("added");
        const head = commit("Refresh tariffs");
        incomplete = partial;
        await poll();
        return head;
      },
      async retry() { incomplete = false; return api("check-runs", { repo, check: check.id }); },
      async rewind() { git(subject.directory, ["switch", "-c", "archived-tariffs", first]); await poll(); },
      async restart(version = check.version) {
        await worker.close();
        worker = await startWorker(database, 0, [{ ...check, version }], false);
        await poll();
      },
      async close() { await worker.close(); subject.close(); rmSync(state, { recursive: true, force: true }); },
    };
  } catch (e) { await worker.close(); subject.close(); rmSync(state, { recursive: true, force: true }); throw e; }
}
