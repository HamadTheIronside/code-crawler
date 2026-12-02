// configure-pages supplies the real origin and mount path, including for forks.
// The local build deliberately exercises a project subdirectory too.
const pages = process.env.PAGES_URL ? new URL(process.env.PAGES_URL) : undefined;
export const origin = pages?.origin;
export const base = (pages?.pathname ?? '/code-crawler').replace(/\/$/, '') + '/';
export const docsBase = `${base}docs/`;
export const repositoryUrl = process.env.GITHUB_REPOSITORY && process.env.GITHUB_SERVER_URL
  ? `${process.env.GITHUB_SERVER_URL}/${process.env.GITHUB_REPOSITORY}`
  : 'https://github.com/HamadTheIronside/code-crawler';
