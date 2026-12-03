import finding from '../assets/finding.webp';
import provenance from '../assets/finding.webp.json';
import { base } from '../../location.mjs';

// Keep the source record beside the exact screenshot linked by the homepage.
export function getStaticPaths() {
  const asset = finding.src.slice(base.length, -'.webp'.length);
  return [{ params: { asset } }];
}

export function GET() {
  return new Response(JSON.stringify(provenance, null, 2), {
    headers: { 'Content-Type': 'application/json' },
  });
}
