import assert from "node:assert/strict";
import test from "node:test";
import { execFile } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { firefox } from "playwright";
import { startWorker } from "../apps/worker/service.ts";
import { prepareFixture } from "../evals/fixture.ts";
import { sourceChecks } from "../packages/checks/index.ts";
import { git } from "../packages/git/snapshot.ts";
import { openStore } from "../packages/core/store.ts";

test("copy one finding in Firefox; a denied or unavailable clipboard leaves the same Markdown selected", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, sourceChecks, false);
  const browser = await firefox.launch();
  try {
    const { id: repo } = await (await fetch(worker.url + "/v1/repositories", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ directory: trial.directory }) })).json();
    const [issue] = await (await fetch(worker.url + "/v1/issues?repo=" + repo)).json();
    const markdown = await (await fetch(worker.url + "/v1/finding-markdown?" + new URLSearchParams({ repo, issue: issue.id }))).text();
    for (const [mode, width] of [["accepted", 1280], ["denied", 1280], ["insecure", 360]] as const) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      const origin = mode === "insecure" ? "http://crawler-preview.invalid" : worker.url;
      if (mode === "insecure") {
        // Serve this worker's read-only preview under an untrusted HTTP origin,
        // without exposing a LAN listener or changing the worker's Host guard.
        await page.route(origin + "/**", async route => {
          const url = new URL(route.request().url());
          assert.equal(route.request().method(), "GET");
          const response = await fetch(worker.url + url.pathname + url.search);
          await route.fulfill({ status: response.status, headers: Object.fromEntries(response.headers), body: Buffer.from(await response.arrayBuffer()) });
        });
      } else if (mode === "denied") await page.addInitScript(() => {
        Object.defineProperty(navigator.clipboard, "writeText", { value: () => Promise.reject(new DOMException("Denied", "NotAllowedError")) });
      });
      try {
        await page.goto(`${origin}/?repo=${repo}`);
        if (mode === "insecure") assert.deepEqual(await page.evaluate(() => [window.isSecureContext, !!navigator.clipboard]), [false, false]);
        await page.getByRole("button", { name: issue.finding.summary, exact: true }).click();
        await page.getByRole("heading", { name: "Evidence", exact: true }).waitFor();
        const copy = page.getByRole("button", { name: "Copy Markdown", exact: true });
        assert.equal(await copy.count(), 1, "expanded finding offers Copy Markdown");
        await page.waitForFunction(() => [...document.querySelectorAll("button")].some(b => b.textContent === "Copy Markdown" && !b.disabled));
        await copy.focus(); await page.keyboard.press("Enter");
        if (mode === "accepted") {
          await page.getByText("Markdown copied.", { exact: true }).waitFor();
          // Read the real Firefox clipboard using a user-initiated paste.
          const paste = await page.evaluateHandle(() => document.body.appendChild(document.createElement("textarea")));
          await paste.focus(); await page.keyboard.press(process.platform === "darwin" ? "Meta+v" : "Control+v");
          assert.equal(await paste.inputValue(), markdown);
          await paste.evaluate(el => el.remove());
        } else {
          const field = page.getByRole("textbox", { name: "Finding Markdown" });
          await field.waitFor();
          assert.equal(await field.inputValue(), markdown);
          assert.ok(await field.evaluate(node => {
            const el = node as HTMLTextAreaElement;
            return el.readOnly && document.activeElement === el && el.selectionStart === 0 && el.selectionEnd === el.value.length;
          }));
          assert.equal(await field.evaluate(el => el.scrollTop), 0, "the selected preview opens at the claim");
        }
        assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
        if (process.env.CRAWLER_MARKDOWN_PROOF) await page.screenshot({
          path: join(process.env.CRAWLER_MARKDOWN_PROOF, `${mode}-${width}.png`), mask: [page.getByLabel("Repository", { exact: true })] });
        console.log(JSON.stringify({ client: `Firefox ${browser.version()}`, width, mode, revision: trial.revision, bytes: Buffer.byteLength(markdown) }));
      } finally { await page.close(); }
    }
  } finally { await browser.close(); await worker.close(); trial.close(); }
});

test("the Findings detail remains usable for incomplete saved records", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const database = join(trial.root, "worker.sqlite");
  const worker = await startWorker(database, 0, sourceChecks, false);
  const db = openStore(database), browser = await firefox.launch();
  try {
    const { id } = await (await fetch(worker.url + "/v1/repositories", { method: "POST",
      headers: { "content-type": "application/json" }, body: JSON.stringify({ directory: trial.directory }) })).json();
    const [issue] = await (await fetch(worker.url + "/v1/issues?repo=" + id)).json();
    const update = db.prepare("UPDATE findings SET record=? WHERE run=? AND key=?");
    const page = await browser.newPage();
    await page.addInitScript(() => Object.defineProperty(navigator, "clipboard", { value: undefined }));
    for (const evidence of [undefined, [{ path: "pricing.ts", role: "example", excerpt: "saved excerpt" }]]) {
      update.run(JSON.stringify({ key: issue.finding.key, summary: "Old saved observation", evidence }), issue.lastRun, issue.finding.key);
      await page.goto(worker.url + "/?repo=" + id);
      await page.getByRole("button", { name: "Old saved observation", exact: true }).click({ timeout: 5000 });
      await page.getByRole("button", { name: "Copy Markdown", exact: true }).click();
      const markdown = await page.getByRole("textbox", { name: "Finding Markdown" }).inputValue();
      assert.ok(markdown.includes("Old saved observation") && markdown.includes(trial.revision));
      assert.ok(evidence ? markdown.includes("saved excerpt") : markdown.includes("No source citations"));
      assert.doesNotMatch(markdown, /undefined|null/);
    }
  } finally { await browser.close(); db.close(); await worker.close(); trial.close(); }
});

test("Findings opens cited lines and a real first-parent diff in Firefox at desktop and mobile widths", async () => {
  const trial = prepareFixture("evals/cases/fee-policy/snapshot");
  const path = join(trial.directory, "pricing.ts");
  writeFileSync(path, "// <img src=x onerror=alert(1)>\n".repeat(90) +
    readFileSync(path, "utf8").replace("/** Charge 2% of the subtotal. */", "/**\n * Charge 3% of the subtotal.\n */"));
  git(trial.directory, ["add", "pricing.ts"]);
  git(trial.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Update documented charge"]);
  const revision = git(trial.directory, ["rev-parse", "HEAD"]).trim();
  const worker = await startWorker(join(trial.root, "worker.sqlite"), 0, sourceChecks, false);
  const browser = await firefox.launch();
  try {
    const r = await fetch(worker.url + "/v1/repositories", { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ directory: trial.directory }) });
    const { id } = await r.json();
    for (const width of [1280, 360]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      const requests = new Set<string>();
      page.on("request", r => requests.add(r.url()));
      await page.goto(`${worker.url}/?repo=${id}`);
      const direct = page.getByRole("button", { name: /Open source evidence for pricing\.ts/ }).first();
      await direct.focus(); await page.keyboard.press("Enter");
      const viewer = page.getByRole("region", { name: "Committed evidence" });
      const source = page.getByRole("region", { name: "Source of pricing.ts" });
      await source.locator("[data-cited] code span[style]").first().waitFor();
      assert.equal(await source.locator("[data-cited]").count(), 3);
      assert.ok(await source.evaluate(el => {
        const cited = el.querySelector("[data-cited]")!.getBoundingClientRect(), box = el.getBoundingClientRect();
        return cited.top >= box.top && cited.bottom <= box.bottom;
      }), "the citation is visible without scrolling the file");
      assert.equal(await viewer.getByText(revision, { exact: true }).count(), 1);
      assert.equal(await source.locator("img").count(), 0);
      await viewer.getByRole("button", { name: "Previous lines" }).click();
      assert.match(await source.innerText(), /<img src=x onerror=alert\(1\)>/);
      await viewer.getByRole("button", { name: "Jump to evidence" }).click();
      mkdirSync(".local/design", { recursive: true });
      await viewer.screenshot({ path: `.local/design/cited-source-${width}.png` });
      await viewer.getByRole("button", { name: "Changes", exact: true }).click();
      const diff = page.getByRole("region", { name: "Changes to pricing.ts" });
      await diff.locator('[data-change="added"][data-cited] code span[style]').first().waitFor();
      assert.match(await diff.innerText(), /Charge 3%/);
      assert.equal(await viewer.getByText(trial.revision, { exact: true }).count(), 1);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      await viewer.screenshot({ path: `.local/design/cited-diff-${width}.png` });
      await viewer.getByRole("button", { name: "Previous lines" }).click();
      assert.match(await diff.locator('[data-change="removed"]').first().innerText(), /Charge 2%/);
      assert.ok([...requests].every(url => url.startsWith(worker.url + "/")));
      console.log(JSON.stringify({ client: `Firefox ${browser.version()}`, width, recorded: revision, firstParent: trial.revision, cited: "91–93" }));
      await page.close();
    }
  } finally { await browser.close(); await worker.close(); trial.close(); }
});

test("operator screens keep repo-scoped reads and edits, share settings, and expose renamed evidence by graph and keyboard", async () => {
  const a = prepareFixture("evals/cases/fee-policy/snapshot"), b = prepareFixture("evals/cases/return-clean/snapshot");
  const db = join(a.root, "worker.sqlite");
  let worker = await startWorker(db, 0, sourceChecks, false);
  const poll = async (directory: string) => (await (await fetch(worker.url + "/v1/repositories", { method: "POST",
    headers: { "content-type": "application/json" }, body: JSON.stringify({ directory }) })).json()).id;
  const browser = await firefox.launch();
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  const issues = async (id: string) => (await fetch(worker.url + "/v1/issues?repo=" + id)).json();
  const navigate = async (name:string) => {
    if (page.viewportSize()!.width < 768) await page.getByRole("button",{name:"Toggle navigation",exact:true}).click();
    await page.getByRole("button",{name,exact:true}).click();
  };
  const capture = async (screen: string) => {
    mkdirSync(".local/design", { recursive: true });
    for (const width of [1280, 360]) {
      await page.setViewportSize({ width, height: 800 });
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true, `${screen} at ${width}px`);
      await page.screenshot({ path: `.local/design/${screen}-${width}.png`, fullPage: true });
    }
  };
  try {
    await page.goto(worker.url);
    await page.getByLabel("Git URL or absolute local path").fill(a.directory);
    await page.getByRole("button", { name: "Watch repository", exact: true }).click();
    await page.getByRole("button", { name: /fee documents/ }).waitFor();
    const id = new URL(page.url()).searchParams.get("repo");
    assert.ok(id);
    const ids = { a: id, b: await poll(b.directory) };
    await capture("findings");
    await page.keyboard.press("Tab");
    assert.ok(await page.evaluate(() => document.activeElement?.matches(":focus-visible")));
    await page.getByRole("button", { name: /fee documents/ }).click();
    await page.getByRole("button", { name:"Edit tags",exact:true }).click();
    await page.getByLabel("Tag name", { exact: true }).fill("triaged");
    const sent = Promise.withResolvers<string>(), release = Promise.withResolvers<void>();
    await page.route("**/v1/tags", async route => {
      sent.resolve(route.request().postDataJSON().repo); await release.promise; await route.continue();
    });
    await page.getByRole("button", { name: "Save tag" }).click();
    assert.equal(await sent.promise, ids.a);
    await page.getByLabel("Repository", { exact: true }).selectOption(ids.b);
    const persisted = page.waitForResponse(r => r.url().endsWith("/v1/tags"));
    release.resolve(); await persisted;
    await page.getByText(/^No findings recorded/).waitFor();
    assert.equal((await issues(ids.a))[0].finding.tags.includes("triaged"), true);
    assert.deepEqual(await issues(ids.b), []);
    const held = Promise.withResolvers<void>(), finish = Promise.withResolvers<void>();
    await page.route("**/v1/issues?repo=" + ids.a, async route => { held.resolve(); await finish.promise;
      try { await route.continue(); } catch { /* The switched-away query can be aborted. */ }
    }, { times: 1 });
    const switcher = page.getByLabel("Repository", { exact: true });
    await switcher.selectOption(ids.a); await held.promise; await switcher.selectOption(ids.b); finish.resolve();
    await page.getByText(/^No findings recorded/).waitFor();
    await navigate("Settings");
    const gitInterval = page.getByLabel("Git polling interval (seconds)");
    await gitInterval.fill("413");
    const cli = promisify(execFile);
    await Promise.all([page.getByRole("button", { name: "Save intervals" }).click(),
      cli(process.execPath, ["apps/cli/main.mjs", "update-settings", "--release-poll-seconds", "1250"],
        { env: { ...process.env, CRAWLER_PORT: new URL(worker.url).port } })]);
    await page.getByText("Polling intervals saved.").waitFor();
    const port = Number(new URL(worker.url).port);
    await page.goto("about:blank"); await worker.close();
    worker = await startWorker(db, port, sourceChecks, false);
    await page.goto(worker.url + "/?repo=" + ids.a);
    await page.getByLabel("Tag", { exact: true }).selectOption("triaged");
    await page.getByRole("button", { name: /fee documents/ }).waitFor();
    await navigate("Settings");
    await page.waitForFunction(() => document.querySelector("input[type=number]")?.getAttribute("value") === "413");
    assert.equal(await page.getByLabel("Release polling interval (seconds)").inputValue(), "1250");
    await capture("settings");
    git(a.directory, ["mv", "pricing.ts", "charge.ts"]);
    writeFileSync(join(a.directory, "caller.ts"), 'import { fee } from "./charge.ts";\nexport function checkout() { return fee(10000); }\n');
    const testFile = join(a.directory, "pricing.test.ts");
    writeFileSync(testFile, readFileSync(testFile, "utf8").replace("./pricing.ts", "./charge.ts"));
    git(a.directory, ["add", "pricing.test.ts", "caller.ts"]);
    git(a.directory, ["-c", "user.name=Fixture", "-c", "user.email=fixture@example.invalid", "commit", "-m", "Rename pricing source"]);
    await poll(a.directory);
    await navigate("Findings");
    await page.getByLabel("Status", { exact: true }).selectOption("needs recheck");
    await page.getByRole("button", { name: /fee documents/ }).click();
    await page.getByRole("button", { name: `Read source at ${a.revision.slice(0, 9)}` }).first().click();
    assert.match(await page.getByLabel("Source of pricing.ts").innerText(), /return 500/);
    await navigate("Memory");
    const selector = page.getByLabel("Feature", { exact: true });
    await selector.selectOption("charge.ts#fee");
    const explanation = page.getByRole("heading", { name: "Explanation and evidence" }).locator("..");
    await explanation.getByRole("button", { name: /^Read source/ }).first().click();
    await page.getByLabel("Source of charge.ts").waitFor();
    const text = await page.getByLabel("Source of charge.ts").innerText();
    await page.getByRole("button", { name: /^Close source/ }).first().click();
    await capture("memory");
    await selector.selectOption("caller.ts#checkout");
    await page.getByRole("heading", { name: "checkout", exact: true }).waitFor();
    await page.getByLabel("fee in charge.ts", { exact: true }).click();
    assert.equal(await selector.inputValue(), "charge.ts#fee");
    await explanation.getByRole("button", { name: /^Read source/ }).first().focus();
    await page.keyboard.press("Enter");
    assert.equal(await page.getByLabel("Source of charge.ts").innerText(), text);
    assert.match(text, /return 500/);
  } finally { await browser.close(); await worker.close(); a.close(); b.close(); }
});
