import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { createMarkdownProcessor } from '@astrojs/markdown-remark';
import { firefox } from 'playwright';

// Presentation-only proof against the published summaries, independent of the
// renderer. No new crawler trials. Combined-chart baseline: 85d4dc8.
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const readme = read('README.md');
const section = readme.split('<!-- snapshot-matrix -->')[1].split('<!-- /snapshot-matrix -->')[0];
const blocks = [...section.matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map(match => match[1]);
const profiles = ['evals/benchmark/results.json', 'evals/benchmark/sol-6.2/results.json']
  .flatMap(file => JSON.parse(read(file)).profiles).filter(p => p.model !== 'gpt-6.1-sol');
const order = ['none','low','medium','high','xhigh','max'];

const names = {'gpt-6.2-astra':'Astra', 'gpt-6.1-terra':'Terra', 'gpt-6.2-sol':'Sol'};
const rows = order.flatMap(e => Object.keys(names).flatMap(model => profiles.filter(p => p.effort === e && p.model === model)));
const reportCount = p => p.trials.reduce((n, t) => n + t.findings, 0);
const quadrant = blocks.find(block => block.includes('\nquadrantChart\n')) ?? '';
const bars = blocks.find(block => block.includes('\nxychart-beta horizontal\n'));

test('frozen control: 413 accepted entries across 544 unique completed first inspections', () => {
  assert.equal(rows.length, 16);
  for (const p of rows) {
    assert.equal(p.trials.length, 34);
    assert.equal(new Set(p.trials.map(t => t.caseId)).size, 34);
    assert.ok(p.trials.every(t => t.status === 'completed' && Number.isSafeInteger(t.findings) && t.findings >= 0));
  }
  assert.equal(rows.reduce((n, p) => n + reportCount(p), 0), 413);
});

test('both native charts are visible by default and the quadrant retains its square data area', () => {
  const visible = section.replace(/<details\b[\s\S]*?<\/details>/gi, '');
  assert.deepEqual([...visible.matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map(m => m[1]), [quadrant, bars]);
  assert.equal(blocks.length, 2);
  assert.match(visible, /### Quadrant plot\n/);
  assert.doesNotMatch(visible, /\b[ATS][0-5]\b|Point key/);
  assert.equal(quadrant.match(/: \[[^\]]+\] radius: \d+/g).length, rows.length);
  const config = Object.fromEntries([...quadrant.matchAll(/^    (\w+): (\d+)$/gm)].map(([, key, n]) => [key, Number(n)]));
  const plotWidth = config.chartWidth - 2*config.quadrantPadding - config.yAxisLabelFontSize - 2*config.yAxisLabelPadding;
  const plotHeight = config.chartHeight - 2*config.quadrantPadding - config.xAxisLabelFontSize - 2*config.xAxisLabelPadding - config.titleFontSize - 2*config.titlePadding;
  assert.ok(plotWidth > 0 && plotWidth === plotHeight, 'square normalized plotting area');
});

test('one keyboard action beneath the quadrant reveals the full-size results table', async t => {
  const markdown = await createMarkdownProcessor({ syntaxHighlight: false });
  const browser = await firefox.launch();
  t.after(() => browser.close());
  const page = await browser.newPage();
  await page.setContent((await markdown.render(section)).code);
  const details = page.locator('details');
  assert.equal(await details.count(), 1, 'one native disclosure');
  const summary = details.locator('summary');
  assert.equal(await summary.innerText(), 'Exact results for all 16 settings');
  const chart = page.locator('pre').first();
  assert.ok(await chart.evaluate(el => {
    let next = el.nextElementSibling;
    while (next && !next.textContent.trim()) next = next.nextElementSibling;
    return next?.tagName === 'DETAILS';
  }), 'disclosure is the next readable element after the quadrant');
  assert.equal(await page.locator('a[name="exact-values"], #exact-values').count(), 1);
  const table = page.locator('table');
  assert.equal(await table.count(), 1);
  assert.equal(await table.isVisible(), false);
  await summary.focus();
  await page.keyboard.press('Enter');
  assert.equal(await table.isVisible(), true);
  assert.equal(await table.locator('tbody tr').count(), 16);
  await page.keyboard.press('Space');
  assert.equal(await table.isVisible(), false);
});

test('exact-value companion retains one linear axis for accepted reports', () => {
  assert.match(bars, /y-axis "Accepted reports" 0 --> 37\n/);
  assert.match(bars, /showDataLabel: true/);
  assert.equal(bars.match(/^\s+(bar|line) \[/gm).length,1);
  assert.equal(JSON.parse(bars.match(/x-axis (\[.*\])/)[1]).length, rows.length);
  assert.equal(JSON.parse(bars.match(/bar (\[.*\])/)[1]).length, rows.length);
});

test('all setting captions render near 8.5 px on desktop without rescaling the quadrant or its axes', () => {
  const config = Object.fromEntries([...quadrant.matchAll(/^    (\w+): (\d+)$/gm)].map(([, key, n]) => [key, Number(n)]));
  assert.equal(config.chartWidth, 49400);
  assert.equal(config.titleFontSize, 1800);
  assert.equal(config.xAxisLabelFontSize, 1500);
  assert.equal(config.yAxisLabelFontSize, 1500);
  // The live GitHub frame at the 1280 px baseline viewport is 838 CSS pixels wide.
  const captionPx = 838 * config.pointLabelFontSize / config.chartWidth;
  assert.ok(Math.abs(captionPx - 8.5) <= 0.1, `projected caption size: ${captionPx.toFixed(2)} px`);
});

for (const [i, p] of rows.entries()) {
  test(`quadrant: direct name, model color, coordinates and area for ${p.model} ${p.effort}`, () => {
    const version = p.model.split('-')[1];
    const name = `${names[p.model]} ${version} · ${p.effort}`;
    const matches = [...quadrant.matchAll(/^    "([^"]+)": \[([\d.]+), ([\d.]+)\] radius: (\d+), color: (#[\da-f]{6})$/gim)];
    const point = matches.find(m => m[1] === name);
    assert.ok(point, `missing point labeled ${name}`);
    assert.ok(Math.abs(Number(point[2]) - p.summary.medianElapsedMs/75000) < 1e-12);
    assert.ok(Math.abs(Number(point[3]) - p.summary.bugsDetected/17) < 1e-12);
    assert.equal(Number(point[4]), Math.round(100*Math.sqrt(reportCount(p))));
    assert.ok(Math.abs((Number(point[4])/100)**2 / reportCount(p) - 1) < 0.0025);
    assert.equal(point[5], {Astra:'#0072B2', Terra:'#C75B12', Sol:'#008466'}[names[p.model]]);
  });
  test(`combined chart: ${p.model} ${p.effort} reports, detected fraction and median seconds`, () => {
    const labels = JSON.parse(bars.match(/x-axis (\[.*\])/)[1]);
    const counts = JSON.parse(bars.match(/bar (\[.*\])/)[1]);
    const s = p.summary;
    assert.equal(labels[i], `${p.effort} ${names[p.model]} · ${s.bugsDetected}/${s.bugsEvaluated} · ${Number((s.medianElapsedMs / 1000).toFixed(2))}s`);
    assert.equal(counts[i], reportCount(p));
  });
}

test('all 16 table rows match the frozen counts, denominators, medians and sample sizes', () => {
  const rows = section.split('\n').filter(line=>line.startsWith('| gpt-'));
  assert.equal(rows.length, 16);
  for (const p of profiles) {
    const {model, effort, summary:s} = p;
    const row = [model,effort,reportCount(p),`${s.bugsDetected}/${s.bugsEvaluated}`,`${s.bugsSupported}/${s.bugsEvaluated}`,
      `${s.controlsFlagged}/${s.controlsEvaluated}`,`${Number((s.medianElapsedMs/1000).toFixed(2))} (n=${s.timed})`,
      `${s.medianTokens.toLocaleString('en-US')} (n=${s.metered})`];
    assert.ok(rows.includes(`| ${row.join(' | ')} |`),`${model} ${effort}`);
  }
});

test('preserve both fragment names, suite boundaries, account limitation and source links', () => {
  for (const id of ['model-and-effort-comparison','model-comparison']) assert.ok(readme.includes(`name="${id}"`));
  for (const text of ['Median reported tokens','Luna 6.2','lost-update-clean','evals/benchmark/results.json','evals/benchmark/sol-6.2/results.json',
    'evals/benchmark/report.md','lifecycle-eight-repository-histories','evals/no-ai-slop/README.md']) assert.ok(section.includes(text),text);
  assert.doesNotMatch(section, /<img|!\[|false positives|measured costs/i);
});
