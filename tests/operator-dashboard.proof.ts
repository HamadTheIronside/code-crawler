import assert from "node:assert/strict";
import test from "node:test";
import { firefox } from "playwright";
import { chargeHistory } from "../evals/scan-changes/fixture.ts";
import type { Issue } from "../packages/protocol/client.ts";

test("the operator workspace reads a two-revision repository", async t => {
  const fixture = await chargeHistory();
  const browser = await firefox.launch();
  try {
    await fixture.next();
    const url = `${fixture.url()}/?repo=${fixture.repo}`;
    const { data: issues }: { data: Issue[] } = await fixture.api(`issues?repo=${fixture.repo}`);
    const open = issues.filter(i => i.status === "open");
    assert.ok(open.length > 1 && issues.some(i => i.status === "corrected"));
    const page = await browser.newPage();
    await t.test("all open claims and dynamic tags; keyboard detail restores filtered list and focus", async () => {
      await page.goto(url);
      assert.equal(await page.getByLabel("Status", {exact:true}).inputValue(), "open");
      assert.equal(await page.getByLabel("Tag", {exact:true}).inputValue(), "");
      assert.equal(await page.getByLabel("Search findings").inputValue(), "");
      const rows = page.locator(".finding-list > li");
      assert.equal(await rows.count(), open.length);
      const [first, second] = await rows.locator(".row-title").all();
      await first.focus(); await page.keyboard.press("ArrowDown");
      assert.ok(await second.evaluate(el => el === document.activeElement));
      const claim = await second.innerText();
      const selectedId = await second.evaluate(el=>el.closest("li")?.getAttribute("data-finding"));
      await page.keyboard.press("Enter");
      await page.getByRole("heading", { name: claim, exact:true }).waitFor();
      assert.ok(new URL(page.url()).searchParams.get("issue"));
      await page.keyboard.press("Escape");
      const restored = page.locator(`[data-finding="${selectedId}"] .row-title`);
      await restored.waitFor();
      assert.ok(await restored.evaluate(el => el === document.activeElement));
      await page.getByLabel("Status", {exact:true}).selectOption("corrected");
      await page.locator(".row-title").first().click();
      await page.goBack();
      assert.equal(await page.getByLabel("Status", {exact:true}).inputValue(), "corrected");
    });
    await t.test("sidebar navigation and browser history keep the repository; mobile Escape restores focus", async () => {
      await page.goto(url);
      const toggle = page.getByRole("button", {name:"Toggle navigation",exact:true});
      await toggle.click();
      assert.equal(await toggle.getAttribute("aria-expanded"), "false");
      await page.getByRole("button", { name:"Usage",exact:true }).click();
      await page.getByRole("heading", {name:"Usage",exact:true}).waitFor();
      await page.goBack();
      await page.getByRole("heading", {name:"Findings",exact:true}).waitFor();
      assert.equal(new URL(page.url()).searchParams.get("repo"), fixture.repo);
      await page.setViewportSize({width:390,height:844});
      await toggle.click();
      const dialog = page.getByRole("dialog");
      await dialog.waitFor();
      await page.keyboard.press("Escape"); await dialog.waitFor({state:"hidden"});
      assert.ok(await toggle.evaluate(el => el === document.activeElement));
      await page.setViewportSize({width:1280,height:800});
    });
    await t.test("the receipt view exposes both compared checks at their recorded revisions", async () => {
      await page.goto(url + "&view=receipts");
      await page.getByRole("heading", {name:"Run receipts",exact:true}).waitFor();
      const revision = fixture.first.slice(0,9);
      await page.getByRole("button", {name:new RegExp(revision)}).first().click();
      await page.getByText("Examined sources", {exact:true}).waitFor();
    });
    await t.test("the row's trailing edge opens its issue, and properties lead directly to tag editing", async () => {
      await page.goto(url);
      const row = page.locator(".finding-list > li").first();
      const box = (await row.boundingBox())!;
      const expected = await row.getAttribute("data-finding");
      await row.click({position:{x:box.width - 12,y:box.height / 2}});
      assert.equal(new URL(page.url()).searchParams.get("issue"),expected);
      await page.getByRole("button",{name:"Edit tags",exact:true}).click();
      assert.ok(await page.getByLabel("Tag name",{exact:true}).evaluate(el=>el===document.activeElement));
    });
    await t.test("committed evidence follows the active system appearance, including syntax", async () => {
      await page.goto(url);
      await page.getByRole("button",{name:/^Open source evidence for/}).first().click();
      const pane = page.getByRole("region",{name:/^Source of /});
      const token = pane.locator("code span[style]").first();
      const light = await token.evaluate(el=>getComputedStyle(el).color);
      await page.emulateMedia({colorScheme:"dark"});
      assert.notEqual(await token.evaluate(el=>getComputedStyle(el).color),light);
      assert.notEqual(await pane.evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(255, 255, 255)");
    });
    await t.test("mobile Memory labels retain reading size and follow feature selection", async () => {
      await page.setViewportSize({width:390,height:844});
      await page.goto(url + "&view=memory");
      const picker = page.getByLabel("Feature",{exact:true});
      await picker.waitFor();
      const values = await picker.locator("option").evaluateAll(els=>els.map(el=>(el as HTMLOptionElement).value));
      await picker.selectOption(values.at(-1)!);
      const node = page.locator(".react-flow__node.selected").first();
      await node.waitFor();
      await page.waitForFunction(()=>{
        const el = document.querySelector<HTMLElement>(".react-flow__node.selected");
        if (!el) return false;
        const box = el.getBoundingClientRect(), graph = document.querySelector(".graph")!.getBoundingClientRect();
        return parseFloat(getComputedStyle(el).fontSize)*box.width/el.offsetWidth >= 12 &&
          box.left>=graph.left && box.right<=graph.right && box.top>=graph.top && box.bottom<=graph.bottom;
      },null,{timeout:3500});
    });
    await t.test("Memory still renders features when an unrelated historical issue lacks a claim", async () => {
      await page.route("**/v1/issues?*", async route => {
        const response = await route.fetch();
        const saved = await response.json();
        delete saved[0].finding.claim;
        await route.fulfill({response,json:saved});
      });
      await page.goto(url + "&view=memory");
      await page.getByLabel("Feature", {exact:true}).waitFor();
    });
  } finally { await browser.close(); await fixture.close(); }
});
