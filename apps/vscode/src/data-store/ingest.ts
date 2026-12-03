import { HostRequestError, HostUnavailableError } from '../host/host-client.js';
import { DATA_STORE_ERROR_NO_PROJECT } from './constants.js';

/** The part of an `IngestReport` this reads. The shape is the data store's (`documentation.ingest`); a field not named here is not used. */
export interface Problem {
  readonly type: string;
  readonly file: string;
  readonly line?: number;
  readonly detail: string;
}
export interface IngestReportView {
  readonly scope: { readonly path: string; readonly folder: boolean };
  readonly filesRead: number;
  readonly added: number;
  readonly updated: number;
  readonly unchanged: number;
  readonly retired: readonly { readonly documentId: string; readonly path: string }[];
  readonly graph: string;
  readonly nodes: { readonly added: number; readonly updated: number; readonly unchanged: number; readonly removed: number };
  readonly edges: { readonly added: number; readonly removed: number; readonly unchanged: number };
  readonly notIngested: readonly { readonly path: string; readonly reason: string }[];
  readonly unreadable: readonly { readonly path: string; readonly reason: string }[];
  readonly excluded: readonly { readonly path: string; readonly reason: string }[];
  readonly problems: {
    readonly malformedFrontMatter: readonly Problem[];
    readonly unknownKinds: readonly Problem[];
    readonly invalidFacetNames: readonly Problem[];
    readonly references: readonly Problem[];
    readonly links: readonly Problem[];
  };
}

const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count === 1 ? one : many}`;

/**
 * How many things need attention: every kind of problem except links, and every file that was not stored or could not be read.
 *
 * 🔴 **A link that names no known document is counted apart** (the feature's Deferred item, decided here). A link to a file outside
 * the corpus and a link to a file that is gone are the same `unresolved-link`, and on this repository's own `docs/` all 51 are the
 * first kind. Counted with the rest they would turn every ingest of a normal corpus into a warning that hides the one that is real.
 * They stay in the report, last, with file and line.
 */
export function problemCount(report: IngestReportView): number {
  const { malformedFrontMatter, unknownKinds, invalidFacetNames, references } = report.problems;
  return malformedFrontMatter.length + unknownKinds.length + invalidFacetNames.length + references.length + report.notIngested.length + report.unreadable.length;
}

/** The notification's one line. */
export function summaryLine(report: IngestReportView): string {
  const where = report.scope.path === '' ? 'the project' : report.scope.path;
  const retired = report.retired.length > 0 ? `, ${report.retired.length} retired` : '';
  const head = `Ingested ${where}: ${plural(report.filesRead, 'file')} read, ${report.added} added, ${report.updated} updated, ${report.unchanged} unchanged${retired}.`;
  const problems = problemCount(report);
  const links = report.problems.links.length;
  return [head, problems === 0 ? '' : `${plural(problems, 'problem')} to look at.`, links === 0 ? '' : `${plural(links, 'link')} to no known document.`].filter((part) => part !== '').join(' ');
}

const where = (problem: Problem) => `${problem.file}${problem.line === undefined ? '' : `:${problem.line}`}`;

function section(title: string, lines: readonly string[]): string[] {
  return lines.length === 0 ? [] : ['', `${title} (${lines.length})`, ...lines.map((line) => `  ${line}`)];
}

/**
 * The full report as text for the output channel. Problems come in a fixed order, **unresolved links last**: on a corpus that
 * names files outside itself they are the longest list, and the ones that say a document is wrong come first.
 */
export function formatReport(report: IngestReportView): string[] {
  const { problems } = report;
  return [
    summaryLine(report),
    `Graph ${report.graph}: nodes ${report.nodes.added} added, ${report.nodes.updated} updated, ${report.nodes.unchanged} unchanged, ${report.nodes.removed} removed; ` +
      `edges ${report.edges.added} added, ${report.edges.removed} removed, ${report.edges.unchanged} unchanged.`,
    ...section('Retired', report.retired.map((entry) => `${entry.documentId} (${entry.path})`)),
    ...section('Not stored', report.notIngested.map((entry) => `${entry.path}: ${entry.reason}`)),
    ...section('Could not be read', report.unreadable.map((entry) => `${entry.path}: ${entry.reason}`)),
    ...section('Malformed front matter', problems.malformedFrontMatter.map((p) => `${where(p)}: ${p.detail}`)),
    ...section('Unknown kinds', problems.unknownKinds.map((p) => `${where(p)}: ${p.detail}`)),
    ...section('Invalid facet names', problems.invalidFacetNames.map((p) => `${where(p)}: ${p.detail}`)),
    ...section('References that did not resolve', problems.references.map((p) => `${where(p)}: ${p.detail}`)),
    ...section('Links that did not resolve', problems.links.map((p) => `${where(p)}: ${p.detail}`)),
    ...section('Not entered', report.excluded.map((entry) => `${entry.path} (${entry.reason})`)),
  ];
}

/** A path inside the project as the data store takes it: relative to the root, forward slashes, `''` for the root itself. */
export function projectRelative(root: string, path: string): string | undefined {
  const norm = (value: string) => value.replace(/\\/g, '/').replace(/\/+$/, '');
  const base = norm(root);
  const target = norm(path);
  if (target === base) return '';
  return target.startsWith(`${base}/`) ? target.slice(base.length + 1) : undefined;
}

/** What the command needs from the editor, so the decisions here run without it. */
export interface IngestUi {
  /** Ask for a folder of the project. `undefined` is a cancel. */
  pickFolder(root: string): Promise<string | undefined>;
  showReport(lines: readonly string[], summary: string, hasProblems: boolean): void;
  showError(message: string, action?: 'init'): void;
}

export interface IngestDeps {
  readonly roots: readonly string[];
  readonly exists: (path: string) => Promise<boolean>;
  readonly ingest: (root: string, path: string) => Promise<IngestReportView>;
  readonly ui: IngestUi;
  /** `fsPath` of the clicked Explorer item, or nothing from the palette. */
  readonly target?: string;
  readonly rootFor: (path: string) => string | undefined;
}

/**
 * *Ingest documentation* (feature doc, Phase 00 decision 5). From the palette: the workspace's `docs/` when it exists, else ask.
 * From the Explorer: always what was clicked. The project root is the workspace folder that holds the path.
 */
export async function runIngest(deps: IngestDeps): Promise<void> {
  const { ui } = deps;
  const root = deps.target === undefined ? deps.roots[0] : deps.rootFor(deps.target);
  if (root === undefined) {
    ui.showError(deps.target === undefined ? 'Open a folder first: documentation is ingested from a workspace folder.' : 'That path is not inside an open workspace folder.');
    return;
  }
  let path: string | undefined;
  if (deps.target !== undefined) {
    path = projectRelative(root, deps.target);
  } else {
    const docs = `${root.replace(/[\\/]+$/, '')}/docs`;
    path = (await deps.exists(docs)) ? 'docs' : await ui.pickFolder(root);
  }
  if (path === undefined) return;
  try {
    const report = await deps.ingest(root, path);
    ui.showReport(formatReport(report), summaryLine(report), problemCount(report) > 0);
  } catch (error) {
    if (error instanceof HostRequestError && error.code === DATA_STORE_ERROR_NO_PROJECT) {
      ui.showError(`${root} is not a TypeDBLite project yet: it has no .data/project.json.`, 'init');
    } else if (error instanceof HostRequestError || error instanceof HostUnavailableError) {
      ui.showError(error.message);
    } else {
      throw error;
    }
  }
}
