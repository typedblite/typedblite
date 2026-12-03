/**
 * What the extraction could not make sense of, as data.
 *
 * ADR-016 D10 and the feature's invariant 5: a problem is **in the report with its file, and the run goes on**. Nothing here is
 * thrown for a malformed document; only an input that cannot be identified at all (an empty path, a bad namespace) is an error.
 */
export type ProblemType = 'malformed-front-matter'
  | 'unknown-kind'
  | 'invalid-facet-name'
  | 'unresolved-reference'
  | 'ambiguous-reference'
  | 'unresolved-link';

export interface Problem {
  readonly type: ProblemType;
  /** The project-relative path of the file the problem is in. */
  readonly file: string;
  /** 1-based, in the file as the author sees it (before any line-ending normalisation changes nothing about line numbers). */
  readonly line?: number;
  /** What was wrong, in words a person can act on. */
  readonly detail: string;
}
