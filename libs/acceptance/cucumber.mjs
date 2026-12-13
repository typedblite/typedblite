// tsx is preloaded by the `test` target (`node --import tsx`), so every file here may be TypeScript. The step and support files are plain
// TypeScript with no decorators: the Nest handlers they exercise are the libraries' built `out/`, which `tsc` has already given
// their decorator metadata.
//
// `ACCEPTANCE_ENGINE=typedb` (the `test-server` target) runs the same features with the stores on a TypeDB server. A server keeps
// no change log, so `@change-log` scenarios (full-text search, compaction) run only locally, and `@typedb-server` scenarios, which
// check that a server refuses those by name, run only there.
const onTypeDBServer = (process.env.ACCEPTANCE_ENGINE ?? 'typedblite') === 'typedb';

export default {
  import: ['features/support/**/*.ts', 'features/**/*.steps.ts'],
  paths: ['features/**/*.feature'],
  format: ['progress'],
  tags: onTypeDBServer ? 'not @change-log' : 'not @typedb-server',
};
