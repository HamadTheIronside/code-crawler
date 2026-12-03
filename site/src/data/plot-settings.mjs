import { snapshotQuadrant } from '../../scripts/snapshot-view.mjs';

export function plotSettings(rows, bugs) {
  const { maxSeconds, points } = snapshotQuadrant(rows, bugs);
  return {
    maxSeconds, bugs,
    settings: points.map(({ label, color, matched }, i) => ({
      name: label, model: rows[i].model, color,
      x: matched.time.value / 1000, y: matched.detected, reports: matched.reports,
      evidence: `${matched.supported} of ${matched.detected} detections met the strict evidence rule. ${matched.flagged} of ${matched.controls} clean inspections raised a flag.`,
      r: 1.65 * Math.sqrt(matched.reports),
    })),
  };
}
