import type { FrontMatterEntry } from './yaml-subset.js';

/**
 * A document's title (the feature's Q3): the front matter's `title`, then the first H1, then the file name.
 *
 * The H1 is the first `# ` line **outside a fenced code block**: a shell comment in an example is not a title. The text is
 * trimmed, with any closing `#`s dropped. The file name is the last path segment without its `.md`.
 */
export function titleOf(entries: readonly FrontMatterEntry[], rest: string, path: string): string {
  const declared = entries.find((entry) => entry.key === 'title')?.values[0]?.trim();
  if (declared) return declared;
  return firstHeading(rest) ?? fileName(path);
}

function firstHeading(text: string): string | undefined {
  let fence: string | undefined;
  for (const line of text.split('\n')) {
    const marker = /^[ ]{0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (marker) {
      if (!fence) fence = marker[0];
      else if (marker[0] === fence) fence = undefined;
      continue;
    }
    if (fence) continue;
    const heading = /^#[ \t]+(.*?)(?:[ \t]+#+)?[ \t]*$/.exec(line)?.[1]?.trim();
    if (heading) return heading;
  }
  return undefined;
}

function fileName(path: string): string {
  const name = path.slice(path.lastIndexOf('/') + 1);
  return name.replace(/\.md$/i, '');
}
