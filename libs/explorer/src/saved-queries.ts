/**
 * Statements kept by name for a workspace, in whatever store the caller gives (VS Code's `workspaceState` satisfies `Memento`). Pure:
 * no `vscode`. What is stored is read defensively: the store is a file a person can edit, and a damaged one reads as fewer queries,
 * never as an exception.
 */
export interface SavedQuery {
  readonly name: string;
  readonly statement: string;
}

/** The part of VS Code's `Memento` this needs. */
export interface Memento {
  get<T>(key: string, defaultValue: T): T;
  update(key: string, value: unknown): PromiseLike<void>;
}

export const SAVED_QUERIES_KEY = 'typedblite.explorer.savedQueries';
export const MAX_SAVED_QUERIES = 200;
export const MAX_NAME_LENGTH = 80;

export type SaveOutcome = 'saved' | 'replaced' | 'exists' | { readonly invalid: string };

export class SavedQueries {
  constructor(private readonly store: Memento) {}

  /** Sorted by name. Anything in the store that is not a name and a statement is left out. */
  list(): readonly SavedQuery[] {
    const raw: unknown = this.store.get<unknown>(SAVED_QUERIES_KEY, []);
    if (!Array.isArray(raw)) return [];
    const found: SavedQuery[] = [];
    for (const item of raw as unknown[]) {
      if (typeof item !== 'object' || item === null) continue;
      const { name, statement } = item as { name?: unknown; statement?: unknown };
      if (typeof name === 'string' && name !== '' && typeof statement === 'string' && statement.trim() !== '') found.push({ name, statement });
    }
    return found.sort((a, b) => a.name.localeCompare(b.name));
  }

  has(name: string): boolean {
    return this.list().some((query) => query.name === name.trim());
  }

  /**
   * Saves a statement. A name already in use is `exists` and nothing changes, unless `replace` says the user agreed to it. A name or
   * statement that is not acceptable, or a store already full, is `invalid` with the reason.
   */
  async save(name: string, statement: string, options: { readonly replace?: boolean } = {}): Promise<SaveOutcome> {
    const clean = name.trim();
    if (clean === '') return { invalid: 'A saved query needs a name.' };
    if (clean.length > MAX_NAME_LENGTH) return { invalid: `A name is at most ${MAX_NAME_LENGTH} characters.` };
    if (statement.trim() === '') return { invalid: 'There is no statement to save.' };
    const current = this.list();
    const existing = current.some((query) => query.name === clean);
    if (existing && options.replace !== true) return 'exists';
    if (!existing && current.length >= MAX_SAVED_QUERIES) return { invalid: `At most ${MAX_SAVED_QUERIES} queries can be saved: delete one first.` };
    await this.store.update(SAVED_QUERIES_KEY, [...current.filter((query) => query.name !== clean), { name: clean, statement: statement.trim() }]);
    return existing ? 'replaced' : 'saved';
  }

  /** Whether there was one to delete. */
  async remove(name: string): Promise<boolean> {
    const current = this.list();
    const kept = current.filter((query) => query.name !== name.trim());
    if (kept.length === current.length) return false;
    await this.store.update(SAVED_QUERIES_KEY, kept);
    return true;
  }
}
