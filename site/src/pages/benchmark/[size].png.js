import { createCanvas } from '@napi-rs/canvas';
import { crc32 } from 'node:zlib';
import { drawBenchmark } from '../../components/benchmark-canvas.mjs';
import { report } from '../../data/benchmark.mjs';
import { snapshotView } from '../../../scripts/snapshot-view.mjs';
import { plotSettings } from '../../data/plot-settings.mjs';

export function getStaticPaths() {
  if (!snapshotView(report)) return [];
  return ['compact', 'wide'].map(size => ({ params: { size } }));
}

export function GET({ params }) {
  const { rows } = snapshotView(report);
  const [width, height] = params.size === 'compact' ? [300, 288] : [720, 384];
  const canvas = createCanvas(width, height);
  const chart = drawBenchmark(canvas, plotSettings(rows, report.commonBugs));
  try {
    const ctx = canvas.getContext('2d');
    ctx.globalCompositeOperation = 'destination-over';
    ctx.fillStyle = '#1c1c1c';
    ctx.fillRect(0, 0, width, height);
    const image = canvas.toBuffer('image/png', {
      description: 'Code Crawler matched first inspections from evals/benchmark/results.json and evals/benchmark/sol-6.2/results.json. Rendered with the homepage Chart.js configuration.',
    });
    // Canvas writes the standard Description. Add the source record used by
    // the design tooling as a PNG text chunk immediately before IEND.
    const text = Buffer.from('tEXtimpeccable:prompt\0Source: Code Crawler matched first inspections from evals/benchmark/results.json and evals/benchmark/sol-6.2/results.json. Chart.js draws the homepage bubble series; this image is the static fallback.', 'latin1');
    const length = Buffer.alloc(4);
    length.writeUInt32BE(text.length - 4);
    const checksum = Buffer.alloc(4);
    checksum.writeUInt32BE(crc32(text));
    const png = Buffer.concat([image.subarray(0, -12), length, text, checksum, image.subarray(-12)]);
    return new Response(png, {headers: {'Content-Type': 'image/png'}});
  } finally {
    chart.destroy();
  }
}
