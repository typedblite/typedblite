import * as assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as vscode from 'vscode';

import { playTour, type Kernel, type Piece } from '../test/support/tour-player';

/**
 * The cases, run inside a real VS Code's extension host. They assert through the `vscode.execute*`
 * and `vscode.provide*` commands, which go through the client, the IPC transport and the server:
 * the whole path a user's editor takes (ADR-008 D7).
 */
const WORKSPACE = process.env['TYPEQLITE_E2E_WORKSPACE']!;
const uriOf = (name: string) => vscode.Uri.file(join(WORKSPACE, name));

async function open(name: string): Promise<vscode.TextDocument> {
  const document = await vscode.workspace.openTextDocument(uriOf(name));
  await vscode.window.showTextDocument(document);
  return document;
}

/** The explorer state without whether its schema is out of date, for cases about something else. */
const core = (state: object): object => Object.fromEntries(Object.entries(state).filter(([key]) => key !== 'schemaStale'));

/**
 * Puts the cursor somewhere and waits until it stays there. Setting `editor.selection` is applied here at once and sent to the
 * window, which echoes it back; under load the echo of an earlier assignment can arrive after a later one and put the cursor
 * back, so a command that reads the cursor right away reads the old place (seen as a Run on the wrong statement).
 */
async function placeCursor(editor: vscode.TextEditor, line: number, character: number): Promise<void> {
  const wanted = new vscode.Selection(line, character, line, character);
  editor.selection = wanted;
  let steady = 0;
  for (let waited = 0; steady < 5; waited += 40) {
    if (waited > 10_000) throw new Error(`the cursor did not settle on ${line}:${character}`);
    await new Promise((done) => setTimeout(done, 40));
    if (editor.selection.isEqual(wanted)) steady += 1;
    else {
      steady = 0;
      editor.selection = wanted;
    }
  }
}

/** Diagnostics arrive asynchronously, after the server has built the document. */
async function diagnosticsOf(uri: vscode.Uri, timeout = 20_000): Promise<vscode.Diagnostic[]> {
  const started = Date.now();
  for (;;) {
    const found = vscode.languages.getDiagnostics(uri);
    if (found.length > 0) return found;
    if (Date.now() - started > timeout) return found;
    await new Promise((done) => setTimeout(done, 100));
  }
}

/** Diagnostics settle on a count: every build may republish, so the first set seen is not the answer. */
async function settledOn(uri: vscode.Uri, count: number, timeout = 20_000): Promise<vscode.Diagnostic[]> {
  const started = Date.now();
  for (;;) {
    const found = vscode.languages.getDiagnostics(uri);
    if (found.length === count || Date.now() - started > timeout) return found;
    await new Promise((done) => setTimeout(done, 100));
  }
}

/** A document is built once the server has published for it, even an empty set. */
async function diagnosticsSettled(uri: vscode.Uri, quiet = 500): Promise<void> {
  // An empty publication is indistinguishable from none, so wait for the server to go quiet.
  let last = JSON.stringify(vscode.languages.getDiagnostics(uri));
  let stableSince = Date.now();
  const started = Date.now();
  while (Date.now() - stableSince < quiet && Date.now() - started < 10_000) {
    await new Promise((done) => setTimeout(done, 100));
    const now = JSON.stringify(vscode.languages.getDiagnostics(uri));
    if (now !== last) {
      last = now;
      stableSince = Date.now();
    }
  }
}

/** Polls until `done`, for things the editor finishes on its own schedule. */
async function waitFor(done: () => boolean, what: string, timeout = 30_000): Promise<void> {
  const started = Date.now();
  while (!done()) {
    if (Date.now() - started > timeout) throw new Error(`timed out waiting for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

const codeOf = (diagnostic: vscode.Diagnostic) =>
  typeof diagnostic.code === 'object' ? diagnostic.code.value : diagnostic.code;

const FORMATTING: vscode.FormattingOptions = { tabSize: 2, insertSpaces: true };

const cases: Record<string, () => Promise<void>> = {
  async 'the extension activates on a TypeQLite document'() {
    const document = await open('valid.tql');
    assert.equal(document.languageId, 'typeqlite', '.tql is claimed (ADR-008 D4)');
    const extension = vscode.extensions.getExtension('typedblite.typedblite-workbench');
    assert.ok(extension, 'the extension is installed under its ADR-008 D1 id');
    // The copy under test is the one the runner chose: the installed `.vsix` under `nx e2e`.
    assert.equal(extension.extensionPath, process.env['TYPEQLITE_E2E_EXTENSION']);
    await extension.activate();
    assert.ok(extension.isActive);
  },

  async 'a validator diagnostic reaches the editor, with its code'() {
    const document = await open('invalid.typeqlite');
    const [problem, ...rest] = await diagnosticsOf(document.uri);
    assert.ok(problem, 'a diagnostic was published');
    assert.deepEqual(rest, []);
    assert.equal(codeOf(problem), 'typedblite.duplicate-owns');
    assert.equal(problem.severity, vscode.DiagnosticSeverity.Error);
    assert.equal(problem.range.start.line, 2);
    assert.equal(problem.range.start.character, 31);
  },

  async 'Format Document formats, and formatting the result changes nothing'() {
    const document = await open('messy.typeqlite');
    const before = document.getText();
    const edits = await vscode.commands.executeCommand<vscode.TextEdit[]>(
      'vscode.executeFormatDocumentProvider',
      document.uri,
      FORMATTING,
    );
    assert.ok(edits && edits.length > 0, 'the formatter proposed edits');
    const edit = new vscode.WorkspaceEdit();
    edit.set(document.uri, edits);
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.notEqual(document.getText(), before);
    const again = await vscode.commands.executeCommand<vscode.TextEdit[]>(
      'vscode.executeFormatDocumentProvider',
      document.uri,
      FORMATTING,
    );
    assert.deepEqual(again ?? [], [], 'formatting is idempotent');
  },

  async 'semantic tokens color a resolved reference and not an unresolved one'() {
    const document = await open('resolution.typeqlite');
    // Wait for the build: the tokens of an unbuilt document are not the ones under test.
    await diagnosticsOf(document.uri);
    const legend = await vscode.commands.executeCommand<vscode.SemanticTokensLegend>(
      'vscode.provideDocumentSemanticTokensLegend',
      document.uri,
    );
    const tokens = await vscode.commands.executeCommand<vscode.SemanticTokens>(
      'vscode.provideDocumentSemanticTokens',
      document.uri,
    );
    assert.ok(legend && tokens, 'the server provides semantic tokens');
    const decoded: { line: number; character: number; type: string }[] = [];
    let line = 0;
    let character = 0;
    for (let i = 0; i < tokens.data.length; i += 5) {
      line += tokens.data[i]!;
      character = tokens.data[i] === 0 ? character + tokens.data[i + 1]! : tokens.data[i + 1]!;
      decoded.push({ line, character, type: legend.tokenTypes[tokens.data[i + 3]!]! });
    }
    const on = (at: number) => decoded.find((t) => t.line === 2 && t.character === at);
    // `entity project, owns project-id, owns nope-id;`: project-id at 21, nope-id at 38.
    assert.equal(on(21)?.type, 'property');
    assert.equal(on(38), undefined);
  },

  async 'go to definition crosses files'() {
    const document = await open('nav-people.typeqlite');
    await diagnosticsSettled(document.uri);
    const at = document.positionAt(document.getText().indexOf('nav-name') + 1);
    const found = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
      'vscode.executeDefinitionProvider',
      document.uri,
      at,
    );
    const target = found?.[0];
    const uri = target && ('targetUri' in target ? target.targetUri : target.uri);
    assert.equal(uri?.fsPath, uriOf('nav-shared.typeqlite').fsPath);
  },

  async 'find references crosses files'() {
    const document = await open('nav-shared.typeqlite');
    const at = document.positionAt(document.getText().indexOf('nav-name') + 1);
    const found = await vscode.commands.executeCommand<vscode.Location[]>(
      'vscode.executeReferenceProvider',
      document.uri,
      at,
    );
    const files = (found ?? []).map((l) => l.uri.fsPath.split('/').pop()).sort();
    // The declaration, the `owns` in another schema file, and `has nav-name` in a query (a label,
    // found since Phase 04, ADR-008 D5). Other fixtures may use it too, so every hit must be a real use.
    for (const expected of ['nav-shared.typeqlite', 'nav-people.typeqlite', 'labels.tql']) {
      assert.ok(files.includes(expected), `references include ${expected}`);
    }
    for (const location of found ?? []) {
      const text = (await vscode.workspace.openTextDocument(location.uri)).getText(location.range);
      assert.equal(text, 'nav-name');
    }
  },

  async 'the outline lists definitions, roles and re-opens'() {
    const shared = await open('nav-shared.typeqlite');
    const symbols = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      shared.uri,
    );
    assert.deepEqual(
      symbols?.map((s) => [s.name, s.kind]),
      [
        ['nav-name', vscode.SymbolKind.Property],
        ['nav-employment', vscode.SymbolKind.Interface],
      ],
    );
    assert.deepEqual(symbols?.[1]?.children.map((c) => c.name), ['nav-employee']);
    const reopens = await open('nav-reopens.typeqlite');
    const reopened = await vscode.commands.executeCommand<vscode.DocumentSymbol[]>(
      'vscode.executeDocumentSymbolProvider',
      reopens.uri,
    );
    assert.deepEqual(reopened?.map((s) => s.name), ['nav-employment']);
  },

  async 'hover shows the definition and its documentation'() {
    const document = await open('nav-people.typeqlite');
    const at = document.positionAt(document.getText().indexOf('nav-person') + 1);
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document.uri,
      at,
    );
    const text = (hovers ?? [])
      .flatMap((h) => h.contents)
      .map((c) => (typeof c === 'string' ? c : c.value))
      .join('\n');
    assert.match(text, /entity nav-person/);
    assert.match(text, /Someone the organization knows about\./);
    assert.match(text, /A human being/);
  },

  async 'a multi-line definition folds'() {
    const document = await open('nav-people.typeqlite');
    const ranges = await vscode.commands.executeCommand<vscode.FoldingRange[]>(
      'vscode.executeFoldingRangeProvider',
      document.uri,
    );
    assert.ok((ranges ?? []).some((r) => r.start === 2), 'the entity on line 3 folds');
  },

  async 'a query label goes to its definition in the schema file'() {
    const document = await open('labels.tql');
    const at = document.positionAt(document.getText().indexOf('nav-person') + 1);
    const found = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>(
      'vscode.executeDefinitionProvider',
      document.uri,
      at,
    );
    const target = found?.[0];
    const uri = target && ('targetUri' in target ? target.targetUri : target.uri);
    assert.equal(uri?.fsPath, uriOf('nav-people.typeqlite').fsPath);
    const hovers = await vscode.commands.executeCommand<vscode.Hover[]>(
      'vscode.executeHoverProvider',
      document.uri,
      at,
    );
    const text = (hovers ?? []).flatMap((h) => h.contents).map((c) => (typeof c === 'string' ? c : c.value)).join('\n');
    assert.match(text, /entity nav-person/);
  },

  async 'an unknown query label is a warning, not an error (ADR-008 D6)'() {
    const document = await open('labels.tql');
    const [warning, ...rest] = await settledOn(document.uri, 1);
    assert.deepEqual(rest, []);
    assert.ok(warning);
    assert.equal(codeOf(warning), 'typedblite.unknown-label');
    assert.equal(warning.severity, vscode.DiagnosticSeverity.Warning);
    assert.equal(document.getText(warning.range), 'nav-persn');
  },

  async 'completion offers the workspace’s definitions of the kind each position expects'() {
    const document = await open('complete.tql');
    await diagnosticsSettled(document.uri);
    const offered = async (needle: string) => {
      const list = await vscode.commands.executeCommand<vscode.CompletionList>(
        'vscode.executeCompletionItemProvider',
        document.uri,
        document.positionAt(document.getText().indexOf(needle)),
      );
      return (list?.items ?? []).map((item) => (typeof item.label === 'string' ? item.label : item.label.label));
    };
    const afterIsa = await offered('nav-person');
    assert.ok(afterIsa.includes('nav-person') && afterIsa.includes('nav-employment'), 'after isa: types');
    const afterHas = await offered('nav-name');
    assert.ok(afterHas.includes('nav-name'), 'after has: attributes');
    assert.ok(!afterHas.includes('nav-person'), 'after has: not entities');
    const asRole = await offered('nav-employee');
    assert.ok(asRole.includes('nav-employee'), 'a role player: the relation’s roles');
  },

  async 'a quick fix offers the nearest defined label for an unknown one'() {
    const document = await open('labels.tql');
    const [warning] = await settledOn(document.uri, 1);
    assert.ok(warning);
    const actions = await vscode.commands.executeCommand<vscode.CodeAction[]>(
      'vscode.executeCodeActionProvider',
      document.uri,
      warning.range,
    );
    assert.ok(
      (actions ?? []).some((action) => action.title === "Change to 'nav-person'"),
      `offered: ${(actions ?? []).map((action) => action.title).join(', ')}`,
    );
  },

  async 'rename from a schema renames the query labels too'() {
    const schema = await open('rename-schema.typeqlite');
    await diagnosticsSettled(schema.uri);
    const edit = await vscode.commands.executeCommand<vscode.WorkspaceEdit>(
      'vscode.executeDocumentRenameProvider',
      schema.uri,
      schema.positionAt(schema.getText().indexOf('ren-thing') + 1),
      'ren-object',
    );
    assert.ok(edit, 'a workspace edit');
    const files = edit.entries().map(([uri]) => uri.fsPath.split('/').pop()).sort();
    assert.deepEqual(files, ['rename-query.tql', 'rename-schema.typeqlite']);
    assert.ok(await vscode.workspace.applyEdit(edit));
    const query = await vscode.workspace.openTextDocument(uriOf('rename-query.tql'));
    assert.equal(query.getText(), 'match\n$x isa ren-object;\n');
  },

  async 'semantic tokens color a resolved query label and not an unknown one'() {
    const document = await open('labels.tql');
    await settledOn(document.uri, 1);
    const legend = await vscode.commands.executeCommand<vscode.SemanticTokensLegend>(
      'vscode.provideDocumentSemanticTokensLegend',
      document.uri,
    );
    const tokens = await vscode.commands.executeCommand<vscode.SemanticTokens>(
      'vscode.provideDocumentSemanticTokens',
      document.uri,
    );
    assert.ok(legend && tokens);
    const byText = new Map<string, string>();
    let line = 0;
    let character = 0;
    for (let i = 0; i < tokens.data.length; i += 5) {
      line += tokens.data[i]!;
      character = tokens.data[i] === 0 ? character + tokens.data[i + 1]! : tokens.data[i + 1]!;
      const start = new vscode.Position(line, character);
      const text = document.getText(new vscode.Range(start, start.translate(0, tokens.data[i + 2]!)));
      byText.set(text, legend.tokenTypes[tokens.data[i + 3]!]!);
    }
    // The workspace has a schema, so a label is colored only when it resolves (ADR-008 D6).
    assert.equal(byText.get('nav-person'), 'type');
    assert.equal(byText.get('nav-name'), 'property');
    assert.equal(byText.has('nav-persn'), false);
  },

  async 'the Theme Bridge reads the active theme where VS Code keeps it, for a remote window (ADR-010 D7)'() {
    // In this local window both extensions share a host, so the preview never needs the bridge. This
    // drives the command the main extension sends from a remote host, and checks what comes back.
    const bridge = vscode.extensions.getExtension('typedblite.typeqlite-theme');
    assert.ok(bridge, 'the Theme Bridge is installed');
    assert.deepEqual(bridge.packageJSON.extensionKind, ['ui']);
    type Result = { files?: unknown[]; missing?: string };
    const dark = await vscode.commands.executeCommand<Result>('typeqlite.themeFiles', 'Dark 2026');
    assert.ok(dark?.files, `the bridge read Dark 2026: ${JSON.stringify(dark)}`);
    assert.equal(dark.files.length, 4, 'Dark 2026 → Dark Modern → Dark+ → Dark (Visual Studio), base first');
    assert.ok(bridge.isActive, 'the command activated the bridge');
    const unknown = await vscode.commands.executeCommand<Result>('typeqlite.themeFiles', 'No Such Theme');
    assert.match(unknown?.missing ?? '', /No Such Theme/);
  },

  async "the TextMate grammar scopes keywords by kind, in a .tql file and in a Markdown editor's fences"() {
    // Outside the workspace, so the fixtures join no other case's schema. The command reads a file
    // and tokenizes it with VS Code's own TextMate engine (Oniguruma), every injection included.
    const dir = mkdtempSync(join(tmpdir(), 'typeqlite-scopes-'));
    const schema = 'define entity person, owns name @key; attribute name, value string;';
    writeFileSync(join(dir, 'scopes.tql'), `${schema}\n`);
    writeFileSync(join(dir, 'scopes.md'), ['# Scopes', '', '```typeql', schema, '```', '', 'entity', ''].join('\n'));
    const scopesOf = async (name: string) => {
      const tokens = await vscode.commands.executeCommand<{ c: string; t: string }[]>(
        '_workbench.captureSyntaxTokens',
        vscode.Uri.file(join(dir, name)),
      );
      return tokens.map((token) => ({ text: token.c.trim(), scopes: token.t.split(' ') }));
    };
    const expected: [string, string][] = [
      ['define', 'keyword.control.typeqlite'],
      ['entity', 'storage.type.typeqlite'],
      ['owns', 'keyword.control.typeqlite'],
      ['@key', 'keyword.annotations.typeqlite'],
      ['string', 'storage.modifier.typeqlite'],
    ];
    for (const file of ['scopes.tql', 'scopes.md']) {
      const tokens = await scopesOf(file);
      for (const [text, scope] of expected) {
        const token = tokens.find((t) => t.text === text);
        assert.ok(token && token.scopes.includes(scope), `${file}: '${text}' has ${token?.scopes.join(' ')}, not ${scope}`);
        if (file === 'scopes.md') assert.ok(token.scopes.includes('meta.embedded.block.typeqlite'), `${text} is inside the fence`);
      }
    }
    // Outside the fence, `entity` is Markdown text.
    const prose = (await scopesOf('scopes.md')).filter((t) => t.text === 'entity').at(-1)!;
    assert.ok(!prose.scopes.some((s) => s.endsWith('.typeqlite')), `prose 'entity' has ${prose.scopes.join(' ')}`);
  },

  async 'the Markdown preview colors TypeQLite code blocks in the theme, and again when it changes (ADR-010)'() {
    const markdown = [
      '```typeql',
      'define',
      'attribute name, value string;',
      'entity person, owns name;',
      '```',
      '',
      '```typeql',
      'match $p isa person, has name "Ann";',
      '```',
      '',
    ].join('\n');
    /** The query block's runs, as `text color`, once the preview draws them in `expected`'s color. */
    const queryRuns = async (expected: string) => {
      const started = Date.now();
      let html = '';
      while (Date.now() - started < 20_000) {
        // The preview's own engine, with every markdown-it plugin an extension contributes.
        html = await vscode.commands.executeCommand<string>('markdown.api.render', markdown);
        const query = html.split('<code').at(-1)!;
        if (query.toLowerCase().includes(`color:${expected}`)) {
          return [...query.matchAll(/<span style="color:(#[0-9a-f]+)">([^<]*)<\/span>/gi)].map(
            ([, color, text]) => `${text} ${color!.toLowerCase()}`,
          );
        }
        await new Promise((done) => setTimeout(done, 200));
      }
      throw new Error(`The preview never drew the query in ${expected}:\n${html}`);
    };
    // Each color below was read from the theme's files, its includes followed, by hand.
    // The default theme of the VS Code that run.ts pins (1.149), Dark 2026 → Dark Modern → Dark+ → Dark (Visual Studio).
    // Moving the pin means reading these colors again from that version's theme files.
    // 🔴 It waits on the string's color, not a keyword's: `#a5d6ff` is Dark 2026's alone, so it appears only once the
    // whole chain has applied. (1.149 changed Dark 2026's `keyword` rule to cover `keyword.control` too, so a keyword is
    // `#569cd6`, Dark (Visual Studio)'s own blue, which is also what a half-loaded chain draws.)
    assert.deepEqual(await queryRuns('#a5d6ff'), [
      'match #569cd6', // keyword.control: Dark 2026's, which since 1.149 names it, so it beats Dark+'s `#c586c0`
      '$p #c9d1d9', // variable → variable.other.readwrite: Dark 2026's `variable.other`
      'isa #569cd6',
      'person #4ec9b0', // type → entity.name.type: Dark+, resolved against the other block
      'has #569cd6',
      'name #c9d1d9', // property → variable.other.property: Dark 2026's `variable.other`
      '&quot;Ann&quot; #a5d6ff', // string: Dark 2026's, later than Dark (Visual Studio)'s
    ]);
    const workbench = vscode.workspace.getConfiguration('workbench');
    await workbench.update('colorTheme', 'Light Modern', vscode.ConfigurationTarget.Global);
    try {
      // Light Modern → Light+ → Light (Visual Studio).
      assert.deepEqual(await queryRuns('#af00db'), [
        'match #af00db',
        '$p #001080',
        'isa #af00db',
        'person #267f99',
        'has #af00db',
        'name #001080',
        '&quot;Ann&quot; #a31515',
      ]);
    } finally {
      await workbench.update('colorTheme', undefined, vscode.ConfigurationTarget.Global);
    }
  },

  async 'the engine host starts over the sidecar from the installed extension, and a session works through it'() {
    const extension = vscode.extensions.getExtension<{ host: { call<T>(operation: string, input?: Record<string, unknown>): Promise<T> } }>('typedblite.typedblite-workbench');
    assert.ok(extension, 'the extension is installed');
    const api = await extension.activate();
    // The host is the bundle inside the installed `.vsix`, run by the `node` on PATH: nothing of the repository.
    assert.ok(extension.extensionPath.includes('extensions'), 'the installed copy, not the source folder');

    // Through the command other extensions use: the envelope, as the host sent it.
    const envelope = await vscode.commands.executeCommand<{ status: string; data: { id: string; hasSchema: boolean } }>('typedblite.host.request', 'session.open', {
      schema: 'define attribute name, value string; entity person, owns name;',
    });
    assert.equal(envelope.status, 'success');
    assert.equal(envelope.data.hasSchema, true);

    // Through the exported API, in the same host process, so the session is still there.
    const session = envelope.data.id;
    await api.host.call('session.run', { session, statement: 'insert $p isa person, has name "Ada";' });
    const read = await api.host.call<{ kind: string; rows: { n: string }[] }>('session.run', {
      session,
      statement: 'match $p isa person, has name $n; select $n;',
    });
    assert.deepEqual(read.rows, [{ n: 'Ada' }]);

    // A fault is the host's own code, not a crash.
    await assert.rejects(api.host.call('session.get', { session: 's404' }), (error: { code?: string }) => error.code === 'SESSION_NOT_FOUND');
    await api.host.call('session.close', { session });
  },

  async 'a TypeQLite file runs under the debugger: a breakpoint on a stage, its rows, a step, an emptying step, and the end'() {
    // ADR-014, through the installed extension: the inline adapter, the bundled host, `session.debug` in `:memory:`.
    const folder = vscode.workspace.workspaceFolders![0]!;
    const program = uriOf('debug-program.tql');
    const before = readFileSync(program.fsPath, 'utf8');
    const sent: Array<{ type: string; event?: string; body?: Record<string, unknown> }> = [];
    const tracker = vscode.debug.registerDebugAdapterTrackerFactory('typeqlite', { createDebugAdapterTracker: () => ({ onDidSendMessage: (message) => sent.push(message) }) });
    const stops = (): Array<Record<string, unknown>> => sent.filter((m) => m.type === 'event' && m.event === 'stopped').map((m) => m.body!);
    const until = async <T>(found: () => T | undefined, what: string, timeout = 20_000): Promise<T> => {
      const started = Date.now();
      for (;;) {
        const value = found();
        if (value !== undefined) return value;
        if (Date.now() - started > timeout) throw new Error(`timed out waiting for ${what}`);
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    // `select $t;` is line 2 (index 1): a stage's own line, which holds once its statement has run.
    const breakpoint = new vscode.SourceBreakpoint(new vscode.Location(program, new vscode.Position(1, 0)));
    vscode.debug.addBreakpoints([breakpoint]);
    const ended = new Promise<void>((resolve) => {
      const done = vscode.debug.onDidTerminateDebugSession((session) => {
        if (session.type === 'typeqlite') {
          done.dispose();
          resolve();
        }
      });
    });
    try {
      const started = await vscode.debug.startDebugging(folder, {
        type: 'typeqlite',
        request: 'launch',
        name: 'e2e',
        program: program.fsPath,
        cwd: folder.uri.fsPath,
        schema: ['debug-schema.typeqlite'],
        seed: ['debug-seed.tql'],
        stopOnEntry: false,
      });
      assert.ok(started, 'the debug session started');
      const session = await until(() => vscode.debug.activeDebugSession, 'the session');

      const first = await until(() => stops()[0], 'the breakpoint');
      assert.equal(first['reason'], 'breakpoint');
      const stack = (await session.customRequest('stackTrace', { threadId: 1 })) as { stackFrames: Array<{ id: number; name: string; line: number }> };
      assert.deepEqual(stack.stackFrames.map((f) => [f.name, f.line]), [
        ['select · 2 → 2 row(s)', 2],
        ['match $b isa debug-book, has debug-title $t;', 1],
      ]);
      const { scopes } = (await session.customRequest('scopes', { frameId: stack.stackFrames[0]!.id })) as { scopes: Array<{ name: string; variablesReference: number }> };
      const rows = (await session.customRequest('variables', { variablesReference: scopes[0]!.variablesReference })) as { variables: Array<{ value: string }> };
      assert.deepEqual(rows.variables.map((v) => v.value), ['{ $t: debug-title "Dune" }', '{ $t: debug-title "Emma" }']);

      // Over, from the stage: to the next statement.
      await session.customRequest('next', { threadId: 1 });
      const second = await until(() => stops()[1], 'the step');
      assert.equal(second['reason'], 'step');

      // Where did the rows go? The comparison on line 6 took both.
      await session.customRequest('setExceptionBreakpoints', { filters: ['refusal', 'empty'] });
      await session.customRequest('continue', { threadId: 1 });
      const third = await until(() => stops()[2], 'the emptying step');
      assert.deepEqual([third['reason'], third['text']], ['exception', '$n > 1000: 2 row(s) in, none out.']);
      const at = (await session.customRequest('stackTrace', { threadId: 1 })) as { stackFrames: Array<{ name: string; line: number }> };
      assert.deepEqual([at.stackFrames[0]!.name, at.stackFrames[0]!.line], ['$n > 1000 · 2 → 0 row(s)', 6]);

      await session.customRequest('continue', { threadId: 1 });
      await ended;
      assert.equal(readFileSync(program.fsPath, 'utf8'), before, 'the program file is as it was');
    } finally {
      tracker.dispose();
      vscode.debug.removeBreakpoints([breakpoint]);
    }
  },

  async 'a .tql.md file opens as a notebook: Markdown cells and TypeQLite cells, and no outputs'() {
    const notebook = await vscode.workspace.openNotebookDocument(uriOf('reading.tql.md'));
    assert.equal(notebook.notebookType, 'typeqlite-notebook');
    assert.deepEqual(
      notebook.getCells().map((cell) => [cell.kind, cell.document.languageId]),
      [
        [vscode.NotebookCellKind.Markup, 'markdown'],
        [vscode.NotebookCellKind.Code, 'typeqlite'],
        [vscode.NotebookCellKind.Markup, 'markdown'],
        [vscode.NotebookCellKind.Code, 'typeqlite'],
        [vscode.NotebookCellKind.Code, 'typeqlite'],
      ],
    );
    assert.equal(notebook.cellAt(1).document.getText(), 'define\nattribute title, value string;\nentity book, owns title;');
    assert.ok(notebook.getCells().every((cell) => cell.outputs.length === 0), 'a notebook has no outputs when it is opened');
    assert.equal(notebook.isDirty, false);
  },

  async 'saving a notebook after editing one cell changes only that cell, and writes no output'() {
    const notebook = await vscode.workspace.openNotebookDocument(uriOf('reading.tql.md'));
    const before = readFileSync(join(WORKSPACE, 'reading.tql.md'), 'utf8');
    const cell = notebook.cellAt(3);
    const edit = new vscode.WorkspaceEdit();
    edit.replace(cell.document.uri, new vscode.Range(0, 0, cell.document.lineCount, 0), 'insert $b isa book, has title "Emma";');
    assert.ok(await vscode.workspace.applyEdit(edit));
    assert.ok(notebook.isDirty);
    assert.ok(await notebook.save());
    const after = readFileSync(join(WORKSPACE, 'reading.tql.md'), 'utf8');
    assert.equal(after, before.replace('insert $b isa book, has title "Dune";', 'insert $b isa book, has title "Emma";'));
  },

  async 'a Markdown file is a notebook only when it is opened as one'() {
    // `vscode.open` opens a file as a user's click does, with the editor that is the default for it.
    await vscode.commands.executeCommand('vscode.open', uriOf('plain.md'));
    const plain = vscode.window.activeTextEditor?.document;
    assert.ok(plain, 'a plain .md file opens in the text editor');
    assert.equal(plain.languageId, 'markdown');
    assert.ok(!vscode.workspace.notebookDocuments.some((n) => n.uri.fsPath === plain.uri.fsPath), 'opening a .md file does not make it a notebook');
    await vscode.commands.executeCommand('vscode.openWith', plain.uri, 'typeqlite-notebook-markdown');
    const notebook = vscode.workspace.notebookDocuments.find((n) => n.uri.fsPath === plain.uri.fsPath);
    assert.ok(notebook, 'Open With the notebook type opens it as one');
    assert.equal(notebook.notebookType, 'typeqlite-notebook-markdown');
    assert.deepEqual(
      notebook.getCells().map((cell) => cell.kind),
      [vscode.NotebookCellKind.Markup, vscode.NotebookCellKind.Code],
    );
  },

  async 'Run All runs the cells through the engine host: outputs, a refusal on its cell, and nothing marked changed'() {
    const notebook = await vscode.workspace.openNotebookDocument(uriOf('run.tql.md'));
    await vscode.window.showNotebookDocument(notebook);
    await vscode.commands.executeCommand('notebook.execute');
    // Cells 1 to 4 run; cell 4 is refused, so cell 5 is never started.
    await waitFor(() => notebook.cellAt(4).executionSummary?.success !== undefined, 'the refused cell to finish');

    const text = (cell: vscode.NotebookCell, mime: string): string[] =>
      cell.outputs.flatMap((output) => output.items.filter((item) => item.mime === mime).map((item) => new TextDecoder().decode(item.data)));
    assert.equal(notebook.cellAt(1).executionSummary?.success, true);
    assert.deepEqual(text(notebook.cellAt(1), 'text/plain'), ['Schema applied.']);
    assert.ok(text(notebook.cellAt(2), 'text/markdown')[0]!.includes('entity'), 'an insert answers what it made');
    assert.ok(text(notebook.cellAt(3), 'text/markdown')[0]!.includes('Dune'), 'a later cell sees what an earlier cell inserted');

    assert.equal(notebook.cellAt(4).executionSummary?.success, false);
    const refusal = JSON.parse(text(notebook.cellAt(4), 'application/vnd.code.notebook.error')[0]!) as { name: string; message: string };
    assert.equal(refusal.name, 'TypeQLite refused this statement');
    assert.match(refusal.message, /nonexistent-type.*line 1, column/);
    assert.equal(notebook.cellAt(5).executionSummary?.success, undefined, 'the cell after the refusal was not run');
    assert.equal(notebook.cellAt(5).outputs.length, 0);

    // Feature invariant 4: running a notebook does not change the file, so it is not dirty.
    assert.equal(notebook.isDirty, false);
  },

  async 'restart empties the notebook\'s store, and a cell that needs the schema is then refused'() {
    const notebook = await vscode.workspace.openNotebookDocument(uriOf('run.tql.md'));
    await vscode.window.showNotebookDocument(notebook);
    await vscode.commands.executeCommand('typedblite.notebook.restart');
    await vscode.commands.executeCommand('notebook.cell.execute', { ranges: [{ start: 3, end: 4 }], document: notebook.uri });
    await waitFor(() => notebook.cellAt(3).executionSummary?.success === false, 'the query on the empty store to be refused');
    const output = notebook.cellAt(3).outputs[0]!.items.find((item) => item.mime === 'application/vnd.code.notebook.error')!;
    const refusal = JSON.parse(new TextDecoder().decode(output.data)) as { name: string; message: string };
    assert.equal(refusal.name, 'No schema yet');
    assert.match(refusal.message, /no schema has been applied/);
  },

  async 'a label defined in one cell resolves in another: diagnostics, definition and completion'() {
    const notebook = await vscode.workspace.openNotebookDocument(uriOf('scope-a.tql.md'));
    await vscode.window.showNotebookDocument(notebook);
    // Cell 0 is the heading; the three code cells follow it with only blank lines between them.
    const [schema, entity, query] = [notebook.cellAt(1), notebook.cellAt(2), notebook.cellAt(3)];

    // `title` resolved into the cell before; only `missing`, which no cell defines, is refused.
    const problems = await settledOn(entity!.document.uri, 1);
    assert.equal(problems.length, 1);
    assert.match(problems[0]!.message, /'missing'/);
    assert.equal(vscode.languages.getDiagnostics(schema!.document.uri).length, 0);

    const at = entity!.document.positionAt(entity!.document.getText().indexOf('title, owns') + 1);
    const found = await vscode.commands.executeCommand<(vscode.Location | vscode.LocationLink)[]>('vscode.executeDefinitionProvider', entity!.document.uri, at);
    const target = (found[0] as vscode.LocationLink).targetUri ?? (found[0] as vscode.Location).uri;
    assert.equal(target.toString(), schema!.document.uri.toString(), 'go to definition crosses cells');

    const list = await vscode.commands.executeCommand<vscode.CompletionList>('vscode.executeCompletionItemProvider', query!.document.uri, query!.document.positionAt(query!.document.getText().indexOf('bo') + 2));
    const labels = list.items.map((item) => (typeof item.label === 'string' ? item.label : item.label.label));
    assert.ok(labels.includes('book'), 'completion offers a definition from another cell');
  },

  async 'a notebook\'s schema is its own: another notebook does not see it, nor does a file'() {
    const other = await vscode.workspace.openNotebookDocument(uriOf('scope-b.tql.md'));
    await vscode.window.showNotebookDocument(other);
    const problems = await settledOn(other.cellAt(1).document.uri, 1);
    assert.match(problems[0]!.message, /'title'/, '`title` is notebook A\'s, so notebook B cannot name it');
  },

  async 'a notebook uses a file store only when told to, and a write is permanent only in the mode chosen'() {
    const notebook = await vscode.workspace.openNotebookDocument(uriOf('store.tql.md'));
    await vscode.window.showNotebookDocument(notebook);
    const store = join(WORKSPACE, 'books.db');
    const readerSees = async () => {
      const envelope = await vscode.commands.executeCommand<{ data: { kind: string; reason?: string; rows?: { t: string }[] } }>('typedblite.host.request', 'session.run', {
        location: store,
        statement: 'match $b isa book, has title $t; select $t;',
      });
      return envelope.data;
    };

    // Nothing opens a file by itself: the notebook runs in memory until a store is chosen.
    await vscode.commands.executeCommand('typedblite.notebook.openStore', undefined, { kind: 'file', location: store, mode: 'manual' });
    await vscode.commands.executeCommand('notebook.execute');
    await waitFor(() => notebook.cellAt(2).executionSummary?.success !== undefined, 'the cells to run');
    assert.equal(notebook.cellAt(2).executionSummary?.success, true);

    // Held, not committed: another connection to the file sees nothing, not even the schema.
    const held = await readerSees();
    assert.equal(held.kind, 'refused');
    assert.equal(held.reason, 'no-schema');

    await vscode.commands.executeCommand('typedblite.notebook.commit');
    assert.deepEqual((await readerSees()).rows, [{ t: 'Dune' }], 'a commit makes it permanent');

    // The choice is not in the notebook, and choosing it did not change it.
    assert.equal(notebook.isDirty, false);
    assert.ok(!readFileSync(join(WORKSPACE, 'store.tql.md'), 'utf8').includes('books.db'), 'the path is never written into the notebook');

    await vscode.commands.executeCommand('typedblite.notebook.openStore', undefined, { kind: 'memory' });
  },

  async 'a notebook is exported as a script of its code cells, and as Markdown'() {
    const notebook = await vscode.workspace.openNotebookDocument(uriOf('reading.tql.md'));
    await vscode.window.showNotebookDocument(notebook);
    const script = vscode.Uri.file(join(WORKSPACE, 'exported.tql'));
    const markdown = vscode.Uri.file(join(WORKSPACE, 'exported.md'));
    await vscode.commands.executeCommand('typedblite.notebook.exportScript', undefined, script);
    await vscode.commands.executeCommand('typedblite.notebook.exportMarkdown', undefined, markdown);

    const code = notebook.getCells().filter((c) => c.kind === vscode.NotebookCellKind.Code).map((c) => c.document.getText());
    assert.equal(readFileSync(script.fsPath, 'utf8'), `${code.join('\n\n')}\n`);
    const text = readFileSync(markdown.fsPath, 'utf8');
    assert.ok(text.startsWith('# Reading list'));
    assert.equal((text.match(/```typeql/g) ?? []).length, code.length);
  },

  async 'the five-minute tour plays through the editor, top to bottom, as a reader plays it'() {
    const notebook = await vscode.workspace.openNotebookDocument(uriOf('five-minute-tour.tql.md'));
    // A `.tql.md` file opens as a notebook with no "Open With", and the kernel is chosen without the reader choosing it.
    assert.equal(notebook.notebookType, 'typeqlite-notebook');
    await vscode.window.showNotebookDocument(notebook);
    const codeCells = notebook.getCells().filter((cell) => cell.kind === vscode.NotebookCellKind.Code);

    const decode = (item: vscode.NotebookCellOutputItem) => new TextDecoder().decode(item.data);
    /** What a cell shows, as the tour prints it: a table or text as plain text, the engine's facts apart, a refusal as its name and message. */
    const piecesOf = (cell: vscode.NotebookCell): Piece[] =>
      cell.outputs.map((output): Piece => {
        const by = (mime: string) => output.items.find((item) => item.mime === mime);
        const facts = by('application/vnd.code.notebook.stdout');
        if (facts) return { kind: 'facts', text: decode(facts).replace(/\n+$/, '') };
        const error = by('application/vnd.code.notebook.error');
        if (error) {
          const { name, message } = JSON.parse(decode(error)) as { name: string; message: string };
          return { kind: 'other', text: `${name}: ${message}` };
        }
        const plain = by('text/plain');
        if (plain) return { kind: 'other', text: decode(plain) };
        return { kind: 'other', text: JSON.stringify(JSON.parse(decode(by('application/json')!)), null, 2) };
      });

    const kernel: Kernel = {
      async run(_source, index) {
        const cell = codeCells[index]!;
        const before = cell.executionSummary?.executionOrder;
        await vscode.commands.executeCommand('notebook.cell.execute', { ranges: [{ start: cell.index, end: cell.index + 1 }], document: notebook.uri });
        await waitFor(() => cell.executionSummary?.executionOrder !== before && cell.executionSummary?.success !== undefined, `cell ${index} to run`);
        return piecesOf(cell);
      },
      async useStore(location, mode) {
        await vscode.commands.executeCommand('typedblite.notebook.openStore', undefined, { kind: 'file', location, mode });
      },
    };

    const repo = process.env['TYPEQLITE_E2E_REPO']!;
    const work = mkdtempSync(join(tmpdir(), 'typeqlite-e2e-tour-'));
    const report = await playTour(readFileSync(join(WORKSPACE, 'five-minute-tour.tql.md'), 'utf8'), kernel, work, repo);
    assert.equal(report.failures.join('\n\n'), '', 'every answer the tour prints is what the editor shows, and every command does what it says');
    assert.equal(report.cells, codeCells.length, 'every cell of the notebook was played');
  },

  async 'Ingest Documentation, from the Explorer, reads a folder into the document store and the documentation graph through the bundled data store'() {
    // The data store is a bundle inside the installed extension, run as a process of its own over this workspace.
    const extensionPath = process.env['TYPEQLITE_E2E_EXTENSION']!;
    const binary = join(extensionPath, 'out', 'data-store', 'main.mjs');
    assert.ok(existsSync(binary), 'the data store is in the extension');
    mkdirSync(join(WORKSPACE, '.data'), { recursive: true });
    writeFileSync(join(WORKSPACE, '.data', 'project.json'), JSON.stringify({ version: 1, project: 'e2e' }));
    mkdirSync(join(WORKSPACE, 'ingest-docs'), { recursive: true });
    writeFileSync(join(WORKSPACE, 'ingest-docs', 'a.md'), '# A\n\nSee [b](b.md).\n');
    writeFileSync(join(WORKSPACE, 'ingest-docs', 'b.md'), '# B\n');

    const command = await vscode.commands.getCommands(true);
    assert.ok(command.includes('typedblite.documentation.ingest'), 'the command is registered');
    // What the Explorer's context menu does: runs the command with the clicked folder.
    await vscode.commands.executeCommand('typedblite.documentation.ingest', uriOf('ingest-docs'));

    const read = (operation: string): { data: Record<string, string>[] } =>
      JSON.parse(execFileSync(process.execPath, [binary, operation, '--graph-id', 'e2e:documentation'], { cwd: WORKSPACE, encoding: 'utf8' }));
    assert.deepEqual(read('graph.node.list').data.map((node) => node['label']).sort(), ['A', 'B']);
    assert.deepEqual(read('graph.edge.list').data.map((edge) => edge['label']), ['links-to']);

    // A second run over the same folder changes nothing: the unchanged-content rule, through the editor.
    await vscode.commands.executeCommand('typedblite.documentation.ingest', uriOf('ingest-docs/a.md'));
    assert.equal(read('graph.node.list').data.length, 2);
  },

  async 'the doc-graph explorer opens the store of a project through the bundled data store, reads the Documentation graph within its node limit, and offers the ingest to an empty store without writing to it'() {
    const binary = join(process.env['TYPEQLITE_E2E_EXTENSION']!, 'out', 'data-store', 'main.mjs');
    const store = (cwd: string, ...args: string[]): { data: any } => JSON.parse(execFileSync(process.execPath, [binary, ...args], { cwd, encoding: 'utf8' }));
    interface Read {
      state: string;
      documents: number;
      graph?: { graphId: string; graphName: string };
      nodes: { nodeId: string; label: string; facets?: { name: string; value: string }[] }[];
      edges: { label?: string }[];
      totalNodes: number;
      undrawnNodes: number;
    }
    interface Snapshot {
      root?: string;
      project?: string;
      read?: Read;
      status: { visible: boolean; text: string; tooltip: string };
    }
    const open = (root: string) => vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.open', { root });
    assert.ok((await vscode.commands.getCommands(true)).includes('typedblite.docGraph.open'), 'the command is registered');

    // A project with documents, made through the bundled binary: three documents, two links.
    const full = join(WORKSPACE, 'doc-graph-full');
    mkdirSync(join(full, 'docs'), { recursive: true });
    execFileSync(process.execPath, [binary, 'init', full, '--project', 'dgfull']);
    writeFileSync(join(full, 'docs', 'a.md'), '---\nkind: adr\nstatus: accepted\n---\n# A\n\nSee [b](b.md) and [c](c.md).\n');
    writeFileSync(join(full, 'docs', 'b.md'), '# B\n\nSee [c](c.md).\n');
    writeFileSync(join(full, 'docs', 'c.md'), '# C\n');
    store(full, 'documentation.ingest', '--path', 'docs');

    const snapshot = await open(full);
    assert.equal(snapshot.root, full);
    assert.equal(snapshot.project, 'dgfull');
    assert.equal(snapshot.read?.state, 'read');
    assert.deepEqual(snapshot.read?.graph, { graphId: 'dgfull:documentation', graphName: 'Documentation' });
    assert.deepEqual(snapshot.read?.nodes.map((node) => node.label), ['A', 'B', 'C']);
    // The facets arrive as the store holds them: the explorer passes on what it is sent.
    assert.deepEqual(snapshot.read?.nodes[0]?.facets?.map((facet) => `${facet.name}=${facet.value}`).sort(), ['kind=adr', 'status=accepted']);
    assert.deepEqual(snapshot.read?.edges.map((edge) => edge.label), ['links-to', 'links-to', 'links-to']);
    assert.equal(snapshot.read?.undrawnNodes, 0);
    assert.ok(snapshot.status.visible && snapshot.status.text.includes('dgfull') && snapshot.status.text.includes('3 documents'), snapshot.status.text);
    assert.deepEqual(await vscode.commands.executeCommand('typedblite.docGraph.state').then((state) => (state as Snapshot).read?.totalNodes), 3, 'the state command reports what was read');

    // Bounded: with a node limit of one, the explorer reads one node and says it did not read the other two.
    const limit = 'typedblite.docGraph.nodeLimit';
    await vscode.workspace.getConfiguration().update(limit, 1, vscode.ConfigurationTarget.Global);
    try {
      const bounded = await open(full);
      assert.deepEqual(bounded.read?.nodes.map((node) => node.label), ['A']);
      assert.deepEqual([bounded.read?.totalNodes, bounded.read?.undrawnNodes], [3, 2]);
      assert.equal(bounded.read?.edges.length, 0, 'an edge to a node that was not read is not kept');
      assert.ok(bounded.status.tooltip.includes('2 not read'), bounded.status.tooltip);
    } finally {
      await vscode.workspace.getConfiguration().update(limit, undefined, vscode.ConfigurationTarget.Global);
    }

    // An empty store: the explorer says so, and writes nothing to it.
    const empty = join(WORKSPACE, 'doc-graph-empty');
    mkdirSync(empty, { recursive: true });
    execFileSync(process.execPath, [binary, 'init', empty, '--project', 'dgempty']);
    const nothing = await open(empty);
    assert.equal(nothing.read?.state, 'no-documents');
    assert.deepEqual([nothing.read?.documents, nothing.read?.nodes.length], [0, 0]);
    assert.ok(nothing.status.text.includes('no documents'), nothing.status.text);
    assert.equal(store(empty, 'document.list').data.total, 0, 'reading did not add a document');
    assert.equal(store(empty, 'graph.list').data.total, 0, 'reading did not add a graph');

    // A directory with no marker is not made a project by looking at it.
    const bare = join(WORKSPACE, 'doc-graph-bare');
    mkdirSync(bare, { recursive: true });
    await open(bare);
    assert.equal(existsSync(join(bare, '.data')), false, 'opening a directory with no marker created nothing in it');
  },

  async 'the doc-graph panel opens a store that holds no Documentation graph, lists every graph, switches between them, and draws a label it has never heard of in the neutral colour'() {
    const binary = join(process.env['TYPEQLITE_E2E_EXTENSION']!, 'out', 'data-store', 'main.mjs');
    interface Snapshot {
      panel: { model?: { graphId?: string; graphs: { graphId: string; graphName: string }[]; nodes: { id: string; kind?: string; color: string }[]; edges: { label?: string }[]; legend: { kind?: string }[] } };
    }
    const root = join(WORKSPACE, 'doc-graph-any');
    mkdirSync(root, { recursive: true });
    execFileSync(process.execPath, [binary, 'init', root, '--project', 'dgany']);
    const run = (operation: string, json: object) => execFileSync(process.execPath, [binary, operation, '--json', JSON.stringify(json)], { cwd: root });
    for (const [graphId, graphName] of [['deps', 'Deps'], ['teams', 'Teams']]) run('graph.create', { graph: { graphId, graphName } });
    for (const id of ['a', 'b']) run('graph.node.add', { node: { nodeId: `deps:${id}`, graphId: 'deps', label: `Package ${id}`, facets: [{ name: 'ecosystem', value: 'npm' }] } });
    run('graph.node.add', { node: { nodeId: 'teams:x', graphId: 'teams', label: 'Team X' } });
    run('graph.edge.connect', { edge: { edgeId: 'deps:a|requires|deps:b', sourceNodeId: 'deps:a', targetNodeId: 'deps:b', label: 'requires' } });

    let { panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.open', { root });
    // No document and no graph named Documentation: the first graph by id is read, and every graph is offered.
    assert.equal(panel.model?.graphId, 'deps');
    assert.deepEqual(panel.model?.graphs.map((graph) => graph.graphId), ['deps', 'teams']);
    assert.equal(panel.model?.nodes.length, 2);
    assert.deepEqual(panel.model?.edges.map((edge) => edge.label), ['requires']);
    assert.ok(panel.model?.nodes.every((node) => node.kind === undefined && node.color === panel.model?.nodes[0]?.color), 'nodes with no kind share the neutral colour');

    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.chooseGraph', 'teams'));
    assert.equal(panel.model?.graphId, 'teams');
    assert.deepEqual(panel.model?.nodes.map((node) => node.id), ['teams:x']);
    assert.deepEqual(panel.model?.edges, []);
  },

  async 'the doc-graph panel draws the documentation graph: a node for each document coloured by its kind, a labelled edge for each link, a legend, and what the node limit left out'() {
    const binary = join(process.env['TYPEQLITE_E2E_EXTENSION']!, 'out', 'data-store', 'main.mjs');
    interface Drawn {
      nodes: number;
      edges: number;
      labelledEdges: number;
      colors: Record<string, string>;
    }
    interface Snapshot {
      panel: {
        open: boolean;
        model?: { state: string; nodes: { id: string; kind?: string; color: string }[]; edges: { label?: string }[]; legend: { kind?: string; count: number }[]; notices: string[] };
        drawn?: Drawn;
      };
    }
    const state = () => vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.state');
    /** The panel draws after it is sent the model, and says so: wait for that report, which is the picture and not the message. */
    const drawn = async (): Promise<Drawn> => {
      for (let i = 0; i < 200; i += 1) {
        const { panel } = await state();
        if (panel.drawn !== undefined) return panel.drawn;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error('the panel never reported what it drew');
    };

    const root = join(WORKSPACE, 'doc-graph-draw');
    mkdirSync(join(root, 'docs'), { recursive: true });
    execFileSync(process.execPath, [binary, 'init', root, '--project', 'dgdraw']);
    writeFileSync(join(root, 'docs', 'a.md'), '---\nkind: adr\n---\n# A\n\nSee [b](b.md) and [c](c.md).\n');
    writeFileSync(join(root, 'docs', 'b.md'), '---\nkind: guide\n---\n# B\n\nSee [c](c.md).\n');
    writeFileSync(join(root, 'docs', 'c.md'), '---\nkind: a-kind-the-explorer-has-never-heard-of\n---\n# C\n');
    writeFileSync(join(root, 'docs', 'd.md'), '# D, with no kind\n');
    execFileSync(process.execPath, [binary, 'documentation.ingest', '--path', 'docs'], { cwd: root });

    await vscode.commands.executeCommand('typedblite.docGraph.open', { root });
    const first = await state();
    assert.equal(first.panel.open, true, 'opening a store opens the panel');
    const model = first.panel.model!;
    assert.equal(model.state, 'read');
    assert.equal(model.nodes.length, 4);
    assert.equal(model.edges.length, 3);
    assert.ok(model.edges.every((edge) => edge.label === 'links-to'), 'every edge carries its label');
    // A colour for each kind, the unknown one included, and the neutral one for the document with none.
    const colors = new Map(model.nodes.map((node) => [node.kind ?? '', node.color]));
    assert.equal(colors.size, 4);
    assert.equal(new Set(colors.values()).size, 4, 'the four kinds are four colours');
    assert.deepEqual(model.legend.map((entry) => entry.kind ?? '(none)').sort(), ['(none)', 'a-kind-the-explorer-has-never-heard-of', 'adr', 'guide']);

    // What the panel drew is the model: its report, not only what it was sent.
    const picture = await drawn();
    assert.deepEqual([picture.nodes, picture.edges, picture.labelledEdges], [4, 3, 3]);
    assert.deepEqual(picture.colors, Object.fromEntries(colors), 'each kind is the colour the model gave it');

    // Bounded: a node limit of two draws two documents and says it left two out; the edges between them are the ones drawn.
    const limit = 'typedblite.docGraph.nodeLimit';
    await vscode.workspace.getConfiguration().update(limit, 2, vscode.ConfigurationTarget.Global);
    try {
      await vscode.commands.executeCommand('typedblite.docGraph.open', { root });
      const bounded = await drawn();
      assert.equal(bounded.nodes, 2);
      assert.equal(bounded.edges, 1, 'only the link between the two documents that were read');
      const { panel } = await state();
      assert.deepEqual(panel.model?.notices, ['2 documents drawn of 4: 2 not drawn (the node limit).', '2 links to a document that is not drawn, so not drawn either.']);
    } finally {
      await vscode.workspace.getConfiguration().update(limit, undefined, vscode.ConfigurationTarget.Global);
    }
  },

  async 'the doc-graph panel filters by facet, searches the content and highlights the matches within the filter, shows a document with its neighbours, and opens its file'() {
    const binary = join(process.env['TYPEQLITE_E2E_EXTENSION']!, 'out', 'data-store', 'main.mjs');
    interface Snapshot {
      panel: {
        model?: { facets: { name: string; values: { value: string; count: number }[] }[] };
        selection: Record<string, string[]>;
        search?: { text: string; total: number; refused?: string };
        focus?: { visible: string[] | null; highlight: string[]; selected: string | null; notice?: string };
        focused?: { visible: number; highlighted: number; selected: string | null };
        detail?: { id: string; title: string; facets: { name: string; value: string }[]; outgoing: { id: string; title: string; label?: string }[]; incoming: { id: string; title: string }[] } | null;
        opened?: { id: string; path: string };
      };
    }
    const state = () => vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.state');
    /** The panel reports what it shows after it is sent a focus: wait for the report that matches, which is the picture and not the message. */
    const showing = async (visible: number, highlighted: number): Promise<NonNullable<Snapshot['panel']['focused']>> => {
      for (let i = 0; i < 200; i += 1) {
        const { focused } = (await state()).panel;
        if (focused?.visible === visible && focused.highlighted === highlighted) return focused;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      throw new Error(`the panel never showed ${visible} nodes with ${highlighted} highlighted: ${JSON.stringify((await state()).panel.focused)}`);
    };

    const root = join(WORKSPACE, 'doc-graph-explore');
    mkdirSync(join(root, 'docs'), { recursive: true });
    execFileSync(process.execPath, [binary, 'init', root, '--project', 'dgx']);
    writeFileSync(join(root, 'docs', 'a.md'), '---\nkind: adr\nstatus: accepted\n---\n# Alpha\n\nA zebra crosses. See [beta](b.md) and [gamma](c.md).\n');
    writeFileSync(join(root, 'docs', 'b.md'), '---\nkind: guide\nstatus: accepted\nx-colour: green\n---\n# Beta\n\nA zebra too.\n');
    writeFileSync(join(root, 'docs', 'c.md'), '---\nkind: adr\nstatus: draft\n---\n# Gamma\n\nA zebra as well.\n');
    writeFileSync(join(root, 'docs', 'd.md'), '---\nkind: note\nstatus: draft\n---\n# Delta\n\nSee [alpha](a.md).\n');
    execFileSync(process.execPath, [binary, 'documentation.ingest', '--path', 'docs'], { cwd: root });

    await vscode.commands.executeCommand('typedblite.docGraph.open', { root });
    const opened = (await state()).panel;
    // The facets on offer are the ones the nodes carry, a name the explorer has never heard of included.
    assert.deepEqual(opened.model?.facets.map((facet) => facet.name), ['kind', 'status', 'x-colour']);
    assert.deepEqual(opened.model?.facets.find((facet) => facet.name === 'kind')?.values, [{ value: 'adr', count: 2 }, { value: 'guide', count: 1 }, { value: 'note', count: 1 }]);
    await showing(4, 0).catch(() => undefined);

    // A filter keeps exactly the nodes whose facets match.
    let { panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.filter', { kind: ['adr'] });
    assert.deepEqual(panel.focus?.visible?.slice().sort(), ['dgx:a', 'dgx:c']);
    await showing(2, 0);
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.filter', { kind: ['adr', 'guide'], status: ['accepted'] }));
    assert.deepEqual(panel.focus?.visible?.slice().sort(), ['dgx:a', 'dgx:b']);
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.filter', { 'x-colour': ['green'] }));
    assert.deepEqual(panel.focus?.visible, ['dgx:b']);
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.filter', {}));
    assert.equal(panel.focus?.visible, null, 'no filter hides nothing');
    await showing(4, 0);

    // A search through the store highlights the nodes it matched; the same filter narrows it.
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.search', 'zebra'));
    assert.deepEqual(panel.focus?.highlight.slice().sort(), ['dgx:a', 'dgx:b', 'dgx:c']);
    assert.equal(panel.search?.total, 3);
    await showing(4, 3);
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.filter', { status: ['accepted'] }));
    assert.deepEqual(panel.focus?.highlight.slice().sort(), ['dgx:a', 'dgx:b'], 'the filter narrows the search');
    await showing(2, 2);
    // The store refuses some text by name, and says why; nothing is highlighted.
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.search', 'zeb~ra'));
    assert.ok(panel.search?.refused?.includes('fuzzy'), String(panel.search?.refused));
    assert.deepEqual(panel.focus?.highlight, []);
    await vscode.commands.executeCommand('typedblite.docGraph.filter', {});
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.search', ''));
    assert.equal(panel.search, undefined, 'clearing the search clears it');

    // Selecting a document shows its facets and its neighbours, and the edge to follow.
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.select', 'dgx:a'));
    assert.equal(panel.detail?.title, 'Alpha');
    assert.deepEqual(panel.detail?.outgoing.map((n) => [n.id, n.title, n.label]).sort(), [['dgx:b', 'Beta', 'links-to'], ['dgx:c', 'Gamma', 'links-to']]);
    assert.deepEqual(panel.detail?.incoming.map((n) => n.title), ['Delta']);
    assert.deepEqual(panel.detail?.facets.map((facet) => `${facet.name}=${facet.value}`).sort(), ['kind=adr', 'status=accepted']);
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.select', 'dgx:b'));
    assert.equal(panel.detail?.title, 'Beta', 'following an edge selects the document it leads to');

    // Opening a node opens the file behind it, inside the project.
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.openFile', 'dgx:a'));
    assert.deepEqual(panel.opened, { id: 'dgx:a', path: 'docs/a.md' });
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, join(root, 'docs', 'a.md'));
    // A document whose file is gone is said to be gone, and nothing else is opened.
    rmSync(join(root, 'docs', 'd.md'));
    ({ panel } = await vscode.commands.executeCommand<Snapshot>('typedblite.docGraph.openFile', 'dgx:d'));
    assert.deepEqual(panel.opened, { id: 'dgx:a', path: 'docs/a.md' }, 'the file that is gone was not opened');
    assert.equal(vscode.window.activeTextEditor?.document.uri.fsPath, join(root, 'docs', 'a.md'));
  },

  async 'the explorer runs the statement at the cursor, and shows its Log, Table and Raw in the results panel'() {
    interface Snapshot {
      state: { open: boolean; location?: string; mode: 'auto' | 'manual'; uncommitted: boolean };
      model?: { state: string; statement: string; log: string[]; table?: { columns: string[]; rows: string[][]; total: number; hidden: number }; raw: string };
      view: string;
      panelOpen: boolean;
    }
    const snapshot = () => vscode.commands.executeCommand<Snapshot>('typedblite.explorer.state');
    const document = await open('explore.tql');
    const editor = await vscode.window.showTextDocument(document);

    // A store is opened only by a choice: with none open, nothing is open and the status says so.
    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
    assert.equal((await snapshot()).state.open, false);
    await vscode.commands.executeCommand('typedblite.explorer.openStore', { kind: 'memory' });
    assert.deepEqual(core((await snapshot()).state), { open: true, location: ':memory:', mode: 'auto', uncommitted: false });

    // One Run lens on each statement, found by the host.
    const lenses = (await vscode.commands.executeCommand<vscode.CodeLens[]>('vscode.executeCodeLensProvider', document.uri)) ?? [];
    const runs = lenses.filter((lens) => lens.command?.command === 'typedblite.explorer.run');
    assert.deepEqual(runs.map((lens) => lens.range.start.line), [0, 4, 6]);

    // Run with the cursor in each statement, the way Ctrl+Enter does.
    for (const line of [0, 4]) {
      await placeCursor(editor, line, 1);
      await vscode.commands.executeCommand('typedblite.explorer.run');
      assert.equal((await snapshot()).model?.state, 'ok', `statement on line ${line} ran`);
    }
    await placeCursor(editor, 6, 3);
    await vscode.commands.executeCommand('typedblite.explorer.run');
    const after = await snapshot();
    assert.equal(after.panelOpen, true, 'the results panel opened');
    const model = after.model!;
    assert.equal(model.state, 'rows');
    assert.ok(model.statement.startsWith('match $p isa xperson'), 'the statement under the cursor, and not the one before it');
    assert.deepEqual(model.table?.columns, ['n']);
    assert.deepEqual(model.table?.rows, [['Ada']]);
    assert.equal(model.log[0], model.statement);
    assert.ok(model.log.some((line) => line.startsWith('Matched 1 row(s)')), 'the engine\'s own account of the run is in the Log');
    assert.equal((JSON.parse(model.raw) as { kind: string }).kind, 'rows', 'the Raw view is the host\'s answer');

    // A refusal is a model with its reason, not an error, and the next statement still runs.
    await vscode.commands.executeCommand('typedblite.explorer.run', 'match $x isa nothing; select $x;');
    assert.equal((await snapshot()).model?.state, 'refused');
    assert.match((await snapshot()).model!.log.at(-1)!, /^Refused \(engine\)/);
    await vscode.commands.executeCommand('typedblite.explorer.run', 'match $p isa xperson; select $p;');
    assert.equal((await snapshot()).model?.state, 'rows');
    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
  },

  async 'the explorer writes nothing unless the user chose to: a write in manual mode is gone after Rollback and present after Commit'() {
    const snapshot = () => vscode.commands.executeCommand<{ state: { mode: string; uncommitted: boolean }; model?: { table?: { rows: string[][] } } }>('typedblite.explorer.state');
    const run = (statement: string) => vscode.commands.executeCommand('typedblite.explorer.run', statement);
    const names = async () => {
      await run('match $p isa xperson, has xname $n; select $n;');
      return ((await snapshot()).model?.table?.rows ?? []).map((row) => row[0]).sort();
    };
    await vscode.commands.executeCommand('typedblite.explorer.openStore', { kind: 'memory' });
    await run('define attribute xname value string; entity xperson, owns xname;');
    assert.equal((await snapshot()).state.mode, 'auto');

    await vscode.commands.executeCommand('typedblite.explorer.begin');
    assert.deepEqual(core((await snapshot()).state), { open: true, location: ':memory:', mode: 'manual', uncommitted: false });
    await run('insert $p isa xperson, has xname "Rolled";');
    assert.equal((await snapshot()).state.uncommitted, true, 'the status bar marks a transaction that holds a write');
    assert.deepEqual(await names(), ['Rolled'], 'inside the transaction the write is visible');
    await vscode.commands.executeCommand('typedblite.explorer.rollback');
    assert.deepEqual(core((await snapshot()).state), { open: true, location: ':memory:', mode: 'auto', uncommitted: false });
    assert.deepEqual(await names(), [], 'after Rollback it is gone');

    await vscode.commands.executeCommand('typedblite.explorer.begin');
    await run('insert $p isa xperson, has xname "Kept";');
    await vscode.commands.executeCommand('typedblite.explorer.commit');
    assert.deepEqual(await names(), ['Kept'], 'after Commit it is there');
    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
  },

  async 'the explorer draws an answer as a graph: things as nodes, roles on the links, an attribute once, and a click or a search highlights'() {
    interface Node {
      id: string;
      kind: string;
      type: string;
      label: string;
    }
    interface Edge {
      id: string;
      source: string;
      target: string;
      kind: string;
      label?: string;
    }
    interface Focus {
      reason: string;
      id?: string;
      query?: string;
      nodes: string[];
      edges: string[];
    }
    interface Snapshot {
      model?: { graph?: { nodes: Node[]; edges: Edge[]; hiddenNodes: number }; log: string[] };
      focus: Focus | null;
    }
    const snapshot = () => vscode.commands.executeCommand<Snapshot>('typedblite.explorer.state');
    const run = (statement: string) => vscode.commands.executeCommand('typedblite.explorer.run', statement);
    const graph = async () => (await snapshot()).model?.graph;

    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
    await vscode.commands.executeCommand('typedblite.explorer.openStore', { kind: 'memory' });
    await run(`define
      attribute name value string;
      attribute since value integer;
      entity person, owns name, plays employment:employee;
      entity company, owns name, plays employment:employer;
      relation employment, relates employee, relates employer, owns since;`);
    await run('insert $p isa person, has name "Ada"; $c isa company, has name "Acme"; $e isa employment, links (employee: $p, employer: $c), has since 2020;');

    // The relation, each role and each player: one node for each, a links edge for each role, labelled with it.
    await run('match $e isa employment, links ($r: $x); select $e, $r, $x;');
    const relation = (await graph())!;
    assert.deepEqual(relation.nodes.map((node) => node.kind).sort(), ['entity', 'entity', 'relation']);
    assert.deepEqual(relation.edges.map((edge) => edge.label).sort(), ['employee', 'employer'], 'the roles label the links');
    const joint = relation.nodes.find((node) => node.kind === 'relation')!;
    assert.ok(relation.edges.every((edge) => edge.kind === 'links' && edge.source === joint.id), 'each link runs from the relation to a player');
    assert.equal(relation.hiddenNodes, 0);

    // An attribute: a node of its own, keyed by its type and value, joined to its owner by a has edge.
    await run('match $p isa person, has name $n; select $p, $n;');
    const owned = (await graph())!;
    assert.deepEqual(owned.nodes.map((node) => `${node.kind}:${node.label}`).sort(), ['attribute:Ada', 'entity:person']);
    assert.deepEqual(owned.nodes.find((node) => node.kind === 'attribute')!.id, 'attribute:name:Ada');
    assert.deepEqual(owned.edges.map((edge) => edge.kind), ['has']);

    // A count holds no things, and a refusal draws nothing.
    await run('match $p isa person; reduce $c = count;');
    assert.equal(await graph(), undefined);
    await run('match $x isa nothing; select $x;');
    assert.equal(await graph(), undefined);

    // A click on a node highlights its neighbourhood, and the background clears it. The panel's messages reach the same handlers.
    await run('match $e isa employment, links ($r: $x); select $e, $r, $x;');
    assert.equal((await snapshot()).focus, null, 'a new answer starts with nothing highlighted');
    await vscode.commands.executeCommand('typedblite.explorer.graph.select', joint.id);
    const clicked = (await snapshot()).focus!;
    assert.equal(clicked.reason, 'select');
    assert.equal(clicked.nodes.length, 3, 'the relation and both its players');
    assert.equal(clicked.edges.length, 2);
    const player = (await graph())!.nodes.find((node) => node.type === 'company')!;
    await vscode.commands.executeCommand('typedblite.explorer.graph.select', player.id);
    assert.deepEqual((await snapshot()).focus!.nodes.length, 2, 'a player and the relation, not the other player');
    await vscode.commands.executeCommand('typedblite.explorer.graph.select', null);
    assert.equal((await snapshot()).focus, null);

    // Search by type, by iid and by nothing.
    await vscode.commands.executeCommand('typedblite.explorer.graph.search', 'COMPANY');
    assert.deepEqual((await snapshot()).focus!.nodes, [player.id], 'ignoring case, by type');
    await vscode.commands.executeCommand('typedblite.explorer.graph.search', joint.id);
    assert.deepEqual((await snapshot()).focus!.nodes, [joint.id], 'by iid');
    await vscode.commands.executeCommand('typedblite.explorer.graph.search', 'no such thing');
    assert.deepEqual((await snapshot()).focus!.nodes, []);
    await vscode.commands.executeCommand('typedblite.explorer.graph.search', '  ');
    assert.equal((await snapshot()).focus, null, 'blank text clears it');
    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
  },

  async 'the explorer loads from a node, for it or for its type, stops at the limit and says so, shows a thing in detail, and browses a type'() {
    interface Node {
      id: string;
      kind: string;
      type: string;
      label: string;
      iid?: string;
    }
    interface Edge {
      kind: string;
      label?: string;
      source: string;
      target: string;
    }
    interface Detail {
      kind: string;
      type: string;
      attributes: { type: string; value: string }[];
      playsIn: { relation: string; role: string }[];
      players: { type: string; role: string }[];
    }
    interface Snapshot {
      model?: { statement: string; log: string[]; graph?: { nodes: Node[]; edges: Edge[]; hiddenNodes: number } };
      detail: Detail | null;
    }
    const snapshot = () => vscode.commands.executeCommand<Snapshot>('typedblite.explorer.state');
    const run = (statement: string) => vscode.commands.executeCommand('typedblite.explorer.run', statement);
    const graph = async () => (await snapshot()).model!.graph!;
    const log = async () => (await snapshot()).model!.log;
    const expand = (id: string, what: string, scope: string) => vscode.commands.executeCommand('typedblite.explorer.expand', { id, what, scope });

    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
    await vscode.commands.executeCommand('typedblite.explorer.openStore', { kind: 'memory' });
    await run(`define
      attribute name value string;
      attribute since value integer;
      entity person, owns name, plays employment:employee;
      entity company, owns name, plays employment:employer;
      relation employment, relates employee, relates employer, owns since;`);
    await run('insert $p isa person, has name "Ada"; $q isa person, has name "Bob"; $r isa person, has name "Cy"; $c isa company, has name "Acme"; $e isa employment, links (employee: $p, employer: $c), has since 2020;');

    // Start from one person, and load what it owns: a has edge, and the statement in the Log, pinned by its iid and with a limit.
    await run('match $x isa person, has name "Ada"; select $x;');
    const ada = (await graph()).nodes[0]!;
    await expand(ada.id, 'attributes', 'node');
    let now = await graph();
    assert.deepEqual(now.nodes.map((n) => n.label).sort(), ['Ada', 'person']);
    assert.deepEqual(now.edges.map((e) => e.kind), ['has']);
    assert.ok((await log()).includes(`match $x iid ${ada.iid}; $x has $a; select $x, $a; limit 101;`), 'the Log shows the statement that ran');

    // The relations it plays in, and then that relation's players: the roles label the links.
    await expand(ada.id, 'relations', 'node');
    now = await graph();
    const job = now.nodes.find((n) => n.kind === 'relation')!;
    assert.deepEqual(now.edges.filter((e) => e.kind === 'links').map((e) => [e.source, e.target, e.label]), [[job.id, ada.id, 'employee']]);
    await expand(job.id, 'links', 'node');
    now = await graph();
    assert.deepEqual(now.edges.filter((e) => e.kind === 'links').map((e) => e.label).sort(), ['employee', 'employer']);
    assert.ok(now.nodes.some((n) => n.type === 'company'));

    // For every node of a type: the other people's names arrive, and a node already drawn is not drawn twice.
    await expand(ada.id, 'attributes', 'type');
    now = await graph();
    assert.equal(now.nodes.filter((n) => n.type === 'person').length, 3);
    assert.deepEqual(now.nodes.filter((n) => n.kind === 'attribute' && n.type === 'name').map((n) => n.label).sort(), ['Ada', 'Bob', 'Cy']);
    assert.ok((await log()).some((line) => line.startsWith('match $x isa person; $x has $a;')));

    // The detail of a thing, and of a relation.
    await vscode.commands.executeCommand('typedblite.explorer.detail', ada.id);
    const thing = (await snapshot()).detail!;
    assert.deepEqual(thing.attributes, [{ type: 'name', value: 'Ada' }]);
    assert.deepEqual(thing.playsIn.map((r) => `${r.role} in ${r.relation}`), ['employee in employment']);
    await vscode.commands.executeCommand('typedblite.explorer.detail', job.id);
    const relation = (await snapshot()).detail!;
    assert.equal(relation.kind, 'relation');
    assert.deepEqual(relation.players.map((p) => `${p.role}:${p.type}`).sort(), ['employee:person', 'employer:company']);
    assert.deepEqual(relation.attributes, [{ type: 'since', value: '2020' }]);

    // Browse a type, from the command and with a tree item as its argument, as an ordinary run that is in the Log.
    await vscode.commands.executeCommand('typedblite.explorer.browse', 'company');
    let browsed = (await snapshot()).model!;
    assert.equal(browsed.statement, 'match $x isa company; select $x; limit 100;');
    assert.equal(browsed.graph!.nodes.length, 1);
    await vscode.commands.executeCommand('typedblite.explorer.browse', { label: 'person', kind: 'entity' });
    browsed = (await snapshot()).model!;
    assert.equal(browsed.statement, 'match $x isa person; select $x; limit 100;');
    assert.equal(browsed.graph!.nodes.length, 3);

    // The limit: it takes that many rows, says more exist, and the Log names how to load them.
    const configuration = vscode.workspace.getConfiguration();
    await configuration.update('typedblite.explorer.rowLimit', 1, vscode.ConfigurationTarget.Global);
    try {
      await vscode.commands.executeCommand('typedblite.explorer.browse', 'person');
      assert.equal((await snapshot()).model!.statement, 'match $x isa person; select $x; limit 1;');
      const one = (await graph()).nodes[0]!;
      await expand(one.id, 'attributes', 'type');
      now = await graph();
      assert.equal(now.nodes.filter((n) => n.kind === 'attribute').length, 1, 'one row was loaded');
      assert.match((await log()).at(-1)!, /stopped at 1 row\(s\), more exist/);
    } finally {
      await configuration.update('typedblite.explorer.rowLimit', undefined, vscode.ConfigurationTarget.Global);
    }
    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
  },

  async 'the explorer keeps a history of what was run, saves queries for the workspace, and exports the table and the graph to files'() {
    interface Snapshot {
      model?: { statement: string };
      history: { statement: string; state: string; rows?: number }[];
      saved: { name: string; statement: string }[];
    }
    const snapshot = () => vscode.commands.executeCommand<Snapshot>('typedblite.explorer.state');
    const run = (statement: string) => vscode.commands.executeCommand('typedblite.explorer.run', statement);
    const saved = async () => (await snapshot()).saved.map((q) => q.name);
    const dir = mkdtempSync(join(tmpdir(), 'typedblite-export-'));

    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
    await vscode.commands.executeCommand('typedblite.explorer.openStore', { kind: 'memory' });
    await run('define attribute name value string; entity person, owns name;');
    await run('insert $p isa person, has name "Ada, \\"the\\" first"; $q isa person, has name "Bob";');
    await run('match $p isa person, has name $n; select $p, $n;');
    await run('match $x isa nothing; select $x;');

    // History: newest first, a refusal is an entry, and an entry run again moves to the front without being listed twice.
    let history = (await snapshot()).history;
    assert.deepEqual(history.slice(0, 4).map((h) => h.state), ['refused', 'rows', 'ok', 'ok'], 'earlier cases of this session are further down');
    const before = history.length;
    assert.equal(history[1]!.rows, 2);
    await vscode.commands.executeCommand('typedblite.explorer.history', 1);
    history = (await snapshot()).history;
    assert.equal(history.length, before, 'no statement is listed twice');
    assert.match(history[0]!.statement, /^match \$p isa person/);
    assert.equal(history[0]!.rows, 2, 'run again, the same answer');

    // Saved queries are for the workspace: saved by name, refused when the name is taken unless replacing, run, deleted.
    const query = 'match $p isa person, has name $n; select $p, $n;';
    assert.equal(await vscode.commands.executeCommand('typedblite.explorer.saveQuery', { name: 'people', statement: query }), 'saved');
    assert.equal(await vscode.commands.executeCommand('typedblite.explorer.saveQuery', { name: 'people', statement: 'match $x isa person; select $x;' }), 'exists');
    assert.equal(await vscode.commands.executeCommand('typedblite.explorer.saveQuery', { name: 'people', statement: 'match $x isa person; select $x;', replace: true }), 'replaced');
    assert.deepEqual(await vscode.commands.executeCommand('typedblite.explorer.saveQuery', { name: '', statement: query }), { invalid: 'A saved query needs a name.' });
    await vscode.commands.executeCommand('typedblite.explorer.saveQuery', { name: 'a first one', statement: query });
    assert.deepEqual(await saved(), ['a first one', 'people']);
    await vscode.commands.executeCommand('typedblite.explorer.runSaved', 'people');
    assert.equal((await snapshot()).model!.statement, 'match $x isa person; select $x;');
    assert.equal(await vscode.commands.executeCommand('typedblite.explorer.deleteSaved', 'people'), true);
    assert.equal(await vscode.commands.executeCommand('typedblite.explorer.deleteSaved', 'people'), false);
    assert.deepEqual(await saved(), ['a first one']);
    await vscode.commands.executeCommand('typedblite.explorer.deleteSaved', 'a first one');

    // Export: the Table as CSV and JSON, the Graph as JSON and as a PNG, each to the path given; nothing is written until asked.
    await run(query);
    const csvPath = join(dir, 'table.csv');
    assert.equal(await vscode.commands.executeCommand('typedblite.explorer.export', { format: 'csv', path: csvPath }), csvPath);
    const csv = readFileSync(csvPath, 'utf8').split('\r\n');
    assert.equal(csv.length, 4, 'a header, two rows and the final CRLF');
    assert.ok(csv.some((line) => line.includes('"Ada, ""the"" first"')), 'a field with a comma and quotes is quoted');
    const jsonPath = join(dir, 'table.json');
    await vscode.commands.executeCommand('typedblite.explorer.export', { format: 'json', path: jsonPath });
    const rows = JSON.parse(readFileSync(jsonPath, 'utf8')) as Record<string, string>[];
    assert.deepEqual(rows.map((r) => r['n']).sort(), ['Ada, "the" first', 'Bob']);
    const graphPath = join(dir, 'graph.json');
    await vscode.commands.executeCommand('typedblite.explorer.export', { format: 'graph', path: graphPath });
    const exported = JSON.parse(readFileSync(graphPath, 'utf8')) as { nodes: unknown[]; edges: unknown[] };
    assert.equal(exported.nodes.length, 4);
    assert.equal(exported.edges.length, 2);
    const pngPath = join(dir, 'graph.png');
    await vscode.commands.executeCommand('typedblite.explorer.export', { format: 'png', path: pngPath });
    const png = readFileSync(pngPath);
    assert.deepEqual([...png.subarray(0, 8)], [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 'a PNG signature');
    assert.ok(png.length > 1000, 'a picture, not an empty file');

    // An answer with no graph is not exported as one, and a format that is not offered writes nothing.
    await run('match $p isa person; reduce $c = count;');
    const none = join(dir, 'none.json');
    await vscode.commands.executeCommand('typedblite.explorer.export', { format: 'graph', path: none });
    assert.equal(existsSync(none), false);
    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
  },

  async 'the installed extension carries the two explorer webview scripts, minified and without source maps, and credits Cytoscape'() {
    // What only the finished package can show: the files are in the .vsix the editor installed, and they are small enough to have been minified.
    const root = process.env['TYPEQLITE_E2E_EXTENSION']!;
    for (const script of ['panel.js', 'schema-graph.js']) {
      const file = join(root, 'out', 'explorer', script);
      assert.ok(existsSync(file), `${script} is in the extension`);
      const bytes = readFileSync(file).length;
      assert.ok(bytes > 100_000, `${script} holds Cytoscape (${bytes} bytes)`);
      assert.ok(bytes < 700_000, `${script} is minified (${bytes} bytes; the packaged size was 460 KB)`);
      assert.equal(existsSync(`${file}.map`), false, `${script} ships no source map`);
    }
    assert.match(readFileSync(join(root, 'ThirdPartyNotices.txt'), 'utf8'), /^cytoscape@\d+\.\d+\.\d+$/m, 'the notices name Cytoscape');
    // The results panel loads its script from that folder, so a run that opens it proves the folder is the one served.
    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
    await vscode.commands.executeCommand('typedblite.explorer.openStore', { kind: 'memory' });
    await vscode.commands.executeCommand('typedblite.explorer.run', 'define attribute a value string;');
    assert.equal((await vscode.commands.executeCommand<{ panelOpen: boolean }>('typedblite.explorer.state')).panelOpen, true);
    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
  },

  async 'the installed extension carries the doc-graph panel script, minified and without a source map, and the doc-graph reads nothing outside the data store it bundles'() {
    const root = process.env['TYPEQLITE_E2E_EXTENSION']!;
    const file = join(root, 'out', 'doc-graph', 'doc-graph.js');
    assert.ok(existsSync(file), 'doc-graph.js is in the extension');
    const bytes = readFileSync(file).length;
    assert.ok(bytes > 100_000 && bytes < 700_000, `doc-graph.js holds Cytoscape and is minified (${bytes} bytes)`);
    assert.equal(existsSync(`${file}.map`), false, 'no source map ships');
    // The panel is loaded from that folder, so opening a store proves the folder is the one the webview may read.
    const dir = join(WORKSPACE, 'doc-graph-package');
    mkdirSync(dir, { recursive: true });
    execFileSync(process.execPath, [join(root, 'out', 'data-store', 'main.mjs'), 'init', dir, '--project', 'dgpkg']);
    execFileSync(process.execPath, [join(root, 'out', 'data-store', 'main.mjs'), 'graph.create', '--json', '{"graph":{"graphId":"g","graphName":"G"}}'], { cwd: dir });
    const { panel } = await vscode.commands.executeCommand<{ panel: { open: boolean } }>('typedblite.docGraph.open', { root: dir });
    assert.equal(panel.open, true);
  },

  async 'the explorer shows the schema of the open store as a tree and a graph of declared edges, and reloads it only when asked'() {
    interface TreeItem {
      id: string;
      label: string;
      kind: string;
      description?: string;
      children: TreeItem[];
    }
    interface Snapshot {
      state: { open: boolean; schemaStale: boolean };
      schema: { tree: TreeItem[]; graph: { nodes: { id: string; kind: string }[]; edges: { id: string; kind: string }[] }; stale: boolean; graphPanelOpen: boolean; loads: number };
    }
    const snapshot = () => vscode.commands.executeCommand<Snapshot>('typedblite.explorer.state');
    const run = (statement: string) => vscode.commands.executeCommand('typedblite.explorer.run', statement);
    const labels = (items: TreeItem[]): string[] => items.flatMap((item) => [item.label, ...labels(item.children)]);
    /** Opening a store reads its schema once, asynchronously: wait for that read before looking. */
    const until = async (done: (s: Snapshot) => boolean, what: string) => {
      for (let i = 0; i < 200; i++) {
        const s = await snapshot();
        if (done(s)) return s;
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
      assert.fail(what);
    };

    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
    assert.deepEqual((await snapshot()).schema.tree, [], 'no store, no tree');
    // The count is the extension's lifetime, so the earlier cases' stores are already in it.
    const base = (await snapshot()).schema.loads;
    await vscode.commands.executeCommand('typedblite.explorer.openStore', { kind: 'memory' });
    const opened = await until((s) => s.schema.loads === base + 1, 'opening a store reads its schema');
    assert.deepEqual(opened.schema.tree, [], 'an empty store has an empty tree');

    // A define marks the view out of date and does not reload it (ADR-017 D3).
    await run(`define
      attribute name value string;
      attribute nick sub name;
      attribute since value integer;
      entity person @abstract, owns name @key, plays employment:employee;
      entity employee sub person, owns nick;
      entity company, owns name, plays employment:employer;
      relation employment, relates employee, relates employer, owns since;`);
    const stale = await snapshot();
    assert.equal(stale.schema.stale, true);
    assert.equal(stale.schema.loads, base + 1, 'nothing read the schema again');
    assert.deepEqual(stale.schema.tree, [], 'the view still shows what it was given');

    // Refresh reads it: the tree, and the graph with the declared edges and no inherited ones.
    await vscode.commands.executeCommand('typedblite.explorer.schema.refresh');
    const fresh = await snapshot();
    assert.equal(fresh.schema.stale, false);
    assert.equal(fresh.schema.loads, base + 2);
    assert.deepEqual(fresh.schema.tree.map((group) => group.label), ['Entities', 'Relations', 'Attributes']);
    assert.deepEqual([...new Set(labels(fresh.schema.tree))].filter((label) => ['person', 'employee', 'employment', 'company', 'nick'].includes(label)).sort(), ['company', 'employee', 'employment', 'nick', 'person']);
    const employeeUnderPerson = fresh.schema.tree[0]!.children.find((type) => type.label === 'person')!.children.some((child) => child.kind === 'entity' && child.label === 'employee');
    assert.ok(employeeUnderPerson, 'a subtype is nested under its parent');
    assert.deepEqual(
      fresh.schema.graph.edges.map((edge) => edge.id).sort(),
      [
        'owns:company>name', 'owns:employee>nick', 'owns:employment>since', 'owns:person>name',
        'plays:company>employment:employer', 'plays:person>employment:employee',
        'relates:employment>employment:employee', 'relates:employment>employment:employer',
        'sub:employee>person', 'sub:nick>name',
      ].sort(),
      'exactly the declared edges',
    );
    assert.ok(!fresh.schema.graph.edges.some((edge) => edge.id === 'owns:employee>name'), 'the subtype does not own what its parent does');

    // The graph panel opens on the same data.
    assert.equal(fresh.schema.graphPanelOpen, false);
    await vscode.commands.executeCommand('typedblite.explorer.schema.graph');
    assert.equal((await snapshot()).schema.graphPanelOpen, true, 'the schema graph panel opened');

    // A Rollback that undoes a define the view had already shown makes it out of date again.
    await vscode.commands.executeCommand('typedblite.explorer.begin');
    await run('define entity ghost;');
    await vscode.commands.executeCommand('typedblite.explorer.schema.refresh');
    assert.ok(labels((await snapshot()).schema.tree).includes('ghost'));
    await vscode.commands.executeCommand('typedblite.explorer.rollback');
    assert.equal((await snapshot()).schema.stale, true);
    await vscode.commands.executeCommand('typedblite.explorer.schema.refresh');
    assert.ok(!labels((await snapshot()).schema.tree).includes('ghost'), 'after Rollback and Refresh it is gone');

    await vscode.commands.executeCommand('typedblite.explorer.closeStore');
    const closed = await snapshot();
    assert.deepEqual(closed.schema.tree, []);
    assert.deepEqual(closed.schema.graph, { nodes: [], edges: [] });
  },

  // Last, because it deletes a file from the workspace.
  async 'a schema split across files resolves, and deleting the defining file unresolves it'() {
    // `split-attributes.typeqlite` is never opened: the server found it by indexing the workspace.
    const document = await open('split-people.typeqlite');
    const before = await settledOn(document.uri, 1);
    assert.deepEqual(
      before.map((d) => d.message),
      ["Could not resolve reference to AttributeDef named 'missing-attr'."],
      '`employee-name` resolved into the other file (ADR-008 D3)',
    );
    await vscode.workspace.fs.delete(uriOf('split-attributes.typeqlite'));
    const after = await settledOn(document.uri, 2);
    assert.deepEqual(after.map((d) => d.message).sort(), [
      "Could not resolve reference to AttributeDef named 'employee-name'.",
      "Could not resolve reference to AttributeDef named 'missing-attr'.",
    ]);
  },
};

export async function run(): Promise<void> {
  const failures: string[] = [];
  for (const [name, test] of Object.entries(cases)) {
    try {
      await test();
      console.log(`  ✔ ${name}`);
    } catch (error) {
      failures.push(name);
      console.error(`  ✘ ${name}\n${error instanceof Error ? error.stack : String(error)}`);
    }
  }
  console.log(`\n${Object.keys(cases).length - failures.length} passed, ${failures.length} failed`);
  if (failures.length > 0) throw new Error(`${failures.length} e2e case(s) failed: ${failures.join('; ')}`);
}
