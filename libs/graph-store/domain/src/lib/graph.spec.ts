import { describe, expect, it } from 'vitest';
import {
  assertEdgeIsWellFormed,
  assertGraphIsWellFormed,
  DuplicateGraphError,
  GraphNodeAddedEvent,
  GraphStoreError,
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
  /** ADR-021: diagnostics are *returned* by the engine and carried on the event, not emitted. */
  it('carries the engine diagnostics alongside the ids', () => {
    const event = new GraphNodeAddedEvent('n-1', 'g-1', []);

    expect(event.nodeId).toBe('n-1');
    expect(event.graphId).toBe('g-1');
    expect(event.diagnostics).toEqual([]);
  });
});
