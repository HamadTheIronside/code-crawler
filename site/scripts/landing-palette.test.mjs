import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { firefox } from 'playwright';

let browser, page;
before(async () => {
  browser = await firefox.launch();
  page = await browser.newPage({ viewport: { width: 1280, height: 900 } });
  if (!process.env.LANDING_PREVIEW_URL) {
    await page.route('http://homepage.test/code-crawler/**', route => {
      const path = new URL(route.request().url()).pathname.slice('/code-crawler/'.length);
      return route.fulfill({ path: new URL(`../dist/${path || 'index.html'}`, import.meta.url).pathname });
    });
  }
  await page.goto(process.env.LANDING_PREVIEW_URL || 'http://homepage.test/code-crawler/');
  await page.waitForSelector('benchmark-plot[data-ready]');
});
after(async () => browser?.close());

const neutral = ([r, g, b]) => r === g && r === b;
test('homepage surfaces, mark and favicon are achromatic', async t => {
  const surfaces = await page.evaluate(() => Object.fromEntries(
    ['body', '.example', '.example > header', '.evidence', 'benchmark-plot', '.inspector', 'select', '.terminal'].map(selector =>
      [selector, getComputedStyle(document.querySelector(selector)).backgroundColor.match(/\d+/g).map(Number)])));
  t.diagnostic(JSON.stringify(surfaces));
  for (const [selector, rgba] of Object.entries(surfaces)) assert.ok(neutral(rgba), selector);
  const images = await page.evaluate(async () => {
    const sources = [document.querySelector('.brand img').src, document.querySelector('link[rel=icon]').href];
    return Promise.all(sources.map(async src => {
      const img = new Image();
      img.src = src;
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.drawImage(img, 0, 0, 48, 48);
      const { data } = ctx.getImageData(0, 0, 48, 48);
      let neutralPixels = 0, coloredPixels = 0;
      for (let i = 0; i < data.length; i += 4) {
        if (!data[i + 3]) continue;
        if (data[i] === data[i + 1] && data[i] === data[i + 2]) neutralPixels++;
        else coloredPixels++;
      }
      return { neutralPixels, coloredPixels };
    }));
  });
  for (const counts of images) assert.ok(counts.neutralPixels > 0 && !counts.coloredPixels, JSON.stringify(counts));
});

test('live Canvas and both fallback PNGs have a neutral quadrant and preserve measured fills', async t => {
  const fields = await page.locator('benchmark-plot').evaluate(async host => {
    const c = host.chart, { left, top, width, height } = c.chartArea;
    const ratio = c.currentDevicePixelRatio;
    const rgba = c.ctx.getImageData((left + width * .35) * ratio, (top + height * .22) * ratio, 1, 1).data;
    const fallbacks = await Promise.all(['compact', 'wide'].map(async size => {
      const img = new Image();
      img.src = new URL(`${size}.png`, host.querySelector('picture img').src);
      await img.decode();
      const ctx = document.createElement('canvas').getContext('2d');
      ctx.canvas.width = img.naturalWidth;
      ctx.canvas.height = img.naturalHeight;
      ctx.drawImage(img, 0, 0);
      const pixel = (x, y) => Array.from(ctx.getImageData(x, y, 1, 1).data);
      return { field: pixel(img.width * .35, img.height * .2), background: pixel(0, 0) };
    }));
    return { live: Array.from(rgba), fallbacks, fills: [...new Set(c.data.datasets[0].backgroundColor)] };
  });
  t.diagnostic(JSON.stringify(fields));
  assert.deepEqual(fields.fills.sort(), ['#0072B2', '#008466', '#C75B12']);
  assert.ok(neutral(fields.live) && fields.live[3] === 255, 'neutral painted quadrant');
  for (const { field, background } of fields.fallbacks) {
    assert.deepEqual(field, fields.live, 'fallback uses the live quadrant fill');
    assert.ok(neutral(background) && background[3] === 255, 'neutral opaque PNG background');
    assert.notDeepEqual(field, background);
  }
});
