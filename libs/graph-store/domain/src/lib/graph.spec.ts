import { describe, expect, it } from 'vitest';
import {
  assertEdgeIsWellFormed,
  assertGraphIsWellFormed,
  assertNodeIsWellFormed,
  DuplicateGraphError,
  EdgeNotFoundError,
  GraphNodeAddedEvent,
  GraphStoreError,
  NodeNotFoundError,
  nodeFacetFromAttribute,
  nodeFacetToAttribute,
  normaliseNodeFacet,
  normalisedNode,
} from './graph.js';

/**
 * The domain's invariants, checked in the layer that owns them.
 *
 * These are plain unit tests, not the Screenplay suite: `features/graph-store.feature` exercises
 * the same rules *through the CQRS buses*, which proves they are wired up. This proves they are
 * correct. Both matter — a rule that holds in isolation and is never dispatched is not enforced.
 */
describe('graph invariants', () => {
  it('accepts a well-formed graph', () => {
    expect(() =>
      assertGraphIsWellFormed({ graphId: 'g-1', graphName: 'Architecture' }),
    ).not.toThrow();
  });

  it('refuses a graph with no id — it is the identity replication agrees on', () => {
    expect(() =>
      assertGraphIsWellFormed({ graphId: '   ', graphName: 'Nameless' }),
    ).toThrow(GraphStoreError);
  });

  it('refuses a graph with no name', () => {
    expect(() =>
      assertGraphIsWellFormed({ graphId: 'g-1', graphName: '' }),
    ).toThrow(GraphStoreError);
  });

  it('accepts an edge between two different nodes', () => {
    expect(() =>
      assertEdgeIsWellFormed({
        edgeId: 'e-1',
        sourceNodeId: 'n-1',
        targetNodeId: 'n-2',
      }),
    ).not.toThrow();
  });

  it('refuses an edge from a node to itself', () => {
    expect(() =>
      assertEdgeIsWellFormed({
        edgeId: 'e-loop',
        sourceNodeId: 'n-1',
        targetNodeId: 'n-1',
      }),
    ).toThrow(/connects node "n-1" to itself/);
  });
});

/**
 * The refusal types, which is how this context tells a transport "no" from "broken".
 *
 * 🔴 `exitCode` is the load-bearing field. `CqrsToolRuntime` reads it when an error carries one and
 * defaults to `failure` when it does not — so a duplicate that forgot its exit code would be
 * reported to a caller as a crash rather than a refusal, and a script branching on the exit status
 * would retry something that will never succeed.
 */
describe('graph store errors', () => {
  it('defaults to a generic code and no exit code — the domain does not claim a refusal it cannot see', () => {
    const error = new GraphStoreError('something went wrong');

    expect(error.code).toBe('graph-store-error');
    expect(error.exitCode).toBeUndefined();
    expect(error.name).toBe('GraphStoreError');
  });

  it('reports a duplicate graph as refused, not broken', () => {
    const error = new DuplicateGraphError('g-1');

    expect(error.code).toBe('duplicate-graph');
    // 3 is TOOL_EXIT_CODES.conflict, duplicated here on purpose: a `type:domain` package must not
    // depend on the tooling runtime to name a number.
    expect(error.exitCode).toBe(3);
    expect(error.name).toBe('DuplicateGraphError');
    expect(error.message).toContain('g-1');
  });

  it('is still a GraphStoreError, so a caller catching the base type catches it', () => {
    expect(new DuplicateGraphError('g-1')).toBeInstanceOf(GraphStoreError);
  });
});

describe('GraphNodeAddedEvent', () => {
  /** ADR-004: diagnostics are *returned* by the engine and carried on the event, not emitted. */
  it('carries the engine diagnostics alongside the ids', () => {
    const event = new GraphNodeAddedEvent('n-1', 'g-1', []);

    expect(event.nodeId).toBe('n-1');
    expect(event.graphId).toBe('g-1');
    expect(event.diagnostics).toEqual([]);
  });
});

describe('node facets (ADR-016 D8)', () => {
  it('normalises name and value to lower case and trims them, as a document facet is', () => {
    expect(normaliseNodeFacet({ name: ' Status ', value: ' Accepted ' })).toEqual({ name: 'status', value: 'accepted' });
  });

  it('refuses a blank name and a name carrying the separator', () => {
    expect(() => normaliseNodeFacet({ name: ' ', value: 'x' })).toThrow('needs a name');
    expect(() => normaliseNodeFacet({ name: 'a:b', value: 'x' })).toThrow("contains ':'");
  });

  it('is stored as name:value and read back, splitting at the first colon only', () => {
    expect(nodeFacetToAttribute({ name: 'Status', value: 'Accepted' })).toBe('status:accepted');
    expect(nodeFacetFromAttribute('link:http://x')).toEqual({ name: 'link', value: 'http://x' });
    expect(() => nodeFacetFromAttribute('nocolon')).toThrow('no \':\'');
  });

  it('a node is normalised, de-duplicated and ordered, and a node with no facets keeps none', () => {
    const node = { nodeId: 'a', graphId: 'g', label: 'A' };
    expect(normalisedNode(node)).toEqual(node);
    expect('facets' in normalisedNode(node)).toBe(false);
    expect(
      normalisedNode({ ...node, facets: [{ name: 'Z', value: '1' }, { name: 'a', value: '2' }, { name: 'z', value: '1' }] }).facets,
    ).toEqual([{ name: 'a', value: '2' }, { name: 'z', value: '1' }]);
  });

  it('an empty facet list stays an empty list, which is a node that has none', () => {
    expect(normalisedNode({ nodeId: 'a', graphId: 'g', label: 'A', facets: [] }).facets).toEqual([]);
  });
});

describe('node and edge input', () => {
  it('refuses a node with no id and a blank revision, and accepts one with neither revision nor facets', () => {
    expect(() => assertNodeIsWellFormed({ nodeId: ' ', graphId: 'g', label: 'A' })).toThrow('needs a node-id');
    expect(() => assertNodeIsWellFormed({ nodeId: 'a', graphId: 'g', label: 'A', revision: ' ' })).toThrow('blank revision');
    expect(() => assertNodeIsWellFormed({ nodeId: 'a', graphId: 'g', label: 'A' })).not.toThrow();
  });

  it('refuses a blank edge label and a self edge, and accepts an edge with no label', () => {
    expect(() => assertEdgeIsWellFormed({ edgeId: 'e', sourceNodeId: 'a', targetNodeId: 'b', label: ' ' })).toThrow('blank label');
    expect(() => assertEdgeIsWellFormed({ edgeId: 'e', sourceNodeId: 'a', targetNodeId: 'a' })).toThrow('to itself');
    expect(() => assertEdgeIsWellFormed({ edgeId: 'e', sourceNodeId: 'a', targetNodeId: 'b' })).not.toThrow();
  });
});

describe('refusals a caller can branch on', () => {
  it('a missing node and a missing edge carry a code and the refused exit code', () => {
    const node = new NodeNotFoundError('n-1');
    expect([node.code, node.exitCode]).toEqual(['node-not-found', 3]);
    expect(node.message).toContain('n-1');
    const edge = new EdgeNotFoundError('e-1');
    expect([edge.code, edge.exitCode]).toEqual(['edge-not-found', 3]);
  });
});
