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

/** What the explorer needs of the host: one operation, answered with its data, or thrown with the host's `code`. */
export interface HostCaller {
  call<T = unknown>(operation: string, input?: Record<string, unknown>): Promise<T>;
}

/** A statement of a source and where it starts (`statement.locate`): the line and the character, both from 0. */
export interface LocatedStatement {
  readonly text: string;
  readonly line: number;
  readonly character: number;
}

/** The host's `session.get`: `manual` while a transaction is open. */
export interface SessionInfo {
  readonly id: string;
  readonly location: string;
  readonly mode: 'auto' | 'manual';
  readonly hasSchema: boolean;
  readonly closed: boolean;
}

/** What `session.begin`, `session.commit` and `session.rollback` answer. */
export type ControlResult = { readonly kind: 'ok' } | { readonly kind: 'refused'; readonly reason: string; readonly message: string };

/**
 * The host's `schema.get`: the engine's `schemaSnapshot()`. Every list holds **declared** facts only: a subtype's `owns` does not
 * include its parent's (ADR-017 D6, verified against a real host). `plays` names its role as `relation:role`; an annotation's
 * `subject` is a type, or `type/owns/attribute`, as written.
 */
export interface SchemaSnapshot {
  readonly types: readonly string[];
  readonly relations: readonly string[];
  readonly attributes: readonly string[];
  readonly owns: readonly { readonly owner: string; readonly attribute: string }[];
  readonly parents: readonly { readonly type: string; readonly parent: string }[];
  readonly valueTypes: readonly { readonly attribute: string; readonly valueType: string }[];
  readonly roles: readonly { readonly relation: string; readonly role: string }[];
  readonly plays: readonly { readonly player: string; readonly role: string }[];
  readonly annotations: readonly { readonly subject: string; readonly category: string; readonly text: string }[];
}
