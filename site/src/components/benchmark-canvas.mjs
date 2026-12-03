import { Chart, BubbleController, LinearScale, PointElement, Tooltip } from 'chart.js';
import annotation from 'chartjs-plugin-annotation';

Chart.register(BubbleController, LinearScale, PointElement, Tooltip, annotation);

// This comparison is an inspection surface: leave the field free of text
// leaders and show one setting at reading size beside it. Both the interactive
// Canvas and the no-script PNG use this same chart configuration.
export function drawBenchmark(canvas, { settings, bugs, maxSeconds }, interactive = false) {
  const middleX = maxSeconds / 2, middleY = bugs / 2;
  const colors = settings.map(d => d.color);
  const font = { family: 'system-ui, sans-serif', size: 12 };
  const guide = {
    type: 'line', borderColor: '#929292', borderWidth: 1, borderDash: [4, 4], drawTime: 'beforeDatasetsDraw',
  };
  const corner = (words, xValue, yValue, position, xAdjust, yAdjust) => ({
    type: 'label', content: ({chart}) => chart.width < 400 ? words : words.join(' · '),
    xValue, yValue, position, xAdjust, yAdjust,
    color: '#dedede', font: { ...font, weight: 600 }, padding: 3, drawTime: 'beforeDatasetsDraw',
  });
  const axis = {
    min: 0, type: 'linear', grid: { display: false }, border: { color: '#858585' },
    ticks: { color: '#c4c4c4', font, padding: 5, maxRotation: 0, autoSkip: false },
  };
  return new Chart(canvas, {
    type: 'bubble',
    data: { datasets: [{
      data: settings, backgroundColor: colors, hoverBackgroundColor: colors,
      borderColor: '#e3e3e3', borderWidth: 1, hoverBorderColor: '#fff', hoverBorderWidth: 3,
      hoverRadius: 0, hitRadius: 6, clip: false,
    }] },
    options: {
      responsive: interactive, maintainAspectRatio: false, animation: false,
      layout: { padding: { top: 4, right: 12 } },
      // The inspector owns selection so moving off a dot doesn't erase a
      // keyboard or touch selection. Hit testing still uses Chart.js.
      events: [],
      scales: {
        x: { ...axis, max: maxSeconds, ticks: { ...axis.ticks, stepSize: maxSeconds / 5 },
          title: { display: true, text: 'Median time per inspection (s)', color: '#dedede', font: { ...font, size: 13, weight: 600 } } },
        y: { ...axis, max: bugs, afterBuildTicks(scale) {
          scale.ticks = [...new Set([0, ...[0.25, 0.5, 0.75].map(f => Math.floor(bugs * f)), bugs])].map(value => ({ value }));
        } },
      },
      plugins: {
        tooltip: { enabled: interactive, displayColors: false, backgroundColor: '#101010', borderColor: '#858585', borderWidth: 1,
          bodyFont: { ...font, size: 14, weight: 600 }, padding: 8,
          callbacks: { title: () => '', label: item => item.raw.name } },
        annotation: { annotations: {
        faster: { type: 'box', xMin: 0, xMax: middleX, yMin: middleY, yMax: bugs,
            borderWidth: 0, backgroundColor: '#343434', drawTime: 'beforeDraw' },
        timeMidpoint: { ...guide, xMin: middleX, xMax: middleX },
        hitsMidpoint: { ...guide, yMin: middleY, yMax: middleY },
        northwest: corner(['Faster', 'more bugs'], 0, bugs, { x:'start', y:'start' }, 5, 4),
        southeast: corner(['Slower', 'fewer bugs'], maxSeconds, 0, { x:'end', y:'end' }, -5, -4),
      } } },
    },
  });
}
