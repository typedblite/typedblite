import { afterAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * The bundle the editor runs: `dist/main.mjs`, one file with the two schemas beside it and no `node_modules`. esbuild does not emit
 * `design:paramtypes`, so a constructor parameter without `@Inject` is left undefined in the bundle and nowhere else this suite
 * runs. This is the spec that sees it. `nx run data-store:test` bundles first.
 */
const DIST = join(import.meta.dirname, '..', 'dist');
const tidy: string[] = [];
afterAll(async () => {
  await Promise.all(tidy.map((path) => rm(path, { recursive: true, force: true })));
});

function sidecar(root: string, request: object, cwd: string): Promise<{ code: number | null; stdout: string }> {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env['DATA_STORE_ROOT'];
    const child = spawn(process.execPath, [join(DIST, 'main.mjs'), '--sidecar', '--root', root], { cwd, env });
    let stdout = '';
    child.stdout.on('data', (chunk) => (stdout += String(chunk)));
    child.on('close', (code) => resolve({ code, stdout }));
    child.stdin.end(`${JSON.stringify(request)}\n`);
  });
}

describe('the data-store bundle', () => {
  it('ships the two schemas beside it', () => {
    expect(existsSync(join(DIST, 'document-store.schema.typeqlite'))).toBe(true);
    expect(existsSync(join(DIST, 'graph-store.schema.typeqlite'))).toBe(true);
  });

  it('ingests a folder into both stores as a sidecar, from a directory that is not the project', async () => {
    const project = await mkdtemp(join(tmpdir(), 'bundle-project-'));
    const elsewhere = await mkdtemp(join(tmpdir(), 'bundle-cwd-'));
    tidy.push(project, elsewhere);
    await mkdir(join(project, '.data'));
    await writeFile(join(project, '.data', 'project.json'), JSON.stringify({ version: 1, project: 'bundled' }));
    await mkdir(join(project, 'docs'));
    await writeFile(join(project, 'docs', 'a.md'), '# A\n\nSee [b](b.md).\n');
    await writeFile(join(project, 'docs', 'b.md'), '# B\n');

    const { code, stdout } = await sidecar(project, { operation: 'documentation.ingest', input: { path: 'docs' } }, elsewhere);

    expect(code).toBe(0);
    const envelope = JSON.parse(stdout.trim().split('\n')[0] ?? '{}');
    expect(envelope.status).toBe('success');
    expect(envelope.data).toMatchObject({ filesRead: 2, added: 2, graph: 'bundled:documentation', nodes: { added: 2 }, edges: { added: 1 } });
  }, 60_000);
});
