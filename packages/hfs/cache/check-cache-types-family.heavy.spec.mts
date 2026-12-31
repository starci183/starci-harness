// The `--types` family of the app check cache: a program's key is reused while nothing it reads changed, a change re-runs that program alone, a package bump re-runs
// only the programs whose `tsc` listed the package, the `.tsbuildinfo` lives in the untracked tool cache and never in the app, and a tsc that did not complete stores
// nothing. The last tests run the real TypeScript.
import test, { describe } from 'node:test';
import { nodeApart } from '../test/fixtures/node-apart.mts';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import { createHash } from 'node:crypto';
import os from 'node:os';
import path from 'node:path';
import type * as TypeScript from 'typescript';
import { createFakeSession } from './fake-session.mjs';
import { createDiskSession } from './session.mjs';
import { runTypesForApp } from './app-families.mjs';
import { silentProgress } from './progress.mjs';
import { git } from './git.mjs';
import { TSC_STEP, TYPES_FOLDER, createTscRunner, parseTscOutput, programKey, readsOf, relativise, runTypesFamily, splitListedFiles, tsBuildInfoPath } from './types-family.mjs';
import type { TscOutcome, TypesProgram } from './types-family.mjs';
import type { CacheRecord } from './types.mjs';

// The compiler runs in a child that does not block, so the tests that need it run side by side. The child has the same two-minute limit as its test.
const nativeTestNode: HeavyNodeRun = (request) => nodeApart({ ...request, timeoutMs: request.timeoutMs ?? 120000 });

const BE: TypesProgram = { name: 'be', tsconfig: 'be/tsconfig.json' };
const WEB: TypesProgram = { name: 'fe/apps/web', tsconfig: 'fe/apps/web/tsconfig.json' };
const ERROR = (file: string): string => `${file}(3,7): error TS2322: Type 'string' is not assignable to type 'number'.\n  The expected type comes from property 'n'.\n`;

const files = (): Record<string, string> => ({
  'be/tsconfig.json': '{}\n',
  'be/src/a.ts': 'export const a = 1;\n',
  'fe/apps/web/tsconfig.json': '{}\n',
  'fe/apps/web/src/page.ts': 'export const page = 1;\n',
  'README.md': 'docs\n',
});

/** What a tsc that ran lists at least: its own library. */
const LIB = ['node_modules/typescript/lib/lib.d.ts'];

interface Harness { ran: string[]; outcomes: Record<string, TscOutcome>; buildInfos: string[] }

function harness(): Harness {
  return { ran: [], outcomes: { be: { status: 0, output: '', files: LIB }, 'fe/apps/web': { status: 0, output: '', files: LIB } }, buildInfos: [] };
}

async function runOnce(h: Harness, tree: Record<string, string>, stored: readonly CacheRecord[], options: { mode?: 'full' | 'diff'; programs?: readonly TypesProgram[]; root?: string; during?: (session: ReturnType<typeof createFakeSession>) => void; settings?: string; inSharedDir?: string; judge?: string | null } = {}) {
  const session = createFakeSession({ files: tree, records: { [TYPES_FOLDER]: stored }, mode: options.mode ?? 'diff', ...(options.root === undefined ? {} : { root: options.root }) });
  const result = await runTypesFamily({
    session,
    programs: options.programs ?? [BE, WEB],
    ...(options.judge === undefined ? {} : { judge: () => options.judge ?? null }),
    toolCacheDir: path.join(os.tmpdir(), 'starci-cache-test', 'app-check'),
    // The trees here are virtual, so what their tsconfig resolves to is said by the spec.
    settingsOf: () => ({ digest: options.settings ?? 'as written', files: [], typescript: createRequire(import.meta.url)('typescript') as typeof TypeScript }),
    run: (program, buildInfo) => {
      h.ran.push(program.name);
      h.buildInfos.push(buildInfo);
      options.during?.(session);
      return h.outcomes[program.name] ?? { status: 0, output: '', files: LIB };
    },
  });
  return { session, result, records: [...(session.replaced.get(TYPES_FOLDER) ?? [])] };
}

test('the first run runs every program and records its diagnostics under the program key; an unchanged key reuses them', async () => {
  const h = harness();
  h.outcomes['be'] = { status: 2, output: ERROR('be/src/a.ts'), files: LIB };
  const first = await runOnce(h, files(), []);
  assert.deepEqual(h.ran, ['be', 'fe/apps/web']);
  assert.deepEqual(first.records.map((record) => [record.path, record.step, record.findings.length]), [['be', TSC_STEP, 1], ['fe/apps/web', TSC_STEP, 0]]);
  assert.deepEqual(first.records[0]?.findings[0], { path: 'be/src/a.ts', line: 3, column: 7, rule: 'TS2322', message: "Type 'string' is not assignable to type 'number'.\nThe expected type comes from property 'n'." });
  assert.equal(first.result.ok, false);
  assert.equal(first.session.reports[0]?.newFindings, 1);

  h.ran = [];
  const warm = await runOnce(h, files(), first.records);
  assert.deepEqual(h.ran, [], 'tsc key reuse: nothing it reads changed');
  assert.deepEqual(warm.result.reused, ['be', 'fe/apps/web']);
  assert.deepEqual(warm.result.findings, first.result.findings, 'a reused program still reports what is wrong');
  assert.equal(warm.session.reports[0]?.knownFindings, 1);
  assert.equal(warm.session.reports[0]?.newFindings, 0);
  assert.deepEqual(warm.records, first.records);
});

test('a duplicate type diagnostic in one file is counted once per occurrence when added and repaired', async () => {
  const h = harness();
  const tree = files();
  const file = 'be/src/a.ts';
  const message = ERROR(file);
  h.outcomes['be'] = { status: 2, output: message, files: LIB };
  const first = await runOnce(h, tree, []);
  h.outcomes['be'] = { status: 2, output: message + message.replace('(3,7)', '(4,7)'), files: LIB };
  const changed = await runOnce(h, { ...tree, [file]: 'export const a = 2;\n' }, first.records);
  assert.equal(changed.result.findings.length, 2);
  assert.equal(changed.session.reports[0]?.newFindings, 1);
  assert.equal(changed.session.reports[0]?.knownFindings, 1);
  h.outcomes['be'] = { status: 2, output: message, files: LIB };
  const fixed = await runOnce(h, tree, changed.records);
  assert.equal(fixed.session.reports[0]?.knownFindings, 1);
  assert.equal(fixed.session.reports[0]?.fixedFindings, 1);
});

test('a change re-runs the program that reads it and no other; a file outside both programs re-runs neither', async () => {
  const h = harness();
  const first = await runOnce(h, files(), []);
  h.ran = [];
  await runOnce(h, { ...files(), 'README.md': 'changed docs\n' }, first.records);
  assert.deepEqual(h.ran, []);
  await runOnce(h, { ...files(), 'be/src/a.ts': 'export const a = 2;\n' }, first.records);
  assert.deepEqual(h.ran, ['be']);
  h.ran = [];
  await runOnce(h, { ...files(), 'fe/apps/web/src/page.ts': 'export const page = 2;\n' }, first.records);
  assert.deepEqual(h.ran, ['fe/apps/web']);
  h.ran = [];
  const added = { ...files(), 'be/src/b.ts': 'export const b = 1;\n' };
  await runOnce(h, added, first.records);
  assert.deepEqual(h.ran, ['be'], 'an added file changes the key too');
  h.ran = [];
  const removed = files();
  delete removed['be/src/a.ts'];
  await runOnce(h, removed, first.records);
  assert.deepEqual(h.ran, ['be'], 'and a deleted one');
});

/** An app root holding only a lockfile with `versions` (install path to version). */
function lockRoot(t: { after(fn: () => void): void }, versions: Record<string, string>): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-lock-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { '': { name: 'demo' }, ...Object.fromEntries(Object.entries(versions).map(([key, version]) => [key, { version, integrity: `sha512-${version}` }])) } }));
  return root;
}

test('a package bump re-runs only the programs whose tsc listed the package; TypeScript itself re-runs every program that read its lib', async (t) => {
  const versions = { 'node_modules/typescript': '5.9.3', 'node_modules/@types/node': '24.0.0', 'node_modules/@nestjs/common': '11.0.0', 'node_modules/react': '19.0.0', 'node_modules/@starci/hfs': '6.1.1' };
  const listed = (root: string): Record<string, string[]> => ({
    be: [`${root}/node_modules/typescript/lib/lib.es2022.d.ts`, `${root}/node_modules/@types/node/index.d.ts`, `${root}/node_modules/@nestjs/common/index.d.ts`, `${root}/be/src/a.ts`],
    'fe/apps/web': [`${root}/node_modules/typescript/lib/lib.dom.d.ts`, `${root}/node_modules/react/index.d.ts`, `${root}/fe/apps/web/src/page.ts`],
  });
  const runAt = async (bumped: Record<string, string>, stored: readonly CacheRecord[]) => {
    const root = lockRoot(t, { ...versions, ...bumped });
    const h = harness();
    for (const [name, list] of Object.entries(listed(root))) h.outcomes[name] = { status: 0, output: '', files: list };
    return { h, run: await runOnce(h, files(), stored, { root }) };
  };
  const first = await runAt({}, []);
  assert.deepEqual(first.run.records.map((record) => (record.data as { reads: { packages: string[] } }).reads.packages), [
    ['node_modules/@nestjs/common', 'node_modules/@types/node', 'node_modules/typescript'],
    ['node_modules/react', 'node_modules/typescript'],
  ], 'each program keeps the installs it listed; its own folder is in its key already');
  assert.deepEqual((await runAt({ 'node_modules/@starci/hfs': '6.2.0' }, first.run.records)).h.ran, [], 'an hfs bump re-runs no program');
  assert.deepEqual((await runAt({ 'node_modules/@nestjs/common': '11.1.0' }, first.run.records)).h.ran, ['be'], 'a back-end library re-runs the back end alone');
  assert.deepEqual((await runAt({ 'node_modules/@types/node': '24.1.0' }, first.run.records)).h.ran, ['be'], 'an @types package re-runs the program that read it');
  assert.deepEqual((await runAt({ 'node_modules/typescript': '5.9.4' }, first.run.records)).h.ran, ['be', 'fe/apps/web'], 'the compiler re-runs every program');
});

test('a program keys on an app file it read outside its own folder (a workspace package by its real path)', async (t) => {
  const root = lockRoot(t, {});
  const tree = { ...files(), 'fe/packages/ui/src/button.ts': 'export const button = 1;\n' };
  const write = (text: string): void => {
    fs.mkdirSync(path.join(root, 'fe', 'packages', 'ui', 'src'), { recursive: true });
    fs.writeFileSync(path.join(root, 'fe', 'packages', 'ui', 'src', 'button.ts'), text);
  };
  write('export const button = 1;\n');
  const h = harness();
  h.outcomes['fe/apps/web'] = { status: 0, output: '', files: [`${root}/fe/apps/web/src/page.ts`, `${root}/fe/packages/ui/src/button.ts`] };
  const first = await runOnce(h, tree, [], { root });
  assert.deepEqual((first.records[1]?.data as { reads: { files: string[] } }).reads.files, ['fe/packages/ui/src/button.ts']);
  h.ran = [];
  write('export const button = 2;\n');
  await runOnce(h, { ...tree, 'fe/packages/ui/src/button.ts': 'export const button = 2;\n' }, first.records, { root });
  assert.deepEqual(h.ran, ['fe/apps/web'], 'the package the web app reads re-runs it, and not the back end');
});

test('a program whose effective settings moved runs again, though no file it reads changed', async () => {
  const h = harness();
  const first = await runOnce(h, files(), []);
  h.ran = [];
  await runOnce(h, files(), first.records);
  assert.deepEqual(h.ran, []);
  await runOnce(h, files(), first.records, { settings: 'one option turned on' });
  assert.deepEqual(h.ran, ['be', 'fe/apps/web']);
});

test('a raised @starci package that ships the same content re-runs no program; changed content does', async (t) => {
  const at = (version: string, content: string) => {
    const root = lockRoot(t, { 'node_modules/@starci/grammar': version });
    fs.mkdirSync(path.join(root, 'node_modules', '@starci', 'grammar'), { recursive: true });
    fs.writeFileSync(path.join(root, 'node_modules', '@starci', 'grammar', 'package.json'), JSON.stringify({ name: '@starci/grammar', version, starciSource: `source ${version}`, starciContent: content }));
    return root;
  };
  const h = harness();
  const root = at('1.0.0', 'same');
  h.outcomes['be'] = { status: 0, output: '', files: [`${root}/node_modules/@starci/grammar/index.d.ts`] };
  const first = await runOnce(h, files(), [], { root });
  h.ran = [];
  await runOnce(h, files(), first.records, { root: at('1.0.1', 'same') });
  assert.deepEqual(h.ran, []);
  await runOnce(h, files(), first.records, { root: at('1.0.2', 'moved') });
  assert.deepEqual(h.ran, ['be']);
});

test('packed files select only programs that read a changed declaration and guard resolution and stale bytes', async (t) => {
  const install = 'node_modules/@starci/ui';
  const root = lockRoot(t, { [install]: '1.0.0' });
  const dir = path.join(root, install);
  fs.mkdirSync(dir, { recursive: true });
  const sha = (bytes: string): string => createHash('sha256').update(bytes).digest('hex');
  const entries: Record<string, string> = { 'a.d.ts': 'a', 'b.d.ts': 'b', 'theme.css': 'one' };
  const stamp = (target = './a.d.ts'): void => {
    for (const [file, text] of Object.entries(entries)) fs.writeFileSync(path.join(dir, file), text);
    const table = JSON.stringify(Object.fromEntries(Object.entries(entries).map(([name, text]) => [name, sha(text)])));
    fs.writeFileSync(path.join(dir, 'starci-files.json'), table);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@starci/ui', version: '1.0.0', types: target, starciContent: sha(table), starciFiles: sha(table) }));
  };
  const h = harness();
  h.outcomes['be'] = { status: 0, output: '', files: [path.join(dir, 'a.d.ts')] };
  h.outcomes['fe/apps/web'] = { status: 0, output: '', files: [path.join(dir, 'b.d.ts')] };
  let records: CacheRecord[] = [];
  const check = async (expected: string[]): Promise<void> => {
    h.ran = [];
    records = (await runOnce(h, files(), records, { root })).records;
    assert.deepEqual(h.ran, expected);
  };
  const both = ['be', 'fe/apps/web'];
  stamp();
  await check(both);
  await check([]);
  entries['theme.css'] = 'two';
  stamp();
  await check([]);
  entries['b.d.ts'] = 'updated';
  stamp();
  await check(['fe/apps/web']);
  await check([]);
  stamp('./b.d.ts');
  await check(both);
  entries['a.ts'] = 'takes precedence';
  stamp('./b.d.ts');
  await check(both);
  fs.writeFileSync(path.join(dir, 'b.d.ts'), 'out of sync');
  await check(['fe/apps/web']);
  await check(['fe/apps/web']);
  fs.writeFileSync(path.join(dir, 'starci-files.json'), 'broken');
  await check(both);
  await check(both);
});

test('two installs that cease to share a TypeScript package identity invalidate a program reading them', async (t) => {
  const first = 'node_modules/@starci/ui';
  const second = 'fe/node_modules/@starci/ui';
  const root = lockRoot(t, { [first]: '1', [second]: '1' });
  const sha = (text: string): string => createHash('sha256').update(text).digest('hex');
  const put = (install: string, version: string): void => {
    const dir = path.join(root, install);
    fs.mkdirSync(dir, { recursive: true });
    const body = 'export declare class A { private id }';
    const table = JSON.stringify({ 'index.d.ts': sha(body) });
    fs.writeFileSync(path.join(dir, 'index.d.ts'), body);
    fs.writeFileSync(path.join(dir, 'starci-files.json'), table);
    fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@starci/ui', version, starciFiles: sha(table) }));
  };
  put(first, '1');
  put(second, '1');
  const h = harness();
  h.outcomes['fe/apps/web'] = { status: 0, output: '', files: [first, second].map((at) => path.join(root, at, 'index.d.ts')) };
  const initial = await runOnce(h, files(), [], { root });
  h.ran = [];
  put(second, '2');
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: { [first]: { version: '1' }, [second]: { version: '2' } } }));
  await runOnce(h, files(), initial.records, { root });
  assert.deepEqual(h.ran, ['fe/apps/web']);
});

test('a shadow install outside the lock cannot borrow a package key from another location', async (t) => {
  const root = lockRoot(t, { 'node_modules/@starci/ui': '1' });
  const dir = path.join(root, 'fe/node_modules/@starci/ui');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@starci/ui', version: '1' }));
  const file = path.join(dir, 'index.d.ts');
  fs.writeFileSync(file, 'export type A = number');
  const h = harness();
  h.outcomes['fe/apps/web'] = { status: 0, output: '', files: [file] };
  const initial = await runOnce(h, files(), [], { root });
  fs.writeFileSync(file, 'export type A = string');
  h.ran = [];
  await runOnce(h, files(), initial.records, { root });
  assert.deepEqual(h.ran, ['fe/apps/web']);
  assert.deepEqual(initial.records.map((record) => record.path), ['be']);
});

test('tsc --listFiles output splits into the listed absolute paths and the diagnostics', () => {
  const root = path.resolve(os.tmpdir(), 'some-app');
  const listedFile = path.join(root, 'node_modules', 'typescript', 'lib', 'lib.d.ts');
  const split = splitListedFiles([ERROR('be/src/a.ts').trimEnd(), listedFile, `${root}${path.sep}be${path.sep}src${path.sep}a.ts(1,1): error TS1005: ';' expected.`, ''].join('\n'));
  assert.deepEqual(split.files, [listedFile]);
  assert.equal(parseTscOutput(split.output, root, 'be/tsconfig.json').length, 2);
});

test('a program also keys on the staged entries and the untracked files its TypeScript reads', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-key-'));
  try {
    fs.mkdirSync(path.join(root, 'be', 'generated'), { recursive: true });
    fs.writeFileSync(path.join(root, 'be', 'generated', 'schema.ts'), 'export type T = 1;\n');
    const session = { ...createFakeSession({ files: files() }), root };
    const base = programKey(BE, session);
    assert.equal(programKey(BE, session), base);
    assert.notEqual(programKey(BE, session, { staged: ['be/src/a.ts:abc123'] }), base);
    const generated = programKey(BE, session, { untracked: ['be/generated/schema.ts'] });
    assert.notEqual(generated, base);
    fs.writeFileSync(path.join(root, 'be', 'generated', 'schema.ts'), 'export type T = 2;\n');
    assert.notEqual(programKey(BE, session, { untracked: ['be/generated/schema.ts'] }), generated);
    assert.notEqual(programKey(BE, session, { untracked: ['be/generated/missing.ts'] }), base, 'a generated file that is gone is absent, not ignored');
    assert.deepEqual(readsOf({ name: 'x', tsconfig: 'fe/x/tsconfig.json', reads: ['fe/x', 'contract'] }), ['fe/x', 'contract']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test('the .tsbuildinfo goes to the untracked tool cache, one file per program, and never inside the committed cache', async () => {
  const h = harness();
  await runOnce(h, files(), []);
  const toolCache = path.join(os.tmpdir(), 'starci-cache-test', 'app-check');
  assert.deepEqual(h.buildInfos, [path.join(toolCache, 'tsbuildinfo', 'be.tsbuildinfo'), path.join(toolCache, 'tsbuildinfo', 'fe__apps__web.tsbuildinfo')]);
  assert.throws(() => tsBuildInfoPath(path.join('/work/app', '.starcistacks', 'cache', 'x'), '/work/app', BE), /never committed/u);
  assert.doesNotThrow(() => tsBuildInfoPath('/home/cache/app-check', '/work/app', BE));
});

test('a tsc that did not complete stores nothing, a program whose files changed during the run stores nothing, and --fresh ignores the records', async () => {
  const h = harness();
  const first = await runOnce(h, files(), []);
  h.outcomes['be'] = { status: 1, output: 'Segmentation fault\n', files: [] };
  const crashed = await runOnce(h, { ...files(), 'be/src/a.ts': 'export const a = 3;\n' }, first.records);
  assert.deepEqual(crashed.result.incomplete, ['be']);
  assert.deepEqual(crashed.records.map((record) => record.path), ['fe/apps/web']);
  assert.equal(crashed.result.ok, false);

  h.outcomes['be'] = { status: 0, output: '', files: LIB };
  const edited = await runOnce(h, { ...files(), 'be/src/a.ts': 'export const a = 4;\n' }, [], { during: (session) => session.setFile('be/src/a.ts', 'export const a = 5;\n') });
  assert.deepEqual(edited.records.map((record) => record.path), ['fe/apps/web'], 'the edit during the run touched be only: be stores nothing, the other program is unaffected');
  assert.deepEqual(edited.result.incomplete, ['be']);

  h.ran = [];
  const full = await runOnce(h, files(), first.records, { mode: 'full' });
  assert.deepEqual(h.ran, ['be', 'fe/apps/web']);
  assert.equal(full.session.reports[0]?.mode, 'full');
});

test('fixed findings are counted against the records, new ones against none', async () => {
  const h = harness();
  h.outcomes['be'] = { status: 2, output: ERROR('be/src/a.ts'), files: LIB };
  const first = await runOnce(h, files(), []);
  h.outcomes['be'] = { status: 0, output: '', files: LIB };
  const fixed = await runOnce(h, { ...files(), 'be/src/a.ts': 'export const a = 7;\n' }, first.records);
  assert.equal(fixed.session.reports[0]?.fixedFindings, 1);
  assert.equal(fixed.session.reports[0]?.newFindings, 0);
  assert.equal(fixed.result.ok, true);
});

test('tsc output parses into sorted findings with app-relative posix paths and no host path', async () => {
  const root = path.resolve(os.tmpdir(), 'some-app');
  const output = [
    `${root.split(path.sep).join('/')}/be/src/z.ts(9,1): error TS2304: Cannot find name 'x' in ${root}${path.sep}be.`,
    'be\\src\\a.ts(2,5): error TS1005: \';\' expected.',
    'error TS5083: Cannot read file \'be/tsconfig.json\'.',
    '',
  ].join('\n');
  const findings = parseTscOutput(output, root, 'be/tsconfig.json');
  assert.deepEqual(findings.map((finding) => [finding.path, finding.line, finding.rule]), [['be/tsconfig.json', 1, 'TS5083'], ['be/src/a.ts', 2, 'TS1005'], ['be/src/z.ts', 9, 'TS2304']]);
  assert.ok(!findings.some((finding) => finding.message.includes(root)), findings[2]?.message);
  assert.equal(relativise(`at ${root}/x`, root), 'at x');
});

/** An install of the fixture app's own, holding a copy of TypeScript: a package read from outside the app keeps no record (review 207-1). */
function ownTypescript(app: string): string {
  const from = path.dirname(createRequire(import.meta.url).resolve('typescript/package.json'));
  for (const part of ['package.json', 'lib', 'bin']) fs.cpSync(path.join(from, part), path.join(app, 'node_modules', 'typescript', part), { recursive: true });
  fs.writeFileSync(path.join(app, 'package.json'), JSON.stringify({ name: 'fixture', private: true }));
  return path.join(app, 'package.json');
}

// Every test up to the close of this group writes an app, a tool cache and records of its own.
describe('over an app on disk', { concurrency: 4 }, () => {

test('assets outside the TypeScript inputs keep a verdict, declarations for arbitrary extensions still change it', { timeout: 120000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-assets-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app');
  const runner = createTscRunner({ appRoot: app, typescriptFrom: ownTypescript(app), execute: nativeTestNode });
  const sheet = 'be/src/site.css', schema = 'be/src/site.graphql', types = 'be/src/site.d.css.ts';
  // Four real compiler runs compare the asset edits and the declaration against fresh results.
  // The fixture only assigns a primitive, so it needs no DOM or other host declarations.
  const compilerOptions = { strict: true, target: 'es2022', lib: ['es5'], module: 'esnext', moduleResolution: 'bundler', types: [], noEmit: true, allowArbitraryExtensions: true };
  const tree: Record<string, string> = {
    [BE.tsconfig]: JSON.stringify({ compilerOptions, include: ['src'] }),
    'be/src/a.ts': 'import style from "./site.css"; export const a: string = style;',
    [sheet]: 'body {}', [schema]: 'type Query { key: ID }', [types]: 'declare const value: string; export default value;',
  };
  const pass = async (stored: readonly CacheRecord[], stage = 'abc:0', fresh = false) => {
    for (const [file, text] of Object.entries(tree)) {
      fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
      fs.writeFileSync(path.join(app, file), text);
    }
    const session = createFakeSession({ root: app, files: tree, records: { [TYPES_FOLDER]: stored }, ...(fresh ? { mode: 'full', fullReason: '--fresh' } as const : {}) });
    const result = await runTypesFamily({ session, programs: [BE], inputsOf: () => ({ staged: [`${sheet}:${stage}`] }), toolCacheDir: path.join(root, 'cache'), run: runner });
    return { result, records: session.replaced.get(TYPES_FOLDER) ?? [] };
  };
  const first = await pass([]);
  assert.ok(first.result.ok);
  tree[sheet] = 'body { color: red }';
  tree[schema] = 'type Query { key: String }';
  const assets = await pass(first.records, 'def:0');
  assert.deepEqual(assets.result.reused, ['be']);
  assert.deepEqual(assets.result.findings, (await pass([], 'def:0', true)).result.findings);
  tree[types] = 'declare const value: number; export default value;';
  const changed = await pass(first.records);
  assert.deepEqual(changed.result.findings.map((f) => f.rule), ['TS2322']);
  assert.deepEqual(changed.result.findings, (await pass([], 'abc:0', true)).result.findings);
});

test('non-source paths retain presence, conflicts, explicit inputs and every actual listFiles read', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-inputs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const asset = 'be/src/brand.css';
  const ordinary = JSON.stringify({ include: ['src'] });
  const pass = async (stored: readonly CacheRecord[], config: string, text = 'a', staged = 'abc:0', listed = false, moving = false, changed?: string) => {
    const tree: Record<string, string> = { [BE.tsconfig]: config, 'be/src/a.ts': 'export {}', 'be/package.json': '{}', 'be/data.json': '{}', 'be/src/generated.d.ts': 'export {}' };
    if (changed !== undefined) tree[changed] += '\n';
    if (text !== '') tree[asset] = text;
    else fs.unlinkSync(path.join(root, asset));
    for (const [file, body] of Object.entries(tree)) {
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.writeFileSync(path.join(root, file), body);
    }
    const session = createFakeSession({ root, files: tree, records: { [TYPES_FOLDER]: stored } });
    const result = await runTypesFamily({
      session, programs: [BE], toolCacheDir: path.join(root, 'cache'), inputsOf: () => ({ staged: [`${asset}:${staged}`] }),
      run: () => {
        if (moving) { session.setFile(asset, 'moved'); fs.writeFileSync(path.join(root, asset), 'moved'); }
        return { status: 0, output: '', files: listed ? [...LIB, asset] : LIB };
      },
    });
    return { result, records: session.replaced.get(TYPES_FOLDER) ?? [] };
  };
  const base = await pass([], ordinary);
  for (const source of ['be/package.json', 'be/data.json', 'be/src/generated.d.ts']) {
    assert.deepEqual((await pass(base.records, ordinary, 'a', 'abc:0', false, false, source)).result.ran, ['be'], source);
  }
  assert.deepEqual((await pass(base.records, ordinary, 'b')).result.reused, ['be']);
  assert.deepEqual((await pass(base.records, ordinary, 'b', 'def:2')).result.ran, ['be']);
  const removed = await pass(base.records, ordinary, '');
  assert.deepEqual(removed.result.ran, ['be']);
  assert.deepEqual((await pass(removed.records, ordinary)).result.ran, ['be']);
  for (const config of [JSON.stringify({ files: ['src/a.ts', 'src/brand.css'] }), JSON.stringify({ include: ['src'], references: [{ path: './other' }] }), JSON.stringify({ compilerOptions: { unknownOption: true } })]) {
    const held = await pass([], config);
    assert.deepEqual((await pass(held.records, config, 'b')).result.ran, ['be']);
  }
  const explicit = await pass([], ordinary, 'a', 'abc:0', true);
  assert.deepEqual((await pass(explicit.records, ordinary, 'a', 'abc:0', true)).result.reused, ['be']);
  assert.deepEqual((await pass(explicit.records, ordinary, 'b', 'abc:0', true)).result.ran, ['be']);
  assert.equal((await pass([], ordinary, 'a', 'abc:0', true, true)).records.length, 0);
  const extendsSheet = JSON.stringify({ extends: './src/brand.css', include: ['src'] });
  const inherited = await pass([], extendsSheet, '{}');
  assert.deepEqual((await pass(inherited.records, extendsSheet, '{ }')).result.ran, ['be']);
});

for (const file of ['be/src/site.css', 'be/src/site.d.css.ts']) test(`disk edits during tsc leave no journal or flushed verdict for ${file}`, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-moved-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app');
  fs.mkdirSync(path.join(app, 'be/src'), { recursive: true });
  const source = 'be/src/a.ts';
  const config = { compilerOptions: { strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', types: [], allowArbitraryExtensions: true }, include: ['src'] };
  fs.writeFileSync(path.join(app, BE.tsconfig), JSON.stringify(config));
  fs.writeFileSync(path.join(app, source), 'import style from "./site.css"; export const a: string = style;');
  const input = path.join(app, file);
  const original = 'declare const value: number; export default value;';
  fs.writeFileSync(input, original);
  // The real compiler reads the declaration. A compiler that also lists the sheet must be protected too.
  const runner = file.endsWith('.ts') ? createTscRunner({ appRoot: app, typescriptFrom: ownTypescript(app), execute: nativeTestNode }) : undefined;
  assert.ok(git(app, ['init', '-q', '-b', 'main']).ok);
  const open = () => createDiskSession({
    root: app, env: {}, progress: silentProgress, tracked: [BE.tsconfig, source, file], journalRoot: path.join(root, 'journal'),
    fingerprint: { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] },
  });
  const session = open();
  const result = await runTypesFamily({
    session, programs: [BE], toolCacheDir: path.join(root, 'cache'),
    run: (program, info, full) => {
      fs.writeFileSync(input, 'declare const value: string; export default value;');
      return runner?.(program, info, full) ?? { status: 0, output: '', files: [...LIB, source, file] };
    },
  });
  const journaled = open().records(TYPES_FOLDER).length;
  const flushed = session.flush();
  assert.deepEqual(flushed.warnings, []);
  assert.deepEqual(result.findings, []);
  fs.writeFileSync(input, original);
  const restored = open().records(TYPES_FOLDER).length;
  if (runner) {
    const next = await runTypesFamily({ session: open(), programs: [BE], toolCacheDir: path.join(root, 'cache'), run: runner });
    assert.deepEqual(next.findings.map((finding) => finding.rule), ['TS2322'], JSON.stringify({ journaled, restored, reused: next.reused }));
  }
  assert.deepEqual({ incomplete: result.incomplete, journaled, restored }, { incomplete: ['be'], journaled: 0, restored: 0 });
});

test('generated inputs outside the roots stay keyed when imported and leave no verdict if edited during tsc', { timeout: 120000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-generated-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app'), generated = 'be/src/__generated__';
  const runner = createTscRunner({ appRoot: app, typescriptFrom: ownTypescript(app), execute: nativeTestNode });
  const used = `${generated}/index.d.ts`, unused = `${generated}/other.ts`, stamp = `${generated}/.digest`;
  const source = 'be/src/main.ts';
  fs.mkdirSync(path.join(app, generated), { recursive: true });
  const config = { compilerOptions: { strict: true, target: 'es2022', types: [], module: 'commonjs', noEmit: true }, include: ['src'], exclude: ['src/__generated__'] };
  const put = (file: string, text: string): void => fs.writeFileSync(path.join(app, file), text);
  put(BE.tsconfig, JSON.stringify(config));
  put(source, 'import { n } from "./__generated__"; export const count: number = n;');
  put(used, 'export declare const n: number;');
  put(unused, 'export const other = 1;');
  put(stamp, 'a');
  assert.ok(git(app, ['init', '-q', '-b', 'main']).ok);
  const pass = async (fresh = false, edit?: () => void) => {
    const session = createDiskSession({
      root: app, env: {}, tracked: [BE.tsconfig, source], progress: silentProgress, journalRoot: path.join(root, 'journal'),
      fingerprint: { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] },
      ...(fresh ? { full: new Set(['types'] as const) } : {}),
    });
    const result = await runTypesFamily({
      session, programs: [BE], toolCacheDir: path.join(root, 'cache'), inputsOf: () => ({ untracked: [used, unused, stamp] }),
      run: (program, info, full) => { edit?.(); return runner(program, info, full); },
    });
    assert.deepEqual(session.flush().warnings, []);
    return result;
  };
  assert.ok((await pass()).ok);
  put(unused, 'export const other: string = 1;');
  assert.deepEqual((await pass()).reused, ['be']);
  put(stamp, 'b');
  assert.deepEqual((await pass()).reused, ['be']);
  assert.ok((await pass(true)).ok);
  const fail = (): void => put(used, 'export declare const n: string;');
  fail();
  const changed = await pass();
  assert.deepEqual(changed.findings.map((finding) => finding.rule), ['TS2322']);
  assert.deepEqual((await pass()).reused, ['be']);
  assert.deepEqual(changed.findings, (await pass(true)).findings);
  put(used, 'export declare const n: number;');
  assert.deepEqual((await pass(false, fail)).incomplete, ['be']);
  put(used, 'export declare const n: number;');
  const repaired = await pass();
  assert.deepEqual(repaired.ran, ['be']);
  assert.ok(repaired.ok);
});

test('generated stamp presence, configuration reads, compiler roots and unknown settings stay conservative', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-stamp-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const folder = 'be/__generated__', stamp = `${folder}/.digest`, declared = `${folder}/global.d.ts`, manifest = `${folder}/package.json`;
  fs.mkdirSync(path.join(root, folder), { recursive: true });
  fs.writeFileSync(path.join(root, 'be/main.ts'), 'export {}');
  const pass = async (stored: readonly CacheRecord[], options: object = {}, changes: Record<string, string> = {}, listed = true) => {
    const config = JSON.stringify({ include: ['main.ts', '__generated__/*.ts'], ...options });
    const outputs = { [stamp]: '{}', [declared]: 'export {}', [manifest]: '{}', ...changes };
    for (const [name, body] of Object.entries({ ...outputs, [BE.tsconfig]: config })) fs.writeFileSync(path.join(root, name), body);
    const session = createFakeSession({ root, files: { [BE.tsconfig]: config, 'be/main.ts': 'export {}' }, records: { [TYPES_FOLDER]: stored } });
    const result = await runTypesFamily({
      session, programs: [BE], toolCacheDir: path.join(root, 'cache'), inputsOf: () => ({ untracked: Object.keys(outputs) }),
      run: () => listed ? { status: 0, output: '', files: [...LIB, 'be/main.ts', declared] } : { status: 1, output: ERROR('be/main.ts'), files: [] },
    });
    return { result, records: session.replaced.get(TYPES_FOLDER) ?? [] };
  };
  const base = await pass([]);
  assert.deepEqual((await pass(base.records, {}, { [stamp]: '{ }' })).result.reused, ['be']);
  for (const file of [declared, manifest]) assert.deepEqual((await pass(base.records, {}, { [file]: '{}\n' })).result.ran, ['be']);
  const added = await pass(base.records, {}, { [`${folder}/unrelated.ts`]: 'export {}' });
  assert.deepEqual(added.result.ran, ['be']);
  fs.unlinkSync(path.join(root, folder, 'unrelated.ts'));
  assert.deepEqual((await pass(added.records)).result.ran, ['be']);
  const unknown = await pass([], {}, {}, false);
  assert.deepEqual((await pass(unknown.records, {}, { [stamp]: '{ }' }, false)).result.ran, ['be']);
  for (const options of [{ extends: './__generated__/.digest' }, { compilerOptions: { unknown: true } }, { compilerOptions: { preserveSymlinks: true } }, { references: [{ path: '../other' }] }]) {
    const prior = await pass([], options);
    assert.deepEqual((await pass(prior.records, options, { [stamp]: '{ }' })).result.ran, ['be']);
  }
});

for (const change of ['generated edit', 'generated resolution', 'built declaration', 'relative edit', 'relative resolution'] as const) test(`shared output used by another workspace: ${change}`, { timeout: 120000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-shared-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app'), admin = 'fe/apps/admin', shared = 'fe/packages/shared';
  const built = change === 'built declaration', relative = change.startsWith('relative');
  const compiler = createTscRunner({ appRoot: app, typescriptFrom: ownTypescript(app), execute: nativeTestNode });
  const generated = `${shared}/src/__generated__`, declaration = built ? `${shared}/dist/index.d.ts` : `${generated}/index.d.ts`;
  const put = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
    fs.writeFileSync(path.join(app, file), text);
  };
  const trackedFiles = {
    '.gitignore': 'node_modules/\n__generated__/\ndist/\n',
    'package.json': JSON.stringify({ name: 'fixture', private: true, workspaces: ['fe/apps/*', 'fe/packages/*'] }),
    [`${shared}/package.json`]: JSON.stringify({ name: 'shared', types: './dist/index.d.ts' }),
    [`${admin}/package.json`]: JSON.stringify({ name: 'admin', dependencies: relative ? {} : { shared: '*' } }),
    [`${admin}/tsconfig.json`]: JSON.stringify({ compilerOptions: { target: 'es2022', module: 'commonjs', strict: true, types: [] }, include: ['src'] }),
    [`${admin}/src/main.ts`]: `import { value } from "../../../packages/shared${built ? '' : '/src/__generated__'}"; export const n: number = value;`,
  };
  const tracked = Object.keys(trackedFiles).sort();
  for (const [file, text] of Object.entries(trackedFiles)) put(file, text);
  put(declaration, 'export declare const value: number;');
  put(`${generated}/unused.ts`, 'export const unrelated = 1;');
  assert.ok(git(app, ['init', '-q', '-b', 'main']).ok);
  assert.ok(git(app, ['add', '--', ...tracked]).ok);
  const env = { STARCI_CACHE_HOME: path.join(root, 'cache') };
  const fail = (): void => put(declaration, 'export declare const value: string;');
  const pass = async (move = false, fresh = false) => {
    const session = createDiskSession({
      root: app, env, tracked, progress: silentProgress, journalRoot: path.join(root, 'journal'),
      fingerprint: { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] },
      ...(fresh ? { full: new Set(['types'] as const) } : {}),
    });
    const { result } = await runTypesForApp(session, { repoRoot: app, tracked, env, tsc: async (program, info, full) => {
      assert.equal(program.reads?.includes(shared), !relative);
      const out = await compiler(program, info, full);
      if (move) fail();
      return out;
    } });
    assert.deepEqual(session.flush().warnings, []);
    return result;
  };
  const moving = change.endsWith('edit');
  const first = await pass(moving);
  assert.deepEqual(first.findings, []);
  if (!moving) {
    put(`${generated}/unused.ts`, 'export const unrelated = 2;');
    assert.deepEqual((await pass()).reused, [admin]);
    if (built) fail();
    else put(`${generated}/index.ts`, 'export const value = "invalid";');
  }
  const next = await pass();
  const fresh = await pass(false, true);
  assert.deepEqual(fresh.findings.map((finding) => finding.rule), ['TS2322']);
  assert.deepEqual(next.findings, fresh.findings, JSON.stringify({ incomplete: first.incomplete, reused: next.reused }));
  if (moving) assert.deepEqual(first.incomplete, [admin]);
  assert.deepEqual((await pass()).reused, [admin]);
});

for (const change of ['relative', 'generated', 'bundled', 'repair', 'redirect']) test(`a higher priority resolution replaces a cached diagnostic or success: ${change}`, { timeout: 120000 }, async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-resolution-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const app = path.join(root, 'app');
  const compiler = createTscRunner({ appRoot: app, typescriptFrom: ownTypescript(app), execute: nativeTestNode });
  const put = (file: string, value: string): void => {
    fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true });
    fs.writeFileSync(path.join(app, file), value);
  };
  const pkg = change === 'bundled' || change === 'repair' || change === 'redirect';
  const name = pkg ? 'demo' : '../shared/' + (change === 'generated' ? '__generated__/' : '') + 'foo';
  const target = pkg ? 'node_modules/demo' : name.slice(3);
  const files = { [BE.tsconfig]: JSON.stringify({ compilerOptions: { strict: true, module: 'commonjs', types: [], skipLibCheck: true }, include: ['main.ts'] }),
    'be/main.ts': `import { value } from "${name}"; export const n: number = value;` };
  for (const [file, source] of Object.entries(files)) put(file, source);
  if (pkg) {
    put(target + '/package.json', JSON.stringify({ name, main: 'index.js' }));
    put(target + '/index.js', 'exports.value = 1;');
    if (change === 'redirect') put(target + '/other.d.ts', 'export declare const value: string;');
    if (change !== 'repair') put('node_modules/@types/demo/index.d.ts', 'export declare const value: number;');
  } else put(target + '/index.d.ts', 'export declare const value: number;');
  const pass = async (records: readonly CacheRecord[], fresh = false) => {
    const session = createFakeSession({ root: app, files, mode: fresh ? 'full' : 'diff', records: { [TYPES_FOLDER]: records } });
    const result = await runTypesFamily({ session, programs: [BE], run: compiler, toolCacheDir: path.join(root, fresh ? 'fresh' : 'tools') });
    return { result, records: session.replaced.get(TYPES_FOLDER) ?? [] };
  };
  const initial = await pass([]);
  assert.deepEqual(initial.result.findings.map((f) => f.rule), change === 'repair' ? ['TS7016'] : []);
  assert.deepEqual((await pass(initial.records)).result.reused, ['be']);
  if (change === 'redirect') put(target + '/package.json', JSON.stringify({ name, main: 'index.js', types: 'other.d.ts' }));
  else put(target + (pkg ? '/index.d.ts' : '.ts'), change === 'repair' ? 'export declare const value: number;' : 'export declare const value: string;');
  const changed = await pass(initial.records);
  const fresh = await pass([], true);
  assert.deepEqual(fresh.result.findings.map((f) => f.rule), change === 'repair' ? [] : ['TS2322']);
  assert.deepEqual(changed.result.findings, fresh.result.findings);
  assert.deepEqual((await pass(changed.records)).result.reused, ['be']);
});

test('a new implicit global in an existing type root invalidates only programs that enumerate it', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-ambient-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const compiler = createTscRunner({ appRoot: root, typescriptFrom: ownTypescript(root), execute: nativeTestNode });
  const add = (name: string, declaration: string): void => {
    const folder = path.join(root, 'node_modules/@types', name);
    fs.mkdirSync(folder, { recursive: true });
    fs.writeFileSync(path.join(folder, 'index.d.ts'), declaration);
  };
  add('first', 'interface Existing { id: number }');
  const files = { [BE.tsconfig]: JSON.stringify({ compilerOptions: { strict: true, skipLibCheck: true }, include: ['main.ts'] }), 'be/main.ts': 'const item: Existing = { id: 1 };' };
  fs.mkdirSync(path.join(root, 'be'));
  for (const [file, source] of Object.entries(files)) fs.writeFileSync(path.join(root, file), source);
  const pass = async (records: readonly CacheRecord[], fresh = false) => {
    const session = createFakeSession({ root, files, mode: fresh ? 'full' : 'diff', records: { [TYPES_FOLDER]: records } });
    const result = await runTypesFamily({ session, programs: [BE], run: compiler, toolCacheDir: path.join(root, fresh ? 'fresh' : 'tools') });
    return { result, records: session.replaced.get(TYPES_FOLDER) ?? [] };
  };
  const initial = await pass([]);
  assert.deepEqual(initial.result.findings, []);
  assert.deepEqual((await pass(initial.records)).result.reused, ['be']);
  add('second', 'interface Existing { required: string }');
  const changed = await pass(initial.records);
  const fresh = await pass([], true);
  assert.deepEqual(fresh.result.findings.map((f) => f.rule), ['TS2741']);
  assert.deepEqual(changed.result.findings, fresh.result.findings);
  assert.deepEqual((await pass(changed.records)).result.reused, ['be']);
});

test('changing only a dependency pin preserves types unless the manifest is itself a source', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-pins-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const compiler = createTscRunner({ appRoot: root, typescriptFrom: ownTypescript(root), execute: nativeTestNode });
  fs.mkdirSync(path.join(root, 'be'));
  const pass = async (records: readonly CacheRecord[], pin: string, imported: boolean) => {
    const files = {
      [BE.tsconfig]: JSON.stringify({ compilerOptions: { module: 'commonjs', types: [], skipLibCheck: true, resolveJsonModule: true }, include: ['main.ts'] }),
      'be/package.json': JSON.stringify({ name: 'be', dependencies: { demo: pin } }),
      'be/main.ts': imported ? 'import { dependencies } from "./package.json"; export const pin = dependencies.demo;' : 'export {};',
    };
    for (const [file, source] of Object.entries(files)) fs.writeFileSync(path.join(root, file), source);
    const staged = ['be/package.json:' + createHash('sha1').update('blob ' + String(files['be/package.json'].length) + '\0' + files['be/package.json']).digest('hex') + ':0'];
    const session = createFakeSession({ root, files, records: { [TYPES_FOLDER]: records } });
    const result = await runTypesFamily({ session, programs: [BE], inputsOf: () => ({ staged }), run: compiler, toolCacheDir: path.join(root, 'tools') });
    assert.equal(result.ok, true);
    return { result, records: session.replaced.get(TYPES_FOLDER) ?? [] };
  };
  for (const imported of [false, true]) {
    const before = await pass([], '1.0.0', imported);
    const after = await pass(before.records, '1.0.1', imported);
    assert.deepEqual(after.result.ran, imported ? ['be'] : []);
  }
});

test('with the real TypeScript: a clean program, an error, a reuse and a fix', { timeout: 120000 }, async () => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'types-real-'));
  const toolCache = fs.mkdtempSync(path.join(os.tmpdir(), 'types-real-cache-'));
  try {
    fs.mkdirSync(path.join(app, 'be', 'src'), { recursive: true });
    fs.writeFileSync(path.join(app, 'be', 'tsconfig.json'), JSON.stringify({ compilerOptions: { strict: true, target: 'es2022', module: 'commonjs', types: [], noEmit: true }, include: ['src'] }));
    const write = (text: string): void => fs.writeFileSync(path.join(app, 'be', 'src', 'a.ts'), text);
    const tree = (): Record<string, string> => ({ 'be/tsconfig.json': fs.readFileSync(path.join(app, 'be', 'tsconfig.json'), 'utf8'), 'be/src/a.ts': fs.readFileSync(path.join(app, 'be', 'src', 'a.ts'), 'utf8') });
    const typescriptFrom = ownTypescript(app);
    const runner = createTscRunner({ appRoot: app, typescriptFrom, execute: nativeTestNode });
    let runs = 0;
    assert.ok(git(app, ['init', '-q']).ok);
    const stage = (): string => {
      assert.ok(git(app, ['add', '--', BE.tsconfig]).ok);
      const blob = git(app, ['rev-parse', `:${BE.tsconfig}`]);
      assert.ok(blob.ok);
      return `${BE.tsconfig}:${blob.stdout.trim()}:0`;
    };
    let staged = stage();
    const pass = async (stored: readonly CacheRecord[]) => {
      const session = createFakeSession({ files: tree(), records: { [TYPES_FOLDER]: stored } });
      const result = await runTypesFamily({ session: { ...session, root: app }, programs: [BE], inputsOf: () => ({ staged: [staged] }), toolCacheDir: toolCache, run: (program, buildInfo) => { runs += 1; return runner(program, buildInfo); } });
      return { result, records: [...(session.replaced.get(TYPES_FOLDER) ?? [])] };
    };
    write('export const a: number = "text";\n');
    const first = await pass([]);
    assert.equal(first.result.ok, false);
    assert.deepEqual(first.result.findings.map((finding) => [finding.path, finding.line, finding.rule]), [['be/src/a.ts', 1, 'TS2322']]);
    assert.ok(fs.existsSync(path.join(toolCache, 'tsbuildinfo', 'be.tsbuildinfo')), 'the build info is in the tool cache');
    assert.ok(!fs.existsSync(path.join(app, 'be', 'tsconfig.tsbuildinfo')) && fs.readdirSync(path.join(app, 'be')).every((name) => !name.endsWith('.tsbuildinfo')), 'and not in the app');
    const warm = await pass(first.records);
    assert.equal(runs, 1, 'the second pass reused the record');
    assert.deepEqual(warm.result.findings, first.result.findings);
    const config = path.join(app, 'be', 'tsconfig.json');
    fs.writeFileSync(config, '// A comment changes no compiler setting.\n' + fs.readFileSync(config, 'utf8'));
    const commented = await pass(first.records);
    assert.equal(runs, 1, 'a comment alone keeps the resolved program');
    assert.deepEqual(commented.result.findings, first.result.findings);
    staged = stage();
    await pass(first.records);
    assert.equal(runs, 1, 'staging only the comment keeps the same program');
    write('export const a: number = 1;\n');
    const fixed = await pass(first.records);
    assert.equal(runs, 2);
    assert.equal(fixed.result.ok, true);
    assert.equal(fixed.records[0]?.findings.length, 0);
    assert.ok((fixed.records[0]?.data as { reads: { files: string[] } }).reads.files.length === 0, 'the program read nothing of the app outside be/');
    const valid = fs.readFileSync(config, 'utf8');
    fs.writeFileSync(config, valid + ' /*');
    staged = stage();
    fs.writeFileSync(config, valid);
    await pass(fixed.records);
    assert.equal(runs, 3, 'an unterminated comment in the index is not a change of trivia');
    staged = stage();
    fs.writeFileSync(config, valid.replace('"strict":true', '"strict":"bad","strict":true'));
    const duplicate = await pass(fixed.records);
    assert.equal(runs, 4, 'a repeated option must not hide the first assignment');
    assert.deepEqual(duplicate.result.findings, (await pass([])).result.findings);
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
    fs.rmSync(toolCache, { recursive: true, force: true });
  }
});


test('with the real TypeScript: a declaration that stops being global is found by the next run, not replayed green from the build info', { timeout: 120000 }, async () => {
  const app = fs.mkdtempSync(path.join(os.tmpdir(), 'types-global-'));
  const toolCache = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'types-global-cache-')), 'app', 'app-check');
  try {
    const tree: Record<string, string> = {
      'be/tsconfig.json': JSON.stringify({ compilerOptions: { strict: true, target: 'es2022', module: 'esnext', moduleResolution: 'bundler', types: [] }, include: ['src'] }),
      'be/src/g.ts': 'interface GG { a: number }\n',
      'be/src/b.ts': 'export declare const v: GG;\n',
      'be/src/c.ts': "import { v } from './b'; export const n: number = v.a;\n",
    };
    const runner = createTscRunner({ appRoot: app, typescriptFrom: ownTypescript(app), execute: nativeTestNode });
    const pass = async (stored: readonly CacheRecord[]) => {
      for (const [file, text] of Object.entries(tree)) { fs.mkdirSync(path.dirname(path.join(app, file)), { recursive: true }); fs.writeFileSync(path.join(app, file), text); }
      const session = createFakeSession({ files: tree, records: { [TYPES_FOLDER]: stored } });
      const result = await runTypesFamily({ session: { ...session, root: app }, programs: [BE], toolCacheDir: toolCache, run: runner });
      return { result, records: [...(session.replaced.get(TYPES_FOLDER) ?? [])] };
    };
    const first = await pass([]);
    assert.equal(first.result.ok, true, JSON.stringify(first.result.findings));
    tree['be/src/g.ts'] = 'export interface GG { a: number }\n';
    const after = await pass(first.records);
    assert.deepEqual(after.result.findings.map((finding) => [finding.path, finding.rule]), [['be/src/b.ts', 'TS2304']]);
  } finally {
    fs.rmSync(app, { recursive: true, force: true });
    fs.rmSync(path.dirname(path.dirname(toolCache)), { recursive: true, force: true });
  }
});

});

test('the native compiler requests its own tsc slot and rejects partial diagnostics before recording them', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'types-admission-'));
  try {
    const session = { ...createFakeSession({ files: files() }), root };
    const runner = createTscRunner({ appRoot: root, typescriptFrom: path.resolve(import.meta.dirname, '..', 'package.json'), execute: async request => {
      assert.equal(request.kind, 'tsc');
      assert.ok(request.args.includes('--noEmit'));
      assert.equal(request.cwd, root);
      return { status: null, signal: null, stdout: ERROR('be/src/a.ts'), stderr: '', error: Object.assign(new Error('deadline'), { code: 'ETIMEDOUT' }) };
    } });
    await assert.rejects(runTypesFamily({ session, programs: [BE], run: runner, toolCacheDir: path.join(root, 'tools') }), /did not complete/u);
    assert.equal(session.replaced.has(TYPES_FOLDER), false);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});

test('every program is handed over at once, the answers are folded in program order whatever order they end in, and one that was only measured leaves no record', async () => {
  const programs: TypesProgram[] = ['a', 'b', 'c', 'd'].map((name) => ({ name: `fe/apps/${name}`, tsconfig: `fe/apps/${name}/tsconfig.json` }));
  const tree = Object.fromEntries(programs.map((program) => [program.tsconfig, '{}\n']));
  const pass = async (measured: string | undefined) => {
    const session = createFakeSession({ files: tree, records: { [TYPES_FOLDER]: [] }, mode: 'diff' });
    const asked: string[] = [];
    const ended: string[] = [];
    const work = runTypesFamily({
      session,
      programs,
      toolCacheDir: path.join(os.tmpdir(), 'starci-cache-test', 'app-check'),
      run: async (program) => {
        asked.push(program.name);
        await new Promise<void>((resolve) => { setTimeout(resolve, 10 * (programs.length - programs.indexOf(program))); });
        assert.equal(asked.length, programs.length, 'all were asked for before the first ended');
        ended.push(program.name);
        if (program.name === measured) throw Object.assign(new Error('measured'), { code: 'HEAVY_MEASURED' });
        return { status: 0, output: '', files: LIB };
      },
    });
    return { session, ended, work };
  };
  const names = programs.map((program) => program.name);
  const whole = await pass(undefined);
  assert.deepEqual((await whole.work).ran, names);
  assert.deepEqual(whole.ended, [...names].reverse());
  assert.equal(whole.session.replaced.get(TYPES_FOLDER)?.length, 4);
  const partly = await pass('fe/apps/b');
  await assert.rejects(partly.work, { code: 'HEAVY_MEASURED' });
  assert.equal(partly.ended.length, 4, 'the others ran to their end');
  assert.equal(partly.session.replaced.has(TYPES_FOLDER), false, 'no green record from a run without a verdict');
});

test('the code of hfs that judges types is in every record: moved code re-runs, and code nobody can read keeps no record', async () => {
  const h: Harness = { ran: [], buildInfos: [], outcomes: {} };
  const first = await runOnce(h, files(), [], { judge: 'one' });
  const again = async (judge: string | null): Promise<string[]> => { h.ran.length = 0; await runOnce(h, files(), first.records, { judge }); return [...h.ran].sort(); };
  assert.deepEqual(await again('one'), []);
  assert.deepEqual(await again('two'), [BE.name, WEB.name].sort());
  assert.deepEqual(await again(null), [BE.name, WEB.name].sort());
});

test('a tsc that died or listed nothing has given no verdict: no record, whatever it printed (STANDARD 8)', async () => {
  for (const [label, outcome] of [['killed after a diagnostic', { status: 134, output: ERROR('be/src/a.ts'), files: [] }], ['silent', { status: 0, output: '', files: [] }]] as const) {
    const h: Harness = { ran: [], buildInfos: [], outcomes: { [BE.name]: outcome } };
    const run = await runOnce(h, files(), [], { programs: [BE] });
    assert.deepEqual(run.records, [], label);
    assert.equal(run.result.ok, false, label);
  }
});

test('on another tree\'s install no build info is handed on to other checkouts', async (t) => {
  const made: string[] = [];
  const folder = (): string => { const at = fs.mkdtempSync(path.join(os.tmpdir(), 'types-linked-')); made.push(at); return at; };
  t.after(() => { for (const at of made.reverse()) fs.rmSync(at, { recursive: true, force: true }); });
  const install = folder();
  fs.mkdirSync(path.join(install, 'typescript'));
  const shared = async (linked: boolean): Promise<number> => {
    const root = folder();
    const sharedDir = path.join(folder(), 'shared');
    if (linked) fs.symlinkSync(install, path.join(root, 'node_modules'), 'junction');
    else fs.mkdirSync(path.join(root, 'node_modules'));
    const session = { ...createFakeSession({ files: files() }), root };
    await runTypesFamily({
      session, programs: [BE], toolCacheDir: folder(), sharedDir, judge: () => 'judge',
      settingsOf: () => ({ digest: 'as written', files: [], typescript: createRequire(import.meta.url)('typescript') as typeof TypeScript }),
      run: (_program, buildInfo) => {
        fs.mkdirSync(path.dirname(buildInfo), { recursive: true });
        fs.writeFileSync(buildInfo, JSON.stringify({ fileNames: [], fileInfos: [], options: {} }));
        return { status: 0, output: '', files: LIB };
      },
    });
    return fs.existsSync(sharedDir) ? fs.readdirSync(sharedDir).length : 0;
  };
  assert.equal(await shared(false), 1);
  assert.equal(await shared(true), 0);
});
