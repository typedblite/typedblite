/**
 * The repository port's injection token.
 *
 * A symbol-free string token, matching this repository's other contexts, so a `DynamicModule` can
 * supply an implementation without the application layer importing infrastructure.
 */
export const GRAPH_REPOSITORY = 'GRAPH_REPOSITORY';
