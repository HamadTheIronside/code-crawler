import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import assert from 'node:assert/strict';
import { benchmarkInputs, matchedTable, coverageTable, ownTable, automatedTable, lifecycleCaption } from './benchmark-data.mjs';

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

const { report, capabilities: probes, missingReplacement, lifecycle } = benchmarkInputs();
const output = [];
if (report && report.measured.length && report.commonBugs > 0) {
  update(asset, chart(report));
  output.push('![Detected and strictly supported bugs by model and effort. The numeric table follows.](site/public/profile-comparison.svg)');
} else {
  assert.ok(!existsSync(asset), 'A chart exists without matching measurements; inspect the public report before publishing.');
}
if (report) {
  if (report.measured.length) {
    output.push(`First attempts on cases completed by all ${report.measured.length} measured settings: **${report.commonBugs} labeled bugs and ${report.commonControls} clean controls**. Strictly supported findings are a subset of detections; a control is flagged if any finding was reported.`,
      `<details><summary>Exact matched outcomes and control flags</summary>\n\n${table(matchedTable(report))}\n\n</details>`);
  } else {
    output.push('No first attempt has a completed, verified automatic verdict in this export.');
  }
  output.push(`<details><summary>Full coverage, pending claims and measured costs</summary>\n\n${table(coverageTable(report))}\n\n**All planned labels and controls.** Pending claims await adjudication. Pending, unobserved, incomplete and unverified cases count neither as confirmed misses nor as quiet controls.\n\n${table(automatedTable(report))}\n\n**Each setting’s scored first attempts.** Denominators may differ. Medians use known measurements only; n is the sample size.\n\n${table(ownTable(report))}\n\n</details>`);
} else {
  output.push('No reviewed snapshot measurements are included in this checkout. Capability probes are not case results.');
}
output.push('The active Sol series is `gpt-6.2-sol`. Earlier `gpt-6.1-sol` observations are superseded and excluded from active scores.' +
  (report && missingReplacement ? ' No equivalent Sol 6.2 quality export is included yet.' : ''));
output.push(`<details><summary>Which model and effort settings were available?</summary>\n\n${probes.exact.length} distinct selections returned a successful response on this Codex account. ${probes.aliases.length} additional probes mapped Pi’s \`minimal\` to an already counted \`low\`. The requests identify the outgoing model and effort; no independent server model ID was returned.\n\n${table(probes.table)}\n\n</details>`);
output.push(`**Separate lifecycle evidence:** ${lifecycleCaption(lifecycle.deterministic)} [Read the lifecycle results](https://hamadtheironside.github.io/code-crawler/docs/guides/benchmark/#lifecycle-eight-repository-histories).`);
const old = readFileSync(readme, 'utf8');
const marker = /<!-- snapshot-matrix -->[\s\S]*?<!-- \/snapshot-matrix -->/;
assert.ok(marker.test(old), 'Missing benchmark block in README');
update(readme, old.replace(marker, () => `<!-- snapshot-matrix -->\n${output.join('\n\n')}\n<!-- /snapshot-matrix -->`));
