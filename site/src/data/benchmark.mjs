import { benchmarkInputs } from '../../scripts/benchmark-data.mjs';

// Vite resolves these explicit public inputs before Astro bundles the static
// renderer. Neither the published path nor the build's cwd locates run data.
const files = import.meta.glob([
  '../../../evals/benchmark/{results,lifecycle,capabilities}.json',
  '../../../evals/benchmark/sol-6.2/{results,lifecycle,capabilities,equivalence}.json',
  '../../../evals/lifecycle/results/deterministic.json',
], { eager: true, import: 'default' });
export const { report, supersededReport, capabilities, lifecycle, missingReplacement, sources } =
  benchmarkInputs(path => files[`../../../${path}`] ?? null);
