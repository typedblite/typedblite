/**
 * Starlight route middleware: fills the sidebar's News group (declared in `astro.config.mjs` with only its "All news"
 * link) with every News article, newest first, from `src/lib/news.ts`. Starlight's own `autogenerate` would list only the
 * site's own articles, in file-name order, so the group is built here instead.
 */
import { defineRouteMiddleware, type StarlightRouteData } from '@astrojs/starlight/route-data';
import { getNews } from './lib/news';

export const onRequest = defineRouteMiddleware(async (context) => {
  // Starlight declares `locals.starlightRoute` in a global type file this tsconfig does not load, so name its type here.
  const route = (context.locals as { starlightRoute: StarlightRouteData }).starlightRoute;
  const group = route.sidebar.find((entry) => entry.type === 'group' && entry.label === 'News');
  if (!group || group.type !== 'group') return;
  const here = context.url.pathname.replace(/\/?$/, '/');
  for (const item of await getNews()) {
    group.entries.push({
      type: 'link',
      label: item.label,
      href: item.href,
      isCurrent: item.href === here,
      badge: undefined,
      attrs: {},
    });
  }
});
