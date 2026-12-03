// tsx is preloaded by the `test` target (`node --import tsx`), so every file here may be TypeScript. The step and support files are plain
// TypeScript with no decorators: the Nest handlers they exercise are the libraries' built `out/`, which `tsc` has already given
// their decorator metadata.
export default {
  import: ['features/support/**/*.ts', 'features/**/*.steps.ts'],
  paths: ['features/**/*.feature'],
  format: ['progress'],
};
