import { defineConfig } from 'astro/config';
import starlight from '@astrojs/starlight';
import tailwind from '@tailwindcss/vite';
import { base, origin, repositoryUrl } from './location.mjs';

export default defineConfig({
  base,
  site: origin,
  trailingSlash: 'always',
  vite: { plugins: [tailwind()] },
  integrations: [
    starlight({
      disable404Route: true,
      title: 'Code Crawler',
      description: 'Watch a Git repository, investigate a finding and evaluate a check on committed TypeScript.',
      logo: { src: './public/mark.svg' },
      favicon: '/mark.svg',
      customCss: ['./src/styles/docs.css'],
      social: repositoryUrl ? [{ icon: 'github', label: 'GitHub', href: repositoryUrl }] : [],
      sidebar: [
        { label: 'Using Code Crawler', items: [
          'docs', 'docs/guides/getting-started', 'docs/guides/repositories', 'docs/guides/results',
        ] },
        { label: 'Checks and evaluation', items: [
          'docs/guides/pi', 'docs/guides/benchmark', 'docs/guides/evals', 'docs/guides/checks',
        ] },
      ],
    }),
  ],
});
