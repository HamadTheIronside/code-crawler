import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { test } from 'node:test';
import { crc32 } from 'node:zlib';

const dist = new URL('../dist/', import.meta.url);
const source = new URL('../src/assets/', import.meta.url);

test('the published finding is the original fixture image with its source record', async () => {
  const html = await readFile(new URL('index.html', dist), 'utf8');
  const href = html.match(/href="[^"]*\/(_astro\/finding\.[^"]+\.webp)"/)?.[1];
  assert.ok(href, 'homepage links to the original fixture screenshot');
  assert.deepEqual(await readFile(new URL(href, dist)), await readFile(new URL('finding.webp', source)));
  const published = JSON.parse(await readFile(new URL(`${href}.json`, dist), 'utf8'));
  assert.deepEqual(published, JSON.parse(await readFile(new URL('finding.webp.json', source), 'utf8')));
});

for (const size of ['compact', 'wide']) {
  test(`the ${size} PNG identifies the public data used to draw it`, async () => {
    const png = await readFile(new URL(`benchmark/${size}.png`, dist));
    const text = new Map();
    for (let offset = 8; offset < png.length;) {
      const length = png.readUInt32BE(offset);
      const chunk = png.subarray(offset + 4, offset + 8 + length);
      assert.equal(crc32(chunk), png.readUInt32BE(offset + 8 + length));
      if (chunk.toString('ascii', 0, 4) === 'tEXt') {
        const [key, value] = chunk.toString('latin1', 4).split('\0');
        text.set(key, value);
      }
      offset += 12 + length;
    }
    for (const key of ['Description', 'impeccable:prompt']) {
      assert.match(text.get(key) ?? '', /evals\/benchmark\/results\.json.*evals\/benchmark\/sol-6\.2\/results\.json/);
    }
  });
}
