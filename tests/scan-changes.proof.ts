import test from "node:test";
import assert from "node:assert/strict";
import { mkdirSync } from "node:fs";
import { firefox } from "playwright";
import { chargeHistory } from "../evals/scan-changes/fixture.ts";

test("the watched Findings page explains scan changes and opens both saved revisions in Firefox", async () => {
  const f = await chargeHistory();
  const browser = await firefox.launch();
  try {
    const head = await f.next();
    const calls = f.entries();
    for (const width of [1280, 360]) {
      const page = await browser.newPage({ viewport: { width, height: 850 } });
      await page.goto(`${f.url()}/?repo=${f.repo}`);
      await page.getByRole("heading", { name: "Findings", exact: true }).waitFor();
      if (width < 768) await page.getByRole("button", {name:"Toggle navigation", exact:true}).click();
      await page.getByRole("button", {name:"Scan changes",exact:true}).click();
      const summary = page.getByRole("region", { name: "Since the previous scan" });
      await summary.getByText("1 new", { exact: true }).waitFor({ timeout: 5000 });
      await summary.getByText("1 still open", { exact: true }).waitFor();
      await summary.getByText("1 corrected", { exact: true }).waitFor();
      await summary.getByText("1 needs recheck", { exact: true }).waitFor();
      await summary.getByText("Compare saved scans", { exact: true }).click();
      const current = summary.getByRole("link", { name: `Current ${head.slice(0, 9)}` });
      const previous = summary.getByRole("link", { name: `Previous ${f.first.slice(0, 9)}` });
      for (const [link, sha] of [[current, head], [previous, f.first]] as const) {
        const href = await link.getAttribute("href");
        assert.ok(href?.startsWith("/v1/check-runs/"));
        assert.equal((await (await fetch(f.url() + href)).json()).revision, sha);
      }
      const fix = summary.locator("details").filter({ has: page.locator("summary").filter({ hasText: /^Corrected ·/ }) }).last();
      await fix.locator("summary").first().click();
      for (const sha of [f.first, head]) {
        await fix.getByRole("button", { name: `Read source at ${sha.slice(0, 9)}` }).first().click();
        await fix.getByRole("region", { name: "Source of pricing.ts" }).waitFor();
        await fix.getByRole("button", { name: `Close source at ${sha.slice(0, 9)}` }).first().click();
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
      mkdirSync(".local/scan-proof", { recursive: true });
      await page.screenshot({ path: `.local/scan-proof/changes-${width}.png`, fullPage: true });
      console.log(JSON.stringify({ client: `Firefox ${browser.version()}`, width, previous: f.first, current: head }));
      await page.close();
    }
    assert.equal(f.entries(), calls);
  } finally { await browser.close(); await f.close(); }
});
