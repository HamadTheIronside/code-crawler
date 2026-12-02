import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { benchmarkInputs, liveLifecycleCaption, seconds, tokens } from './benchmark-data.mjs';
import { snapshotView, interpretation, availability, effortNote, writingStudy, models } from './snapshot-view.mjs';

const root = new URL('../../', import.meta.url);
const readme = new URL('README.md', root);
const asset = new URL('site/public/profile-comparison.svg', root);
const checking = process.argv.includes('--check');
const xml = value => String(value).replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');
const cell = value => String(value).replaceAll('|', '\\|').replaceAll('\n', ' ');
const table = ({ columns, rows }) => [
  columns, columns.map(() => '---'), ...rows,
].map(row => `| ${row.map(cell).join(' | ')} |`).join('\n');

function update(path, content) {
  if (checking) assert.equal(readFileSync(path, 'utf8'), content, `Rebuild ${path.pathname} with node site/scripts/profile-chart.mjs`);
  else writeFileSync(path, content);
}

function chart(report) {
  const width = 448, left = 96, barWidth = 210;
  const lines = [
    '<text x="20" y="34" font-size="21" font-weight="700">Same labeled bugs, first attempt</text>',
    `<text x="20" y="61">Out of ${report.commonBugs} labeled ${report.commonBugs === 1 ? 'bug' : 'bugs'} in the shared cases</text>`,
    '<rect x="20" y="81" width="13" height="13" fill="#006451"/><text x="40" y="93">Strictly supported</text>',
    '<rect x="207" y="81" width="13" height="13" fill="#82ac9a"/><text x="227" y="93">Detected, not strict</text>',
  ];
  let y = 112;
  // Keep the operator's presentation order. The chart is not a ranking.
  for (const [model, settings] of Object.entries(Object.groupBy(report.measured, s => s.model))) {
    y += 30;
    lines.push(`<text x="20" y="${y}" font-weight="700">${xml(model)}</text>`,
      `<text x="428" y="${y}" text-anchor="end" font-size="14">strict / detected</text>`);
    for (const s of settings) {
      y += 32;
      const { detected, supported, bugs } = s.matched;
      const length = n => Number((barWidth * n / bugs).toFixed(2));
      lines.push(`<text x="20" y="${y}">${xml(s.effort)}</text>`,
        `<rect x="${left}" y="${y - 11}" width="${barWidth}" height="12" rx="2" fill="#dbe5e1"/>`,
        `<rect x="${left}" y="${y - 11}" width="${length(detected)}" height="12" rx="2" fill="#82ac9a"/>`,
        `<rect x="${left}" y="${y - 11}" width="${length(supported)}" height="12" rx="2" fill="#006451"/>`,
        `<text x="428" y="${y}" text-anchor="end" font-weight="600">${supported} / ${detected}</text>`);
    }
    y += 12;
  }
  const height = y + 12;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}" role="img" aria-labelledby="title description" font-family="system-ui, sans-serif" font-size="16" fill="#1c272c">
  <title id="title">Detected and strictly supported issues by model and effort</title>
  <desc id="description">Each row uses the same ${report.commonBugs} labeled bugs. A strictly supported finding is also a detection. The numeric table includes control flags and first-attempt coverage.</desc>
  <rect width="100%" height="100%" rx="12" fill="#f4f6f7"/>
  ${lines.join('\n  ')}
</svg>
`;
}

function xy(title, efforts, axis, max, mark, values) {
  return ['```mermaid', 'xychart-beta', `    title "${title}"`,
    `    x-axis [${efforts.join(', ')}]`, `    y-axis "${axis}" 0 --> ${max}`,
    `    ${mark} [${values.join(', ')}]`, '```'].join('\n');
}

function modelCharts(model, rows, timeMax) {
  const efforts = rows.map(r => r.effort);
  const { bugs } = rows[0].matched;
  const found = xy(`${model.name}: bugs found by effort`, efforts, `Bugs found (of ${bugs})`, bugs,
    'bar', rows.map(r => r.matched.detected));
  const timed = rows.filter(r => r.matched.time.n);
  const time = timed.length ? xy(`${model.name}: inspection time by effort`, timed.map(r=>r.effort),
    'Median seconds', timeMax, 'line', timed.map(r=>Number((r.matched.time.value/1000).toFixed(2))))
    : 'No elapsed times were reported for this model.';
  const low = rows.find(r => r.effort === 'low')?.matched;
  const max = rows.find(r => r.effort === 'max')?.matched;
  const change = low && max ? `From low to max, median wall-clock time went from ${seconds(low.time.value)} to ${seconds(max.time.value)} seconds; median reported tokens went from ${tokens(low.usage.value)} to ${tokens(max.usage.value)}.`
    : '';
  return [found, time, change].filter(Boolean).join('\n\n');
}

const { report, lifecycle } = benchmarkInputs();
const output = [];
if (report && report.measured.length && report.commonBugs > 0) {
  update(asset, chart(report));
} else {
  assert.ok(!existsSync(asset), 'A chart exists without matching measurements; inspect the public report before publishing.');
}
const view = snapshotView(report);
const source = 'https://github.com/HamadTheIronside/code-crawler/blob/';
const methods = 'https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/';
if (view) {
  output.push(view.intro, `**${view.top}** ${view.contrast}`, interpretation,
    'Each model has two charts: bars count detections on the same bugs; the line shows median wall-clock seconds per inspection. Axes use the same scales across models. Only Terra measured `none` (Pi `off`).');
  const timed = view.rows.filter(r => r.matched.time.n);
  const timeMax = Math.max(10, Math.ceil(Math.max(...timed.map(r => r.matched.time.value))/10000)*10);
  for (const model of models) {
    const rows = view.rows.filter(r => r.model === model.id);
    if (!rows.length) continue;
    const charts = modelCharts(model, rows, timeMax);
    output.push(model.id === 'gpt-6.1-terra' ? charts :
      `<details><summary>${model.name}: detections and inspection time</summary>\n\n${charts}\n\n</details>`);
  }
  output.push(`### Exact results for all ${view.rows.length} settings`, table(view.table),
    `${view.missing} ${effortNote}`, view.historical, availability,
    `[Per-case evidence and scoring method](${methods}) · [Frozen exports and replay commands](${source}2430e2b827d474066fd1d5afa26de89eb20d6129/evals/benchmark/report.md).`);
} else {
  output.push('No shared, scored bug/control pairs are available in this checkout.');
}
if (lifecycle.live) output.push(`**Separate suites**\n\n- [Commit histories](${methods}#lifecycle-eight-repository-histories): ${lifecycle.live.history.scenarios.length} scenarios × ${lifecycle.live.profiles.length} settings. ${liveLifecycleCaption(lifecycle.live)}\n- [No AI Slop](${source}68ea3a9e7c865bd41881107c25e9adbec9488e3a/evals/no-ai-slop/README.md): ${writingStudy}`);
const old = readFileSync(readme, 'utf8');
const marker = /<!-- snapshot-matrix -->[\s\S]*?<!-- \/snapshot-matrix -->/;
assert.ok(marker.test(old), 'Missing benchmark block in README');
update(readme, old.replace(marker, () => `<!-- snapshot-matrix -->\n${output.join('\n\n')}\n<!-- /snapshot-matrix -->`));
