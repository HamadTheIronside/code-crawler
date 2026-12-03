import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { firefox } from 'playwright';

let browser;
before(async () => { browser = await firefox.launch(); });
after(async () => browser?.close());

async function openHome(width) {
  const page = await browser.newPage({ viewport: { width, height: 900 }, javaScriptEnabled: false });
  if (process.env.LANDING_PREVIEW_URL) {
    const url = new URL(process.env.LANDING_PREVIEW_URL);
    url.hash = '';
    await page.goto(url.href);
  } else {
    await page.route('http://homepage.test/code-crawler/**', route => {
      const path = new URL(route.request().url()).pathname.slice('/code-crawler/'.length);
      return route.fulfill({ path: new URL(`../dist/${path || 'index.html'}`, import.meta.url).pathname });
    });
    await page.goto('http://homepage.test/code-crawler/');
  }
  return page;
}

for (const width of [360, 1440]) {
  test(`early results identify the three distinct populations at ${width}px`, async t => {
    const page = await openHome(width);
    t.after(() => page.close());
    const proof = page.locator('.hero dl');
    assert.equal(await proof.count(), 1, 'a visible evidence summary in the opening');
    const text = (await proof.innerText()).replace(/\s+/g, ' ');
    t.diagnostic(text);
    assert.match(text, /131\s*\/\s*272.*seeded-bug/i);
    assert.match(text, /37\s*\/\s*131.*strict/i);
    assert.match(text, /54\s*\/\s*272.*clean/i);
    const box = await proof.boundingBox();
    assert.ok(box && box.y + box.height <= 900, 'the evidence is above the first fold');
  });

  test(`the reader can check the fee claim against its test without JavaScript at ${width}px`, async t => {
    const page = await openHome(width);
    t.after(() => page.close());
    const entry = page.getByRole('link', { name: 'Inspect a finding', exact: true });
    assert.equal(await entry.count(), 1, 'opening action for the fixture');
    await entry.click();
    const fixture = page.locator(':target');
    assert.match(await fixture.innerText(), /pricing\.ts/);
    const reveal = fixture.locator('details');
    assert.equal(await reveal.count(), 1);
    assert.equal(await reveal.getAttribute('open'), null);
    await reveal.locator('summary').focus();
    await page.keyboard.press('Enter');
    assert.match(await reveal.innerText(), /assert\.equal\(fee\(10_000\), 500\)/);
    assert.match(await reveal.innerText(), /pricing\.test\.ts:6/);
    await page.keyboard.press('Space');
    assert.equal(await reveal.getAttribute('open'), null);
  });
}

test('guided paths and a decoded static plot remain usable without scripting', async t => {
  const page = await openHome(360);
  t.after(() => page.close());
  for (const slug of ['getting-started', 'repositories', 'results', 'evals', 'benchmark']) {
    assert.ok(await page.locator(`a[href$="/docs/guides/${slug}/"]`).count(), slug);
  }
  const image = page.locator('#quadrant-plot picture img');
  await image.scrollIntoViewIfNeeded();
  assert.ok(await image.isVisible());
  const sample = await image.evaluate(el => {
    const canvas = document.createElement('canvas');
    canvas.width = el.naturalWidth;
    canvas.height = el.naturalHeight;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(el, 0, 0);
    return { width: canvas.width, painted: ctx.getImageData(0, 0, canvas.width, canvas.height).data.some(value => value > 0) };
  });
  assert.deepEqual(sample, { width: 300, painted: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
});
