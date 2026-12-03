import {
  TOOL_EXIT_CODES,
  ToolRuntimeError,
  type OperationInputSchema,
  type ToolOperationDescriptor,
} from '@devx-micro/app-runtime';
import type {
  DocumentFacet,
  DocumentKind,
  DocumentSearchCriteria,
  StoredDocument,
} from '@typedblite/document-store-domain';

import {
  AddDocumentCommand,
  GetDocumentQuery,
  ListDocumentsQuery,
  RemoveDocumentCommand,
  SearchDocumentsQuery,
  UpdateDocumentCommand,
} from './document-store-messages.js';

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
 * same reason ADR-004 D4 keeps attribute values out of execution diagnostics.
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
 * 🔴 `inputSchema` restates what `validate` reads, so an agent can be offered the operation as an MCP tool
 * (nothing without one can be). The runtime never reads it, and `document-store-tool-operations.spec.ts` proves
 * each one agrees with its `validate`. `kind` is a plain string here because `validate` accepts any, and the
 * schema may not promise less than it does.
 */
const text: OperationInputSchema = { type: 'string' };
const documentIdInput: OperationInputSchema = {
  type: 'object',
  properties: { 'document-id': text },
  required: ['document-id'],
};
const facetList: OperationInputSchema = {
  type: 'array',
  items: { type: 'object', properties: { name: text, value: text }, required: ['name', 'value'] },
};
const tagList: OperationInputSchema = { type: 'array', items: text };

/** The `document` a write carries, checked field by field and refused if it names a revision (the store calculates it). */
function documentFrom(input: Record<string, unknown>, operation: string): StoredDocument {
  const document = object(input, 'document', operation);
  if ('revision' in document) {
    invalid(
      `${operation} cannot take a \`document.revision\`: the store calculates it from the content. ` +
        'Remove it from the input.',
    );
  }
  const body = document['body'];
  if (typeof body !== 'string') {
    invalid(
      `${operation} needs a string 'document.body'; received ${describe(body)}. ` +
        'An empty string is valid; absent is not.',
    );
  }
  return {
    documentId: requiredString(document, 'documentId', 'document.documentId', operation),
    title: requiredString(document, 'title', 'document.title', operation),
    kind: requiredString(document, 'kind', 'document.kind', operation) as DocumentKind,
    path: requiredString(document, 'path', 'document.path', operation),
    body: body as string,
    facets: facets(document, 'document.facets', operation),
    tags: tags(document, 'document.tags', operation),
  } satisfies StoredDocument;
}

const documentInput: OperationInputSchema = {
  type: 'object',
  properties: {
    document: {
      type: 'object',
      properties: { documentId: text, title: text, kind: text, path: text, body: text, facets: facetList, tags: tagList },
      required: ['documentId', 'title', 'kind', 'path', 'body'],
    },
  },
  required: ['document'],
};

function wholeNumber(source: Record<string, unknown>, key: string, operation: string): number | undefined {
  const raw = source[key];
  if (raw === undefined) return undefined;
  // A CLI flag (`--limit 5`) arrives as text, so digits are a number too; anything else is still refused.
  const value = typeof raw === 'string' && /^\d+$/.test(raw) ? Number(raw) : raw;
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    return invalid(`${operation} needs a whole number '${key}'; received ${describe(raw)}.`);
  }
  return value;
}

/**
 * The `document-store` tool surface, in the shape `graph-store` established.
 *
 * 🔴 Named `document.*` for the **aggregate**, not the context, so `data-store document.add` reads
 * exactly as `data-store graph.create` does. Two contexts under one product root presenting two
 * naming dialects is what sharing one shape prevents.
 *
 * 🔴 **`kind` selects the bus.** `dispatch` reads `kind === 'command' ? commandBus : queryBus`, so
 * a descriptor disagreeing with its handler's decorator is listed correctly by `--help` and fails
 * at dispatch — a command declared on the query bus is found only by calling it. Each `kind` below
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
      inputSchema: {
        type: 'object',
        properties: {
          document: {
            type: 'object',
            properties: {
              documentId: text,
              title: text,
              kind: text,
              path: text,
              body: text,
              facets: facetList,
              tags: tagList,
            },
            required: ['documentId', 'title', 'kind', 'path', 'body'],
          },
        },
        required: ['document'],
      },
      validate: (input) => ({ document: documentFrom(input, 'document.add') }),
      createRequest: (input) =>
        new AddDocumentCommand(input['document'] as StoredDocument),
    },
    {
      name: 'document.update',
      summary:
        'Replace a stored document\'s content in one transaction and store its next revision. Refuses an id nothing holds; identical content writes nothing',
      kind: 'command',
      inputSchema: documentInput,
      validate: (input) => ({ document: documentFrom(input, 'document.update') }),
      createRequest: (input) => new UpdateDocumentCommand(input['document'] as StoredDocument),
    },
    {
      name: 'document.list',
      summary:
        'Page through documents, in id order, without their bodies. Filter by kind or path prefix; carries revision and facets',
      kind: 'query',
      inputSchema: {
        type: 'object',
        properties: { kind: text, 'path-prefix': text, limit: { type: 'number' }, offset: { type: 'number' } },
      },
      validate: (input) => {
        const kind = input['kind'];
        if (kind !== undefined && typeof kind !== 'string') {
          invalid(`document.list needs a string 'kind'; received ${describe(kind)}.`);
        }
        const prefix = input['path-prefix'];
        if (prefix !== undefined && typeof prefix !== 'string') {
          invalid(`document.list needs a string 'path-prefix'; received ${describe(prefix)}.`);
        }
        const limit = wholeNumber(input, 'limit', 'document.list');
        const offset = wholeNumber(input, 'offset', 'document.list');
        if (limit !== undefined && limit <= 0) invalid(`document.list needs a positive 'limit'; received ${limit}.`);
        if (offset !== undefined && offset < 0) invalid(`document.list needs a 'offset' of zero or more; received ${offset}.`);
        return {
          ...(kind === undefined ? {} : { kind }),
          ...(prefix === undefined ? {} : { 'path-prefix': prefix }),
          ...(limit === undefined ? {} : { limit }),
          ...(offset === undefined ? {} : { offset }),
        };
      },
      createRequest: (input) =>
        new ListDocumentsQuery({
          ...(input['kind'] === undefined ? {} : { kind: input['kind'] as DocumentKind }),
          ...(input['path-prefix'] === undefined ? {} : { pathPrefix: input['path-prefix'] as string }),
          ...(input['limit'] === undefined ? {} : { limit: input['limit'] as number }),
          ...(input['offset'] === undefined ? {} : { offset: input['offset'] as number }),
        }),
    },
    {
      name: 'document.get',
      summary: 'One document by id, or nothing',
      kind: 'query',
      inputSchema: documentIdInput,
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
      inputSchema: documentIdInput,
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
      inputSchema: {
        type: 'object',
        properties: {
          criteria: {
            type: 'object',
            properties: {
              text,
              kind: text,
              limit: { type: 'number' },
              tags: tagList,
              facets: facetList,
            },
          },
        },
        required: ['criteria'],
      },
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
