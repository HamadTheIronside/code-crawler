import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { digest } from '../../evals/benchmark/freeze.mjs';
import { publicHistory } from '../../evals/benchmark/history-summary.mjs';
import { cellDir, publicSnapshot } from '../../evals/benchmark/summary.mjs';
import { score, scorerVersion } from '../../evals/score.ts';
import { automatedTable, benchmarkInputs, matchedTable, snapshotReport, trialOutcome } from './benchmark-data.mjs';

// Exercise the real rescore -> public export -> site pipeline. All receipts
// here are test inputs, local to this test. Never write into a publication path.
test('unverified and pending first attempts survive export without promoting a retry', t => {
  const dir = mkdtempSync(join(tmpdir(), 'site-export-contract-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const profile = { id: 'example', model: 'test-model', provider: 'test-provider',
    requestedEffort: 'high', effort: 'high', status: 'supported' };
  const build = { revision: 'contract-test', crawler: 'test-build', promptVersion: 'test-prompt',
    scorerVersion, corpusVersion: 'test-corpus', tools: { git: 'git', node: process.version, typescript: 'test-ts' } };
  const cases = [];
  function fixture(id, pair, kind) {
    const raw = readFileSync(new URL(`../../evals/cases/${id}/case.json`, import.meta.url));
    const label = JSON.parse(raw);
    cases.push({ id, pair, kind, expected: label.issues.length, revision: 'test-input',
      labelVersion: label.labelVersion, labelDigest: digest(raw) });
    return label;
  }
  const label = fixture('lock-cleanup', 'lock-cleanup', 'bug');
  const control = fixture('lock-cleanup-clean', 'lock-cleanup', 'control');
  fixture('pagination', 'pagination', 'bug');
  const paginationControl = fixture('pagination-clean', 'pagination', 'control');
  function record(id, n, label, findings, effort, elapsedMs, tokens) {
    const turn = { ...profile, effort, responseModel: null, tokens };
    const row = { ...build, build: build.crawler, revision: 'test-input', caseId: id,
      profile, label, toolVersions: build.tools, contractTest: { status: 0 }, findings, sources: {},
      run: { check: 'pi-review', revision: 'test-input', examined: label.requiredReads.map(path => ({ path })),
        status: 'completed', agent: { elapsedMs, turns: [turn] } } };
    row.score = score({ ...label, check: 'pi-review' }, row);
    const location = join(cellDir(dir, profile, id), String(n));
    mkdirSync(location, { recursive: true });
    writeFileSync(join(location, 'record.json'), JSON.stringify(row));
  }
  const issue = label.issues[0];
  const candidate = { key: 'local-only-key', summary: 'Check export', tags: [], evidence: [],
    claim: { kind: 'lock-leak', subject: issue.claim.subject, actual: 'Unclear whether the lock remains active when write rejects.' } };
  record('lock-cleanup', 1, label, [candidate], 'high', 5000, 1000);
  record('lock-cleanup-clean', 1, control, [], 'low', 2000, 500);
  record('lock-cleanup-clean', 2, control, [], 'high', 4000, 800);
  record('pagination-clean', 1, paginationControl, [], 'high', 900, null);
  const exported = publicSnapshot({ schemaVersion: 2, cases, profiles: [profile], build }, dir);
  assert.ok(!JSON.stringify(exported).includes('local-only-key'));
  const report = snapshotReport(JSON.parse(JSON.stringify(exported)));
  const [s] = report.settings;
  assert.deepEqual(s.trials.map(t => t.status), ['pending', 'unverified', 'unrun', 'completed']);
  const [pending, unverified] = s.trials;
  assert.match(trialOutcome(pending), /Pending adjudication/);
  assert.equal(trialOutcome(unverified), 'unverified (route-not-confirmed)');
  assert.deepEqual(unverified.history.map(a => a.status), ['unverified', 'completed']);
  assert.equal(unverified.flagged, null);
  assert.equal(s.retries, 1);
  assert.equal(s.summary.workerCompleted, 3);
  assert.equal(s.summary.confirmedMisses, 0);
  assert.equal(s.summary.pendingIssues, 1);
  assert.deepEqual(report.commonCases, ['pagination-clean']);
  assert.deepEqual(matchedTable(report).rows[0].slice(1), ['—', '—', '0/1']);
  assert.deepEqual(automatedTable(report).rows[0].slice(1), ['0/2', '0/2', '0/2', '1/2', '0/2']);
  assert.deepEqual(s.own.time, { n: 1, value: 900 });
  assert.deepEqual(s.own.usage, { n: 0, value: null });
});

test('publication requires all four exports and retains the complete original plans', t => {
  const dir = mkdtempSync(join(tmpdir(), 'site-cohort-contract-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const makeProfile = model => ({ id: `${model}-high`, model, provider: 'openai-codex',
    requestedEffort: 'high', effort: 'high', status: 'supported' });
  const build = { revision: 'original-test', crawler: 'same-worker', tools: { pi: 'test' },
    promptVersion: 'same-prompt', scorerDigest: 'same-scorer', scorerVersion: '5', corpusVersion: 'same-corpus' };
  const plan = { schemaVersion: 2, build, cases: [
    { id: 'a', pair: 'pair', kind: 'bug', expected: 1, revision: 'same-source', labelDigest: 'same-label', labelVersion: '1' },
  ], profiles: ['gpt-6.2-astra', 'gpt-6.1-sol'].map(makeProfile) };
  const original = publicSnapshot(plan, dir);
  const replacementPlan = { ...plan, build: { ...build, revision: 'new-wrapper' }, profiles: [makeProfile('gpt-6.2-sol')] };
  const replacement = publicSnapshot(replacementPlan, dir);
  const historyPlan = cohort => ({ revision: cohort.build.revision, build: cohort.build, profiles: cohort.profiles,
    fingerprint: 'same-history', scorerVersion: 'history-scorer', corpusVersion: 'history-corpus', scenarios: [{ id: 'idle' }] });
  const firstHistoryPlan = historyPlan(plan);
  const newHistoryPlan = historyPlan(replacementPlan);
  const firstHistory = publicHistory(firstHistoryPlan, dir, firstHistoryPlan);
  const newHistory = publicHistory(newHistoryPlan, dir, newHistoryPlan);
  const cap = profiles => ({ schemaVersion: 1, provider: 'openai-codex', probes: profiles });
  const files = {
    'evals/benchmark/capabilities.json': cap(original.profiles),
    'evals/benchmark/sol-6.2/capabilities.json': cap(replacement.profiles),
  };
  const read = (exports = {}) => benchmarkInputs(key => exports[key] ?? files[key] ?? null);
  const exports = {
    'evals/benchmark/results.json': original,
    'evals/benchmark/lifecycle.json': firstHistory,
    'evals/benchmark/sol-6.2/results.json': replacement,
    'evals/benchmark/sol-6.2/lifecycle.json': newHistory,
  };
  assert.equal(read().report, null);
  assert.equal(read().lifecycle.live, null);
  assert.deepEqual(read().capabilities.exact.map(s => s.model), ['gpt-6.2-astra', 'gpt-6.2-sol']);
  assert.throws(() => read(exports), /attestation/);
  const planDigest = p => digest(JSON.stringify(p, null, 2) + '\n');
  files['evals/benchmark/sol-6.2/equivalence.json'] = {
    schemaVersion: 1, verified: true, kind: 'replacement-cohort',
    supersededModels: ['gpt-6.1-sol'], activeModels: ['gpt-6.2-astra', 'gpt-6.2-sol'],
    replacementProfiles: replacement.profiles.map(p => p.id),
    snapshot: { ...build, originalRevision: plan.build.revision, replacementRevision: replacementPlan.build.revision,
      originalPlanDigest: planDigest(plan), replacementPlanDigest: planDigest(replacementPlan),
      cases: plan.cases.length, caseManifestDigest: digest(JSON.stringify(plan.cases)) },
    history: { ...firstHistoryPlan, originalRevision: firstHistoryPlan.revision, replacementRevision: newHistoryPlan.revision,
      originalPlanDigest: planDigest(firstHistoryPlan), replacementPlanDigest: planDigest(newHistoryPlan), scenarios: ['idle'] },
  };
  const ready = read(exports);
  assert.deepEqual(ready.report.settings.map(s => s.model), ['gpt-6.2-astra', 'gpt-6.2-sol']);
  assert.deepEqual(ready.supersededReport.settings.map(s => s.model), ['gpt-6.1-sol']);
  assert.deepEqual(ready.lifecycle.live.profiles.map(s => s.model), ['gpt-6.2-astra', 'gpt-6.2-sol']);
  assert.deepEqual(ready.lifecycle.superseded.profiles.map(s => s.model), ['gpt-6.1-sol']);
  assert.equal(ready.report.measured.length, 0);

  const entries = Object.entries(exports);
  for (let mask = 1; mask < 2 ** entries.length - 1; mask++) {
    const subset = Object.fromEntries(entries.filter((_, i) => mask & (1 << i)));
    assert.throws(() => read(subset), /Incomplete benchmark release/, `Partial inputs: ${Object.keys(subset)}`);
  }
  for (const [path, original] of entries.slice(0, 2)) {
    const filtered = { ...original, profiles: original.profiles.filter(p => p.model !== 'gpt-6.1-sol') };
    assert.throws(() => read({ ...exports, [path]: filtered }), /original snapshot plan fingerprint mismatch|original history export must include all pinned profiles/);
  }
  const changed = { ...replacement, cases: [{ ...plan.cases[0], revision: 'different-source' }] };
  assert.throws(() => read({ ...exports, 'evals/benchmark/sol-6.2/results.json': changed }), /plan fingerprint mismatch/);
});
