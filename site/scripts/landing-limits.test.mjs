import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { firefox } from 'playwright';
import { models } from './snapshot-view.mjs';

test('every selected setting explains strict support and clean flags before setup', async t => {
  const browser = await firefox.launch();
  t.after(() => browser.close());
  const page = await browser.newPage({ viewport: { width: 360, height: 800 } });
  if (!process.env.LANDING_PREVIEW_URL) {
    await page.route('http://homepage.test/code-crawler/**', route => {
      const path = new URL(route.request().url()).pathname.slice('/code-crawler/'.length);
      return route.fulfill({ path: new URL(`../dist/${path || 'index.html'}`, import.meta.url).pathname });
    });
  }
  await page.goto(process.env.LANDING_PREVIEW_URL || 'http://homepage.test/code-crawler/');
  await page.waitForSelector('benchmark-plot[data-ready]');
  const output = page.getByRole('status', { name: 'Source support and clean controls' });
  assert.equal(await output.count(), 1, 'source support and clean flags alongside the selected setting');
  for (const file of ['results.json', 'sol-6.2/results.json']) {
    const data = JSON.parse(readFileSync(new URL(`../../evals/benchmark/${file}`, import.meta.url)));
    for (const profile of data.profiles) {
      const model = models.find(m => m.id === profile.model);
      if (!model) continue;
      const label = `${model.name} · ${profile.effort}`;
      await page.getByRole('combobox', { name: 'Inspect setting' }).selectOption({ label });
      const actual = (await output.innerText()).replace(/\s+/g, ' ');
      const { bugsSupported, bugsDetected, controlsFlagged, controlsEvaluated } = profile.summary;
      t.diagnostic(`${label}: ${actual}`);
      assert.equal(actual, `${bugsSupported} of ${bugsDetected} detections met the strict evidence rule. ${controlsFlagged} of ${controlsEvaluated} clean inspections raised a flag.`);
    }
  }
  const caveat = page.getByText('A flag on a clean revision records a report, not a confirmed false claim.');
  assert.ok(await caveat.isVisible());
  assert.ok(await caveat.evaluate(el => el.compareDocumentPosition(document.querySelector('.next-step a')) & Node.DOCUMENT_POSITION_FOLLOWING));
});
