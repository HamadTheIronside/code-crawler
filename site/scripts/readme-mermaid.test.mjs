import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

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

test('default-visible quadrant overview precedes the exact-value chart, with a key and honest scales', () => {
  const visible = section.replace(/<details\b[\s\S]*?<\/details>/gi, '');
  assert.deepEqual([...visible.matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map(m => m[1]), [quadrant, bars]);
  assert.equal(blocks.length, 2);
  assert.match(visible, /### Quadrant plot\n/);
  assert.match(visible, /0–75 seconds/);
  assert.match(visible, /0–17 seeded bugs/);
  assert.match(visible, /37\.5 seconds and 8\.5 bugs/);
  for (const [prefix, model] of [['A','Astra 6.2'],['T','Terra 6.1'],['S','Sol 6.2']]) {
    assert.ok(visible.includes(`${prefix} = ${model}`));
  }
  order.forEach((effort, i) => assert.ok(visible.includes(`${i} = ${effort}`)));
  assert.ok(visible.includes('overlap') && visible.includes('#exact-values'));
  assert.equal(quadrant.match(/: \[[^\]]+\] radius: \d+/g).length, rows.length);
  const config = Object.fromEntries([...quadrant.matchAll(/^    (\w+): (\d+)$/gm)].map(([, key, n]) => [key, Number(n)]));
  const plotWidth = config.chartWidth - 2*config.quadrantPadding - config.yAxisLabelFontSize - 2*config.yAxisLabelPadding;
  const plotHeight = config.chartHeight - 2*config.quadrantPadding - config.xAxisLabelFontSize - 2*config.xAxisLabelPadding - config.titleFontSize - 2*config.titlePadding;
  assert.ok(plotWidth > 0 && plotWidth === plotHeight, 'square normalized plotting area');
});

test('exact-value companion retains one linear axis for accepted reports', () => {
  assert.match(bars, /y-axis "Accepted reports" 0 --> 37\n/);
  assert.match(bars, /showDataLabel: true/);
  assert.equal(bars.match(/^\s+(bar|line) \[/gm).length,1);
  assert.equal(JSON.parse(bars.match(/x-axis (\[.*\])/)[1]).length, rows.length);
  assert.equal(JSON.parse(bars.match(/bar (\[.*\])/)[1]).length, rows.length);
});

for (const [i, p] of rows.entries()) {
  test(`quadrant: unshifted time and hits, area-scaled reports for ${p.model} ${p.effort}`, () => {
    const id = names[p.model][0] + order.indexOf(p.effort);
    const point = quadrant.match(new RegExp(`^    ${id}: \\[([\\d.]+), ([\\d.]+)\\] radius: (\\d+)$`, 'm'));
    assert.ok(point, `missing ${id}`);
    assert.ok(Math.abs(Number(point[1]) - p.summary.medianElapsedMs/75000) < 1e-12);
    assert.ok(Math.abs(Number(point[2]) - p.summary.bugsDetected/17) < 1e-12);
    assert.equal(Number(point[3]), Math.round(100*Math.sqrt(reportCount(p))));
    assert.ok(Math.abs((Number(point[3])/100)**2 / reportCount(p) - 1) < 0.0025);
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
  for (const text of ['17 distinct code bugs','17 matched clean revisions','544 snapshot inspections',
    '0/16','15/16','8 scenarios','128','13 writing-skill cases','208 candidate attempts','Median reported tokens','Luna 6.2',
    'evals/benchmark/report.md','lifecycle-eight-repository-histories','evals/no-ai-slop/README.md']) assert.ok(section.includes(text),text);
  assert.doesNotMatch(section, /<img|!\[|false positives|measured costs/i);
});
