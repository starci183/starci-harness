// The build outputs a fresh worktree takes over from the machine store (cache/built-store.mts): only when everything the build read is the same.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { buildPackages, builtPackagesOf } from '../cache/built-packages.mjs';
import { runCodegen } from '../cache/codegen.mjs';
import { createFakeSession } from '../cache/fake-session.mjs';
import { machineStore } from '../cache/machine-store.mjs';
import type { CommandRun } from '../cache/steps.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const json = (value: unknown): string => `${JSON.stringify(value)}\n`;

function files(script = 'tsc -p tsconfig.build.json'): Record<string, string> {
  return {
    '.gitignore': 'dist/\n',
    'package.json': json({ name: 'app', workspaces: ['packages/*'] }),
    'package-lock.json': '{}\n',
    'tsconfig.base.json': json({ compilerOptions: { strict: true } }),
    'shared/words.ts': 'export const word = 1;\n',
    'packages/ui/package.json': json({ name: '@app/ui', exports: { '.': './dist/index.js' }, scripts: { build: script } }),
    'packages/ui/tsconfig.build.json': json({ extends: '../../tsconfig.base.json', compilerOptions: { outDir: './dist' }, include: ['src'] }),
    'packages/ui/src/index.ts': "import { word } from '../../../shared/words';\nexport const ui = word;\n",
    'docs/notes.md': 'notes\n',
  };
}

/** A worktree on disk holding `content`, a git repository as a lane is. */
function worktree(t: TestContext, content: Record<string, string>): string {
  const root = mkdtemp(t, 'starci-built-');
  for (const [file, text] of Object.entries(content)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  execFileSync('git', ['init', '-q'], { cwd: root });
  execFileSync('git', ['add', '-A'], { cwd: root });
  install(root, INSTALLED);
  return root;
}

const INSTALLED = { 'node_modules/typescript': { version: '5.9.3', integrity: 'sha-ts' }, 'node_modules/lib': { version: '1.0.0', integrity: 'sha-lib', dependencies: { deep: '1' } }, 'node_modules/deep': { version: '1.0.0', integrity: 'sha-deep' }, 'node_modules/other': { version: '1.0.0', integrity: 'sha-other' } };
/** What npm records after an install. */
function install(root: string, packages: Record<string, object>): void {
  fs.mkdirSync(path.join(root, 'node_modules'), { recursive: true });
  fs.writeFileSync(path.join(root, 'node_modules', '.package-lock.json'), json({ packages }));
}

async function build(root: string, content: Record<string, string>, home: string, extra: { fresh?: boolean; beside?: string } = {}) {
  const built: string[] = [];
  const run: CommandRun = async ({ cwd }) => {
    built.push(path.relative(root, cwd).split(path.sep).join('/'));
    fs.mkdirSync(path.join(cwd, 'dist'), { recursive: true });
    fs.writeFileSync(path.join(cwd, 'dist', 'index.js'), 'export const ui = 1;\n');
    if (extra.beside !== undefined) fs.writeFileSync(path.join(root, extra.beside), 'written by the build\n');
    return { status: 0, stdout: '', stderr: '' };
  };
  const tracked = Object.keys(content).sort();
  const env = { STARCI_CACHE_HOME: home };
  await buildPackages({ session: createFakeSession({ files: content }), repoRoot: root, built: builtPackagesOf(root, tracked), toolCacheDir: path.join(home, 'stamps', path.basename(root)), env, run, store: machineStore(root, env), fresh: extra.fresh });
  return built;
}

const output = (root: string): boolean => fs.existsSync(path.join(root, 'packages/ui/dist/index.js'));

test('another worktree of the same content takes the outputs over and builds nothing', async (t) => {
  const home = mkdtemp(t, 'starci-store-');
  const content = files();
  assert.deepEqual(await build(worktree(t, content), content, home), ['packages/ui']);
  const second = worktree(t, content);
  assert.deepEqual(await build(second, content, home), []);
  assert.ok(output(second));
});

test('a tsc build is taken over when only what it does not read differs, and built again when a source outside the package or its config moved', async (t) => {
  const home = mkdtemp(t, 'starci-store-');
  const content = files();
  await build(worktree(t, content), content, home);
  const unread = { ...content, 'docs/notes.md': 'other notes\n' };
  assert.deepEqual(await build(worktree(t, unread), unread, home), []);
  for (const [file, text] of [['shared/words.ts', 'export const word = 2;\n'], ['tsconfig.base.json', json({ compilerOptions: { strict: false } })], ['packages/ui/src/more.ts', 'export const more = 1;\n'], ] as const) {
    const moved = { ...content, [file]: text };
    assert.deepEqual(await build(worktree(t, moved), moved, home), ['packages/ui'], file);
  }
});

test('a build of any other script is taken over by a tree of the same content alone', async (t) => {
  const home = mkdtemp(t, 'starci-store-');
  const content = files('node build.mjs');
  await build(worktree(t, content), content, home);
  assert.deepEqual(await build(worktree(t, content), content, home), []);
  const moved = { ...content, 'docs/notes.md': 'other notes\n' };
  assert.deepEqual(await build(worktree(t, moved), moved, home), ['packages/ui']);
});

test('a build that wrote beside its package is not kept; --fresh takes nothing over', async (t) => {
  const home = mkdtemp(t, 'starci-store-');
  const content = files('node build.mjs');
  await build(worktree(t, content), content, home, { beside: 'docs/made.md' });
  assert.deepEqual(await build(worktree(t, content), content, home), ['packages/ui']);
  assert.deepEqual(await build(worktree(t, content), content, home, { fresh: true }), ['packages/ui']);
});

test('a config outside the package rebuilds a tsc package in the same worktree too', async (t) => {
  const home = mkdtemp(t, 'starci-store-');
  const content = files();
  const root = worktree(t, content);
  await build(root, content, home);
  assert.deepEqual(await build(root, content, home), []);
  const moved = { ...content, 'tsconfig.base.json': json({ compilerOptions: { strict: false } }) };
  fs.writeFileSync(path.join(root, 'tsconfig.base.json'), moved['tsconfig.base.json']);
  assert.deepEqual(await build(root, moved, home), ['packages/ui']);
});

for (const [kind, script] of [['tsc', 'tsc -p tsconfig.build.json'], ['any other', 'node build.mjs']] as const) {
  test(`a ${kind} build made before npm ci is made again after it: the stamp holds what npm says is installed, not the lockfile alone`, async (t) => {
    const home = mkdtemp(t, 'starci-store-');
    // the raise is merged: the lockfile names 2.0.0 while 1.0.0 is still installed
    const content = { ...files(script), 'package-lock.json': '{"raised":true}\n', 'packages/ui/src/index.ts': "import { x } from 'lib';\nexport const ui = x;\n" };
    const root = worktree(t, content);
    await build(root, content, home);
    assert.deepEqual(await build(root, content, home), []);
    install(root, { ...INSTALLED, 'node_modules/deep': { version: '2.0.0', integrity: 'sha-deep-2' } });
    assert.deepEqual(await build(root, content, home), ['packages/ui'], 'a package the build loads, through another one, changed');
  });
}

test('an install of a package a tsc build does not load leaves its stamp', async (t) => {
  const home = mkdtemp(t, 'starci-store-');
  const content = { ...files(), 'packages/ui/src/index.ts': "import { x } from 'lib';\nexport const ui = x;\n" };
  const root = worktree(t, content);
  await build(root, content, home);
  install(root, { ...INSTALLED, 'node_modules/other': { version: '2.0.0', integrity: 'sha-other-2' } });
  assert.deepEqual(await build(root, content, home), []);
});

test('codegen made before npm ci runs again after it', async (t) => {
  const content = { ...files(), 'package.json': json({ name: 'app', scripts: { codegen: 'node gen.mjs' } }) };
  const root = worktree(t, content);
  let runs = 0;
  const run: CommandRun = async () => { runs += 1; return { status: 0, stdout: '', stderr: '' }; };
  const generate = () => runCodegen({ session: createFakeSession({ files: content }), repoRoot: root, toolCacheDir: path.join(root, '.tool'), env: {}, run });
  await generate();
  await generate();
  assert.equal(runs, 1);
  install(root, { ...INSTALLED, 'node_modules/lib': { version: '2.0.0', integrity: 'sha-lib-2' } });
  await generate();
  assert.equal(runs, 2);
});

/** The worktree's node_modules replaced by a link to another tree's install. */
function linkInstall(t: TestContext, root: string): void {
  const other = mkdtemp(t, 'starci-other-tree-');
  fs.renameSync(path.join(root, 'node_modules'), path.join(other, 'node_modules'));
  fs.symlinkSync(path.join(other, 'node_modules'), path.join(root, 'node_modules'), 'junction');
}

test('a tree whose node_modules is a link to another tree\'s neither shares builds nor keeps a stamp', async (t) => {
  const home = mkdtemp(t, 'starci-store-');
  const content = { ...files(), 'package.json': json({ name: 'app', workspaces: ['packages/*'], scripts: { codegen: 'node gen.mjs' } }) };
  const linked = worktree(t, content);
  linkInstall(t, linked);
  assert.deepEqual(await build(linked, content, home), ['packages/ui']);
  assert.deepEqual(await build(linked, content, home), ['packages/ui'], 'no stamp is kept');
  const own = worktree(t, content);
  assert.deepEqual(await build(own, content, home), ['packages/ui'], 'nothing was stored from the linked tree');
  const after = worktree(t, content);
  linkInstall(t, after);
  assert.deepEqual(await build(after, content, home), ['packages/ui'], 'and it takes nothing over');
  let runs = 0;
  const run: CommandRun = async () => { runs += 1; return { status: 0, stdout: '', stderr: '' }; };
  const generate = () => runCodegen({ session: createFakeSession({ files: content }), repoRoot: linked, toolCacheDir: path.join(linked, '.tool'), env: {}, run });
  await generate();
  await generate();
  assert.equal(runs, 2);
});

test('a chain of TypeScript builds tracks files and installed dependencies of every program', async t => {
  const home = mkdtemp(t, 'starci-store-');
  const second = 'packages/ui/extra/entry.ts';
  const content = {
    ...files('tsc -p tsconfig.build.json && tsc --project tsconfig.extra.json'),
    'packages/ui/tsconfig.extra.json': json({ compilerOptions: { outDir: './extra-dist' }, include: ['extra'] }),
    [second]: "import { x } from 'lib';\nexport const y = x;\n",
  };
  const root = worktree(t, content);
  assert.deepEqual(await build(root, content, home), ['packages/ui']);
  const raised = { ...INSTALLED, 'node_modules/other': { version: '2.0.0', integrity: 'sha-other-2' } };
  install(root, raised);
  assert.deepEqual(await build(root, content, home), [], 'unused tool');
  install(root, { ...raised, 'node_modules/deep': { version: '2.0.0', integrity: 'sha-deep-2' } });
  assert.deepEqual(await build(root, content, home), ['packages/ui'], 'transitive dependency of second program');
  content[second] += 'export const changed = 1;\n';
  fs.writeFileSync(path.join(root, second), content[second]);
  assert.deepEqual(await build(root, content, home), ['packages/ui'], 'second program source');
});

test('a prebuild or postbuild can read another installed tool even around one tsc', async t => {
  for (const hook of ['prebuild', 'postbuild']) {
    const home = mkdtemp(t, 'starci-store-');
    const content = files();
    content['packages/ui/package.json'] = json({ name: '@app/ui', exports: { '.': './dist/index.js' }, scripts: { build: 'tsc -p tsconfig.build.json', [hook]: 'node extra.mjs' } });
    const root = worktree(t, content);
    await build(root, content, home);
    install(root, { ...INSTALLED, 'node_modules/other': { version: '2.0.0', integrity: 'sha-other-2' } });
    assert.deepEqual(await build(root, content, home), ['packages/ui'], hook);
  }
});
