import { describe, expect, it, vi } from 'vitest';

import { HostRequestError, HostUnavailableError } from '../src/host/host-client';
import { formatReport, problemCount, projectRelative, runIngest, summaryLine, type IngestDeps, type IngestReportView, type IngestUi } from '../src/data-store/ingest';

const report = (over: Partial<IngestReportView> = {}): IngestReportView => ({
  scope: { path: 'docs', folder: true },
  filesRead: 3,
  added: 2,
  updated: 1,
  unchanged: 0,
  retired: [],
  graph: 'acme:documentation',
  nodes: { added: 2, updated: 1, unchanged: 0, removed: 0 },
  edges: { added: 4, removed: 0, unchanged: 0 },
  notIngested: [],
  unreadable: [],
  excluded: [],
  problems: { malformedFrontMatter: [], unknownKinds: [], invalidFacetNames: [], references: [], links: [] },
  ...over,
});
const problem = (file: string, line?: number) => ({ type: 'unresolved-link', file, ...(line === undefined ? {} : { line }), detail: 'nope' });

describe('the report as text', () => {
  it('summarises a clean run in one line', () => {
    expect(summaryLine(report())).toBe('Ingested docs: 3 files read, 2 added, 1 updated, 0 unchanged.');
    expect(summaryLine(report({ scope: { path: '', folder: true }, filesRead: 1, retired: [{ documentId: 'a', path: 'a.md' }] }))).toBe(
      'Ingested the project: 1 file read, 2 added, 1 updated, 0 unchanged, 1 retired.',
    );
  });

  it('counts every kind of thing that needs attention', () => {
    const r = report({
      notIngested: [{ path: 'a.md', reason: 'r' }],
      unreadable: [{ path: 'b.md', reason: 'r' }],
      problems: { malformedFrontMatter: [problem('c.md')], unknownKinds: [problem('d.md')], invalidFacetNames: [problem('e.md')], references: [problem('f.md')], links: [problem('g.md', 2)] },
    });
    expect(problemCount(r)).toBe(6);
    expect(summaryLine(r)).toMatch(/6 problems to look at\. 1 link to no known document\.$/);
  });

  it('counts unresolved links apart: they alone are not a problem to look at', () => {
    const r = report({ problems: { ...report().problems, links: [problem('g.md'), problem('h.md')] } });
    expect(problemCount(r)).toBe(0);
    expect(summaryLine(r)).toMatch(/0 unchanged\. 2 links to no known document\.$/);
  });

  it('puts the unresolved links last of the problems, with file and line, and names what was not entered', () => {
    const lines = formatReport(
      report({
        retired: [{ documentId: 'old', path: 'old.md' }],
        notIngested: [{ path: 'a.md', reason: 'bad id' }],
        unreadable: [{ path: 'b.md', reason: 'EACCES' }],
        excluded: [{ path: 'node_modules', reason: 'node_modules' }],
        problems: {
          malformedFrontMatter: [problem('m.md', 1)],
          unknownKinds: [problem('k.md')],
          invalidFacetNames: [problem('i.md')],
          references: [problem('r.md', 4)],
          links: [problem('l.md', 9)],
        },
      }),
    ).join('\n');
    const order = ['Retired', 'Not stored', 'Could not be read', 'Malformed front matter', 'Unknown kinds', 'Invalid facet names', 'References that did not resolve', 'Links that did not resolve', 'Not entered'].map((title) => lines.indexOf(title));
    expect(order.every((at) => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(lines).toContain('l.md:9: nope');
    expect(lines).toContain('k.md: nope');
    expect(lines).toContain('Graph acme:documentation: nodes 2 added');
  });

  it('prints no section for nothing', () => {
    expect(formatReport(report())).toHaveLength(2);
  });
});

describe('projectRelative', () => {
  it('makes a path relative with forward slashes, and the root itself empty', () => {
    expect(projectRelative('/work/p', '/work/p/docs/a')).toBe('docs/a');
    expect(projectRelative('/work/p/', '/work/p')).toBe('');
    expect(projectRelative('C:\\work\\p', 'C:\\work\\p\\docs\\a.md')).toBe('docs/a.md');
  });
  it('refuses a path outside the root, and a sibling that shares its prefix', () => {
    expect(projectRelative('/work/p', '/elsewhere')).toBeUndefined();
    expect(projectRelative('/work/p', '/work/p2/docs')).toBeUndefined();
  });
});

function setup(over: Partial<IngestDeps> = {}) {
  const ui = { pickFolder: vi.fn(async () => 'picked' as string | undefined), showReport: vi.fn(), showError: vi.fn() } satisfies IngestUi;
  const ingest = vi.fn(async (_root: string, _path: string) => report());
  const deps: IngestDeps = { roots: ['/work/p'], exists: async () => true, ingest, ui, rootFor: (path) => (path.startsWith('/work/p') ? '/work/p' : undefined), ...over };
  return { ui, ingest, deps };
}

describe('Ingest documentation', () => {
  it('from the palette ingests the workspace’s docs/ when it exists, without asking', async () => {
    const { ui, ingest, deps } = setup();
    await runIngest(deps);
    expect(ingest).toHaveBeenCalledWith('/work/p', 'docs');
    expect(ui.pickFolder).not.toHaveBeenCalled();
    expect(ui.showReport).toHaveBeenCalledWith(expect.any(Array), 'Ingested docs: 3 files read, 2 added, 1 updated, 0 unchanged.', false);
  });

  it('from the palette asks for a folder when there is no docs/, and does nothing on a cancel', async () => {
    const { ui, ingest, deps } = setup({ exists: async () => false });
    await runIngest(deps);
    expect(ui.pickFolder).toHaveBeenCalledWith('/work/p');
    expect(ingest).toHaveBeenCalledWith('/work/p', 'picked');
    ui.pickFolder.mockResolvedValueOnce(undefined);
    ingest.mockClear();
    await runIngest(deps);
    expect(ingest).not.toHaveBeenCalled();
    expect(ui.showError).not.toHaveBeenCalled();
  });

  it('from the Explorer uses the clicked folder or file, even when docs/ exists', async () => {
    const { ui, ingest, deps } = setup();
    await runIngest({ ...deps, target: '/work/p/guides' });
    await runIngest({ ...deps, target: '/work/p/README.md' });
    expect(ingest.mock.calls).toEqual([['/work/p', 'guides'], ['/work/p', 'README.md']]);
    expect(ui.pickFolder).not.toHaveBeenCalled();
  });

  it('marks the report as having problems, and not for links alone', async () => {
    const { ui, deps } = setup({ ingest: async () => report({ problems: { ...report().problems, references: [problem('a.md', 1)] } }) });
    await runIngest(deps);
    expect(ui.showReport.mock.calls[0]?.[2]).toBe(true);
    const links = setup({ ingest: async () => report({ problems: { ...report().problems, links: [problem('a.md', 1)] } }) });
    await runIngest(links.deps);
    expect(links.ui.showReport.mock.calls[0]?.[2]).toBe(false);
  });

  it('says to open a folder when there is none, and when the clicked path is in none', async () => {
    const { ui, ingest, deps } = setup({ roots: [] });
    await runIngest(deps);
    expect(ui.showError).toHaveBeenCalledWith(expect.stringContaining('Open a folder'));
    await runIngest({ ...deps, target: '/elsewhere/x' });
    expect(ui.showError).toHaveBeenLastCalledWith(expect.stringContaining('not inside an open workspace folder'));
    expect(ingest).not.toHaveBeenCalled();
  });

  it('offers to create the project when the folder is not one', async () => {
    const { ui, deps } = setup({ ingest: async () => Promise.reject(new HostRequestError('no-workspace', 'x', 'documentation.ingest')) });
    await runIngest(deps);
    expect(ui.showError).toHaveBeenCalledWith(expect.stringContaining('not a TypeDBLite project yet'), 'init');
  });

  it('explains any other failure of the data store, and an unreachable one, instead of throwing', async () => {
    const refused = setup({ ingest: async () => Promise.reject(new HostRequestError('INVALID_INPUT', 'bad path', 'documentation.ingest')) });
    await runIngest(refused.deps);
    expect(refused.ui.showError).toHaveBeenCalledWith('bad path');
    const down = setup({ ingest: async () => Promise.reject(new HostUnavailableError('no node')) });
    await runIngest(down.deps);
    expect(down.ui.showError).toHaveBeenCalledWith('no node');
  });

  it('lets a fault that is not the data store’s through', async () => {
    const { deps } = setup({ ingest: async () => Promise.reject(new Error('bug')) });
    await expect(runIngest(deps)).rejects.toThrow('bug');
  });
});
