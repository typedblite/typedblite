import {
  readSchemaFile,
  TypeDbDatabase,
  typeQlValue,
  requiredRowString,
  type EmbeddedDatabase,
  type TypeDbRow,
} from '@lean-agile-os/persistence-infrastructure';
import {
  assertDocumentIsWellFormed,
  DocumentRepository,
  facetFromAttribute,
  facetToAttribute,
  normalised,
  type DocumentKind,
  type DocumentWriteOutcome,
  type StoredDocument,
} from '@lean-agile-os/document-store-domain';

/**
 * Resolve the schema from either the source tree or `dist` — ADR-015 D3. A schema that resolves in
 * tests and not in the built binary is a failure this repository has already shipped once.
 */
export function readDocumentStoreSchema(): string {
  return readSchemaFile(__dirname, 'document-store.schema.typeql');
}

export interface OpenDocumentStoreOptions {
  readonly name?: string;
  readonly storagePath?: string;
  /**
   * Override the default engine (ADR-018 D1). 🔴 A caller that needs the **change log** — which is
   * where full-text search lives (ADR-020) — supplies its own engine and keeps a reference to it.
   * Phase 02's search path depends on exactly that, and the port stays two methods wide.
   */
  readonly engine?: EmbeddedDatabase;
}

/** Open a DocumentStore database with the schema applied, so no caller can forget the `define`. */
export async function openDocumentStore(
  options: OpenDocumentStoreOptions = {},
): Promise<TypeDbDatabase> {
  const database = await TypeDbDatabase.open({
    name: options.name ?? 'document-store',
    ...(options.storagePath ? { storagePath: options.storagePath } : {}),
    ...(options.engine ? { engine: options.engine } : {}),
  });
  await database.define(readDocumentStoreSchema());
  return database;
}

/**
 * DocumentStore on TypeQLite.
 *
 * Every interpolation goes through `typeQlValue`, which throws on an object rather than writing
 * `"[object Object]"` — the defect ADR-015 D13 names, and one a `String()` at a call site would
 * quietly reintroduce. It matters more here than anywhere else in this repository: `doc-body` holds
 * whole Markdown files, full of quotes, backslashes, `$` and braces.
 */
export class TypeQliteDocumentRepository extends DocumentRepository {
  public constructor(private readonly database: TypeDbDatabase) {
    super();
  }

  public async add(document: StoredDocument): Promise<DocumentWriteOutcome> {
    const clean = normalised(document);
    assertDocumentIsWellFormed(clean);

    const facets = clean.facets
      .map((facet) => `\n        has doc-facet ${typeQlValue(facetToAttribute(facet))},`)
      .join('');
    const tags = clean.tags
      .map((tag) => `\n        has doc-tag ${typeQlValue(tag)},`)
      .join('');

    return this.database.execute(`
      insert $d isa document,
        has doc-id ${typeQlValue(clean.documentId)},
        has doc-title ${typeQlValue(clean.title)},
        has doc-kind ${typeQlValue(clean.kind)},
        has doc-path ${typeQlValue(clean.path)},${facets}${tags}
        has doc-body ${typeQlValue(clean.body)};
    `);
  }

  /**
   * 🔴 **Three queries, not one, and that is forced by the model rather than chosen.**
   *
   * `facets` and `tags` are *repeated* attributes, so a single match asking for `has doc-facet $f`
   * returns one row per facet — and **zero rows for a document that has none**. Folding them into
   * the base match would make every document without facets look absent, which is 158 of the 225
   * in this corpus: the normal case, silently reported as missing.
   */
  public async get(documentId: string): Promise<StoredDocument | undefined> {
    const base = await this.database.query(`
      match $d isa document,
        has doc-id ${typeQlValue(documentId)},
        has doc-title $title,
        has doc-kind $kind,
        has doc-path $path,
        has doc-body $body;
      select $title, $kind, $path, $body;
    `);
    const row = base.rows[0];
    if (!row) return undefined;

    return {
      documentId,
      title: requiredRowString(row, 'title'),
      kind: requiredRowString(row, 'kind') as DocumentKind,
      path: requiredRowString(row, 'path'),
      body: requiredRowString(row, 'body'),
      facets: (await this.repeated(documentId, 'doc-facet')).map(facetFromAttribute),
      tags: await this.repeated(documentId, 'doc-tag'),
    };
  }

  /** One row per value, or none. Sorted, so a round trip is comparable rather than merely equal. */
  private async repeated(
    documentId: string,
    attribute: 'doc-facet' | 'doc-tag',
  ): Promise<readonly string[]> {
    const result = await this.database.query(`
      match $d isa document,
        has doc-id ${typeQlValue(documentId)},
        has ${attribute} $value;
      select $value;
    `);
    return result.rows
      .map((row: TypeDbRow) => requiredRowString(row, 'value'))
      .sort();
  }
}
