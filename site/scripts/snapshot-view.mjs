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
  const { commonBugs, commonControls } = report;
  const total = report.commonCases.length * rows.length;
  const intro = `${commonBugs} distinct code bugs and ${commonControls} matched clean revisions: ${report.commonCases.length} inspections per setting. Across ${rows.length} measured settings, that gives ${total} snapshot inspections. This preview compares first attempts with the same crawler and prompt.`;
  const best = Math.max(...rows.map(p => p.matched.detected));
  const leaders = rows.filter(p => p.matched.detected === best).map(p =>
    `${models.find(m => m.id === p.model).name} at ${p.effort}`);
  const top = `${leaders.join(' and ')} found the most bugs: ${ratio(best, commonBugs)}.`;
  const terra = rows.filter(p => p.model === 'gpt-6.1-terra');
  const high = terra.find(p => p.effort === 'xhigh')?.matched;
  const low = terra.find(p => p.effort === 'low')?.matched;
  const contrast = low && high
    ? `Terra’s xhigh setting earned strict source support on ${high.supported} detections and flagged ${ratio(high.flagged, high.controls)} clean controls. At low it found ${ratio(low.detected, low.bugs)} (${low.supported} strict) and flagged ${ratio(low.flagged, low.controls)} controls. From low to xhigh, median time rose from ${seconds(low.time.value)} to ${seconds(high.time.value)} seconds; median reported tokens rose from ${tokens(low.usage.value)} to ${tokens(high.usage.value)}.`
    : '';
  const historyCases = rows.flatMap(p => p.trials.filter(t =>
    ['historical', 'historical-clean'].includes(t.id) && report.commonCases.includes(t.id)));
  const bugs = historyCases.filter(t => t.kind === 'bug');
  const controls = historyCases.filter(t => t.kind === 'control');
  const historical = bugs.length && controls.length
    ? `On the historical shallow-Git regression, ${ratio(bugs.filter(t => t.detected).length, bugs.length)} settings got detection credit. On the fixed revision, ${ratio(controls.filter(t => t.flagged).length, controls.length)} flagged something; the finding need not have concerned the original bug.`
    : '';
  const sample = (metric, format) => `${format(metric.value)} (n=${metric.n})`;
  const missing = rows.flatMap(p => p.trials.filter(t => report.commonCases.includes(t.id) && t.tokens === null)
    .map(t => `${models.find(m => m.id === p.model).name} ${p.effort} lacks a token total for ${t.id}. Its median is ${tokens(p.matched.usage.value)} reported tokens (n=${p.matched.usage.n}).`)).join(' ');
  const table = {
    columns: ['Model', 'Effort', 'Accepted reports', 'Detected / bugs', 'Strict / bugs', 'Flagged / controls', 'Median seconds', 'Median reported tokens'],
    rows: rows.map(({ model, effort, matched: r }) => [model, effort, r.reports, ratio(r.detected, r.bugs),
      ratio(r.supported, r.bugs), ratio(r.flagged, r.controls), sample(r.time, seconds), sample(r.usage, tokens)]),
  };
  return { rows, intro, top, contrast, historical, missing, table };
}

export const interpretation = 'Strict support means the cited source met the evidence rubric for a detected bug. A control is flagged if any finding was reported.';
export const availability = 'Luna 6.2 was requested but unavailable on the Codex account used for this benchmark on December 2, 2026. It has no scores or timings.';
export const effortNote = 'Medians use known first-attempt measurements on the shared revisions. Terra’s none is Pi off. One run per revision does not establish a general ranking.';
export const writingStudy = '13 writing-skill cases × 16 settings = 208 candidate attempts. The baseline lacked the skill and ran no inference, so baseline writing quality was unmeasured.';
