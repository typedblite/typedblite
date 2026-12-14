// Reads what `npm pack --json` prints for one package, whichever npm printed it.
//
// 🔴 npm 11 and earlier print an array with one entry per package; npm 12 prints an object keyed by package name. Indexing the
// output with `[0]` gives `undefined` on npm 12, so check-packages, the clean room and the tour all failed there with
// "Cannot read properties of undefined".

/** The one package's entry (its `filename`, `files` and the rest) in the output of `npm pack --json` run in one package's folder. */
export function packResult(stdout) {
  const parsed = JSON.parse(stdout);
  const entries = Array.isArray(parsed) ? parsed : Object.values(parsed ?? {});
  if (entries.length !== 1) throw new Error(`npm pack --json described ${entries.length} packages, not one.`);
  return entries[0];
}
