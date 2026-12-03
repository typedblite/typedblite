/**
 * The engine host's answer to `session.run` with `structured: true`, as the explorer reads it (ADR-017 D4).
 *
 * 🔴 These are **shapes, not definitions**. The extension never imports the host, the runtime or the session package, so what the
 * host sends is described here, and the explorer shows it without interpreting TypeQLite (the feature's invariant 5).
 */
export interface Diagnostic {
  readonly range: { readonly start: { readonly line: number; readonly character: number }; readonly end: { readonly line: number; readonly character: number } };
  /** 1 error, 2 warning, 3 information, 4 hint: LSP's. A run's execution facts (ADR-004) are information. */
  readonly severity?: number;
  readonly code?: string;
  readonly message: string;
}

export type Row = Readonly<Record<string, string>>;

/** One answer cell with its structure. `iid` is what `match $x iid …` pins; an attribute is identified by its type and value. */
export type Cell =
  | { readonly kind: 'entity' | 'relation'; readonly type: string; readonly iid: string }
  | { readonly kind: 'attribute'; readonly type: string; readonly value: string }
  | { readonly kind: 'value'; readonly valueType: string; readonly value: string }
  | { readonly kind: 'type'; readonly label: string }
  | { readonly kind: 'text'; readonly value: string };

export type CellRow = Readonly<Record<string, Cell>>;

export type RunResult =
  | { readonly kind: 'rows'; readonly rows: readonly Row[]; readonly cells?: readonly CellRow[]; readonly documents?: readonly unknown[]; readonly diagnostics: readonly Diagnostic[] }
  | { readonly kind: 'ok'; readonly statement: 'define' | 'write'; readonly rows: readonly Row[]; readonly cells?: readonly CellRow[]; readonly documents?: readonly unknown[]; readonly diagnostics: readonly Diagnostic[] }
  | { readonly kind: 'refused'; readonly reason: string; readonly message: string; readonly diagnostics: readonly Diagnostic[] };
