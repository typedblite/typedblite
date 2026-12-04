import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import * as vscode from 'vscode';

/**
 * Takes the screenshots for the Workbench guide (`docs/guides/workbench.md`), in a real VS Code, one feature at a time. It is not a test:
 * it asserts nothing, and a feature that cannot be reached is reported and skipped.
 *
 * Run it with `TYPEQLITE_CAPTURE_DIR=<folder> TYPEQLITE_E2E_SUITE=captures.cjs node e2e/out/run.cjs` after `node esbuild.e2e.mjs`.
 *
 * 🔴 Only the **test VS Code's own window** is captured (`import -window <id>`, the id found by walking this process's parents to the
 * window that has that pid), never the screen. Everything is driven by commands, because nothing here can click: so a webview's own tabs
 * (the explorer's Table and Graph) are not reached from here.
 */
const WORKSPACE = process.env['TYPEQLITE_E2E_WORKSPACE']!;
const OUT = process.env['TYPEQLITE_CAPTURE_DIR']!;
const NODE = process.execPath;
const sleep = (ms: number) => new Promise((done) => setTimeout(done, ms));
const exec = vscode.commands.executeCommand;

function ancestors(): number[] {
  const found: number[] = [];
  for (let pid = process.pid; pid > 1; ) {
    found.push(pid);
    pid = Number(readFileSync(`/proc/${pid}/stat`, 'utf8').replace(/^.*\) \S+ /, '').split(' ')[0]);
  }
  return found;
}

/** The X window of this VS Code: a top-level window whose pid is one of this process's ancestors. */
function windowId(): string {
  const mine = new Set(ancestors());
  const tree = execFileSync('xwininfo', ['-root', '-tree']).toString();
  for (const match of tree.matchAll(/^\s+(0x[0-9a-f]+) (?:"([^"]*)"|\(has no name\))/gm)) {
    const id = match[1]!;
    const pid = /_NET_WM_PID\(CARDINAL\) = (\d+)/.exec(execFileSync('xprop', ['-id', id, '_NET_WM_PID']).toString())?.[1];
    if (pid !== undefined && mine.has(Number(pid))) return id;
  }
  writeFileSync(join(OUT, 'xwininfo-tree.txt'), tree);
  throw new Error('no window of this process');
}

let shots = 0;
async function shot(name: string, settle = 1500, clearNotifications = true): Promise<void> {
  await sleep(settle);
  if (clearNotifications) {
    await exec('notifications.clearAll');
    await sleep(300);
  }
  const taken = spawnSync('import', ['-window', windowId(), join(OUT, `${name}.png`)], { encoding: 'utf8' });
  if (taken.status !== 0) throw new Error(`import failed: ${taken.stderr}`);
  shots += 1;
  console.log(`  captured ${name}`);
}

/**
 * One click at a place in the VS Code window, for what no command reaches (the results panel's tabs). Optional: `TYPEQLITE_CAPTURE_CLICK`
 * names a script that takes the window id, x, y and `right`, and puts the pointer back. Without it the scene is skipped.
 */
function click(x: number, y: number, button: 'left' | 'right' = 'left'): void {
  const script = process.env['TYPEQLITE_CAPTURE_CLICK'];
  if (script === undefined) throw new Error('no click script (TYPEQLITE_CAPTURE_CLICK)');
  execFileSync('python3', [script, windowId(), String(x), String(y), ...(button === 'right' ? ['right'] : [])]);
}

async function scene(name: string, body: () => Promise<void>): Promise<void> {
  try {
    await body();
  } catch (error) {
    console.error(`  skipped ${name}: ${error instanceof Error ? error.message : String(error)}`);
  }
  await exec('workbench.action.closeAllEditors');
  await exec('workbench.action.closePanel');
  await exec('workbench.view.explorer');
}

const write = (name: string, text: string) => writeFileSync(join(WORKSPACE, name), text);
const uri = (name: string) => vscode.Uri.file(join(WORKSPACE, name));
async function open(name: string): Promise<vscode.TextEditor> {
  return vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri(name)));
}
async function cursorAt(editor: vscode.TextEditor, line: number, character = 0): Promise<void> {
  editor.selection = new vscode.Selection(line, character, line, character);
  editor.revealRange(editor.selection, vscode.TextEditorRevealType.InCenter);
  await sleep(300);
}

const SCHEMA = `define
  attribute name value string;
  attribute title value string;
  entity person @abstract, owns name @key;
  entity employee sub person, owns title, plays employment:employee;
  entity company owns name, plays employment:employer;
  relation employment relates employee, relates employer;
`;

const QUERIES = `insert
  $ada isa employee, has name "Ada Lovelace", has title "Engineer";
  $acme isa company, has name "Acme";
  $job isa employment, links (employee: $ada, employer: $acme);

match
  $e isa employee, has name $n;
select $n;

match
  $r isa employment, links ($role: $p);
select $r, $role, $p;
`;

export async function run(): Promise<void> {
  mkdirSync(OUT, { recursive: true });
  write('library.typeqlite', SCHEMA);
  write('queries.tql', QUERIES);
  write('problems.tql', `define\n  entity ;\n\nmatch $p isa persn; select $p;\n`);
  write('walkthrough.tql.md', `# A short notebook\n\nDefine a schema, then ask about it.\n\n\`\`\`typeql\n${SCHEMA}\`\`\`\n\nAdd a person.\n\n\`\`\`typeql\ninsert $a isa employee, has name "Ada Lovelace";\n\`\`\`\n\nAsk.\n\n\`\`\`typeql\nmatch $e isa employee, has name $n;\nselect $n;\n\`\`\`\n`);
  await vscode.workspace.getConfiguration('workbench').update('colorTheme', 'Default Dark Modern', true);
  await vscode.workspace.getConfiguration('workbench').update('startupEditor', 'none', true);
  await vscode.workspace.getConfiguration('window').update('zoomLevel', 0, true);
  await vscode.workspace.getConfiguration('files').update('exclude', { '.gitkeep': true, '.data': true, '.vscode': true }, true);
  await sleep(2000);

  await scene('editor: diagnostics', async () => {
    await open('problems.tql');
    await sleep(2500);
    await exec('workbench.actions.view.problems');
    await shot('editor-diagnostics', 2500);
    await vscode.workspace.fs.delete(uri('problems.tql'));
  });

  await scene('editor: completion', async () => {
    const editor = await open('queries.tql');
    await editor.edit((edit) => edit.insert(new vscode.Position(14, 0), '\nmatch $x isa '));
    await cursorAt(editor, 15, 14);
    await exec('editor.action.triggerSuggest');
    await shot('editor-completion', 2500);
    await exec('undo');
  });

  await scene('editor: hover', async () => {
    const editor = await open('queries.tql');
    await sleep(1500);
    await cursorAt(editor, 6, 14);
    await exec('editor.action.showHover');
    await shot('editor-hover', 2500);
  });

  await scene('explorer', async () => {
    const editor = await open('queries.tql');
    await exec('typedblite.explorer.openStore', { kind: 'memory', schemas: true });
    await sleep(1500);
    await shot('explorer-store-opened');
    await cursorAt(editor, 0);
    await exec('typedblite.explorer.run');
    await sleep(1500);
    await cursorAt(editor, 6);
    await exec('typedblite.explorer.run');
    await shot('explorer-log', 2500);
    try {
      click(984, 85);
      await shot('explorer-table', 1500);
    } catch (error) {
      console.error(`  skipped the Table tab: ${error instanceof Error ? error.message : String(error)}`);
    }
    // The click gave the panel the focus, so there is no active text editor to read a cursor from: say which statement.
    await exec('typedblite.explorer.run', 'match\n  $r isa employment, links ($role: $p);\nselect $r, $role, $p;');
    await sleep(1500);
    try {
      click(1046, 85);
      await shot('explorer-graph', 3500);
    } catch (error) {
      console.error(`  skipped the Graph tab: ${error instanceof Error ? error.message : String(error)}`);
    }
    await exec('workbench.view.explorer');
    await shot('explorer-schema-tree', 2000);
    await exec('typedblite.explorer.schema.graph');
    await shot('explorer-schema-graph', 3500);
    await exec('workbench.action.closeActiveEditor');
    await exec('typedblite.explorer.begin');
    await shot('explorer-transaction', 1500);
    await exec('typedblite.explorer.rollback');
    await exec('typedblite.explorer.closeStore');
  });

  await scene('notebook', async () => {
    await exec('vscode.openWith', uri('walkthrough.tql.md'), 'typeqlite-notebook');
    await sleep(2500);
    await shot('notebook-open');
    await exec('notebook.execute');
    await sleep(4000);
    await shot('notebook-run', 2500);
  });

  await scene('debugger', async () => {
    write('debug-me.tql', `${SCHEMA}\ninsert $a isa employee, has name "Ada Lovelace";\n\nmatch\n  $e isa employee, has name $n;\n  $n == "Grace";\nselect $e;\n`);
    await open('debug-me.tql');
    await exec('workbench.view.debug');
    const stopped = new Promise<void>((done) => {
      const listener = vscode.debug.onDidChangeActiveStackItem(() => {
        listener.dispose();
        done();
      });
    });
    const started = await vscode.debug.startDebugging(vscode.workspace.workspaceFolders![0], {
      type: 'typeqlite',
      request: 'launch',
      name: 'Debug TypeQLite',
      program: join(WORKSPACE, 'debug-me.tql'),
      cwd: WORKSPACE,
      stopOnEntry: true,
    });
    if (!started) throw new Error('the debug session did not start');
    await Promise.race([stopped, sleep(20_000)]);
    await shot('debugger-stopped', 2500);
    for (let step = 0; step < 4; step += 1) await exec('workbench.action.debug.stepInto').then(() => sleep(800));
    await shot('debugger-stepped', 2500);
    await exec('workbench.action.debug.stop');
    await vscode.workspace.fs.delete(uri('debug-me.tql'));
  });

  await scene('documentation', async () => {
    mkdirSync(join(WORKSPACE, 'docs'), { recursive: true });
    const doc = (name: string, kind: string, status: string, body: string) => write(`docs/${name}.md`, `---\nkind: ${kind}\nstatus: ${status}\n---\n\n# ${name}\n\n${body}\n`);
    doc('overview', 'guide', 'accepted', 'See [the decision](adr-001.md) and [the tour](tour.md).');
    doc('adr-001', 'adr', 'accepted', 'Extended by [adr-002](adr-002.md).');
    doc('adr-002', 'adr', 'proposed', 'Builds on [adr-001](adr-001.md) and [the tour](tour.md).');
    doc('tour', 'guide', 'accepted', 'Back to the [overview](overview.md).');
    doc('glossary', 'reference', 'accepted', 'Terms used in [the overview](overview.md).');
    execFileSync(NODE, [join(vscode.extensions.getExtension('typedblite.typedblite-workbench')!.extensionPath, 'out/data-store/main.mjs'), 'init', WORKSPACE]);
    await exec('typedblite.documentation.ingest');
    await shot('ingest-report', 5000, false);
    await exec('workbench.view.explorer');
    await exec('typedblite.docGraph.open');
    await sleep(3000);
    const state = await exec('typedblite.docGraph.state');
    writeFileSync(join(OUT, 'doc-state.json'), JSON.stringify(state, null, 1));
    await shot('doc-graph', 4000);
    const ids = [...JSON.stringify(state).matchAll(/"id":"([^"]+)"/g)].map((m) => m[1]!);
    const pick = ids.find((id) => /overview/.test(id)) ?? ids[0];
    if (pick === undefined) throw new Error('no document id in the state');
    await exec('typedblite.docGraph.select', pick);
    await shot('doc-graph-detail', 2500);
  });

  console.log(`\n${shots} screenshots in ${OUT}`);
}
