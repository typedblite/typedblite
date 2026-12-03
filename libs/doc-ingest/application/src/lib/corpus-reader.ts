/**
 * The corpus-reader port (ADR-016 D1). The use case asks for "the Markdown under this path" and is handed text; it never opens a
 * file, so it can be tested with a corpus that is a list of strings, and only the infrastructure library has file-system code.
 */

/** One Markdown file: its path **relative to the project root, with forward slashes** (on Windows too), and its text as read. */
export interface CorpusFile {
  readonly path: string;
  readonly text: string;
}

/** Something the walk deliberately did not enter or follow, and **says so**, so the report can name it. */
export interface CorpusExclusion {
  /** Project-relative, forward slashes. */
  readonly path: string;
  readonly reason: 'node_modules' | '.git' | 'symbolic link';
}

/** A `.md` file that could not be read, and why. It is reported; it does not stop the run. */
export interface CorpusUnreadable {
  readonly path: string;
  readonly reason: string;
}

/** What was asked for: the path read, project-relative with forward slashes (`''` is the project root), and whether it was a folder. */
export interface CorpusScope {
  readonly path: string;
  readonly folder: boolean;
}

/** What one read of a path found, in a stable order: files in code-unit order of their relative paths. */
export interface Corpus {
  readonly scope: CorpusScope;
  readonly files: readonly CorpusFile[];
  readonly excluded: readonly CorpusExclusion[];
  readonly unreadable: readonly CorpusUnreadable[];
}

/**
 * Why a path could not be read at all.
 *
 * - `path-not-found`, `path-outside-project` and `not-markdown` are **refusals** (exit 3): the caller named something the ingest
 *   will not read.
 * - `ingest-could-not-run` is a failure (exit 1): the path was acceptable and the reading itself failed (ADR-016 D10: the only
 *   case with a non-zero exit that is not a refusal).
 */
export type CorpusErrorCode = 'path-not-found' | 'path-outside-project' | 'not-markdown' | 'ingest-could-not-run';

const REFUSED = 3;
const FAILED = 1;

export class CorpusError extends Error {
  public readonly exitCode: number;

  public constructor(
    message: string,
    public readonly code: CorpusErrorCode,
  ) {
    super(message);
    this.name = 'CorpusError';
    this.exitCode = code === 'ingest-could-not-run' ? FAILED : REFUSED;
  }
}

/** Reads the Markdown under a path, inside one project. Implemented by the infrastructure; never writes. The class is its own injection token. */
export abstract class CorpusReader {
  /** The project's namespace, from its marker: documents are `<namespace>:<local-id>`. */
  abstract readonly namespace: string;
  /** Refuses with a {@link CorpusError} rather than reading outside the project or guessing at a missing path. */
  abstract read(path: string): Promise<Corpus>;
}
