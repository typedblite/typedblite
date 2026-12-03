import { answerGraph, DEFAULT_NODE_LIMIT, type AnswerNode } from './answer-graph.js';
import { detailOf, type ThingDetail } from './detail.js';
import { expansionQuery, mergeGraphs, type ExpansionScope, type ExpansionWhat } from './expansion.js';
import type { CellRow, ControlResult, HostCaller, RunResult, SchemaSnapshot, SessionInfo } from './host-types.js';
import { DEFAULT_ROW_LIMIT, resultsOf, type ResultsModel, type ResultsOptions } from './results.js';

/** A schema file's name and text. Its statements are applied one by one, so a workspace's several `.typeqlite` files can be one schema. */
export interface SchemaSource {
  readonly name: string;
  readonly text: string;
}

/** Where the explorer's statements run: a store in memory, with schema files applied or none, or a file. */
export type StoreChoice =
  | { readonly kind: 'memory'; readonly schemas?: readonly SchemaSource[] }
  | { readonly kind: 'file'; readonly location: string };

/** What the status bar shows. */
export interface ExplorerState {
  readonly open: boolean;
  /** `:memory:` or the file; absent while no store is open. */
  readonly location?: string;
  /** `auto`: each statement is its own transaction. `manual`: statements join the open transaction until Commit or Rollback. */
  readonly mode: 'auto' | 'manual';
  /** In manual mode, a write has run since the transaction began: Rollback would discard it. The status bar marks it with `*`. */
  readonly uncommitted: boolean;
  /**
   * A statement changed the schema (or a Rollback undid a change) since the schema was last read: what `schema()` last answered is
   * out of date. The explorer shows that and does not reload by itself (ADR-017 D3: refresh only when asked).
   */
  readonly schemaStale: boolean;
}

/** What `begin`, `commit` and `rollback` came to. A refusal is the host's own and is shown, not thrown. */
export type ControlOutcome = { readonly ok: true } | { readonly ok: false; readonly message: string };

const CLOSED: ExplorerState = { open: false, mode: 'auto', uncommitted: false, schemaStale: false };

/**
 * One store the explorer runs statements on, over the engine host. It holds no TypeQLite knowledge: the host runs the statement,
 * classifies it and owns the transaction; this keeps the session's id, whether a write is waiting for Commit, and tells whoever
 * is listening (the status bar, the results panel) when that changes.
 *
 * 🔴 **Nothing is written unless the user chose to write** (the feature's invariant 3). This never opens a transaction by itself and
 * never commits for the user: `begin`, `commit` and `rollback` run only when called, and `state` always says which mode is on.
 */
export class ExplorerSession {
  private id: string | undefined;
  /** A `define` ran in the open transaction, so a Rollback undoes it. */
  private definedInTransaction = false;
  private current: ExplorerState = CLOSED;
  private readonly listeners = new Set<(state: ExplorerState) => void>();

  constructor(
    private readonly host: HostCaller,
    private readonly options: ResultsOptions = {},
  ) {}

  get state(): ExplorerState {
    return this.current;
  }

  onDidChange(listener: (state: ExplorerState) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** Opens a store, closing the one that was open. Throws the host's error (a schema it refused, a file it cannot open). */
  async open(choice: StoreChoice): Promise<void> {
    await this.close();
    const info = await this.host.call<SessionInfo>('session.open', { location: choice.kind === 'file' ? choice.location : ':memory:' });
    if (choice.kind === 'memory' && choice.schemas !== undefined) {
      try {
        await this.apply(info.id, choice.schemas);
      } catch (error) {
        await this.host.call('session.close', { session: info.id }).catch(() => undefined);
        throw error;
      }
    }
    this.id = info.id;
    this.definedInTransaction = false;
    this.set({ open: true, location: info.location, mode: info.mode, uncommitted: false, schemaStale: false });
  }

  /**
   * Applies every statement of every schema file. A statement may name something a later file defines, so a statement the engine
   * refuses is tried again after the others, until every one is applied or a whole pass applies none: the explorer holds no
   * knowledge of what depends on what, only that an order which works exists or does not.
   */
  private async apply(session: string, sources: readonly SchemaSource[]): Promise<void> {
    let pending: { name: string; statement: string }[] = [];
    for (const source of sources) {
      const { statements } = await this.host.call<{ statements: string[] }>('statement.split', { source: source.text });
      pending.push(...statements.map((statement) => ({ name: source.name, statement })));
    }
    while (pending.length > 0) {
      const refused: { name: string; statement: string; message: string }[] = [];
      for (const item of pending) {
        const result = await this.host.call<RunResult>('session.run', { session, statement: item.statement });
        if (result.kind === 'refused') refused.push({ ...item, message: result.message });
      }
      if (refused.length === pending.length) throw new Error(`${refused[0]!.name}: ${refused[0]!.message}`);
      pending = refused;
    }
  }

  /**
   * Runs one statement and answers what the panel shows. A refusal is a state of the answer, not an error. In manual mode a write
   * marks the transaction as holding changes. Throws only when there is no open store, or the host is unreachable.
   */
  async run(statement: string): Promise<ResultsModel> {
    return resultsOf(statement, await this.runRaw(statement), this.options);
  }

  /** The host's answer to one statement, with the same bookkeeping as `run` (a define makes the schema out of date; a write marks the transaction). */
  async runRaw(statement: string): Promise<RunResult> {
    const result = await this.host.call<RunResult>('session.run', { session: this.requireOpen(), statement, structured: true });
    if (result.kind === 'ok' && result.statement === 'define') {
      this.definedInTransaction = this.current.mode === 'manual';
      this.set({ ...this.current, schemaStale: true });
    } else if (this.current.mode === 'manual' && result.kind === 'ok' && result.statement === 'write') this.set({ ...this.current, uncommitted: true });
    return result;
  }

  /**
   * Loads from a node of the graph the model holds, and answers the model with what it found joined to the graph and the query in the
   * Log. 🔴 An expansion is a read: the statement is a `match … select … limit`, so it never writes and never opens a transaction.
   * It takes at most `rowLimit` rows and says when more exist (ADR-017 D5).
   */
  async expand(model: ResultsModel, request: { readonly id: string; readonly what: ExpansionWhat; readonly scope: ExpansionScope }): Promise<ResultsModel> {
    const graph = model.graph;
    const node = graph?.nodes.find((candidate) => candidate.id === request.id);
    if (graph === undefined || node === undefined) return { ...model, log: [...model.log, '', 'Expand: that node is not in the graph.'] };
    const limit = this.options.rowLimit ?? DEFAULT_ROW_LIMIT;
    const nodeLimit = this.options.nodeLimit ?? DEFAULT_NODE_LIMIT;
    const where = request.scope === 'node' ? `${node.type} ${node.iid ?? node.id}` : `every ${node.type}`;
    const heading = ['', `Expand ${request.what} of ${where}:`];
    const query = expansionQuery(node, request.what, request.scope, limit);
    if ('refused' in query) return { ...model, log: [...model.log, ...heading, `Refused: ${query.refused}`] };
    const result = await this.runRaw(query.statement);
    if (result.kind === 'refused') return { ...model, log: [...model.log, ...heading, query.statement, ...result.diagnostics.map((d) => d.message), `Refused (${result.reason}): ${result.message}`] };
    const rows = result.cells ?? [];
    const more = rows.length > limit;
    const added = answerGraph(rows.slice(0, limit), { nodeLimit });
    const merged = mergeGraphs(graph, added, nodeLimit);
    const known = new Set(graph.nodes.map((n) => n.id));
    const knownEdges = new Set(graph.edges.map((e) => e.id));
    const newNodes = merged.nodes.filter((n) => !known.has(n.id)).length;
    const newEdges = merged.edges.filter((e) => !knownEdges.has(e.id)).length;
    const summary = `${newNodes} new node(s), ${newEdges} new edge(s)` + (more ? `; stopped at ${limit} row(s), more exist (raise typedblite.explorer.rowLimit to load them)` : '') + (merged.hiddenNodes > graph.hiddenNodes ? `; ${merged.hiddenNodes - graph.hiddenNodes} node(s) not drawn: the Graph shows ${merged.nodes.length}` : '');
    return { ...model, graph: merged, log: [...model.log, ...heading, query.statement, ...result.diagnostics.map((d) => d.message), summary] };
  }

  /** One thing in full: its attributes, the relations it plays in, and a relation's players, each by a query that is added to the Log. */
  async detail(model: ResultsModel, id: string): Promise<{ readonly detail: ThingDetail | undefined; readonly log: readonly string[] }> {
    const node: AnswerNode | undefined = model.graph?.nodes.find((candidate) => candidate.id === id);
    if (node === undefined || node.kind === 'attribute') return { detail: undefined, log: [...model.log, '', 'Detail: that is not a thing in the graph.'] };
    const limit = this.options.rowLimit ?? DEFAULT_ROW_LIMIT;
    const log = [...model.log, '', `Detail of ${node.type} ${node.iid ?? node.id}:`];
    let truncated = false;
    const rowsOf = async (what: ExpansionWhat): Promise<readonly CellRow[]> => {
      const query = expansionQuery(node, what, 'node', limit);
      if ('refused' in query) {
        log.push(`Refused: ${query.refused}`);
        return [];
      }
      log.push(query.statement);
      const result = await this.runRaw(query.statement);
      if (result.kind === 'refused') {
        log.push(`Refused (${result.reason}): ${result.message}`);
        return [];
      }
      const rows = result.cells ?? [];
      if (rows.length > limit) truncated = true;
      return rows.slice(0, limit);
    };
    const attributes = await rowsOf('attributes');
    const relations = await rowsOf('relations');
    const links = node.kind === 'relation' ? await rowsOf('links') : [];
    return { detail: detailOf(node, { attributes, relations, links, truncated }), log };
  }

  /**
   * The open store's schema as the host answers it, declared facts only. Reading it is what clears `schemaStale`: the explorer asks
   * only when the user opens a store or refreshes.
   */
  async schema(): Promise<SchemaSnapshot> {
    const snapshot = await this.host.call<SchemaSnapshot>('schema.get', { session: this.requireOpen() });
    if (this.current.schemaStale) this.set({ ...this.current, schemaStale: false });
    return snapshot;
  }

  begin(): Promise<ControlOutcome> {
    return this.control('session.begin', 'manual');
  }

  commit(): Promise<ControlOutcome> {
    return this.control('session.commit', 'auto');
  }

  rollback(): Promise<ControlOutcome> {
    return this.control('session.rollback', 'auto');
  }

  /** Releases the store. A session that was never opened, or is closed, does nothing. */
  async close(): Promise<void> {
    const id = this.id;
    this.id = undefined;
    this.set(CLOSED);
    if (id !== undefined) await this.host.call('session.close', { session: id }).catch(() => undefined);
  }

  private async control(operation: string, mode: 'auto' | 'manual'): Promise<ControlOutcome> {
    const result = await this.host.call<ControlResult>(operation, { session: this.requireOpen() });
    if (result.kind === 'refused') return { ok: false, message: result.message };
    const undone = operation === 'session.rollback' && this.definedInTransaction;
    this.definedInTransaction = false;
    this.set({ ...this.current, mode, uncommitted: false, schemaStale: this.current.schemaStale || undone });
    return { ok: true };
  }

  private requireOpen(): string {
    if (this.id === undefined) throw new NoStoreError();
    return this.id;
  }

  private set(state: ExplorerState): void {
    this.current = state;
    for (const listener of this.listeners) listener(state);
  }
}

/** A statement was run, or a transaction controlled, with no store open. The extension answers it by offering to open one. */
export class NoStoreError extends Error {
  constructor() {
    super('No store is open. Open one first.');
    this.name = 'NoStoreError';
  }
}
