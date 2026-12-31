// `cachedLinters`, the ESLint and stylelint entry of `starci app check --gate lint`, through the result cache: the second run over one tree judges nothing, a change sends only its files, `--side` reads and writes its side.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import type { TestContext } from 'node:test';
import { createFakeSession } from './fake-session.mjs';
import type { EslintResult } from './lint-family.mjs';
import type { CacheRecord } from './types.mjs';
import { cachedLinters, chunkedEslint, lintSelectedFiles, runLinter, type LinterRunner, type LinterSpec } from '../lint/run.mjs';

interface Fixture { root: string; files: Record<string, string[]> }
interface Call { side: string; files: string[] }

/** A lint package as the cache reads one: a plugin whose rules a file of its own declares, so what each rule is made of can be followed. */
const PLUGIN = "import { rules } from './rules.mjs';\nconst plugin = { rules };\nexport default plugin;";
const RULES = "const noBad = { create: () => ({}) };\nexport const rules = { 'no-bad': noBad };\n";

function installedPackage(root: string, name: string, source: string, more: Readonly<Record<string, string>> = {}): void {
  const directory = path.join(root, 'node_modules', ...name.split('/'));
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(path.join(directory, 'package.json'), JSON.stringify({ name, version: '1.0.0', type: 'module', exports: { '.': './index.mjs', './package.json': './package.json', './runtime/*': './runtime/*' } }));
  for (const [file, text] of Object.entries(more)) { fs.mkdirSync(path.dirname(path.join(directory, file)), { recursive: true }); fs.writeFileSync(path.join(directory, file), text); }
  fs.writeFileSync(path.join(directory, 'index.mjs'), source);
}

function fixture(context: TestContext, canon: { crossFileInputs: boolean } = { crossFileInputs: true }): Fixture {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-lint-cache-'));
  context.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package.json'), '{"private":true}');
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'fixture', sides: {
    be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { grammar: 'core', apps: [{ name: 'web', kind: 'next' }] },
  } }));
  // the app's own TypeScript, as the cache resolves it from the side folder
  const typescript = path.join(root, 'node_modules', 'typescript');
  fs.mkdirSync(typescript, { recursive: true });
  fs.writeFileSync(path.join(typescript, 'package.json'), '{"name":"typescript","main":"index.js"}');
  fs.writeFileSync(path.join(typescript, 'index.js'), `module.exports = require(${JSON.stringify(createRequire(import.meta.url).resolve('typescript'))});\n`);
  const files: Record<string, string[]> = { be: ['src/backend.ts'], fe: ['src/universal.ts', 'src/family.tsx'] };
  for (const side of ['be', 'fe']) {
    const cwd = path.join(root, side);
    fs.mkdirSync(path.join(cwd, 'src'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'tsconfig.json'), JSON.stringify({ compilerOptions: { module: 'esnext', moduleResolution: 'bundler', jsx: 'preserve' } }));
    for (const file of files[side] as string[]) fs.writeFileSync(path.join(cwd, file), 'export const value = 1;\n');
    const factory = side === 'be' ? 'starciBeConfig' : 'starciFeConfig';
    installedPackage(root, `@starci/eslint-canon-${side}`, [
      ...(side === 'fe' ? ["import { grammarConfig } from '@starci/eslint-grammar';"] : []),
      "import fs from 'node:fs';", "import path from 'node:path';", "import { fileURLToPath } from 'node:url';",
      `export const loadHfs = url => JSON.parse(fs.readFileSync(path.join(path.dirname(fileURLToPath(url)), '../hfs.json'), 'utf8')).sides.${side};`,
      PLUGIN, `export const ${factory} = () => [{ files: ['src/**/*.ts', 'src/**/*.tsx'], plugins: { fake: plugin }, rules: { 'fake/no-bad': 'error' } }${side === 'fe' ? ', ...grammarConfig()' : ''}];`,
      ...(canon.crossFileInputs ? ['export const crossFileInputs = [];'] : []),
      ...(side === 'be' ? ['export const projectGraph = () => ({ byFile: {} });'] : []),
    ].join('\n'), { 'rules.mjs': RULES });
    fs.writeFileSync(path.join(cwd, 'eslint.config.mjs'), [
      `import { loadHfs, ${factory} } from '@starci/eslint-canon-${side}';`, 'const hfs = loadHfs(import.meta.url);', `export default [...${factory}({ hfs })];`,
    ].join('\n'));
  }
  installedPackage(root, '@starci/eslint-grammar', `${PLUGIN}\nexport const grammarConfig = () => [{ files: ['src/**/*.tsx'], plugins: { family: plugin }, rules: { 'family/no-bad': 'error' } }];\nexport const crossFileInputs = [];\n`, { 'rules.mjs': RULES });
  installedPackage(root, '@starci/stylelint-canon', 'export default {};\n');
  installedPackage(root, '@starci/hfs', 'export default {};\n', {
    'runtime/scripts/hfs/view.mjs': 'const hfsView = (opened) => opened;\nexport const openHfsView = () => hfsView({});\n',
    'runtime/scripts/hfs/slots.mjs': 'export const createSlotResolver = () => ({});\nexport const ruleParams = () => ({});\nexport const openHfs = () => ({ manifest: {}, repo: {} });\n',
  });
  return { root, files };
}

/** The tree as a fake session sees it: every file below the app, app-relative. */
function treeOf(root: string): Record<string, string> {
  const out: Record<string, string> = {};
  const visit = (folder: string): void => {
    for (const entry of fs.readdirSync(path.join(root, folder), { withFileTypes: true })) {
      if (entry.name === 'node_modules') continue;
      const rel = folder === '' ? entry.name : `${folder}/${entry.name}`;
      if (entry.isDirectory()) visit(rel);
      else out[rel] = fs.readFileSync(path.join(root, rel), 'utf8');
    }
  };
  visit('');
  return out;
}

/** A linter that answers one finding per file named `bad.ts`, and records what it was asked. */
function linter(calls: Call[]): LinterRunner {
  return async ({ cwd, pkg, args, list }) => {
    assert.equal(pkg, 'eslint');
    const side = path.basename(cwd);
    const requested = list === undefined ? args.filter((arg, index) => !arg.startsWith('-') && args[index - 1] !== '--format') : [...list];
    const files = requested[0] === '.' ? fs.readdirSync(path.join(cwd, 'src')).map((name) => `src/${name}`) : requested;
    calls.push({ side, files });
    return { results: files.map((file) => ({ filePath: path.join(cwd, file), messages: fs.readFileSync(path.join(cwd, file), 'utf8').includes('BAD') ? [{ ruleId: 'fake/no-bad', message: `BAD in ${file}`, line: 1, column: 1 }] : [] })) };
  };
}

/** One cached lint of `app` against `records`, as `app check` makes it; `side` limits it to one side. */
async function lint(app: Fixture, side: string | undefined, records: Record<string, readonly CacheRecord[]>, calls: Call[], mode: 'diff' | 'full' = 'diff', run: LinterRunner = linter(calls)) {
  const session = createFakeSession({ files: treeOf(app.root), records, mode });
  const answer = await cachedLinters({ repoRoot: app.root, app: readRepoDeclaration(loadSlotManifest(), app.root), side, run, session });
  return { ...answer, session };
}

const recordsOf = (session: { replaced: ReadonlyMap<string, readonly CacheRecord[]> }): Record<string, readonly CacheRecord[]> => Object.fromEntries(session.replaced);

test('the first lint judges both sides and writes their records; the second judges nothing and reports the same findings', async (context) => {
  const app = fixture(context);
  fs.writeFileSync(path.join(app.root, 'fe/src/universal.ts'), 'export const value = "BAD";\n');
  const calls: Call[] = [];
  const first = await lint(app, undefined, {}, calls);
  assert.deepEqual(calls.map((call) => call.side), ['be', 'fe']);
  assert.deepEqual([...first.session.replaced.keys()].sort(), ['lint/be', 'lint/fe']);
  assert.equal(first.eslint.findings.length, 1);
  assert.equal(first.session.reports.length, 1);
  assert.equal(first.session.reports[0]?.family, 'lint');
  assert.equal(first.session.reports[0]?.checked, 3);
  calls.length = 0;
  const second = await lint(app, undefined, recordsOf(first.session), calls);
  assert.deepEqual(calls, []);
  assert.deepEqual(second.eslint.findings, first.eslint.findings);
  assert.equal(second.session.reports[0]?.reused, 3);
  assert.equal(second.session.replaced.size, 0, 'nothing to rewrite when nothing changed');
  assert.deepEqual(second.eslint.errors, first.eslint.errors);
});

test('a changed file is the only one sent to the linter, through the same launcher as a full run', async (context) => {
  const app = fixture(context);
  const calls: Call[] = [];
  const first = await lint(app, undefined, {}, calls);
  calls.length = 0;
  fs.writeFileSync(path.join(app.root, 'be/src/backend.ts'), 'export const value = "BAD";\n');
  const second = await lint(app, undefined, recordsOf(first.session), calls);
  assert.deepEqual(calls, [{ side: 'be', files: ['src/backend.ts'] }]);
  assert.deepEqual(second.eslint.findings.map((finding) => finding.path), ['be/src/backend.ts']);
});

test('memory follows actual file reuse even when a cold run was not forced', async (context) => {
  const app = fixture(context);
  fs.writeFileSync(path.join(app.root, 'be/src/other.ts'), 'export const other = 1;');
  const modes: (string | undefined)[] = [];
  const run: LinterRunner = async (spec) => {
    modes.push(spec.cacheMode);
    return linter([])(spec);
  };
  const first = await lint(app, 'be', {}, [], 'diff', run);
  const records = recordsOf(first.session);
  await lint(app, 'be', records, [], 'diff', run);
  assert.deepEqual(modes, ['no-cache']);
  fs.writeFileSync(path.join(app.root, 'be/src/backend.ts'), 'export const value = 2;');
  await lint(app, 'be', records, [], 'diff', run);
  await lint(app, 'be', records, [], 'full', run);
  assert.deepEqual(modes, ['no-cache', 'cache', 'no-cache']);
});

test('a diff names the whole side to the liveness budget of its child, whose typed program and project graph are those of the side', async (context) => {
  const app = fixture(context);
  for (const name of ['other', 'third']) fs.writeFileSync(path.join(app.root, `be/src/${name}.ts`), 'export const value = 1;\n');
  const first = await lint(app, 'be', {}, []);
  fs.writeFileSync(path.join(app.root, 'be/src/backend.ts'), 'export const value = 3;\n');
  const asked: { list: readonly string[] | undefined; files: number | undefined }[] = [];
  const answering = linter([]);
  await lint(app, 'be', recordsOf(first.session), [], 'diff', async (spec) => { asked.push({ list: spec.list, files: spec.files }); return answering(spec); });
  assert.deepEqual(asked, [{ list: ['src/backend.ts'], files: 3 }]);
});

test('a side limits the lint to that side and its records', async (context) => {
  const app = fixture(context);
  const calls: Call[] = [];
  const side = await lint(app, 'fe', {}, calls);
  assert.deepEqual(calls.map((call) => call.side), ['fe']);
  assert.deepEqual([...side.session.replaced.keys()], ['lint/fe']);
  assert.deepEqual(Object.keys(side.eslint.engine.sides), ['fe']);
  calls.length = 0;
  fs.writeFileSync(path.join(app.root, 'be/src/backend.ts'), 'export const value = "BAD";\n');
  const again = await lint(app, 'fe', recordsOf(side.session), calls);
  assert.deepEqual(calls, [], 'a change on the other side is not judged');
  assert.equal(again.session.replaced.size, 0);
});

test('a full decision of the session (fingerprint, no cache) judges everything and writes', async (context) => {
  const app = fixture(context);
  const calls: Call[] = [];
  const first = await lint(app, undefined, {}, calls);
  calls.length = 0;
  const second = await lint(app, undefined, recordsOf(first.session), calls, 'full');
  assert.deepEqual(calls.map((call) => call.side), ['be', 'fe']);
  assert.equal(second.session.reports[0]?.mode, 'full');
  assert.deepEqual([...second.session.replaced.keys()].sort(), ['lint/be', 'lint/fe']);
});

test('an installed canon without crossFileInputs makes a change a whole-side lint', async (context) => {
  const app = fixture(context, { crossFileInputs: false });
  const calls: Call[] = [];
  const first = await lint(app, 'be', {}, calls);
  calls.length = 0;
  fs.writeFileSync(path.join(app.root, 'be/src/backend.ts'), 'export const value = 2;\n');
  const second = await lint(app, 'be', recordsOf(first.session), calls);
  assert.deepEqual(calls, [{ side: 'be', files: ['src/backend.ts'] }]);
  assert.equal(second.session.reports[0]?.mode, 'full');
  assert.match(second.session.reports[0]?.reason ?? '', /declares no crossFileInputs/);
});

test('a tool error stores nothing', async (context) => {
  const app = fixture(context);
  const out = await lint(app, undefined, {}, [], 'diff', async () => ({ error: 'eslint did not start' }));
  assert.ok(out.eslint.errors.length > 0);
  assert.equal(out.session.replaced.size, 0);
});

test('an eslint child killed during a diff stores no record and the failure is surfaced', async (context) => {
  const app = fixture(context);
  installEslint(app);  const calls: Call[] = [];
  const first = await lint(app, undefined, {}, calls);
  fs.writeFileSync(path.join(app.root, 'be/src/backend.ts'), 'export const value = 2;' + String.fromCharCode(10));
  const session = createFakeSession({ files: treeOf(app.root), records: recordsOf(first.session) });
  const killed = (spec: Parameters<LinterRunner>[0]) => runLinter(spec, async () => ({ status: null, signal: 'SIGKILL' as const, stdout: '[]', stderr: '' }));
  const answer = await cachedLinters({ repoRoot: app.root, app: readRepoDeclaration(loadSlotManifest(), app.root), run: killed, session });
  assert.deepEqual(answer.eslint.errors, ['eslint did not complete in be/: eslint in be/ (1 file(s)) did not complete: killed by SIGKILL with no message of its own: most often the out-of-memory killer of the host or a deadline of the runner'], 'the changed side is a tool error that names its child and cause, and the unchanged one needs no child');
  assert.equal(session.replaced.size, 0);
});

/** The root packages of the fixture app: the managed root config and one package whose source carries a finding. */
function withPackages(app: Fixture): void {
  fs.writeFileSync(path.join(app.root, 'eslint.config.mjs'), "export default [{ files: ['packages/*/src/**/*.ts'] }];\n");
  fs.mkdirSync(path.join(app.root, 'packages', 'sdk', 'src'), { recursive: true });
  fs.writeFileSync(path.join(app.root, 'packages', 'sdk', 'src', 'pick.ts'), 'export const value = "BAD";\n');
}

/** A linter whose be child is ended by its liveness budget (`failure`); fe and the root packages answer one finding per BAD file. */
function failingBe(failure: Error): LinterRunner {
  const sides = linter([]);
  return async (spec) => {
    if (path.basename(spec.cwd) === 'be') throw failure;
    if (path.basename(spec.cwd) === 'fe') return sides(spec);
    const files = (spec.list ?? ['packages/sdk/src/pick.ts']).map((file) => path.join(spec.cwd, file));
    return { results: files.map((file) => ({ filePath: file, messages: fs.readFileSync(file, 'utf8').includes('BAD') ? [{ ruleId: 'fake/no-bad', message: 'BAD', line: 1, column: 1 }] : [] })) };
  };
}

test('a side whose child does not complete is a tool error of that side, and the next side and the root packages are still judged and reported', async (context) => {
  const app = fixture(context);
  withPackages(app);
  const out = await lint(app, undefined, {}, [], 'diff', failingBe(Object.assign(new Error('eslint did not complete'), { code: 'HFS_NODE_INCOMPLETE' })));
  assert.deepEqual(out.eslint.errors, ['eslint did not complete in be/: eslint did not complete']);
  assert.deepEqual(out.eslint.engine.sides['be'], { files: 0 });
  assert.equal(out.eslint.engine.sides['packages']?.files, 1);
  assert.deepEqual(out.eslint.findings.map((finding) => finding.path), ['packages/sdk/src/pick.ts']);
  assert.deepEqual([...out.session.replaced.keys()], ['lint/fe'], 'the failed side records nothing, the judged one does');
});

test('a refusal of the queue of the host still ends the lint run: no scope would be admitted', async (context) => {
  const app = fixture(context);
  withPackages(app);
  const code = 'HEAVY_DEFERRED';
  await assert.rejects(lint(app, undefined, {}, [], 'diff', failingBe(Object.assign(new Error('deferred'), { code }))), { code });
});

test('--side packages lints the root packages alone, and a packages child that does not complete is their own tool error', async (context) => {
  const app = fixture(context);
  withPackages(app);
  const calls: Call[] = [];
  const out = await lint(app, 'packages', {}, calls, 'diff', failingBe(new Error('be is never asked')));
  assert.deepEqual(Object.keys(out.eslint.engine.sides), ['packages']);
  assert.deepEqual(out.packagesLint, ['packages/sdk/src/pick.ts']);
  assert.deepEqual(out.eslint.findings.map((finding) => finding.path), ['packages/sdk/src/pick.ts']);
  const failed = await lint(app, 'packages', {}, [], 'diff', async () => { throw Object.assign(new Error('child capture did not complete (overflow)'), { code: 'CLI_TOOL_INCOMPLETE' }); });
  assert.deepEqual(failed.eslint.errors, ['eslint did not complete in packages/: child capture did not complete (overflow)']);
  assert.deepEqual(failed.eslint.engine.sides['packages'], { files: 0 });
  assert.deepEqual(failed.packagesLint, []);
});

test('cached lint leaves the StarCi graph to HFS and retains a custom plugin snapshot when supplied', async (context) => {
  const app = fixture(context);
  const asked: { side: string; graph: { name: string; entry: string }[] | undefined }[] = [];
  const finding = { rule: 'starci-be/duplicate-code', code: 'HFS_DUPLICATE_CODE', line: 3, column: 1, message: 'copy of src/other.ts' };
  const answering: LinterRunner = async (spec) => {
    const side = path.basename(spec.cwd);
    asked.push({ side, graph: spec.graph === undefined ? undefined : [...spec.graph] });
    const files = fs.readdirSync(path.join(spec.cwd, 'src')).map((name) => `src/${name}`);
    return { results: files.map((file) => ({ filePath: path.join(spec.cwd, file), messages: [] })), ...(side === 'be' ? { graph: { '@starci/eslint-canon-be': { byFile: { 'src/backend.ts': [finding] } } } } : {}) };
  };
  const first = await lint(app, undefined, {}, [], 'diff', answering);
  assert.deepEqual(asked.map((entry) => entry.side), ['be', 'fe']);
  for (const entry of asked) {
    assert.equal(entry.graph, undefined);
    const records = first.session.replaced.get('lint/' + entry.side) ?? [];
    assert.ok(records.some(record => record.step === 'eslint'));
    const graph = records.filter(record => record.step === 'graph');
    assert.deepEqual(graph.map(record => [record.path, record.findings.map(item => [item.rule, item.line, item.column])]),
      entry.side === 'be' ? [['src/backend.ts', [['HFS_DUPLICATE_CODE', 3, 1]]]] : []);
  }
});

/** A linter that judges `size` files of a list and, like a child whose heap is half full, answers the rest as left. */
function stopping(size: number, asked: LinterSpec[] = []): LinterRunner {
  const good = linter([]);
  return async (spec) => {
    asked.push(spec);
    const list = spec.list ?? [];
    const here = spec.stop === undefined ? list : list.slice(0, size);
    const answer = await good({ ...spec, list: here });
    return list.length > here.length ? { ...answer, left: list.slice(here.length) } : answer;
  };
}

/** Six sources on fe, in scope order a, b, c, d, family, universal: three children of two files; the ones named in `bad` carry a finding. */
function sixSources(app: Fixture, bad: readonly string[] = []): void {
  for (const name of ['a', 'b', 'c', 'd']) fs.writeFileSync(path.join(app.root, `fe/src/${name}.ts`), 'export const value = 1;');
  for (const name of bad) fs.writeFileSync(path.join(app.root, `fe/src/${name}.ts`), 'export const value = "BAD";');
}

const SIX = ['src/a.ts', 'src/b.ts', 'src/c.ts', 'src/d.ts', 'src/family.tsx', 'src/universal.ts'];

test('a side cut into three children gives the findings and the records of one child, each child asked for what the one before left', async (context) => {
  const app = fixture(context);
  sixSources(app, ['a', 'c', 'universal']);
  const pass = async (size: number) => {
    const asked: LinterSpec[] = [];
    const out = await lint(app, 'fe', {}, [], 'full', stopping(size, asked));
    return { asked, out, records: out.session.replaced.get('lint/fe') };
  };
  const one = await pass(6);
  const three = await pass(2);
  assert.deepEqual(one.asked.map((spec) => spec.list), [SIX]);
  assert.deepEqual(three.asked.map((spec) => spec.list), [SIX, SIX.slice(2), SIX.slice(4)]);
  assert.ok(three.asked.every((spec) => spec.stop !== undefined && spec.files === 6 && !spec.args.includes('.')), 'a named list, never the folder');
  assert.deepEqual(three.out.eslint.errors, []);
  assert.equal(three.out.eslint.findings.length, 3);
  assert.deepEqual(three.out.eslint.findings, one.out.eslint.findings);
  assert.deepEqual(three.records, one.records);
});

test('a finding in the first, a middle or the last child keeps the run red', async (context) => {
  for (const name of ['a', 'c', 'universal']) {
    const app = fixture(context);
    sixSources(app, [name]);
    const out = await lint(app, 'fe', {}, [], 'full', stopping(2));
    assert.deepEqual(out.eslint.errors, []);
    assert.deepEqual(out.eslint.findings.map((finding) => finding.path), [`fe/src/${name}.ts`]);
  }
});

test('a second child that dies or times out is an error of the side, asks for no third child and writes no record', async (context) => {
  const app = fixture(context);
  installEslint(app);
  sixSources(app);
  for (const child of [
    { status: null, signal: 'SIGKILL' as const, stderr: '' },
    { status: null, signal: null, stderr: '', error: Object.assign(new Error('deadline'), { code: 'ETIMEDOUT' }) },
  ]) {
    let asked = 0;
    const out = await lint(app, 'fe', {}, [], 'full', (spec) => (asked++ === 0 ? stopping(2)(spec) : runLinter(spec, async () => ({ ...child, stdout: '[]' }))));
    assert.equal(asked, 2);
    assert.match(out.eslint.errors.join(' '), /did not complete in fe\//u);
    assert.equal(out.session.replaced.size, 0);
  }
});

test('a side whose second child was only measured keeps no record and no journal of that child, and is never green', async (context) => {
  const app = fixture(context);
  sixSources(app);
  const session = createFakeSession({ files: treeOf(app.root), records: {}, mode: 'full' });
  const journal = (part: number): string => path.join(app.root, `journal-${String(part)}`);
  session.journal = (_folder, _kind, _context, part = 0) => ({ file: journal(part), open() {}, append() {} });
  let asked = 0;
  const run: LinterRunner = async (spec) => {
    if (spec.stream !== undefined) fs.writeFileSync(spec.stream.file, 'streamed\n');
    if (asked++ === 1) throw Object.assign(new Error('only measured'), { code: 'HEAVY_MEASURED' });
    return stopping(2)(spec);
  };
  const answer = await cachedLinters({ repoRoot: app.root, app: readRepoDeclaration(loadSlotManifest(), app.root), side: 'fe', run, session });
  assert.match(answer.eslint.errors.join(' '), /only measured/u);
  assert.equal(asked, 2);
  assert.equal(session.replaced.has('lint/fe'), false);
  assert.deepEqual([0, 1].map((part) => fs.existsSync(journal(part))), [true, false], 'what the judged child streamed stands');
});

test('a left that names a file not asked for, a file also judged or the whole list is an error, and no further child is asked', async (context) => {
  const app = fixture(context);
  sixSources(app);
  const good = linter([]);
  for (const [judged, left, message] of [
    [SIX, ['src/ghost.ts'], /left files it was not asked for: src\/ghost\.ts/u],
    [SIX, ['src/a.ts'], /answered and left the same files/u],
    [[], SIX, /judged none of the 6 files/u],
  ] as const) {
    let asked = 0;
    const out = await lint(app, 'fe', {}, [], 'full', async (spec) => { asked++; return { ...await good({ ...spec, list: judged }), left: [...left] }; });
    assert.equal(asked, 1);
    assert.match(out.eslint.errors.join('\n'), message);
    assert.equal(out.session.replaced.size, 0);
  }
});

test('left is what a completed child wrote to the file its job names; one that does not read is an error, and a killed child hands over none', async (context) => {
  const app = fixture(context);
  installEslint(app);
  const cwd = path.join(app.root, 'fe');
  const linted = (written: string, signal: 'SIGKILL' | null = null) => runLinter({ cwd, pkg: 'eslint', bin: 'eslint', args: ['--format', 'json'], list: ['src/universal.ts', 'src/family.tsx'], stop: { batch: 1 } }, async (request) => {
    const job = JSON.parse(fs.readFileSync(String(request.args.at(-1)), 'utf8')) as { stop: { batch: number; out: string } };
    assert.equal(job.stop.batch, 1);
    fs.writeFileSync(job.stop.out, written);
    return { status: signal === null ? 0 : null, signal, stdout: '[]', stderr: '' };
  });
  assert.deepEqual((await linted('{"left":["src/family.tsx"]}')).left, ['src/family.tsx']);
  for (const bad of ['{"left":3}', '{"left":[1]}', '{', '{}']) assert.match((await linted(bad)).error ?? '', /unjudged files that does not read/u);
  await assert.rejects(linted('{"left":["src/family.tsx"]}', 'SIGKILL'), { code: 'HFS_NODE_INCOMPLETE' });
});

test('the typed children of one side never run two at once, while the sides still run together', async (context) => {
  const app = fixture(context);
  sixSources(app);
  for (const name of ['a', 'b', 'c', 'd']) fs.writeFileSync(path.join(app.root, `be/src/${name}.ts`), 'export const value = 1;');
  const running = new Map<string, number>();
  let together = 0;
  // the first child of each side is held until the other side's has been asked for too
  let meet = (): void => undefined;
  const met = new Promise<void>((resolve) => { meet = resolve; });
  const good = stopping(2);
  const run: LinterRunner = async (spec) => {
    const side = path.basename(spec.cwd);
    running.set(side, (running.get(side) ?? 0) + 1);
    assert.equal(running.get(side), 1, `two children of ${side} at once`);
    together = Math.max(together, [...running.values()].reduce((sum, count) => sum + count, 0));
    if (running.size === 2) meet();
    await met;
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    running.set(side, 0);
    return good(spec);
  };
  const out = await lint(app, undefined, {}, [], 'full', run);
  assert.deepEqual(out.eslint.errors, []);
  assert.equal(together, 2);
});

function installEslint(app: Fixture): void {
  installedPackage(app.root, 'eslint', '');
  fs.writeFileSync(path.join(app.root, 'node_modules', 'eslint', 'package.json'), JSON.stringify({ name: 'eslint', version: '0.0.0', bin: { eslint: 'index.mjs' } }));
}

const fatal = 'FATAL ERROR: Ineffective mark-compacts near heap limit Allocation failed - JavaScript heap out of memory';

test('a fatal V8 abort bisects only the failed list, preserves journal separation and never asks ESLint for the HFS graph', async (context) => {
  const app = fixture(context);
  installEslint(app);
  fs.writeFileSync(path.join(app.root, 'fe/src/a.ts'), 'export const a = 0;');
  const session = createFakeSession({ files: treeOf(app.root), mode: 'full' });
  session.journal = (_folder, _kind, _context, part = 0) => ({ file: `journal-${String(part)}`, open() {}, append() {} });
  const requests: (readonly string[] | undefined)[] = [];
  const journals: (string | undefined)[] = [];
  const graph: boolean[] = [];
  const good = linter([]);
  const run: LinterRunner = async (spec) => {
    requests.push(spec.list);
    journals.push(spec.stream?.file);
    graph.push(spec.graph !== undefined);
    if (requests.length === 1) return runLinter(spec, async () => ({ status: 134, signal: null, stdout: '[]', stderr: fatal }));
    if ((spec.list?.length ?? 0) > 1) return runLinter(spec, async () => {
      return { status: null, signal: null, stdout: '', stderr: fatal, error: Object.assign(new Error('child capture did not complete (signal)'), { code: 'CLI_TOOL_INCOMPLETE' }) };
    });
    return good(spec);
  };
  const answer = await cachedLinters({ repoRoot: app.root, app: readRepoDeclaration(loadSlotManifest(), app.root), side: 'fe', run, session });
  assert.deepEqual(answer.eslint.errors, []);
  assert.equal(answer.eslint.engine.sides['fe']?.files, 3);
  const a = 'src/a.ts', b = 'src/family.tsx', c = 'src/universal.ts';
  assert.deepEqual(requests, [[a, b, c], [a], [b, c], [b], [c]]);
  assert.deepEqual(journals, ['journal-0', 'journal-1', 'journal-2', 'journal-3', 'journal-4']);
  assert.deepEqual(graph, [false, false, false, false, false]);
});

test('a heap death on the list a child had left bisects that list alone, and every file has its one result', async (context) => {
  const app = fixture(context);
  installEslint(app);
  sixSources(app, ['a', 'd', 'universal']);
  const session = createFakeSession({ files: treeOf(app.root), mode: 'full' });
  session.journal = (_folder, _kind, _context, part = 0) => ({ file: `journal-${String(part)}`, open() {}, append() {} });
  const asked: LinterSpec[] = [];
  const good = stopping(2, asked);
  const run: LinterRunner = async (spec) => {
    if (asked.length !== 1) return good(spec);
    asked.push(spec);
    return runLinter(spec, async () => ({ status: 134, signal: null, stdout: '[]', stderr: fatal }));
  };
  const answer = await cachedLinters({ repoRoot: app.root, app: readRepoDeclaration(loadSlotManifest(), app.root), side: 'fe', run, session });
  assert.deepEqual(answer.eslint.errors, []);
  assert.deepEqual(asked.map((spec) => spec.list), [SIX, SIX.slice(2), SIX.slice(2, 4), SIX.slice(4)]);
  assert.deepEqual(asked.map((spec) => spec.stream?.file), ['journal-0', 'journal-1', 'journal-2', 'journal-3']);
  assert.equal(answer.eslint.engine.sides['fe']?.files, 6);
  assert.deepEqual(answer.eslint.findings.map((finding) => finding.path), ['fe/src/a.ts', 'fe/src/d.ts', 'fe/src/universal.ts']);
});

test('a file of the side that no child is asked for is an error that names it', async (context) => {
  const app = fixture(context);
  const answer = await chunkedEslint({ repoRoot: app.root, app: readRepoDeclaration(loadSlotManifest(), app.root), side: 'fe', scope: ['src/data.json', 'src/universal.ts'], files: null, run: linter([]), journal: undefined });
  assert.deepEqual(answer.results.map((result) => path.basename(result.filePath)), ['universal.ts']);
  assert.match(answer.errors.join(' '), /files of fe\/: src\/data\.json/u);
});

test('the files whose rules need no program go to a child beside the typed one, with a journal part of its own, and the typed children go on after it', async (context) => {
  const app = fixture(context);
  sixSources(app, ['b', 'universal']);
  const free = ['src/a.ts', 'src/b.ts'], group = { rules: ['fake/no-bad'], files: free, untyped: true };
  const asked: LinterSpec[] = [];
  const good = linter([]);
  let running = 0, together = 0;
  const run: LinterRunner = async (spec) => {
    asked.push(spec);
    together = Math.max(together, ++running);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    running -= 1;
    const list = spec.list ?? [], stops = !list.includes('src/a.ts') && list.length > 2;
    return stops ? { ...await good({ ...spec, list: list.slice(0, 2) }), left: list.slice(2) } : good(spec);
  };
  const answer = await chunkedEslint({ repoRoot: app.root, app: readRepoDeclaration(loadSlotManifest(), app.root), side: 'fe', scope: SIX, files: SIX, run,
    journal: { file: 'journal-0', part: (index) => `journal-${String(index)}` }, ask: { only: [group], graph: false } });
  assert.deepEqual(answer.errors, []);
  assert.deepEqual(asked.map((spec) => [spec.list, spec.only, spec.stream?.file]), [[SIX.slice(2), [], 'journal-0'], [free, [group], 'journal-1'], [SIX.slice(4), [], 'journal-2']]);
  assert.equal(together, 2);
  assert.deepEqual(answer.results.map((result) => path.basename(result.filePath)).sort(), SIX.map((file) => path.basename(file)));
  assert.deepEqual(answer.results.filter((result) => result.messages.length > 0).map((result) => path.basename(result.filePath)).sort(), ['b.ts', 'universal.ts']);
});

test('a whole-side OOM stops at the first exhausted singleton with its path and cause', async (context) => {
  const app = fixture(context);
  installEslint(app);
  let attempts = 0;
  const answer = await lint(app, 'fe', {}, [], 'full', (spec) => runLinter(spec, async () => {
    attempts++;
    return { status: null, signal: 'SIGABRT', stdout: '', stderr: fatal };
  }));
  assert.equal(attempts, 2);
  assert.match(answer.eslint.errors.join(' '), /fe\/src\/family.tsx: ESLint exhausted its V8 heap/u);
  assert.equal(answer.session.replaced.size, 0);
});

test('lint exits, config errors, echoed heap text, arbitrary signals and deadlines never split a list', async (context) => {
  const app = fixture(context);
  installEslint(app);
  for (const child of [
    { status: 1, signal: null, stderr: fatal },
    { status: 2, signal: null, stderr: fatal },
    { status: 134, signal: null, stderr: `bad config: ${fatal}` },
    { status: null, signal: 'SIGKILL' as const, stderr: fatal },
    { status: null, signal: null, stderr: fatal, error: new Error('deadline') },
  ]) {
    let attempts = 0;
    const answer = await lint(app, 'fe', {}, [], 'full', (spec) => runLinter(spec, async () => {
      attempts++;
      return { ...child, stdout: '[]' };
    }));
    assert.equal(attempts, 1);
    assert.ok(answer.eslint.errors.length > 0);
  }
});

test('asked what the records of a side answer, the lint runs no linter and writes nothing', async (context) => {
  const app = fixture(context);
  fs.writeFileSync(path.join(app.root, 'fe/src/universal.ts'), 'export const value = "BAD";\n');
  const calls: Call[] = [];
  const records = recordsOf((await lint(app, undefined, {}, calls)).session);
  calls.length = 0;
  const session = createFakeSession({ files: treeOf(app.root), records }), held = new Map<string, EslintResult>();
  const ask = { repoRoot: app.root, app: readRepoDeclaration(loadSlotManifest(), app.root), run: linter(calls), session, held };
  for (const side of ['be', 'fe']) await cachedLinters({ ...ask, side });
  assert.deepEqual([...held.keys()].sort(), ['be/src/backend.ts', 'fe/src/family.tsx', 'fe/src/universal.ts']);
  assert.deepEqual(held.get('fe/src/universal.ts')?.messages.map(({ ruleId }) => ruleId), ['fake/no-bad']);
  assert.deepEqual([calls.length, session.replaced.size, session.reports.length], [0, 0, 0]);
});

test('a long list of named files becomes one child after another, and what the records hold of others stands beside', async (context) => {
  const app = fixture(context);
  const names = Array.from({ length: 7 }, (_, at) => `src/n${String(at)}.ts`);
  for (const name of names) fs.writeFileSync(path.join(app.root, 'be', name), `export const value = "${name === 'src/n6.ts' ? 'BAD' : ''}";\n`);
  const asked: LinterSpec[] = [], recorded = new Map([['fe/src/family.tsx', { filePath: path.join(app.root, 'fe/src/family.tsx'), messages: [{ ruleId: 'family/no-bad', message: 'recorded', line: 1, column: 1 }] }]]);
  const answer = await lintSelectedFiles(app.root, [...names.map((name) => `be/${name}`), 'fe/src/universal.ts'], stopping(2, asked), () => undefined, undefined, undefined, recorded);
  assert.deepEqual(asked.filter((spec) => path.basename(spec.cwd) === 'be').map((spec) => spec.list), [names, names.slice(2), names.slice(4), names.slice(6)]);
  assert.deepEqual(answer.eslint.map(({ path: file, rule }) => `${String(file)} ${rule}`).sort(), ['be/src/n6.ts fake/no-bad', 'fe/src/family.tsx family/no-bad']);
  assert.equal(answer.checked, 8);
});
