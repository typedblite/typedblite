import {
  assertEdgeIsWellFormed,
  assertGraphIsWellFormed,
  GraphStoreError,
} from './graph';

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
