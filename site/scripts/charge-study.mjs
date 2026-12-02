// Reproduce the historical chart from public synthetic observations only.
// Run with the crawler's root npm dependencies installed, not in the Pages build.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { registerHooks } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = new URL('../../', import.meta.url);
const file = (path) => new URL(path, root);
const read = (path) => readFileSync(file(path), 'utf8');
// Read the v4 scorer and its project TS imports from the same Git tree, even
// after the live suite changes. Node still resolves npm packages normally.
const revision = 'd3242d9a68e8490f385c2c80c45eb0496a38289d';
const hook = registerHooks({
  load(url, context, next) {
    const path = url.startsWith(root.href) && url.slice(root.href.length);
    if (path && /^(evals|packages)\/.*\.ts$/.test(path)) {
      return { format: 'module-typescript', shortCircuit: true,
        source: execFileSync('git', ['show', `${revision}:${path}`], { cwd: fileURLToPath(root), encoding: 'utf8' }) };
    }
    return next(url, context);
  },
});
const { score, scorerVersion } = await import('../../evals/score.ts');
hook.deregister();
const records = (side) => read(`evals/history/${side}.jsonl`).trim().split('\n').map(JSON.parse);
const before = records('red');
const after = records('green');
assert.equal(scorerVersion, '4', 'Revisit the study before changing its scoring methodology.');
const cases = ['fee-clean', 'fee-policy', 'named-charge', 'named-clean'];

function measure(rows, checkVersion) {
  const result = { version: checkVersion, grounded: 0, expected: 0, quiet: 0, controls: 0 };
  assert.deepEqual(rows.map(row => row.caseId).sort(), cases);
  for (const row of rows) {
    const baseline = before.find(old => old.caseId === row.caseId);
    assert.equal(row.revision, baseline.revision);
    assert.deepEqual(row.label, baseline.label);
    assert.equal(row.label.labelVersion, '1');
    assert.equal(row.label.check, 'documented-charge');
    assert.equal(row.run.checkVersion, checkVersion);
    assert.equal(row.model, null);
    const measured = score(row.label, row);
    assert.equal(measured.incomplete, false);
    if (row.label.issues.length) {
      result.expected += row.label.issues.length;
      result.grounded += measured.grounded.length;
    } else {
      result.controls++;
      if (row.findings.length === 0) result.quiet++;
    }
  }
  return result;
}

const samples = [measure(before, '1.0.0'), measure(after, '1.1.0')];
const [old, revised] = samples;
const caption = `Grounded findings rose from ${old.grounded}/${old.expected} to ${revised.grounded}/${revised.expected} labeled bugs. Both versions returned no findings on ${old.quiet}/${old.controls} clean controls.`;
assert.equal(old.controls, revised.controls);
assert.equal(old.quiet, revised.quiet);
const bars = samples.map(({ version, grounded, expected, quiet, controls }, i) => {
  const y = 124 + i * 118;
  return `  <text x="24" y="${y}" font-size="21">v${version}</text>
  <text x="422" y="${y}" text-anchor="end" font-size="21" font-weight="700">${grounded} of ${expected}</text>
  <rect x="24" y="${y + 10}" width="398" height="14" rx="3" fill="#dbe5e1"/>
  <rect x="24" y="${y + 10}" width="${398 * grounded / expected}" height="14" rx="3" fill="${i === 0 ? '#506168' : '#006451'}"/>
  <text x="24" y="${y + 52}" fill="#405650" font-size="17">Clean controls without findings: ${quiet} of ${controls}</text>`;
}).join('\n');
const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="446" height="316" viewBox="0 0 446 316" role="img" aria-labelledby="title description" font-family="system-ui, sans-serif" fill="#1c272c">
  <title id="title">Grounded findings on matched fixtures</title>
  <desc id="description">${caption}</desc>
  <rect width="446" height="316" rx="12" fill="#f4f6f7"/>
  <text x="24" y="46" font-size="25" font-weight="700">Grounded findings</text>
  <text x="24" y="74" font-size="17" fill="#405650">documented-charge · two labeled bugs</text>
${bars}
</svg>
`;
const generated = {
  'site/public/charge-comparison.svg': svg,
  'site/src/data/charge-study.json': JSON.stringify({ scorerVersion, samples, caption }, null, 2) + '\n',
};
const readme = read('README.md');
const start = '<!-- charge-study -->';
const end = '<!-- /charge-study -->';
assert.ok(readme.includes(start) && readme.includes(end));
generated['README.md'] = readme.replace(new RegExp(`${start}[^]*?${end}`), `${start}\n${caption}\n${end}`);
for (const [path, content] of Object.entries(generated)) {
  if (process.argv.includes('--check')) assert.equal(read(path), content, `${path} is out of sync`);
  else writeFileSync(file(path), content);
}
