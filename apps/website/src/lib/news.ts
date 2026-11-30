/**
 * Every article in the News section, newest first: the site's own (each Markdown file in `src/content/docs/news/`
 * other than the section's index) and the ones published elsewhere (`src/data/news-elsewhere.mjs`). The News page
 * (`src/components/NewsList.astro`) and the sidebar's News group (`src/route-data.ts`) both read this list.
 */
import { getCollection } from 'astro:content';
import { NEWS_ELSEWHERE } from '../data/news-elsewhere.mjs';

export interface NewsItem {
  title: string;
  /** The sidebar's label: the article's `sidebar.label` or `label`, else its title. */
  label: string;
  /** A site path (`/news/…/`) for the site's own articles, an absolute URL for the others. */
  href: string;
  /** YYYY-MM-DD. */
  date: string;
  source: string;
  description: string;
}

/** The site's own articles live under this folder of `src/content/docs/`. */
export const NEWS_DIRECTORY = 'news';

let cached: Promise<NewsItem[]> | undefined;

async function load(): Promise<NewsItem[]> {
  const docs = await getCollection('docs', (entry) => entry.id.startsWith(`${NEWS_DIRECTORY}/`));
  const own = docs.map((entry): NewsItem => {
    const { title, description, date, sidebar } = entry.data;
    if (!date) throw new Error(`${entry.filePath}: a News article needs a \`date\` in its frontmatter (date: YYYY-MM-DD)`);
    if (!description) throw new Error(`${entry.filePath}: a News article needs a \`description\` in its frontmatter`);
    return {
      title,
      label: sidebar.label ?? title,
      href: `/${entry.id}/`,
      date: date.toISOString().slice(0, 10),
      source: 'typedblite.dev',
      description,
    };
  });
  const elsewhere = NEWS_ELSEWHERE.map(
    (item): NewsItem => ({ title: item.title, label: item.label ?? item.title, href: item.url, date: item.date, source: item.source, description: item.description }),
  );
  return [...own, ...elsewhere].sort((a, b) => b.date.localeCompare(a.date) || a.title.localeCompare(b.title));
}

/** Every News article, newest first. Read once per build. */
export const getNews = (): Promise<NewsItem[]> => (cached ??= load());

/** A date as the page shows it: "Nov 23, 2026". Read as UTC, so the day never shifts with the build machine's zone. */
export const formatNewsDate = (date: string): string =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', timeZone: 'UTC' });
