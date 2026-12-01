import assert from "node:assert/strict";
import test from "node:test";
import { mkdirSync } from "node:fs";
import { firefox } from "playwright";
import { preview } from "vite";

test("Firefox aligns finding content, wrapped tags, fields, help and errors at narrow and wide sizes", async () => {
  const server = await preview({ root: "apps/web", preview: { host: "127.0.0.1", port: 0 } });
  const browser = await firefox.launch();
  try {
    mkdirSync(".local/design", { recursive: true });
    for (const width of [360, 1280]) {
      const page = await browser.newPage({ viewport: { width, height: 800 } });
      await page.goto(new URL("specimen.html", server.resolvedUrls!.local[0]).href);
      const input = page.getByLabel("Git polling interval (seconds)");
      await page.keyboard.press("Tab");
      assert.equal(await input.evaluate(el => el.matches(":focus-visible") && getComputedStyle(el).outlineStyle !== "none"), true);
      await input.fill("0");
      await page.getByRole("alert").waitFor();
      const geom = await page.evaluate(() => {
        const box = (selector: string) => document.querySelector(selector)!.getBoundingClientRect();
        return { aligned: ["h3", "article code", "ul", "label", "input", ".field-hint", "[role=alert]"].map(s => box(s).left),
          tagLines: new Set([...document.querySelectorAll("li")].map(li => li.getBoundingClientRect().top)).size,
          titleLines: box("h3").height / parseFloat(getComputedStyle(document.querySelector("h3")!).lineHeight),
          fits: document.documentElement.scrollWidth <= innerWidth };
      });
      assert.equal(new Set(geom.aligned).size, 1);
      assert.ok(geom.fits && geom.titleLines > 1);
      if (width === 360) assert.ok(geom.tagLines > 1);
      await page.screenshot({ path: `.local/design/${width}.png`, fullPage: true });
      await input.fill("42");
      assert.equal(await page.getByRole("alert").count(), 0);
      console.log(JSON.stringify({ width, ...geom }));
      await page.close();
    }
  } finally { await browser.close(); await server.close(); }
});
