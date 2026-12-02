import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

// Presentation-only proof against the published summaries, independent of the
// renderer. No new crawler trials. Before revision: d1cbb3f.
const read = path => readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8');
const readme = read('README.md');
const section = readme.split('<!-- snapshot-matrix -->')[1].split('<!-- /snapshot-matrix -->')[0];
const blocks = [...section.matchAll(/```mermaid\n([\s\S]*?)\n```/g)].map(match => match[1]);
const profiles = ['evals/benchmark/results.json', 'evals/benchmark/sol-6.2/results.json']
  .flatMap(file => JSON.parse(read(file)).profiles).filter(p => p.model !== 'gpt-6.1-sol');
const order = ['none','low','medium','high','xhigh','max'];

test('both native figures compare all 16 settings together, outside collapsed details', () => {
  const visible = section.replace(/<details\b[\s\S]*?<\/details>/gi, '');
  assert.equal([...visible.matchAll(/```mermaid\n/g)].length, 2, 'two default-visible head-to-head figures');
  assert.equal(blocks.length, 2);
  assert.equal(profiles.length, 16);
  const names = {'gpt-6.2-astra':'Astra', 'gpt-6.1-terra':'Terra', 'gpt-6.2-sol':'Sol'};
  const rows = order.flatMap(e => Object.keys(names).flatMap(model => profiles.filter(p => p.effort === e && p.model === model)));
  const labels = rows.map(p => `"${p.effort} · ${names[p.model]}"`);
  assert.equal(new Set(labels).size,16);
  for (const [index,axis,values] of [
    [0,'"Bugs found (of 17)" 0 --> 17',rows.map(p=>p.summary.bugsDetected)],
    [1,'"Median seconds" 0 --> 75',rows.map(p=>Number((p.summary.medianElapsedMs/1000).toFixed(2)))],
  ]) {
    const block = blocks[index];
    assert.ok(block.includes('xychart-beta horizontal\n'));
    assert.ok(block.includes(`x-axis [${labels.join(', ')}]`));
    assert.ok(block.includes(`y-axis ${axis}`));
    assert.ok(block.includes(`bar [${values.join(', ')}]`));
    assert.equal(block.match(/^\s+(bar|line) \[/gm).length,1);
  }
});

test('all 16 table rows match the frozen counts, denominators, medians and sample sizes', () => {
  const rows = section.split('\n').filter(line=>line.startsWith('| gpt-'));
  assert.equal(rows.length, 16);
  for (const {model,effort,summary:s} of profiles) {
    const row = [model,effort,`${s.bugsDetected}/${s.bugsEvaluated}`,`${s.bugsSupported}/${s.bugsEvaluated}`,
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
