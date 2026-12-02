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

test('frozen control: 413 accepted entries across 544 unique completed first inspections', () => {
  assert.equal(rows.length, 16);
  for (const p of rows) {
    assert.equal(p.trials.length, 34);
    assert.equal(new Set(p.trials.map(t => t.caseId)).size, 34);
    assert.ok(p.trials.every(t => t.status === 'completed' && Number.isSafeInteger(t.findings) && t.findings >= 0));
  }
  assert.equal(rows.reduce((n, p) => n + reportCount(p), 0), 413);
});

test('one visible combined chart, with a single linear axis for accepted reports', () => {
  const visible = section.replace(/<details\b[\s\S]*?<\/details>/gi, '');
  assert.equal([...visible.matchAll(/```mermaid\n/g)].length, 1);
  assert.equal(blocks.length, 1);
  assert.match(blocks[0], /xychart-beta horizontal\n/);
  assert.match(blocks[0], /y-axis "Accepted reports" 0 --> 37\n/);
  assert.match(blocks[0], /showDataLabel: true/);
  assert.equal(blocks[0].match(/^\s+(bar|line) \[/gm).length, 1);
  assert.equal(JSON.parse(blocks[0].match(/x-axis (\[.*\])/)[1]).length, rows.length);
  assert.equal(JSON.parse(blocks[0].match(/bar (\[.*\])/)[1]).length, rows.length);
});

for (const [i, p] of rows.entries()) {
  test(`combined chart: ${p.model} ${p.effort} reports, detected fraction and median seconds`, () => {
    const labels = JSON.parse(blocks[0].match(/x-axis (\[.*\])/)[1]);
    const counts = JSON.parse(blocks[0].match(/bar (\[.*\])/)[1]);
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
