/**
 * The News section: every article written about TypeDBLite, wherever it is published. This list is the one place
 * to edit. It drives both the News page (`/news/`, `src/components/NewsList.astro`) and the News group in the
 * sidebar (`astro.config.mjs`), so adding an article is adding one entry here.
 *
 * Newest first is not required: both the page and the sidebar sort by date. A malformed entry fails the build.
 *
 * @typedef {object} NewsItem
 * @property {string} title       The article's title, as published.
 * @property {string} url         Where it is published: an absolute https:// URL.
 * @property {string} date        The publication date, YYYY-MM-DD.
 * @property {string} source      Where it is published, shown beside the date ("davejackson.dev", "LinkedIn").
 * @property {string} description One or two sentences on what the article covers.
 * @property {string} [label]     A shorter title for the sidebar, when the full title is long.
 */

/** @type {NewsItem[]} */
const items = [
  {
    title: 'My Project Work to Date: A Guided Tour',
    label: 'My Project Work: A Guided Tour',
    url: 'https://www.davejackson.dev/articles/my-project-work-a-guided-tour/',
    date: '2026-11-23',
    source: 'davejackson.dev',
    description:
      'How TypeDBLite, the multi-model router and the durable workflow engine fit together, from offline-first storage to an escalation ladder that keeps AI costs under control.',
  },
  {
    title: 'TypeDBLite.dev Is Live: A Guided Tour',
    label: 'TypeDBLite.dev Is Live',
    url: 'https://www.davejackson.dev/articles/typedblite-dev-is-live/',
    date: '2026-11-19',
    source: 'davejackson.dev',
    description:
      'The public site for TypeDBLite is up: a notebook, a playground and a three-device sync demo in your browser, what the VS Code extension does today, and the debugger that comes next.',
  },
  {
    title: "Measured, Not Claimed: Running TypeDB's Own Test Suite Against a Reimplementation",
    label: 'Measured, Not Claimed',
    url: 'https://www.davejackson.dev/articles/measured-not-claimed/',
    date: '2026-11-16',
    source: 'davejackson.dev',
    description:
      "How TypeDBLite says exactly how close it is to TypeDB: 1,756 of TypeDB's own scenarios, four honest outcomes, and an owner for every gap.",
  },
  {
    title: 'Docker Flaked, So I Created a New Offline-First Database Language',
    label: 'Docker Flaked, So I Created a Language',
    url: 'https://www.linkedin.com/pulse/docker-flaked-so-i-created-new-offlinefirst-database-language-dave-sobpc',
    date: '2026-09-09',
    source: 'LinkedIn',
    description: 'Why a monorepo of several hundred documents led to TypeQLite, the language behind TypeDBLite.',
  },
];

for (const [index, item] of items.entries()) {
  const where = `src/data/news.mjs, entry ${index + 1}${item?.title ? ` ("${item.title}")` : ''}`;
  for (const field of ['title', 'url', 'date', 'source', 'description']) {
    if (typeof item?.[field] !== 'string' || item[field].trim() === '') throw new Error(`${where}: "${field}" is missing`);
  }
  if (!/^https:\/\/\S+$/.test(item.url)) throw new Error(`${where}: "url" must be an absolute https:// URL`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(item.date) || Number.isNaN(Date.parse(item.date))) {
    throw new Error(`${where}: "date" must be a date written YYYY-MM-DD`);
  }
}

/** Every article, newest first. */
export const NEWS = [...items].sort((a, b) => b.date.localeCompare(a.date));

/** A date as the page shows it: "Nov 23, 2026". Read as UTC, so the day never shifts with the build machine's zone. */
export const formatNewsDate = (date) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
