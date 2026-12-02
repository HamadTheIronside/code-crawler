import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

// Only these public projections can feed the site. Never scan run directories:
// transcripts, oracle output, repository paths and credentials do not belong here.
const root = new URL('../../', import.meta.url);
export const snapshotPath = 'evals/benchmark/results.json';
export const capabilityPath = 'evals/benchmark/capabilities.json';
export const lifecyclePath = 'evals/lifecycle/results/deterministic.json';
const replacementDir = 'evals/benchmark/sol-6.2';
const originalLivePath = 'evals/benchmark/lifecycle.json';
const replacementSnapshotPath = `${replacementDir}/results.json`;
const replacementLivePath = `${replacementDir}/lifecycle.json`;
const statuses = ['completed', 'pending', 'incomplete', 'failed', 'unverified', 'unsupported', 'unrun'];

function optionalJson(path) {
  try {
    return JSON.parse(readFileSync(new URL(path, root), 'utf8'));
  } catch (error) {
    if (error.code === 'ENOENT') return null;
    throw error;
  }
}

export function lifecycleCaption(rows = optionalJson(lifecyclePath)) {
  const counts = Object.groupBy(rows, r => r.status);
  return `The deterministic worker finished ${rows.filter(r => r.completed).length}/${rows.length} scripted histories. ${counts.passed?.length ?? 0} passed, ${counts.failed?.length ?? 0} failed a lifecycle assertion, and ${counts.incomplete?.length ?? 0} had incomplete evidence.`;
}

function unique(items, key) {
  const map = new Map(items.map(item => [item[key], item]));
  assert.equal(map.size, items.length, `Duplicate ${key} in benchmark export`);
  return map;
}

function count(value) {
  return Number.isSafeInteger(value) && value >= 0;
}

function median(values) {
  const known = values.filter(v => v !== null).sort((a, b) => a - b);
  const mid = Math.floor(known.length / 2);
  return { n: known.length, value: known.length ? (known[mid] + known[(known.length - 1) - mid]) / 2 : null };
}

function outcomes(items) {
  const bugs = items.filter(t => t.kind === 'bug');
  const controls = items.filter(t => t.kind === 'control');
  return {
    completed: items.length,
    reports: items.reduce((total, t) => total + t.findings, 0),
    bugs: bugs.reduce((n, t) => n + t.expected, 0),
    detected: bugs.reduce((n, t) => n + t.detected, 0),
    supported: bugs.reduce((n, t) => n + t.supported, 0),
    controls: controls.length,
    flagged: controls.filter(t => t.flagged).length,
    time: median(items.map(t => t.elapsedMs)),
    usage: median(items.map(t => t.tokens)),
  };
}

function trialData(trial, definition) {
  assert.ok(statuses.includes(trial.status), `Unknown trial status for ${definition.id}`);
  assert.equal(trial.expected, definition.expected, `Different label for ${definition.id}`);
  assert.ok(count(trial.attempts));
  assert.equal(trial.attemptHistory.length, trial.attempts);
  if (trial.attempts) assert.equal(trial.status, trial.attemptHistory[0].status, 'First attempt was replaced');
  assert.ok(trial.elapsedMs === null || (Number.isFinite(trial.elapsedMs) && trial.elapsedMs >= 0));
  assert.ok(trial.tokens === null || count(trial.tokens));
  if (trial.status === 'completed') {
    assert.ok(trial.attempts > 0);
    assert.ok(count(trial.findings), `Missing or invalid accepted finding count for ${definition.id}`);
    if (definition.kind === 'bug') {
      assert.ok(count(trial.detected) && count(trial.supported));
      assert.ok(trial.supported <= trial.detected && trial.detected <= trial.expected);
    } else {
      assert.equal(typeof trial.flagged, 'boolean');
    }
  }
  // Whitelist the few fields used by the report. An incomplete attempt's
  // partial findings never enter a quality denominator, even if it cost time.
  return {
    id: definition.id, pair: definition.pair, kind: definition.kind, expected: definition.expected,
    status: trial.status, attempts: trial.attempts, reason: trial.reason ?? null,
    findings: trial.status === 'completed' ? trial.findings : null,
    detected: trial.status === 'completed' ? trial.detected : null,
    supported: trial.status === 'completed' ? trial.supported : null,
    flagged: trial.status === 'completed' ? trial.flagged : null,
    elapsedMs: trial.elapsedMs, tokens: trial.tokens, responseModel: trial.responseModel, observedEffort: trial.observedEffort,
    automated: trial.automated ?? null, workerCompleted: trial.workerCompleted === true,
    history: (trial.attemptHistory ?? []).map(a => ({
      status: a.status, elapsedMs: a.elapsedMs, tokens: a.tokens, reason: a.reason ?? null,
    })),
  };
}

export function snapshotReport(input) {
  if (input === null) return null;
  assert.equal(input.schemaVersion, 2, 'Unexpected public benchmark schema');
  const cases = unique(input.cases, 'id');
  const profiles = unique(input.profiles, 'id');
  const plannedBugs = input.cases.reduce((n, c) => n + c.expected, 0);
  const plannedControls = input.cases.filter(c => c.kind === 'control').length;
  assert.ok(input.build.revision && input.build.promptVersion && input.build.scorerVersion, 'Missing frozen build metadata');
  for (const c of cases.values()) {
    assert.ok(c.id && c.pair && c.revision && c.labelDigest && c.labelVersion, 'Missing pinned case metadata');
    assert.ok(c.kind === 'bug' ? count(c.expected) && c.expected > 0 : c.kind === 'control' && c.expected === 0);
  }
  const settings = Array.from(profiles.values(), p => {
    const raw = unique(p.trials, 'caseId');
    // The full manifest is the denominator, even for an unavailable setting.
    // Missing rows must be explicit in the runner's export, not guessed here.
    assert.deepEqual(new Set(raw.keys()), new Set(cases.keys()), `Incomplete case manifest for ${p.id}`);
    const trials = Array.from(cases.values(), c => trialData(raw.get(c.id), c));
    const completed = trials.filter(t => t.status === 'completed');
    assert.ok(p.status === 'supported' || completed.length === 0, 'Unverified setting has quality scores');
    const own = outcomes(completed);
    const automatic = trials.filter(t => t.status === 'pending' || t.status === 'completed').map(t => t.automated);
    const summary = {
      workerCompleted: trials.filter(t => t.workerCompleted).length, pending: trials.filter(t => t.status === 'pending').length,
      plannedBugs, plannedControls, automatedHits: automatic.reduce((n, a) => n + a.hits.length, 0),
      automatedGrounded: automatic.reduce((n, a) => n + a.grounded.length, 0),
      confirmedMisses: automatic.reduce((n, a) => n + a.missed.length, 0),
      pendingIssues: automatic.reduce((n, a) => n + new Set(a.pending.map(p => p.issueId)).size, 0),
      completed: own.completed, total: cases.size, bugsDetected: own.detected, bugsSupported: own.supported,
      bugsEvaluated: own.bugs, controlsFlagged: own.flagged, controlsEvaluated: own.controls,
      medianElapsedMs: own.time.value, timed: own.time.n, medianTokens: own.usage.value, metered: own.usage.n,
    };
    for (const [key, value] of Object.entries(summary)) assert.equal(p.summary[key], value, `${p.id}: inconsistent ${key}`);
    return {
      id: p.id, model: p.model, provider: p.provider, effort: p.effort,
      requestedEffort: p.requestedEffort ?? p.effort, responseModel: p.responseModel ?? null,
      status: p.status, reason: p.reason ?? null, trials, own, summary,
      coverage: Object.fromEntries(statuses.map(key => [key, trials.filter(t => t.status === key).length])),
      retries: trials.reduce((total, t) => total + Math.max(0, t.attempts - 1), 0),
    };
  });
  const measured = settings.filter(s => s.status === 'supported' && s.own.completed > 0);
  const completeSets = measured.map(s => new Set(s.trials.filter(t => t.status === 'completed').map(t => t.id)));
  const common = new Set([...cases.keys()].filter(id => completeSets.length && completeSets.every(set => set.has(id))));
  for (const s of measured) s.matched = outcomes(s.trials.filter(t => common.has(t.id)));
  const units = [...cases.values()].filter(c => common.has(c.id));
  return {
    build: input.build, cases: [...cases.values()], settings, measured,
    plannedBugs, plannedControls,
    commonBugs: units.filter(c => c.kind === 'bug').reduce((n, c) => n + c.expected, 0),
    commonControls: units.filter(c => c.kind === 'control').length,
    commonCases: [...common],
  };
}

const supersededModel = 'gpt-6.1-sol';
const activeOriginalModels = new Set(['gpt-6.2-astra', 'gpt-6.1-terra', 'gpt-6.2-terra']);
const digest = value => `sha256:${createHash('sha256').update(value).digest('hex')}`;

function checkPlan(input, phase, proof, side) {
  const plan = phase === 'history' ? input.history : {
    ...input, profiles: input.profiles.map(({ trials, summary, ...selection }) => selection),
  };
  assert.equal(phase === 'history' ? plan.revision : plan.build.revision, proof[`${side}Revision`]);
  // Both frozen runners store their plan in this exact (public, pretty JSON)
  // representation. Reject a missing setting or a switched capability file.
  assert.equal(digest(JSON.stringify(plan, null, 2) + '\n'), proof[`${side}PlanDigest`], `${side} ${phase} plan fingerprint mismatch`);
  if (phase === 'history') {
    assert.deepEqual(input.build, plan.build);
    assert.deepEqual(input.profiles.map(({ scenarios, ...selection }) => selection), plan.profiles,
      `${side} history export must include all pinned profiles in plan order`);
  }
}

// Keep both exports immutable. Only project the requested model versions; an
// unsupported/missing replacement cannot silently reactivate the old model.
function partition(original, replacement, equivalence, history = false) {
  const active = original.profiles.filter(p => activeOriginalModels.has(p.model));
  const superseded = original.profiles.filter(p => p.model === supersededModel);
  assert.equal(active.length + superseded.length, original.profiles.length, 'Unexpected model in original cohort');
  assert.deepEqual(equivalence.supersededModels, [supersededModel]);
  assert.deepEqual(new Set([...active.map(p => p.model), 'gpt-6.2-sol']), new Set(equivalence.activeModels));
  assert.deepEqual(replacement.profiles.map(p => p.id), equivalence.replacementProfiles);
  assert.equal(replacement.schemaVersion, original.schemaVersion);
  const phase = history ? 'history' : 'snapshot';
  const proof = equivalence[phase];
  checkPlan(original, phase, proof, 'original');
  checkPlan(replacement, phase, proof, 'replacement');
  for (const key of ['crawler', 'promptVersion', 'tools']) {
    assert.ok(original.build[key]);
    assert.deepEqual(original.build[key], replacement.build[key], `Sol 6.2 changed ${key}`);
    assert.deepEqual(original.build[key], equivalence.snapshot[key]);
  }
  if (history) {
    for (const key of ['fingerprint', 'corpusVersion', 'scorerVersion', 'scenarios']) {
      assert.ok(original.history[key]);
      assert.deepEqual(original.history[key], replacement.history[key], `Sol 6.2 changed history ${key}`);
      assert.deepEqual(key === 'scenarios' ? original.history.scenarios.map(s => s.id) : original.history[key], proof[key]);
    }
  } else {
    for (const key of ['corpusVersion', 'scorerVersion', 'scorerDigest']) {
      assert.ok(original.build[key]);
      assert.equal(original.build[key], replacement.build[key], `Sol 6.2 changed snapshot ${key}`);
    }
    assert.deepEqual(original.cases, replacement.cases, 'Sol 6.2 changed case/label/oracle identity');
    assert.equal(original.cases.length, proof.cases);
    assert.equal(digest(JSON.stringify(original.cases)), proof.caseManifestDigest);
    assert.equal(original.build.scorerDigest, proof.scorerDigest);
    assert.equal(original.build.corpusVersion, proof.corpusVersion);
  }
  assert.ok(replacement.profiles.every(p => p.model === 'gpt-6.2-sol'));
  active.push(...replacement.profiles);
  unique(active, 'id');
  return {
    active: { ...original, profiles: active }, superseded: { ...original, profiles: superseded },
  };
}

export function benchmarkInputs(get = optionalJson) {
  const original = get(capabilityPath);
  const replacement = get(`${replacementDir}/capabilities.json`);
  assert.ok(original.probes.every(p => activeOriginalModels.has(p.model) || p.model === supersededModel));
  assert.ok(!replacement || (replacement.provider === original.provider && replacement.probes.every(p => p.model === 'gpt-6.2-sol')));
  const probes = [...original.probes.filter(p => activeOriginalModels.has(p.model)), ...(replacement?.probes ?? [])];
  const capabilities = capabilityReport({ ...original, probes });
  const deterministic = get(lifecyclePath);
  const paths = [snapshotPath, originalLivePath, replacementSnapshotPath, replacementLivePath];
  const inputs = new Map(paths.map(path => [path, get(path)]));
  const missing = paths.filter(path => inputs.get(path) == null);
  if (missing.length === paths.length) {
    return { capabilities, report: null, supersededReport: null, sources: [], lifecycle: { deterministic, live: null, superseded: null } };
  }
  assert.ok(!missing.length, `Incomplete benchmark release: supply all four reviewed exports. Missing: ${missing.join(', ')}`);
  const equivalence = get(`${replacementDir}/equivalence.json`);
  assert.ok(equivalence?.verified === true && equivalence.schemaVersion === 1 && equivalence.kind === 'replacement-cohort',
    'Sol 6.2 replacement needs the runner’s verified frozen-input attestation');
  const firstResults = inputs.get(snapshotPath);
  const replacementResults = inputs.get(replacementSnapshotPath);
  const snapshot = partition(firstResults, replacementResults, equivalence);
  const history = partition(inputs.get(originalLivePath), inputs.get(replacementLivePath), equivalence, true);
  return {
    capabilities, report: snapshotReport(snapshot.active), supersededReport: snapshotReport(snapshot.superseded),
    sources: [
      { label: 'Original snapshot cohort', path: snapshotPath, revision: firstResults.build.revision },
      { label: 'Sol 6.2 snapshot cohort', path: replacementSnapshotPath, revision: replacementResults.build.revision },
    ],
    lifecycle: { deterministic, live: history.active, superseded: history.superseded },
  };
}

export function capabilityReport({ schemaVersion, probes }) {
  assert.equal(schemaVersion, 1);
  const efforts = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max', 'ultra'];
  const exact = probes.filter(p => p.status === 'supported');
  const aliases = probes.filter(p => p.status === 'alias');
  const models = Object.groupBy(probes, p => p.model);
  return {
    exact, aliases,
    table: {
      columns: ['Requested model', 'Accepted settings (Pi → Codex)', 'Aliases', 'Unavailable in Pi'],
      rows: Object.entries(models).map(([name, group]) => {
        const sorted = efforts.map(e => group.find(p => p.requestedEffort === e)).filter(Boolean);
        assert.equal(sorted.length, group.length, `Unexpected or duplicated selection for ${name}`);
        const effortsFor = status => sorted.filter(p => p.status === status).map(p =>
          p.effort && p.effort !== p.requestedEffort ? `${p.requestedEffort} → ${p.effort}` : p.requestedEffort
        ).join(', ') || '—';
        return [name, effortsFor('supported'), effortsFor('alias'), effortsFor('unsupported')];
      }),
    },
  };
}

export const ratio = (value, total) => total ? `${value}/${total}` : '—';
export const seconds = ms => ms === null ? '—' : Number((ms / 1000).toFixed(2)).toLocaleString('en-US', { maximumFractionDigits: 2 });
export const tokens = value => value === null ? '—' : value.toLocaleString('en-US', { maximumFractionDigits: 1 });
export const settingName = s => `${s.model} · ${s.effort}`;
const sample = (metric, format) => metric.n ? `${format(metric.value)} (n=${metric.n})` : '— (n=0)';

export function matchedCaption(report) {
  const { measured, commonBugs, commonControls } = report;
  const sum = key => measured.reduce((total, setting) => total + setting.matched[key], 0);
  const bugs = commonBugs * measured.length, controls = commonControls * measured.length;
  return `Each of ${measured.length} settings was scored on the same ${commonBugs} labeled bugs and ${commonControls} clean controls. ` +
    `Across those first attempts, the scorer credited ${ratio(sum('detected'), bugs)} bug observations as detected, including ${ratio(sum('supported'), bugs)} with strict source support. ` +
    `The crawler flagged ${ratio(sum('flagged'), controls)} clean-control observations.`;
}

export function liveLifecycleCaption(live) {
  const cells = live.profiles.flatMap(p => p.scenarios.map(s => s.first));
  const results = cells.filter(c => c.status === 'observed').map(c => c.result);
  const count = status => results.filter(r => r.status === status).length;
  return `The model-backed lifecycle experiment observed ${results.length}/${cells.length} first-attempt histories: ` +
    `${count('passed')} passed, ${count('failed')} failed and ${count('incomplete')} had incomplete evidence.`;
}

export function matchedTable(report) {
  return {
    columns: ['Model · effort', 'Detected / labeled', 'Strict / labeled', 'Controls flagged'],
    rows: report.measured.map(s => [
      settingName(s), ratio(s.matched.detected, s.matched.bugs), ratio(s.matched.supported, s.matched.bugs),
      ratio(s.matched.flagged, s.matched.controls),
    ]),
  };
}

export function coverageTable(report) {
  return {
    columns: ['Model · effort', 'Worker completed / planned', 'Scored / planned', 'Pending trials', 'Incomplete', 'Failed', 'Unverified', 'Unsupported', 'Unrun', 'Retries'],
    rows: report.settings.map(s => [
      settingName(s), ratio(s.summary.workerCompleted, report.cases.length), ratio(s.own.completed, report.cases.length), s.coverage.pending,
      s.coverage.incomplete, s.coverage.failed,
      s.coverage.unverified, s.coverage.unsupported, s.coverage.unrun, s.retries,
    ]),
  };
}

export function automatedTable(report) {
  return {
    columns: ['Model · effort', 'Auto hits / planned labels', 'Auto strict / planned labels', 'Confirmed misses / planned labels', 'Pending issues / planned labels', 'Flagged / planned controls'],
    rows: report.settings.map(s => {
      const hasBugObservation = s.trials.some(t => t.kind === 'bug' && t.automated);
      const perPlanned = n => hasBugObservation ? ratio(n, report.plannedBugs) : `—/${report.plannedBugs}`;
      return [settingName(s), perPlanned(s.summary.automatedHits), perPlanned(s.summary.automatedGrounded),
        perPlanned(s.summary.confirmedMisses), perPlanned(s.summary.pendingIssues),
        s.own.controls ? ratio(s.own.flagged, report.plannedControls) : `—/${report.plannedControls}`];
    }),
  };
}

export function ownTable(report) {
  return {
    columns: ['Model · effort', 'Detected / labeled', 'Strict / labeled', 'Controls flagged', 'Median seconds', 'Median tokens'],
    rows: report.settings.map(s => [
      settingName(s), ratio(s.own.detected, s.own.bugs), ratio(s.own.supported, s.own.bugs), ratio(s.own.flagged, s.own.controls),
      sample(s.own.time, seconds), sample(s.own.usage, tokens),
    ]),
  };
}

export function trialOutcome(t) {
  if (t.status === 'pending') {
    const a = t.automated;
    return `Pending adjudication: ${a.hits.length} hit, ${a.grounded.length} strict, ${a.missed.length} confirmed missed; unresolved: ${[...new Set(a.pending.map(p => p.issueId))].join(', ')}`;
  }
  if (t.status !== 'completed') return t.reason ? `${t.status} (${t.reason})` : t.status;
  if (t.kind === 'control') return t.flagged ? 'Flagged' : 'Quiet';
  return `${ratio(t.detected, t.expected)} detected; ${ratio(t.supported, t.expected)} strict`;
}
