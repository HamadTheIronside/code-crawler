import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { firefox } from 'playwright';

// Inspect the actual static homepage, independently of its data projection.
// The two frozen exports contain public, top-level first-attempt observations.
const read = path => readFileSync(new URL(path, import.meta.url), 'utf8');
const models = {
  'gpt-6.2-astra': ['Astra 6.2', '#0072B2'],
  'gpt-6.1-terra': ['Terra 6.1', '#C75B12'],
  'gpt-6.2-sol': ['Sol 6.2', '#008466'],
};
const profiles = ['../../evals/benchmark/results.json', '../../evals/benchmark/sol-6.2/results.json']
  .flatMap(file => JSON.parse(read(file)).profiles).filter(p => p.model in models);

let browser, page, section, plot, points, tableRows, radiusUnit;
before(async () => {
  browser = await firefox.launch();
  page = await browser.newPage({ viewport: { width: 1280, height: 820 } });
  if (process.env.LANDING_PREVIEW_URL) {
    await page.goto(process.env.LANDING_PREVIEW_URL);
  } else {
    const dist = new URL('../dist/', import.meta.url);
    await page.route('http://homepage.test/code-crawler/**', route => {
      const path = new URL(route.request().url()).pathname.slice('/code-crawler/'.length);
      return route.fulfill({ path: new URL(path || 'index.html', dist).pathname });
    });
    await page.goto('http://homepage.test/code-crawler/');
  }
  section = page.locator('#model-comparison');
  // Measure the actual chart elements (legacy SVG or library Canvas geometry),
  // never infer drawn coordinates from the published table.
  if (await section.locator('benchmark-plot').count()) {
    await page.waitForSelector('benchmark-plot[data-ready]');
    ({plot, points} = await section.locator('benchmark-plot').evaluate(host => {
      const {chart} = host;
      const {left:x, top:y, width, height} = chart.chartArea;
      return {plot:{x,y,width,height}, points:chart.data.datasets.flatMap((dataset, i) =>
        chart.getDatasetMeta(i).data.map((mark, j) => ({
          name:dataset.data[j].name, color:mark.options.backgroundColor,
          x:mark.x, y:mark.y, r:mark.options.radius,
        })))};
    }));
    radiusUnit = points[0].r / Math.sqrt(profiles.find(p =>
      `${models[p.model][0]} · ${p.effort}` === points[0].name).trials.reduce((n,t)=>n+t.findings,0));
  } else {
  plot = await section.locator('figure svg rect').evaluateAll(rs => {
    if (!rs.length) return null;
    const {x, y, width, height} = rs[0].getBBox();
    return {x, y, width, height};
  });
  points = await section.locator('figure svg circle').evaluateAll(circles => circles.map(circle => {
    const tooltip = (circle.querySelector('title') ?? circle.parentElement.querySelector(':scope > title')).textContent;
    const label = tooltip.split(':')[0];
    const text = [...circle.ownerSVGElement.querySelectorAll('text')].find(t => t.textContent === label);
    return {
      name: text?.textContent, tooltip, color: circle.getAttribute('fill'),
      x: +circle.getAttribute('cx'), y: +circle.getAttribute('cy'), r: +circle.getAttribute('r'),
    };
  }));
  radiusUnit = plot.width / 363;
  }
  tableRows = await section.locator('details tbody tr').evaluateAll(rs => rs.map(r => Array.from(r.cells, c => c.textContent.trim())));
});
after(async () => browser?.close());

test('homepage control: brand, getting-started link and model-comparison anchor', async () => {
  assert.equal(await page.locator('.brand').innerText(), 'Code Crawler');
  assert.match(await page.getByRole('link', {name:'Get started'}).getAttribute('href'), /\/docs\/guides\/getting-started\/$/);
  assert.equal(await section.count(), 1);
  assert.equal(profiles.length, 16);
});

for (const profile of profiles) {
  test(`frozen setting: ${profile.model} ${profile.effort}`, t => {
    const [model, color] = models[profile.model];
    const label = `${model} · ${profile.effort}`;
    const {summary: s, trials} = profile;
    const reports = trials.reduce((sum, trial) => sum + trial.findings, 0);
    const row = [profile.model, profile.effort, `${reports}`, `${s.bugsDetected}/${s.bugsEvaluated}`,
      `${s.bugsSupported}/${s.bugsEvaluated}`, `${s.controlsFlagged}/${s.controlsEvaluated}`,
      `${Number((s.medianElapsedMs / 1000).toFixed(2))} (n=${s.timed})`,
      `${s.medianTokens.toLocaleString('en-US')} (n=${s.metered})`];
    const point = points.find(p => p.name === label);
    const actualRow = tableRows.find(r => r[0] === profile.model && r[1] === profile.effort);
    t.diagnostic(JSON.stringify({profile:profile.id, expectedRow:row, actualRow:actualRow ?? null, point:point ?? null}));
    assert.ok(point && plot, `no quadrant mark for ${label}`);
    if (point.tooltip) assert.equal(point.tooltip, `${label}: ${Number((s.medianElapsedMs / 1000).toFixed(2))} s, ${s.bugsDetected}/${s.bugsEvaluated} detected, ${reports} reports`);
    assert.ok(Math.abs((point.x - plot.x) / plot.width - s.medianElapsedMs / 75000) < 1e-8);
    assert.ok(Math.abs(1 - (point.y - plot.y) / plot.height - s.bugsDetected / 17) < 1e-8);
    assert.equal(point.color.toLowerCase(), color.toLowerCase());
    assert.ok(Math.abs((point.r / radiusUnit) ** 2 / reports - 1) < 0.0025);
    assert.deepEqual(actualRow, row);
  });
}

for (const width of [360, 1280]) {
  test(`one chart and keyboard table at ${width}px`, async () => {
    await page.setViewportSize({width, height:820});
    assert.equal(points.length, 16, 'all and only measured settings');
    assert.equal(await section.locator('figure').count(), 1);
    assert.equal(await section.locator('img[src*="profile-comparison.svg"]').count(), 0, 'no legacy horizontal chart');
    const details = section.locator('details');
    assert.equal(await details.count(), 1);
    const summary = details.locator('summary'), table = details.locator('table');
    assert.equal(await summary.innerText(), 'Exact results for all 16 settings');
    assert.equal(await table.isVisible(), false);
    await summary.focus();
    await page.keyboard.press('Enter');
    assert.equal(await table.isVisible(), true);
    assert.equal(tableRows.length, 16);
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    await page.keyboard.press('Space');
    assert.equal(await table.isVisible(), false);
    assert.equal(await page.locator('#exact-values').count(), 1);
    assert.equal(await page.locator('#quadrant-plot').count(), 1);
  });
}

test('existing matrix-title deep link lands on the accessible comparison heading', async () => {
  const url = new URL(page.url());
  url.hash = 'matrix-title';
  await page.goto(url.href);
  assert.equal(await page.locator('#matrix-title').count(), 1, 'unique legacy heading anchor');
  const heading = section.getByRole('heading', { level: 2 });
  assert.equal(await heading.evaluate(h => h.contains(document.querySelector(':target'))), true);
  assert.equal(await section.evaluate(s =>
    document.getElementById(s.getAttribute('aria-labelledby'))?.textContent === s.querySelector('h2').textContent), true);
  const bounds = await page.locator(':target').boundingBox();
  assert.ok(bounds && bounds.y < (await page.viewportSize()).height && bounds.y + bounds.height > 0);
});

test('one visible Canvas bubble chart with measured axes, also after reload', async () => {
  for (const reload of [false,true]) {
    if (reload) await page.reload();
    const canvas = section.locator('figure canvas');
    assert.equal(await canvas.count(), 1, 'live Canvas plot');
    await page.waitForSelector('benchmark-plot[data-ready]');
    assert.ok(await canvas.isVisible());
    assert.equal(await section.locator('figure svg').count(), 0);
    const evidence = await canvas.evaluate(el => {
      const {scales, chartArea} = el.closest('benchmark-plot').chart;
      const pixels = el.getContext('2d').getImageData(0,0,el.width,el.height).data;
      const colors = new Set();
      for (let i=0;i<pixels.length;i+=4) if (pixels[i+3]) colors.add(pixels.slice(i,i+3).join(','));
      return {x:[scales.x.min,scales.x.max], y:[scales.y.min,scales.y.max], colors: [...colors],
        width:chartArea.width};
    });
    assert.deepEqual(evidence.x,[0,75]); assert.deepEqual(evidence.y,[0,17]);
    for (const rgb of ['0,114,178','199,91,18','0,132,102']) assert.ok(evidence.colors.includes(rgb));
    assert.ok(evidence.width > 200);
  }
});

test('the setting inspector identifies even overlapping points at phone and desktop sizes', async () => {
  for (const width of [360, 1280]) {
    await page.setViewportSize({ width, height: 820 });
    const select = section.getByRole('combobox', {name:'Inspect setting'});
    assert.equal(await select.count(), 1, 'keyboard and touch setting picker');
    assert.ok(await select.evaluate(el=>parseFloat(getComputedStyle(el).fontSize)>=16));
    for (const p of profiles) {
      const label = `${models[p.model][0]} · ${p.effort}`;
      await select.selectOption({label});
      const values = await section.locator('figure dd').allTextContents();
      assert.deepEqual(values, [`${Number((p.summary.medianElapsedMs/1000).toFixed(2))} s`,
        `${p.summary.bugsDetected} / 17`, `${p.trials.reduce((n,t)=>n+t.findings,0)}`]);
    }
    assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
  }
});

test('phone table keeps each model and effort next to the scrolled metrics', async () => {
  await page.setViewportSize({ width: 320, height: 820 });
  const summary = section.locator('summary');
  await summary.focus();
  await page.keyboard.press('Enter');
  try {
    const region = section.getByRole('region');
    await page.keyboard.press('Tab');
    assert.equal(await region.evaluate(el => el === document.activeElement), true);
    const positions = () => region.locator('tr').evaluateAll(rows =>
      rows.map(row => [...row.cells].slice(0, 3).map(cell => cell.getBoundingClientRect().left)));
    const before = await positions();
    const distance = await region.evaluate(el => {
      el.scrollLeft = el.scrollWidth;
      return el.scrollLeft;
    });
    assert.ok(distance > 100, 'metrics overflow inside the focusable region');
    const after = await positions();
    after.forEach(([model, effort, metric], i) => {
      assert.ok(Math.abs(before[i][0] - model) < 1, 'model stays put');
      assert.ok(Math.abs(before[i][1] - effort) < 1, 'effort stays put');
      assert.ok(metric <= before[i][2] - 100, 'metrics scroll');
    });
  } finally {
    await summary.focus();
    await page.keyboard.press('Space');
  }
});

test('pricing filename identifies the fixture and results lead to worker setup', async () => {
  assert.match(await page.locator('.example header').innerText(), /pricing\.ts\s+Fixture\b/);
  const link = section.getByRole('link', { name: 'Start the local worker' });
  assert.equal(await link.count(), 1);
  assert.equal(await link.evaluate(a =>
    Boolean(document.querySelector('#exact-values').compareDocumentPosition(a) & Node.DOCUMENT_POSITION_FOLLOWING)), true);
  assert.equal(await link.getAttribute('href'), await page.getByRole('link', { name: 'Get started' }).getAttribute('href'));
});
