import { defineCollection } from 'astro:content';
import { docsLoader } from '@astrojs/starlight/loaders';
import { docsSchema } from '@astrojs/starlight/schema';
import { z } from 'astro/zod';

export const collections = {
  docs: defineCollection({
    loader: docsLoader(),
    // `date`: when a News article (src/content/docs/news/) was published, YYYY-MM-DD. Other pages leave it out.
    schema: docsSchema({ extend: z.object({ date: z.coerce.date().optional() }) }),
  }),
};
