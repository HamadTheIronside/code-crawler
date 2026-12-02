import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { benchmarkInputs, liveLifecycleCaption, seconds } from './benchmark-data.mjs';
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

function quadrantChart(rows, maxSeconds, bugs) {
  // Mermaid accepts only integer radii. Use hundredths for every SVG length
  // so rounding a radius doesn't collapse adjacent report counts.
  const scale = 100;
  const layout = {
    // Keep the 363 × 363 data area; leave room for the name at the right edge.
    chartWidth: 494, chartHeight: 528, quadrantPadding: 54,
    titleFontSize: 18, titlePadding: 8, xAxisLabelFontSize: 15, xAxisLabelPadding: 4,
    yAxisLabelFontSize: 15, yAxisLabelPadding: 4, pointLabelFontSize: 16.75, pointTextPadding: 7,
    quadrantInternalBorderStrokeWidth: 0.7, quadrantExternalBorderStrokeWidth: 1,
  };
  const points = rows.map(({ model, effort, matched }) => {
    assert.ok(matched.time.n, `No median inspection time to plot for ${model} ${effort}`);
    const { name, color } = models.find(m => m.id === model);
    const x = matched.time.value / (maxSeconds * 1000);
    const y = matched.detected / bugs;
    const radius = Math.round(scale * Math.sqrt(matched.reports));
    return `    "${name} · ${effort}": [${x}, ${y}] radius: ${radius}, color: ${color}`;
  });
  return ['```mermaid', '---', 'config:', '  quadrantChart:',
    ...Object.entries(layout).map(([key, value]) => `    ${key}: ${value * scale}`),
    '    xAxisPosition: bottom', '---', 'quadrantChart', '    title Speed and bug detection',
    '    accTitle: Speed and bug detection by model and effort',
    `    accDescr: Each circle is labeled with its model, version and effort. Left is faster, up means more of ${bugs} bugs detected, and area shows accepted report count. Color identifies the model. Where names overlap, read the named settings and median seconds immediately below.`,
    '    x-axis Faster --> Slower', '    y-axis Fewer bugs --> More bugs',
    ...points, '```'].join('\n');
}

function quadrantReadingAid(rows) {
  const fastestFirst = rows.toSorted((a, b) => a.matched.time.value - b.matched.time.value);
  const byHits = Object.groupBy(fastestFirst, p => p.matched.detected);
  return Object.entries(byHits).sort(([a], [b]) => Number(b) - Number(a)).map(([hits, settings]) => {
    const labels = settings.map(({ model, effort, matched }) =>
      `${models.find(m => m.id === model).name} · ${effort} (${seconds(matched.time.value)} s)`);
    return `- **${hits}/${settings[0].matched.bugs}:** ${labels.join('; ')}.`;
  }).join('\n');
}

function comparisonChart(rows) {
  const labels = rows.map(({ model, effort, matched }) => {
    const name = models.find(m => m.id === model).short;
    const time = matched.time.n ? `${seconds(matched.time.value)}s` : 'time unknown';
    return `"${effort} ${name} · ${matched.detected}/${matched.bugs} · ${time}"`;
  });
  const counts = rows.map(p => p.matched.reports);
  return ['```mermaid', '---', 'config:', '  xyChart:', '    width: 410',
    `    height: ${100 + rows.length * 28}`, '    showDataLabel: true', '---',
    'xychart-beta horizontal', '    title "Findings by setting"', `    x-axis [${labels.join(', ')}]`,
    `    y-axis "Accepted reports" 0 --> ${Math.max(1, ...counts)}`, `    bar [${counts.join(', ')}]`, '```'].join('\n');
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
  const totalReports = view.rows.reduce((total, p) => total + p.matched.reports, 0);
  const bugs = report.commonBugs;
  const maxSeconds = Math.max(5, 5 * Math.ceil(Math.max(...view.rows.map(p => p.matched.time.value)) / 5000));
  output.push('### Quadrant plot', view.intro,
    `**Left is faster; up finds more seeded bugs.** The axes run linearly from 0–${maxSeconds} seconds per inspection (median) and 0–${bugs} seeded bugs detected. The center lines mark ${maxSeconds / 2} seconds and ${bugs / 2} bugs, the midpoints of the scales. Bigger circles mean more accepted reports across the ${report.commonCases.length} first inspections, not necessarily more correct findings.`,
    '**Circle colors:** blue for Astra 6.2, orange for Terra 6.1, teal for Sol 6.2. Each circle also carries its model name and effort.',
    quadrantChart(view.rows, maxSeconds, bugs),
    '**Where labels overlap:** Read each line below from fastest to slowest at the same detection count. The circles themselves also overlap among the three Terra settings at 9 hits and between the two Astra settings at 6 hits.',
    quadrantReadingAid(view.rows),
    'Only Terra measured `none` (Pi `off`). [See the report count for each setting](#exact-values). Mermaid draws integer radii, so the plot uses `round(100 × √reports)` in hundredth-size units.',
    '### Exact values',
    `**Read each row:** effort and model · seeded bugs detected out of ${report.commonBugs} · median seconds per inspection. **Bar length:** accepted finding entries across the ${report.commonCases.length} inspections. A finding can recur on multiple revisions; the ${totalReports} entries are not ${totalReports} distinct bugs.`,
    comparisonChart(view.rows), `**${view.top}** ${view.contrast}`,
    `### Exact results for all ${view.rows.length} settings`, table(view.table), interpretation,
    `${view.missing} ${effortNote}`, view.historical, availability,
    `Snapshot data: [Astra and Terra](evals/benchmark/results.json) · [Sol 6.2](evals/benchmark/sol-6.2/results.json) · [Scoring method](${methods}) · [Replay commands](${source}2430e2b827d474066fd1d5afa26de89eb20d6129/evals/benchmark/report.md).`);
} else {
  output.push('No shared, scored bug/control pairs are available in this checkout.');
}
if (lifecycle.live) output.push(`**Separate suites**\n\n- [Commit histories](${methods}#lifecycle-eight-repository-histories): ${lifecycle.live.history.scenarios.length} scenarios × ${lifecycle.live.profiles.length} settings. ${liveLifecycleCaption(lifecycle.live)}\n- [No AI Slop](${source}68ea3a9e7c865bd41881107c25e9adbec9488e3a/evals/no-ai-slop/README.md): ${writingStudy}`);
const old = readFileSync(readme, 'utf8');
const marker = /<!-- snapshot-matrix -->[\s\S]*?<!-- \/snapshot-matrix -->/;
assert.ok(marker.test(old), 'Missing benchmark block in README');
update(readme, old.replace(marker, () => `<!-- snapshot-matrix -->\n${output.join('\n\n')}\n<!-- /snapshot-matrix -->`));
