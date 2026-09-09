import {
  TOOL_EXIT_CODES,
  ToolRuntimeError,
  type ToolOperationDescriptor,
} from '@lean-agile-os/cqrs-tool-runtime';
import type {
  DocumentFacet,
  DocumentKind,
  DocumentSearchCriteria,
  StoredDocument,
} from '@lean-agile-os/document-store-domain';

import {
  AddDocumentCommand,
  GetDocumentQuery,
  RemoveDocumentCommand,
  SearchDocumentsQuery,
} from './document-store-messages';

/**
 * 🔴 `validate` again, and it matters more here than it did for `graph-store`.
 *
 * `document.add` takes a **nested domain object** and `document.search` takes **nested criteria** —
 * the two shapes an `as T` cast waves straight through. `graph-store` established the hook; this is
 * the first surface where the payload is deep enough that nothing else would catch it.
 */
function invalid(message: string): never {
  throw new ToolRuntimeError('INVALID_INPUT', message, TOOL_EXIT_CODES.usage);
}

/**
 * 🔴 Says what arrived **without echoing it**.
 *
 * A document body is the largest payload in this repository, and these payloads replicate — the
 * same reason ADR-021 D4 keeps attribute values out of execution diagnostics.
 */
function describe(value: unknown): string {
  if (value === undefined) return 'nothing';
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return `a ${typeof value}`;
}

function requiredString(
  source: Record<string, unknown>,
  key: string,
  path: string,
  operation: string,
): string {
  const value = source[key];
  if (typeof value !== 'string' || value.trim() === '') {
    return invalid(
      `${operation} needs a non-empty string '${path}'; received ${describe(value)}.`,
    );
  }
  return value;
}

function object(
  input: Record<string, unknown>,
  key: string,
  operation: string,
): Record<string, unknown> {
  const value = input[key];
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    return invalid(
      `${operation} needs an object '${key}'; received ${describe(value)}.`,
    );
  }
  return value as Record<string, unknown>;
}

/** 🔴 Element by element, naming the index. `facets[1].value` is actionable; "invalid input" is not. */
function facets(
  source: Record<string, unknown>,
  path: string,
  operation: string,
): DocumentFacet[] {
  const value = source['facets'] ?? [];
  if (!Array.isArray(value)) {
    return invalid(`${operation} needs an array '${path}'; received ${describe(value)}.`);
  }
  return value.map((entry, index) => {
    if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
      return invalid(
        `${operation}: '${path}[${index}]' must be an object; received ${describe(entry)}.`,
      );
    }
    const facet = entry as Record<string, unknown>;
    return {
      name: requiredString(facet, 'name', `${path}[${index}].name`, operation),
      // A value may legitimately be empty — "draft" and "draft:" are different claims — so this is
      // a type check rather than a presence check.
      value:
        typeof facet['value'] === 'string'
          ? (facet['value'] as string)
          : invalid(
              `${operation}: '${path}[${index}].value' must be a string; received ${describe(facet['value'])}.`,
            ),
    };
  });
}

function tags(
  source: Record<string, unknown>,
  path: string,
  operation: string,
): string[] {
  const value = source['tags'] ?? [];
  if (!Array.isArray(value)) {
    return invalid(`${operation} needs an array '${path}'; received ${describe(value)}.`);
  }
  return value.map((entry, index) => {
    if (typeof entry !== 'string' || entry.trim() === '') {
      return invalid(
        `${operation}: '${path}[${index}]' must be a non-empty string; received ${describe(entry)}.`,
      );
    }
    return entry;
  });
}

/**
 * The `document-store` tool surface, in the shape `graph-store` established and four contexts
 * before it use.
 *
 * 🔴 Named `document.*` for the **aggregate**, not the context, so F3 reads
 * `data-store document.add` exactly as it reads `data-store graph.create`. Two contexts under one
 * product root presenting two naming dialects is the thing F1 being sequenced first was meant to
 * prevent.
 *
 * 🔴 **`kind` selects the bus.** `dispatch` reads `kind === 'command' ? commandBus : queryBus`, so
 * a descriptor disagreeing with its handler's decorator is listed correctly by `--help` and fails
 * at dispatch — how SCM shipped four promotion-record commands on the query bus. Each `kind` below
 * was checked against the decorator in `document-store-handlers.ts`, and the spec **dispatches**
 * every one rather than inspecting the list.
 */
export function createDocumentStoreToolOperations(): readonly ToolOperationDescriptor[] {
  return [
    {
      name: 'document.add',
      summary:
        'Store a document with its metadata. Facets and tags are optional, and empty is normal',
      kind: 'command',
      validate: (input) => {
        const document = object(input, 'document', 'document.add');
        const body = document['body'];
        if (typeof body !== 'string') {
          invalid(
            `document.add needs a string 'document.body'; received ${describe(body)}. ` +
              'An empty string is valid; absent is not.',
          );
        }
        return {
          document: {
            documentId: requiredString(
              document,
              'documentId',
              'document.documentId',
              'document.add',
            ),
            title: requiredString(document, 'title', 'document.title', 'document.add'),
            kind: requiredString(
              document,
              'kind',
              'document.kind',
              'document.add',
            ) as DocumentKind,
            path: requiredString(document, 'path', 'document.path', 'document.add'),
            body: body as string,
            facets: facets(document, 'document.facets', 'document.add'),
            tags: tags(document, 'document.tags', 'document.add'),
          } satisfies StoredDocument,
        };
      },
      createRequest: (input) =>
        new AddDocumentCommand(input['document'] as StoredDocument),
    },
    {
      name: 'document.get',
      summary: 'One document by id, or nothing',
      kind: 'query',
      validate: (input) => ({
        'document-id': requiredString(input, 'document-id', 'document-id', 'document.get'),
      }),
      createRequest: (input) => new GetDocumentQuery(input['document-id'] as string),
    },
    {
      name: 'document.remove',
      summary:
        'Remove a document, so it can be added again. Removing something absent is a no-op',
      kind: 'command',
      validate: (input) => ({
        'document-id': requiredString(
          input,
          'document-id',
          'document-id',
          'document.remove',
        ),
      }),
      createRequest: (input) =>
        new RemoveDocumentCommand(input['document-id'] as string),
    },
    {
      name: 'document.search',
      summary:
        'Search by full text, kind, tags and facets. Full text and tags go through FTS5; facets are an exact match',
      kind: 'query',
      validate: (input) => {
        const criteria = object(input, 'criteria', 'document.search');
        const limit = criteria['limit'];
        if (limit !== undefined && typeof limit !== 'number') {
          invalid(
            `document.search needs a number 'criteria.limit'; received ${describe(limit)}.`,
          );
        }
        const text = criteria['text'];
        if (text !== undefined && typeof text !== 'string') {
          invalid(
            `document.search needs a string 'criteria.text'; received ${describe(text)}.`,
          );
        }
        const kind = criteria['kind'];
        if (kind !== undefined && typeof kind !== 'string') {
          invalid(
            `document.search needs a string 'criteria.kind'; received ${describe(kind)}.`,
          );
        }
        const built = {
          ...(text === undefined ? {} : { text: text as string }),
          ...(kind === undefined ? {} : { kind: kind as DocumentKind }),
          ...(limit === undefined ? {} : { limit: limit as number }),
          tags: tags(criteria, 'criteria.tags', 'document.search'),
          facets: facets(criteria, 'criteria.facets', 'document.search'),
        } satisfies DocumentSearchCriteria;
        // 🔴 Rejected here, not only in the domain. `assertCriteriaAreUsable` throws a
        // `DocumentStoreError`, which `dispatch` can only report as a generic `HANDLER_FAILURE` at
        // exit 1 — so empty criteria arrived as a *failure* while every other bad input arrived as
        // `INVALID_INPUT` at exit 2. A caller branching on `error.code` could not tell "you asked
        // nothing" from "the store broke". The domain guard stays; it answers to callers that never
        // pass through a transport.
        if (
          !built.text?.trim() &&
          !built.kind &&
          built.tags.length === 0 &&
          built.facets.length === 0
        ) {
          invalid(
            'document.search needs at least one of: criteria.text, criteria.kind, criteria.tags, ' +
              'criteria.facets. Empty criteria would return the whole corpus, which is never what ' +
              'a caller meant.',
          );
        }
        return { criteria: built };
      },
      createRequest: (input) =>
        new SearchDocumentsQuery(input['criteria'] as DocumentSearchCriteria),
    },
  ];
}
