import { createProgramEditor } from './editor.js';
import { EXAMPLES } from './examples.js';
import { Runner, type WorkerLike } from './runner-client.js';
import type { ProgramError, RunResult, Step } from './run.js';
import { decodeShare, encodeShare, LONG_LINK } from './share.js';
import { probeTypeDb, TypeDbRunner, type TypeDbStatus } from './typedb-runner.js';

/**
 * The page. It draws what the worker answers, and nothing else.
 *
 * 🔴 **Everything drawn from a program's output goes in through `textContent`, never `innerHTML`.** A
 * shared link carries a whole program, so the values it inserts, the names it defines and the errors it
 * provokes are a stranger's text. `test-browser/playground.test.ts` inserts an `<img onerror>` as a
 * value and checks it is shown as text and never becomes an element.
 */
const el = <T extends HTMLElement>(id: string): T => {
  const found = document.getElementById(id);
  if (!found) throw new Error(`#${id} is missing from the page`);
  return found as T;
};
const output = el('output');
const examples = el<HTMLSelectElement>('examples');
const runButton = el<HTMLButtonElement>('run');
const stopButton = el<HTMLButtonElement>('stop');
const shareButton = el<HTMLButtonElement>('share');
const status = el('status');
const engineChoice = el('engine-choice');
const engine = el<HTMLSelectElement>('engine');

/** Called from `runner.run` below; declared first so the editor's Run shortcut can reach it. */
let runProgram: () => void = () => undefined;
const program = createProgramEditor(el('editor'), { onRun: () => runProgram() });

const runner = new Runner(() => new Worker(new URL('worker.js', import.meta.url), { type: 'module' }) as unknown as WorkerLike);

/**
 * The dev server's TypeDB, when the page was served by `astro dev` and the server is up (`typedb-runner.ts`). Only the dev
 * server gives the playground's element a `data-typedb` endpoint, so the built site never asks and never offers it.
 */
const typedbEndpoint = document.querySelector<HTMLElement>('[data-typedb]')?.dataset['typedb'];
let typedb: { readonly runner: TypeDbRunner; readonly status: TypeDbStatus } | undefined;
const ENGINE_KEY = 'typedblite.playground.engine';
/** The reader's last choice of engine; storage can be refused (a private window, a sandboxed frame), and then it is not kept. */
const remembered = {
  get: (): string | null => {
    try {
      return localStorage.getItem(ENGINE_KEY);
    } catch {
      return null;
    }
  },
  set: (value: string): void => {
    try {
      localStorage.setItem(ENGINE_KEY, value);
    } catch {
      // Not kept.
    }
  },
};
const onTypeDb = (): boolean => typedb?.status.available === true && engine.value === 'typedb';

function h<K extends keyof HTMLElementTagNameMap>(tag: K, props: { class?: string; text?: string } = {}, ...children: Node[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (props.class) node.className = props.class;
  if (props.text !== undefined) node.textContent = props.text;
  for (const child of children) node.append(child);
  return node;
}

function errorBox(error: ProgramError): HTMLElement {
  const box = h('p', { class: 'error', text: error.line === undefined ? error.message : `Line ${error.line}: ${error.message}` });
  box.setAttribute('role', 'alert');
  if (error.line !== undefined) {
    const line = error.line;
    const go = h('button', { text: 'Go to line' });
    go.type = 'button';
    go.addEventListener('click', () => program.goToLine(line));
    box.append(go);
  }
  return box;
}

const KIND = { define: 'Schema', write: 'Write', read: 'Read' } as const;

function stepView(step: Step): HTMLElement {
  const section = h('section', { class: step.error ? 'step has-error' : 'step' });
  section.dataset['kind'] = step.kind;
  section.append(h('header', {}, h('strong', { text: KIND[step.kind] }), h('span', { text: `line ${step.line}` })));
  const body = h('div', { class: 'body' });
  if (step.error) body.append(errorBox(step.error));
  if (step.columns.length > 0) {
    const table = h('table');
    table.append(h('thead', {}, h('tr', {}, ...step.columns.map((column) => h('th', { text: column })))));
    table.append(h('tbody', {}, ...step.rows.map((row) => h('tr', {}, ...row.map((cell) => h('td', { text: cell }))))));
    body.append(table);
    body.append(h('p', { class: 'omitted', text: `${step.rows.length + step.omitted} row${step.rows.length + step.omitted === 1 ? '' : 's'}${step.omitted > 0 ? `, the first ${step.rows.length} shown` : ''}` }));
  }
  for (const document of step.documents) body.append(h('pre', { class: 'documents', text: document }));
  if (step.notes.length > 0) body.append(h('ul', { class: 'notes' }, ...step.notes.map((note) => h('li', { text: note }))));
  section.append(body);
  return section;
}

function draw(result: RunResult): void {
  output.replaceChildren();
  if (result.error) output.append(errorBox(result.error));
  for (const step of result.steps) output.append(stepView(step));
  if (!result.error && result.steps.length === 0) output.append(h('p', { class: 'empty', text: 'Nothing to run.' }));
}

function busy(isBusy: boolean): void {
  runButton.disabled = isBusy;
  stopButton.hidden = !isBusy;
  examples.disabled = isBusy;
  engine.disabled = isBusy;
}

/**
 * Something the page has to tell the reader about what it opened (a link it could not read), said after the next run's
 * own status and then dropped. Written straight into the status, it was replaced by "Running…" before anyone saw it.
 */
let notice = '';

async function run(): Promise<void> {
  if (runner.running || typedb?.runner.running) return;
  const said = notice ? ` ${notice}` : '';
  notice = '';
  const server = onTypeDb() ? typedb : undefined;
  const where = server ? ` on TypeDB ${server.status.version ?? ''}`.trimEnd() : '';
  busy(true);
  status.textContent = `Running${where}…${said}`;
  const started = performance.now();
  const result = server ? await server.runner.run(program.getValue()) : await runner.run(program.getValue());
  draw(result);
  busy(false);
  const outcome =
    result.error || result.steps.some((step) => step.error)
      ? `Stopped at an error${where}.`
      : `Ran${where} in ${Math.round(performance.now() - started)} ms.`;
  status.textContent = `${outcome}${said}`;
}

/** Offer the dev server's TypeDB, or say why it cannot be used: the choice is shown only when the dev server answered. */
function offerTypeDb(found: TypeDbStatus | undefined): void {
  if (!found || !typedbEndpoint) return;
  typedb = { runner: new TypeDbRunner(typedbEndpoint), status: found };
  const option = engine.querySelector<HTMLOptionElement>('option[value="typedb"]')!;
  if (found.available) {
    option.textContent = `TypeDB ${found.version ?? ''} at ${found.address.replace(/^https?:\/\//, '')}`.replace(/\s+/g, ' ');
    option.title = `Each run deletes and makes again the database '${found.database ?? ''}' on that server.`;
    option.disabled = false;
    if (remembered.get() === 'typedb') engine.value = 'typedb';
  } else {
    option.textContent = 'TypeDB server: not reachable';
    option.title = found.reason ?? '';
    option.disabled = true;
    engine.value = 'browser';
    notice = [notice, `The TypeDB server is not reachable: ${found.reason ?? found.address}`].filter(Boolean).join(' ');
  }
  engineChoice.hidden = false;
}

async function share(): Promise<void> {
  const hash = encodeShare(program.getValue());
  history.replaceState(null, '', hash);
  const long = location.href.length > LONG_LINK ? ' It is long: some tools cut long links.' : '';
  try {
    await navigator.clipboard.writeText(location.href);
    status.textContent = `Link copied.${long}`;
  } catch {
    status.textContent = `The link is in the address bar.${long}`;
  }
}

/** True while the page puts a program in the editor itself, so that is not mistaken for the user typing. */
let loading = false;
function load(source: string, selected: string): void {
  loading = true;
  program.setValue(source);
  loading = false;
  examples.value = selected;
}

for (const example of EXAMPLES) examples.append(Object.assign(document.createElement('option'), { value: example.id, textContent: example.title }));
examples.append(Object.assign(document.createElement('option'), { value: '', textContent: 'Your program' }));

examples.addEventListener('change', () => {
  const example = EXAMPLES.find((candidate) => candidate.id === examples.value);
  if (example) {
    load(example.source, example.id);
    history.replaceState(null, '', location.pathname + location.search);
    void run();
  }
});
program.onDidChange(() => {
  if (!loading) examples.value = '';
});
runButton.addEventListener('click', () => void run());
stopButton.addEventListener('click', () => {
  runner.stop();
  typedb?.runner.stop();
});
engine.addEventListener('change', () => {
  remembered.set(engine.value);
  void run();
});
shareButton.addEventListener('click', () => void share());

runProgram = () => void run();

/** For the browser test, which drives the page as a person does, but cannot type a long program quickly. */
(window as unknown as { typedblitePlayground: object }).typedblitePlayground = {
  getProgram: () => program.getValue(),
  setProgram: (text: string) => program.setValue(text),
  getSelectedText: () => program.getSelectedText(),
};

const shared = decodeShare(location.hash);
if (shared !== undefined) {
  load(shared, '');
} else {
  load(EXAMPLES[0]!.source, EXAMPLES[0]!.id);
  if (location.hash.startsWith('#code=')) notice = 'That link could not be read, so here is an example.';
}
// The first run waits for the dev server's answer, so a reader who chose TypeDB is not shown the browser's run first.
// The built site has no endpoint and runs at once.
void (typedbEndpoint ? probeTypeDb(typedbEndpoint).then(offerTypeDb) : Promise.resolve()).finally(() => void run());
