import { lstat, readdir, readFile, realpath } from 'node:fs/promises';
import { isAbsolute, relative, resolve, sep } from 'node:path';

import {
  CorpusError,
  CorpusReader,
  type Corpus,
  type CorpusExclusion,
  type CorpusFile,
  type CorpusUnreadable,
} from '@typedblite/doc-ingest-application';

/** Directories the walk never enters. They are **named in the report**, not silently skipped. */
const EXCLUDED_DIRECTORIES = ['node_modules', '.git'] as const;

const toPosix = (path: string): string => path.split(sep).join('/');

const byCodeUnits = (a: string, b: string): number => (a < b ? -1 : a > b ? 1 : 0);

const isInside = (root: string, target: string): boolean => {
  const from = relative(root, target);
  return from === '' || (!from.startsWith('..') && !isAbsolute(from));
};

/**
 * Reads the Markdown under a path, inside one project root, and **nothing else**.
 *
 * 🔴 **It reads and it never writes.** No call in this file creates, changes or removes anything, and `file-system-corpus-reader.spec.ts`
 * both scans the source for write APIs and runs the reader over a scratch tree, asserting the tree is byte-for-byte what it was.
 *
 * 🔴 **Nothing outside the root is read.** A path is refused if it is outside lexically (`..`, an absolute path elsewhere) or by
 * where it really points (a symlinked ancestor). Symbolic links met *during* the walk are not followed: a link inside the corpus
 * pointing outside would otherwise be an ingest of whatever it points at.
 */
export class FileSystemCorpusReader extends CorpusReader {
  public constructor(
    private readonly root: string,
    public readonly namespace: string,
  ) {
    super();
  }

  public async read(path: string): Promise<Corpus> {
    const rootReal = await this.realRoot();
    const target = resolve(this.root, path);
    if (!isInside(resolve(this.root), target)) {
      throw new CorpusError(`"${path}" is outside the project root, so it is not read. Name a path inside the project.`, 'path-outside-project');
    }

    const stats = await lstat(target).catch((error: NodeJS.ErrnoException) => {
      if (error.code === 'ENOENT' || error.code === 'ENOTDIR') {
        throw new CorpusError(`"${path}" was not found.`, 'path-not-found');
      }
      throw new CorpusError(`Could not read "${path}": ${error.code ?? error.message}.`, 'ingest-could-not-run');
    });

    if (stats.isSymbolicLink()) {
      throw new CorpusError(`"${path}" is a symbolic link, and symbolic links are not followed.`, 'path-outside-project');
    }
    // A symlinked *ancestor* can put a lexically-inside path outside the project.
    const real = await realpath(target).catch(() => target);
    if (!isInside(rootReal, real)) {
      throw new CorpusError(`"${path}" resolves outside the project root, so it is not read.`, 'path-outside-project');
    }

    const scope = this.relativePath(target);
    if (stats.isDirectory()) return this.walk(target, scope);
    if (!/\.md$/i.test(target)) {
      throw new CorpusError(`"${path}" is not a Markdown file (.md), so it is not ingested.`, 'not-markdown');
    }
    const files: CorpusFile[] = [];
    const unreadable: CorpusUnreadable[] = [];
    await this.readInto(target, files, unreadable);
    return { scope: { path: scope, folder: false }, files, excluded: [], unreadable };
  }

  private async realRoot(): Promise<string> {
    try {
      return await realpath(this.root);
    } catch {
      throw new CorpusError(`The project root "${this.root}" could not be read.`, 'ingest-could-not-run');
    }
  }

  private relativePath(absolute: string): string {
    return toPosix(relative(resolve(this.root), absolute));
  }

  private async walk(directory: string, scope: string): Promise<Corpus> {
    const files: CorpusFile[] = [];
    const excluded: CorpusExclusion[] = [];
    const unreadable: CorpusUnreadable[] = [];
    await this.visit(directory, true, files, excluded, unreadable);
    files.sort((a, b) => byCodeUnits(a.path, b.path));
    return { scope: { path: scope, folder: true }, files, excluded, unreadable };
  }

  private async visit(
    directory: string,
    isRoot: boolean,
    files: CorpusFile[],
    excluded: CorpusExclusion[],
    unreadable: CorpusUnreadable[],
  ): Promise<void> {
    let entries;
    try {
      entries = await readdir(directory, { withFileTypes: true });
    } catch (error) {
      // The root of the walk failing is "could not run"; a subdirectory failing is one unreadable thing, reported.
      if (isRoot) {
        throw new CorpusError(`Could not read the directory "${this.relativePath(directory) || '.'}": ${(error as NodeJS.ErrnoException).code ?? error}.`, 'ingest-could-not-run');
      }
      unreadable.push({ path: this.relativePath(directory), reason: String((error as NodeJS.ErrnoException).code ?? error) });
      return;
    }
    entries.sort((a, b) => byCodeUnits(a.name, b.name));
    for (const entry of entries) {
      const full = resolve(directory, entry.name);
      if (entry.isSymbolicLink()) {
        excluded.push({ path: this.relativePath(full), reason: 'symbolic link' });
      } else if (entry.isDirectory()) {
        const name = EXCLUDED_DIRECTORIES.find((excludedName) => excludedName === entry.name);
        if (name) excluded.push({ path: this.relativePath(full), reason: name });
        else await this.visit(full, false, files, excluded, unreadable);
      } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
        await this.readInto(full, files, unreadable);
      }
    }
  }

  private async readInto(file: string, files: CorpusFile[], unreadable: CorpusUnreadable[]): Promise<void> {
    try {
      files.push({ path: this.relativePath(file), text: await readFile(file, 'utf8') });
    } catch (error) {
      unreadable.push({ path: this.relativePath(file), reason: String((error as NodeJS.ErrnoException).code ?? error) });
    }
  }
}
