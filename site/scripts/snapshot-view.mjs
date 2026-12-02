import assert from 'node:assert/strict';
import { ratio, seconds, tokens } from './benchmark-data.mjs';

export const effortOrder = ['none', 'low', 'medium', 'high', 'xhigh', 'max'];
export const models = [
  { id: 'gpt-6.2-astra', name: 'Astra 6.2', short: 'Astra', color: '#0072B2' },
  { id: 'gpt-6.1-terra', name: 'Terra 6.1', short: 'Terra', color: '#C75B12' },
  { id: 'gpt-6.2-sol', name: 'Sol 6.2', short: 'Sol', color: '#008466' },
];

export function snapshotView(report) {
  if (!report?.commonBugs || !report.commonControls) return null;
  const rows = effortOrder.flatMap(effort => models.flatMap(model =>
    report.measured.filter(p => p.model === model.id && p.effort === effort)));
  assert.equal(rows.length, report.measured.length, 'Map every measured model and effort before rendering');
  const sample = (metric, format) => `${format(metric.value)} (n=${metric.n})`;
  const missing = rows.flatMap(p => p.trials.filter(t => report.commonCases.includes(t.id) && t.tokens === null)
    .map(t => `${models.find(m => m.id === p.model).name} ${p.effort} did not report tokens for \`${t.id}\`.`)).join(' ');
  const table = {
    columns: ['Model', 'Effort', 'Accepted reports', 'Detected / bugs', 'Strict / bugs', 'Flagged / controls', 'Median seconds', 'Median reported tokens'],
    rows: rows.map(({ model, effort, matched: r }) => [model, effort, r.reports, ratio(r.detected, r.bugs),
      ratio(r.supported, r.bugs), ratio(r.flagged, r.controls), sample(r.time, seconds), sample(r.usage, tokens)]),
  };
  return { rows, missing, table };
}
