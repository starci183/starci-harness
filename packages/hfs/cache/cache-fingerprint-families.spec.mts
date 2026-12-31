// The fingerprint of the app check cache is judged per family (contexts/work/lane.md): a part invalidates only the families that read it, the
// lockfile counts per tool family by the toolchain it resolves and is no part of any other, and a library bump reaches ESLint only through the files that import
// the library (the records that loaded it carry it themselves: package-closure.mts).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { computeFingerprint, differencesByFamily, familiesOfPart, familyOfFolder, fingerprintDifferences, localReasonOf } from './fingerprint.mjs';
import { lockPackageName, packageDigests, workspaceMemberOf } from './lockfile.mjs';
import { packageOf } from './rule-digest.mjs';
import { buildImportGraph, dirtySetOf, resolveReferences, type ImportGraph, type ImportNode } from './import-graph.mjs';
import { FAMILIES } from './types.mjs';

const node = (hash: string, imports: string[] = [], packages: string[] | undefined = []): ImportNode => ({ hash, imports, declaresGlobals: false, api: hash, open: false, refs: imports, packages });

const lock = (versions: Record<string, string>): string => JSON.stringify({
  lockfileVersion: 3,
  packages: { '': { name: 'demo' }, 'fe': { name: 'fe' }, ...Object.fromEntries(Object.entries(versions).map(([key, version]) => [key, { version, integrity: `sha512-${version}` }])) },
});

function app(t: { after(fn: () => void): void }, versions: Record<string, string>, manifest: object): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-fingerprint-families-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'package-lock.json'), lock(versions));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify(manifest));
  fs.writeFileSync(path.join(root, 'eslint.config.mjs'), 'export default []\n');
  return root;
}

const families = (root: string, before: string): Map<string, string[]> => {
  const tracked = ['package.json', 'package-lock.json', 'eslint.config.mjs'];
  const hfsDir = path.join(root, 'node_modules', '@starci', 'hfs');
  const first = computeFingerprint({ root: before, tracked, hfsDir });
  const second = computeFingerprint({ root, tracked, hfsDir });
  return differencesByFamily(fingerprintDifferences(first.parts, second.parts));
};

test('every part names the families that read it, and nothing else is invalidated by it', () => {
  assert.deepEqual(familiesOfPart('cache-format'), FAMILIES);
  assert.deepEqual(familiesOfPart('cache-format:types'), ['types']);
  assert.deepEqual(familiesOfPart('cache-format:test'), ['test']);
  assert.deepEqual(familiesOfPart('hfs'), ['sonar']);
  assert.deepEqual(familiesOfPart('pkg:@starci/hfs'), ['sonar']);
  assert.deepEqual(familiesOfPart('node'), ['lint', 'test', 'sonar']);
  assert.deepEqual(familiesOfPart('pkg:@starci/auth'), [], 'a library is no toolchain');
  for (const canon of ['eslint-canon-be', 'eslint-canon-fe', 'eslint-grammar', 'stylelint-canon']) assert.deepEqual(familiesOfPart(`pkg:@starci/${canon}`), ['sonar'], `${canon}: the lint's records hold it`);
  assert.deepEqual(familiesOfPart('judge:lint'), ['lint']);
  assert.deepEqual(familiesOfPart('pkg:@starci/prettier-config'), [], 'the options of every formatted file hold what it resolves to');
  assert.deepEqual(familiesOfPart('pkg:@starci/jest-preset'), ['sonar'], 'every spec key holds the content of its install');
  assert.deepEqual(familiesOfPart('lock:lint'), ['lint', 'sonar']);
  assert.deepEqual(familiesOfPart('lock:test'), ['test', 'sonar']);
  assert.deepEqual(familiesOfPart('lock:format'), []);
  assert.deepEqual(familiesOfPart('lock:unknown'), []);
  assert.deepEqual(familiesOfPart('shape:fe/package.json'), ['types', 'test', 'sonar']);
  assert.deepEqual(familiesOfPart('scripts:fe/package.json'), ['sonar']);
  assert.deepEqual(familiesOfPart('file:hfs.json'), ['sonar']);
  assert.deepEqual(familiesOfPart('file:be/tsconfig.build.json'), ['sonar']);
  assert.deepEqual(familiesOfPart('file:fe/eslint.config.mjs'), ['lint', 'sonar']);
  assert.deepEqual(familiesOfPart('file:fe/stylelint.config.mjs'), ['lint', 'sonar']);
  assert.deepEqual(familiesOfPart('file:be/jest.config.js'), ['sonar']);
  assert.deepEqual(familiesOfPart('file:.prettierrc.json'), []);
  assert.deepEqual(familiesOfPart('file:prettier.config.mjs'), []);
  assert.deepEqual(familiesOfPart('file:.editorconfig'), []);
  assert.deepEqual(familiesOfPart('file:codecov.yml'), ['sonar']);
  assert.deepEqual(familiesOfPart('file:sonar-project.properties'), ['sonar']);
  assert.deepEqual(familiesOfPart('unknown-part'), FAMILIES, 'a part no family claims invalidates all of them');
});

test('changing or deleting a project ESLint rule or manifest invalidates cached lint without including project programs', (t) => {
  const root = app(t, {}, {});
  const files = ['ext/manifest.json', 'ext/rules/eslint/check.mts', 'ext/rules/project/check.mts'];
  for (const file of files) {
    fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), 'one');
  }
  const parts = (tracked = files) => computeFingerprint({ root, tracked }).parts;
  const before = parts();
  assert.ok(!before.some(({ name }) => name === 'file:ext/rules/project/check.mts'));
  for (const file of files.slice(0, 2)) {
    fs.writeFileSync(path.join(root, file), 'two');
    assert.deepEqual([...differencesByFamily(fingerprintDifferences(before, parts())).keys()].sort(), ['lint', 'sonar']);
    fs.writeFileSync(path.join(root, file), 'one');
    assert.ok(differencesByFamily(fingerprintDifferences(before, parts(files.filter((name) => name !== file)))).has('lint'));
  }
});

test('a cache folder belongs to the family that writes it', () => {
  assert.equal(familyOfFolder('check/hfs'), 'hfs');
  assert.equal(familyOfFolder('check/secrets'), null, 'the secrets scan keeps no record');
  assert.equal(familyOfFolder('check/format'), null, 'the format check keeps no record');
  assert.equal(familyOfFolder('check/build'), null, 'a folder of a family that is gone');
  assert.equal(familyOfFolder('check/other'), null);
  assert.equal(familyOfFolder('lint/be'), 'lint');
  assert.equal(familyOfFolder('test-coverage'), 'test');
  assert.equal(familyOfFolder('sonar-baseline'), 'sonar');
  assert.equal(familyOfFolder('codecov-baseline'), 'sonar');
  assert.equal(familyOfFolder('elsewhere'), null);
});

test('a lock path names its installed package, and a package digest covers each of its installs', () => {
  assert.equal(lockPackageName('node_modules/eslint'), 'eslint');
  assert.equal(lockPackageName('fe/node_modules/@s/y/node_modules/z'), 'z');
  assert.equal(lockPackageName('fe'), null);
  const digests = packageDigests({ 'node_modules/x': { version: '1' }, 'fe/node_modules/x': { version: '2', resolved: 'r' }, '': {} });
  assert.deepEqual([...digests.keys()], ['x']);
  assert.notEqual(digests.get('x'), packageDigests({ 'node_modules/x': { version: '1' } }).get('x'));
});

test('a library bump leaves the lint fingerprint as it was; a toolchain bump makes lint full; a dependency version is no manifest change outside the hfs-run families', (t) => {
  const base = app(t, { 'node_modules/@starci/auth': '0.3.0', 'node_modules/eslint': '10.0.0' }, { name: 'demo', dependencies: { '@starci/auth': '0.3.0' } });
  const library = app(t, { 'node_modules/@starci/auth': '0.4.0', 'node_modules/eslint': '10.0.0' }, { name: 'demo', dependencies: { '@starci/auth': '0.4.0' } });
  const byLibrary = families(library, base);
  assert.equal(byLibrary.has('lint'), false, 'an @starci/auth bump never cold-starts ESLint');
  assert.equal(byLibrary.has('format'), false);
  assert.deepEqual([...byLibrary.keys()], [], 'no family: the records that loaded the library carry it in their own key');
  const toolchain = app(t, { 'node_modules/@starci/auth': '0.3.0', 'node_modules/eslint': '10.1.0' }, { name: 'demo', dependencies: { '@starci/auth': '0.3.0' } });
  assert.deepEqual(families(toolchain, base).get('lint'), ['lock:lint']);
  const workspaces = app(t, { 'node_modules/@starci/auth': '0.3.0', 'node_modules/eslint': '10.0.0' }, { name: 'demo', workspaces: ['packages/*'], dependencies: { '@starci/auth': '0.3.0' } });
  assert.deepEqual(families(workspaces, base).get('test'), ['shape:package.json'], 'a manifest whose shape changed reaches the families that read it');
  assert.equal(families(workspaces, base).has('lint'), false, 'the lint holds what each manifest says');
});

test('a package name is the scope and name of a bare specifier', () => {
  assert.equal(packageOf('@starci/auth/server'), '@starci/auth');
  assert.equal(packageOf('lodash/fp'), 'lodash');
  assert.equal(packageOf('react'), 'react');
});

test('a workspace alias resolves through the importing project even with stale declarations in the install', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-graph-workspace-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const caller = 'apps/web/src/call.ts', source = 'packages/shared/src/index.ts';
  const write = (file: string, text: string): void => {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  };
  write('tsconfig.json', JSON.stringify({ compilerOptions: { moduleResolution: 'node' } }));
  write('apps/web/tsconfig.json', JSON.stringify({ extends: '../../tsconfig.json', compilerOptions: { paths: { '@s/shared': ['../../packages/shared/src/index.ts'] } } }));
  write('node_modules/@s/shared/index.d.ts', 'export declare const save: () => void;');
  write(caller, "import { save } from '@s/shared'; export const run = (): void => { save(); };");
  write(source, 'export const save = (): void => {};');
  const readText = (file: string): string | null => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const host = { ts, sideRoot: root, readText, fileExists: fs.existsSync, hashOf: (file: string) => readText(path.join(root, file)) };
  const first = buildImportGraph(host, [caller, source], null).graph;
  assert.deepEqual(first.get(caller)?.imports, [source]);
  assert.deepEqual(first.get(caller)?.packages, ['@s/shared save'], 'a project may still read the installed declaration');
  write(source, 'export const save = (): void | Promise<void> => {};');
  const changed = buildImportGraph(host, [caller, source], first).graph;
  assert.ok(dirtySetOf(first, changed).dirty.has(caller));
  assert.equal(dirtySetOf(changed, changed).dirty.size, 0);
});

test('an excluded inner config cannot hide an intermediate or side alias', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-graph-fallback-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const caller = 'apps/web/src/call.ts';
  const targets = ['root.ts', 'parent.ts', 'inner.ts'];
  for (const [i, folder] of ['', 'apps', 'apps/web'].entries()) {
    fs.mkdirSync(path.join(root, folder), { recursive: true });
    const target = '../'.repeat(i) + String(targets[i]);
    fs.writeFileSync(path.join(root, folder, 'tsconfig.json'), JSON.stringify({
      compilerOptions: { paths: { '@s/shared': [target] }, moduleResolution: 'node' },
      include: i === 2 ? ['unrelated/**/*'] : ['**/*'],
    }));
    fs.writeFileSync(path.join(root, String(targets[i])), 'export const save = (): void => {};');
  }
  fs.mkdirSync(path.dirname(path.join(root, caller)));
  fs.writeFileSync(path.join(root, caller), "export { save } from '@s/shared';");
  const readText = (file: string): string | null => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const host = { ts, sideRoot: root, readText, fileExists: fs.existsSync, hashOf: (file: string) => readText(path.join(root, file)) };
  const first = buildImportGraph(host, [caller, ...targets], null).graph;
  assert.deepEqual(first.get(caller)?.imports, [...targets].sort());
  assert.deepEqual(first.get(caller)?.refs, [...targets].sort());
  for (const target of targets) {
    fs.writeFileSync(path.join(root, target), 'export const save = (): void | Promise<void> => {};');
    const after = buildImportGraph(host, [caller, ...targets], first).graph;
    assert.ok(dirtySetOf(first, after).dirty.has(caller), target);
    fs.writeFileSync(path.join(root, target), 'export const save = (): void => {};');
  }
});

test('a referenced leaf config supplies a workspace alias even behind a cyclic solution', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-graph-references-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'web'));
  fs.writeFileSync(path.join(root, 'tsconfig.json'), JSON.stringify({ files: [], references: [{ path: './web' }] }));
  fs.writeFileSync(path.join(root, 'web/tsconfig.json'), JSON.stringify({ files: [], references: [{ path: './tsconfig.app.json' }] }));
  fs.writeFileSync(path.join(root, 'web/tsconfig.app.json'), JSON.stringify({
    references: [{ path: '../tsconfig.json' }],
    compilerOptions: { moduleResolution: 'node', paths: { '@s/shared': ['../shared.ts'] } },
  }));
  fs.writeFileSync(path.join(root, 'web/call.ts'), "export { save } from '@s/shared';");
  fs.writeFileSync(path.join(root, 'shared.ts'), 'export const save = (): void => {};');
  const readText = (file: string): string | null => fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null;
  const host = { ts, sideRoot: root, readText, fileExists: fs.existsSync, hashOf: (file: string) => readText(path.join(root, file)) };
  const first = buildImportGraph(host, ['web/call.ts', 'shared.ts'], null).graph;
  assert.deepEqual(first.get('web/call.ts')?.imports, ['shared.ts']);
  assert.deepEqual(first.get('web/call.ts')?.refs, ['shared.ts']);
});

test('the graph records what a file takes of the modules of packages, by the module and the name, one nothing is installed for too, never a relative one or one of the runtime', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-graph-packages-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'node_modules', '@s', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', '@s', 'lib', 'package.json'), JSON.stringify({ name: '@s/lib', types: 'index.d.ts' }));
  fs.writeFileSync(path.join(root, 'node_modules', '@s', 'lib', 'index.d.ts'), 'export declare const lib: number;\n');
  fs.writeFileSync(path.join(root, 'b.ts'), 'export const b = 1;\n');
  const host = { ts, sideRoot: root, readText: (file: string) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null), fileExists: (file: string) => fs.existsSync(file), hashOf: () => 'h' };
  const found = resolveReferences(host, { moduleResolution: ts.ModuleResolutionKind.Node10 }, 'a.ts', "import { lib } from '@s/lib';\nimport { b } from './b';\nimport { gone } from 'missing/part';\nimport fs from 'node:fs';\n");
  assert.deepEqual(found, { imports: ['b.ts'], packages: ['@s/lib lib', 'missing/part gone'], hidden: [], named: [] });
});

test('a changed package dirties the files that import it and, through their surface, their importers; an unchanged one dirties nothing', () => {
  const before: ImportGraph = new Map([['a', node('a', ['b'])], ['b', node('b', [], ['@s/lib'])], ['c', node('c', [], ['other'])], ['d', node('d')]]);
  const after: ImportGraph = new Map(before);
  assert.deepEqual([...dirtySetOf(before, after).dirty], []);
  assert.deepEqual([...dirtySetOf(before, after, new Set(['@s/lib'])).dirty].sort(), ['a', 'b']);
  const unknown: ImportGraph = new Map([...after, ['d', { ...node('d'), packages: undefined }]]);
  assert.ok(dirtySetOf(before, unknown, new Set(['@s/lib'])).dirty.has('d'), 'a record that never listed its packages is judged again');
});

type Install = { version: string; dependencies?: Record<string, string> };

/** An app whose lock holds `installs` (by lock path), whose root manifest declares `rootDeps` and whose `be/package.json` declares `beDeps`. */
function workspaces(t: { after(fn: () => void): void }, installs: Record<string, Install>, rootDeps: Record<string, string>, beDeps: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-fingerprint-reach-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const packages = { '': { name: 'demo' }, be: { name: 'be' }, ...Object.fromEntries(Object.entries(installs).map(([key, install]) => [key, { ...install, integrity: `sha512-${install.version}` }])) };
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages }));
  fs.writeFileSync(path.join(root, 'package.json'), JSON.stringify({ name: 'demo', workspaces: ['be'], devDependencies: rootDeps }));
  fs.mkdirSync(path.join(root, 'be'));
  fs.writeFileSync(path.join(root, 'be', 'package.json'), JSON.stringify({ name: 'be', dependencies: beDeps }));
  return root;
}

const differing = (after: string, before: string): Map<string, string[]> => {
  const tracked = ['package.json', 'be/package.json', 'package-lock.json'];
  const hfsDir = path.join(after, 'node_modules', '@starci', 'hfs');
  return differencesByFamily(fingerprintDifferences(computeFingerprint({ root: before, tracked, hfsDir }).parts, computeFingerprint({ root: after, tracked, hfsDir }).parts));
};

const TOOLS = { '@starci/hfs': '6.0.1', 'starci-harness': '1.1.0-alpha.82', eslint: '10.0.0', prettier: '3.6.0', stylelint: '17.0.0', '@starci/eslint-canon-be': '3.19.3' };
const installsOf = (tools: Record<string, string>, extra: Record<string, Install> = {}): Record<string, Install> => ({
  ...Object.fromEntries(Object.entries(tools).map(([name, version]) => [`node_modules/${name}`, { version }])),
  'node_modules/typescript': { version: '5.9.0' },
  'node_modules/jest': { version: '30.0.0' },
  ...extra,
});

test('a bump of the harness packages re-runs the screen audit and the lint, and neither types, test nor format; the structure and secrets steps key on their own code', (t) => {
  const base = workspaces(t, installsOf(TOOLS), TOOLS);
  const bumped = { ...TOOLS, '@starci/hfs': '6.0.2', 'starci-harness': '1.1.0-alpha.83' };
  const byFamily = differing(workspaces(t, installsOf(bumped), bumped), base);
  assert.deepEqual([...byFamily.keys()], [], 'the installed versions are no part: the hfs that runs is (hfsDir), and a dependency version is no manifest shape');
  const hfsRun = differencesByFamily(fingerprintDifferences(
    computeFingerprint({ root: base, tracked: [], hfsDir: hfsAt(t, '6.0.1') }).parts,
    computeFingerprint({ root: base, tracked: [], hfsDir: hfsAt(t, '6.0.2') }).parts,
  ));
  assert.deepEqual([...hfsRun.keys()].sort(), ['lint', 'sonar'], 'a new hfs re-runs the lint whose canons load it, and no unit spec or program');
});

test('a tool bump re-runs the families whose toolchain it is', (t) => {
  const base = workspaces(t, installsOf(TOOLS), TOOLS);
  const eslintBump = { ...TOOLS, eslint: '10.1.0' };
  const eslint = differing(workspaces(t, installsOf(eslintBump), eslintBump), base);
  assert.deepEqual([...eslint.keys()].sort(), ['lint', 'sonar']);
  assert.deepEqual(eslint.get('lint'), ['lock:lint']);
  const prettierBump = { ...TOOLS, prettier: '3.7.0' };
  assert.deepEqual([...differing(workspaces(t, installsOf(prettierBump), prettierBump), base).keys()], [], 'every formatted file holds the content of the Prettier that judged it');
});

test('the test runner, its transform and the compiler re-run every spec; a library a spec loads is no part', (t) => {
  const base = workspaces(t, installsOf(TOOLS, { 'node_modules/lib': { version: '1.0.0' } }), TOOLS, { lib: '1.0.0' });
  const library = differing(workspaces(t, installsOf(TOOLS, { 'node_modules/lib': { version: '1.1.0' } }), TOOLS, { lib: '1.1.0' }), base);
  assert.deepEqual([...library.keys()], []);
  const jest = differing(workspaces(t, { ...installsOf(TOOLS, { 'node_modules/lib': { version: '1.0.0' } }), 'node_modules/jest': { version: '30.1.0' } }, TOOLS, { lib: '1.0.0' }), base);
  assert.deepEqual(jest.get('test'), ['lock:test']);
  assert.equal(jest.has('types'), false, 'a program reads its compiler through its own record, never through Jest');
  const typescript = differing(workspaces(t, { ...installsOf(TOOLS, { 'node_modules/lib': { version: '1.0.0' } }), 'node_modules/typescript': { version: '5.9.1' } }, TOOLS, { lib: '1.0.0' }), base);
  assert.deepEqual(typescript.get('test'), ['lock:test'], 'ts-jest compiles every spec with it');
  assert.deepEqual(typescript.get('lint'), ['lock:lint']);
  assert.equal(typescript.has('types'), false, 'each program lists the TypeScript lib it read: its own record moves');
});

test('a Node major can change lint configuration and unit results; the Jest config of the back end is in every spec key, one elsewhere re-runs every spec', (t) => {
  const root = workspaces(t, installsOf(TOOLS), TOOLS);
  const hfsDir = path.join(root, 'node_modules', '@starci', 'hfs');
  const on = (nodeVersion: string, tracked: string[] = []) => computeFingerprint({ root, tracked, hfsDir, nodeVersion }).parts;
  assert.deepEqual(differencesByFamily(fingerprintDifferences(on('24.1.0'), on('24.9.0'))).size, 0, 'a minor of Node is no part');
  assert.deepEqual([...differencesByFamily(fingerprintDifferences(on('24.1.0'), on('26.0.0'))).keys()].sort(), ['lint', 'sonar', 'test']);
  fs.writeFileSync(path.join(root, 'be', 'jest.config.js'), 'module.exports = {};\n');
  const before = on('24.1.0', ['be/jest.config.js']);
  fs.writeFileSync(path.join(root, 'be', 'jest.config.js'), 'module.exports = { clearMocks: true };\n');
  assert.deepEqual([...differencesByFamily(fingerprintDifferences(before, on('24.1.0', ['be/jest.config.js']))).keys()].sort(), ['sonar'], 'the closure of every spec holds it');
  fs.writeFileSync(path.join(root, 'jest.config.js'), 'module.exports = {};\n');
  const outside = on('24.1.0', ['jest.config.js']);
  fs.writeFileSync(path.join(root, 'jest.config.js'), 'module.exports = { clearMocks: true };\n');
  assert.deepEqual([...differencesByFamily(fingerprintDifferences(outside, on('24.1.0', ['jest.config.js']))).keys()].sort(), ['sonar', 'test']);
});

test('the families a part still voids read hfs.json, never the manifests by content', (t) => {
  const base = workspaces(t, installsOf(TOOLS), TOOLS, { lib: '1.0.0' });
  const tracked = ['package.json', 'be/package.json', 'hfs.json', 'turbo.json', '.gitignore'];
  const hfsDir = path.join(base, 'node_modules', '@starci', 'hfs');
  fs.writeFileSync(path.join(base, 'hfs.json'), JSON.stringify({}));
  fs.writeFileSync(path.join(base, 'turbo.json'), '{}');
  fs.writeFileSync(path.join(base, '.gitignore'), 'node_modules\n');
  const before = computeFingerprint({ root: base, tracked, hfsDir }).parts;
  fs.writeFileSync(path.join(base, 'turbo.json'), '{"tasks":{}}');
  fs.writeFileSync(path.join(base, '.gitignore'), 'node_modules\ndist\n');
  fs.writeFileSync(path.join(base, 'be', 'package.json'), JSON.stringify({ name: 'be', dependencies: { lib: '2.0.0' } }));
  assert.deepEqual([...differencesByFamily(fingerprintDifferences(before, computeFingerprint({ root: base, tracked, hfsDir }).parts)).keys()], [], 'turbo.json and .gitignore are read by the rules that run every run, a dependency version by no family');
  fs.writeFileSync(path.join(base, 'hfs.json'), JSON.stringify({ kind: 'app' }));
  assert.deepEqual([...differencesByFamily(fingerprintDifferences(before, computeFingerprint({ root: base, tracked, hfsDir }).parts)).keys()].sort(), ['sonar'], 'the steps that keep their own key, and the lint, record the declaration themselves');
});

/** An installed @starci/hfs at `version` (its folder under a node_modules, so the fingerprint stays portable). */
function hfsAt(t: { after(fn: () => void): void }, version: string): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-fingerprint-hfs-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const dir = path.join(root, 'node_modules', '@starci', 'hfs');
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, 'package.json'), JSON.stringify({ name: '@starci/hfs', version }));
  return dir;
}

test('a @starci package resolved from a registry on this machine, linked, or without integrity has no portable fingerprint; a published install has', () => {
  const published = { version: '1.0.0', integrity: 'sha512-a', resolved: 'https://registry.npmjs.org/@starci/x/-/x-1.0.0.tgz' };
  assert.equal(localReasonOf('x', published, false), null);
  assert.match(localReasonOf('x', { ...published, resolved: 'http://127.0.0.1:4873/@starci/x/-/x-1.0.1-local.1.tgz' }, false) ?? '', /installed from a registry on this machine and carries no source digest \(starci npm install-local\)/u);
  assert.match(localReasonOf('x', { ...published, resolved: 'http://localhost:4873/x.tgz' }, false) ?? '', /registry on this machine/u);
  assert.match(localReasonOf('x', published, true) ?? '', /linked or copied from a local folder/u);
  assert.match(localReasonOf('x', { version: '1.0.0' }, false) ?? '', /no recorded integrity/u);
  assert.equal(localReasonOf('x', { ...published, resolved: 'http://127.0.0.1:4873/@starci/x/-/x-1.0.1-local.1.tgz' }, false, 'f'.repeat(64)), null, 'a build that carries a source digest is portable from any registry');
  assert.match(localReasonOf('x', published, true, 'f'.repeat(64)) ?? '', /linked or copied from a local folder/u, 'a linked folder is judged by its files, whatever its manifest says');
});

test('an in-repo workspace member under @starci is portable, private or not; a link outside the repo is not', (t) => {
  const lock = { '': {}, 'packages/nivoos-sdk': { version: '0.1.0' }, 'node_modules/@starci/nivoos-sdk': { link: true, resolved: 'packages/nivoos-sdk' } };
  assert.equal(workspaceMemberOf(lock['node_modules/@starci/nivoos-sdk'], lock), 'packages/nivoos-sdk');
  for (const resolved of ['../sibling/sdk', 'D:/elsewhere/sdk', '/abs/sdk', 'file:../sdk', 'packages/missing', 'node_modules/x']) {
    assert.equal(workspaceMemberOf({ link: true, resolved }, lock), null, resolved);
  }
  assert.equal(workspaceMemberOf({ version: '1.0.0', integrity: 'sha512-x' }, lock), null);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-fingerprint-workspace-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'packages', 'nivoos-sdk'), { recursive: true });
  fs.writeFileSync(path.join(root, 'packages', 'nivoos-sdk', 'package.json'), JSON.stringify({ name: '@starci/nivoos-sdk', version: '0.1.0' }));
  fs.mkdirSync(path.join(root, 'node_modules', '@starci', 'nivoos-sdk'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', '@starci', 'nivoos-sdk', 'package.json'), JSON.stringify({ name: '@starci/nivoos-sdk', version: '0.1.0' }));
  fs.writeFileSync(path.join(root, 'package-lock.json'), JSON.stringify({ lockfileVersion: 3, packages: lock }));
  const fingerprint = computeFingerprint({ root, tracked: [] });
  assert.ok(!fingerprint.localReasons.some((reason) => reason.includes('nivoos-sdk')), fingerprint.localReasons.join('; '));
  assert.ok(fingerprint.parts.some((part) => part.name === 'pkg:@starci/nivoos-sdk'));
});

test('a raised version in a manifest, its own, a dependency or an override, leaves its shape; a removed name does not', (t) => {
  const lockfile = { 'node_modules/react': '19.0.0' };
  const manifest = { name: 'demo', version: '1.0.0', dependencies: { react: '19.0.0' }, overrides: { react: { scheduler: '0.1.0' } } };
  const before = app(t, lockfile, manifest);
  const raised = app(t, lockfile, { ...manifest, version: '1.0.1', dependencies: { react: '19.0.1' }, overrides: { react: { scheduler: '0.2.0' } } });
  assert.deepEqual([...families(raised, before)], []);
  const noted = app(t, lockfile, { ...manifest, description: 'x', '//overrides': 'why' });
  assert.deepEqual([...families(noted, before)], []);
  const removed = app(t, lockfile, { ...manifest, overrides: {} });
  assert.ok(families(removed, before).has('test'));
});
