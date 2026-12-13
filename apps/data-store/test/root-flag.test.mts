import { afterAll, describe, expect, it } from 'vitest';
import { spawn } from 'node:child_process';
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/**
 * `--root <directory>` after `--sidecar`, `--mcp` or `--repl` is `DATA_STORE_ROOT`: a client that starts the process (the editor) can
 * pass arguments and cannot set a working directory or an environment, so this is how it names the project.
 */
const BIN = join(import.meta.dirname, '..', 'out', 'main.js');
const tidy: string[] = [];
afterAll(async () => {
  await Promise.all(tidy.map((path) => rm(path, { recursive: true, force: true })));
});

async function marked(name: string): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), 'root-flag-'));
  tidy.push(root);
  await mkdir(join(root, '.data'), { recursive: true });
  await writeFile(join(root, '.data', 'project.json'), JSON.stringify({ version: 1, project: name }));
  return root;
}

function run(args: string[], cwd: string, stdin = ''): Promise<{ code: number | null; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const env = { ...process.env };
    delete env['DATA_STORE_ROOT'];
    for (const name of ['DATA_STORE_ENGINE', 'TYPEDB_URL', 'TYPEDB_DATABASE', 'TYPEDB_USERNAME', 'TYPEDB_PASSWORD']) delete env[name];
    const child = spawn(process.execPath, [BIN, ...args], { cwd, env });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk) => (stdout += String(chunk)));
    child.stderr.on('data', (chunk) => (stderr += String(chunk)));
    child.on('close', (code) => resolve({ code, stdout, stderr }));
    child.stdin.end(stdin);
  });
}

describe('--root', () => {
  it('names the project for the sidecar, whatever directory the process starts in', async () => {
    const project = await marked('named');
    const elsewhere = await mkdtemp(join(tmpdir(), 'root-flag-cwd-'));
    tidy.push(elsewhere);
    await mkdir(join(project, 'docs'));
    await writeFile(join(project, 'docs', 'a.md'), '# A\n');

    const request = `${JSON.stringify({ operation: 'documentation.ingest', input: { path: 'docs' } })}\n`;
    const { code, stdout } = await run(['--sidecar', '--root', project], elsewhere, request);

    expect(code).toBe(0);
    const envelope = JSON.parse(stdout.trim().split('\n')[0] ?? '{}');
    expect(envelope.status).toBe('success');
    expect(envelope.data).toMatchObject({ filesRead: 1, added: 1, graph: 'named:documentation' });
  }, 60_000);

  it('without it the same sidecar finds no project in that directory', async () => {
    const elsewhere = await mkdtemp(join(tmpdir(), 'root-flag-cwd-'));
    tidy.push(elsewhere);
    const request = `${JSON.stringify({ operation: 'documentation.ingest', input: { path: 'docs' } })}\n`;
    const { stdout } = await run(['--sidecar'], elsewhere, request);
    expect(JSON.parse(stdout.trim().split('\n')[0] ?? '{}').status).toBe('error');
  }, 60_000);

  it('is refused without a directory, and is not taken from an operation’s own flags', async () => {
    const elsewhere = await mkdtemp(join(tmpdir(), 'root-flag-cwd-'));
    tidy.push(elsewhere);
    const missing = await run(['--sidecar', '--root'], elsewhere);
    expect(missing.code).toBe(2);
    expect(missing.stderr).toContain('--root needs a directory');
    const operation = await run(['graph.get', '--graph-id', 'g', '--root', elsewhere], elsewhere);
    expect(operation.stderr + operation.stdout).not.toContain('--root needs');
  }, 60_000);
});

/** `--engine <name>` after a long-lived mode is `DATA_STORE_ENGINE`, for the same reason as `--root` (ADR-019, Phase 03). */
describe('--engine', () => {
  it('chooses the engine, and an engine it does not know is refused by name', async () => {
    const project = await marked('engine');
    const { code, stderr } = await run(['--sidecar', '--root', project, '--engine', 'postgres'], project);
    expect(code).not.toBe(0);
    expect(stderr).toContain("DATA_STORE_ENGINE is 'postgres'");
  }, 60_000);

  it('names each server variable typedb needs when they are missing', async () => {
    const project = await marked('engine');
    const { code, stderr } = await run(['--sidecar', '--root', project, '--engine', 'typedb'], project);
    expect(code).not.toBe(0);
    expect(stderr).toContain('TYPEDB_URL, TYPEDB_DATABASE, TYPEDB_USERNAME, TYPEDB_PASSWORD are not set');
  }, 60_000);

  it('is refused without a name', async () => {
    const project = await marked('engine');
    const { code, stderr } = await run(['--sidecar', '--engine'], project);
    expect(code).toBe(2);
    expect(stderr).toContain('--engine needs a name');
  }, 60_000);
});
