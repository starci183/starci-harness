// contexts/lane/cache/install-layout.yaml: what a run leaves in its record follows from the commit and the lockfile. How npm laid the packages out below the root, what a tool keeps
// in an emptied `node_modules`, a build that ran before and the platform change no byte of it; a package that really changed or appeared moves the key.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createFakeSession } from './fake-session.mjs';
import { git } from './git.mjs';
import { installElsewhere } from './install-record.mjs';
import { readsOfPaths } from './package-closure.mjs';
import { packagesIn } from './packages-in.mjs';
import { silentProgress } from './progress.mjs';
import { keyOfMarks, withRecording } from './recorded-reads.mjs';
import { createDiskSession } from './session.mjs';
import { resolutionMatches, type Resolution } from './tsc-resolution.mjs';
import { createTscRunner } from './types-family.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';

type Files = Readonly<Record<string, string>>;
type Lock = Readonly<Record<string, object>>;

const json = (value: unknown): string => JSON.stringify(value);
const TYPESCRIPT = path.dirname(createRequire(import.meta.url).resolve('typescript/package.json'));

const LOCK: Lock = {
  '': {},
  'node_modules/dep': { version: '1.0.0', integrity: 'sha512-dep1' },
  'node_modules/@far/away': { version: '1.0.0', integrity: 'sha512-away1' },
  'node_modules/@starci/kit': { version: '1.0.0', integrity: 'sha512-kit1' },
  'node_modules/@app/shared': { link: true, resolved: 'packages/shared' },
  'packages/shared': { name: '@app/shared' },
  'node_modules/native': { version: '1.0.0', integrity: 'sha512-native1', optionalDependencies: { 'native-linux': '1.0.0', 'native-win32': '1.0.0' } },
  'node_modules/native-linux': { version: '1.0.0', integrity: 'sha512-linux1', optional: true, os: ['linux'] },
  'node_modules/native-win32': { version: '1.0.0', integrity: 'sha512-win1', optional: true, os: ['win32'] },
};
const locked = (packages: Lock): Files => ({ 'package-lock.json': json({ lockfileVersion: 3, packages }) });

const WEB = 'fe/apps/web';
/** The program of a side, as the machine builds it: every import resolved by the compiler, one of them to nothing. */
const RUN = `import { createRequire } from 'node:module';
import fs from 'node:fs';
const ts = createRequire(${json(import.meta.url)})('typescript');
const options = { module: ts.ModuleKind.ESNext, moduleResolution: ts.ModuleResolutionKind.Bundler, noEmit: true };
ts.createProgram(['${WEB}/src/a.ts'], options).getSemanticDiagnostics();
for (const name of fs.readdirSync('${WEB}')) if (name !== 'node_modules') fs.statSync('${WEB}/' + name);
fs.existsSync('${WEB}/next-env.d.ts');
`;
const TRACKED: Files = {
  'run.mjs': RUN,
  '.gitignore': 'node_modules/\ndist/\nnext-env.d.ts\n',
  'package.json': json({ name: 'app', private: true, workspaces: ['packages/*'] }),
  ...locked(LOCK),
  'packages/shared/package.json': json({ name: '@app/shared', types: './src/index.ts' }),
  'packages/shared/src/index.ts': 'export const shared = 1;\n',
  [`${WEB}/tsconfig.json`]: json({ compilerOptions: { strict: true, module: 'esnext', moduleResolution: 'bundler', noEmit: true }, include: ['src'] }),
  [`${WEB}/src/a.ts`]: "import { dep } from 'dep';\nimport { away } from '@far/away';\nimport { kit } from '@starci/kit';\nimport { shared } from '@app/shared';\n// @ts-expect-error this one is not installed\nimport { gone } from 'gone';\nexport const all = [dep, away, kit, shared, gone];\n",
};
const packed = (name: string, value: string): Files => ({
  [`node_modules/${name}/package.json`]: json({ name, version: '1.0.0', types: './index.d.ts' }),
  [`node_modules/${name}/index.d.ts`]: `export declare const ${value}: number;\n`,
});
const INSTALLED: Files = { ...packed('dep', 'dep'), ...packed('@far/away', 'away'), ...packed('@starci/kit', 'kit') };

/** What a worktree may hold beside the commit and the packages of its lockfile. */
const LAYOUTS: Readonly<Record<string, Files>> = {
  'a hoisted install': {},
  'a nested install npm emptied': { [`${WEB}/node_modules/@starci/`]: '', 'fe/node_modules/': '' },
  'a nested install a tool keeps its state in': { [`${WEB}/node_modules/.cache/tool/package.json`]: '{}', [`${WEB}/node_modules/.bin/dep`]: '', 'packages/shared/node_modules/.vite/deps/package.json': '{}' },
  'a build that ran before': { [`${WEB}/dist/a.js`]: 'export {};\n', [`${WEB}/dist/index.d.ts`]: 'export {};\n', [`${WEB}/next-env.d.ts`]: 'export {};\n', [`${WEB}/node_modules/.cache/build/state.json`]: '{}' },
};

function write(root: string, files: Files): void {
  for (const [file, text] of Object.entries(files)) {
    if (file.endsWith('/')) { fs.mkdirSync(path.join(root, file), { recursive: true }); continue; }
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
}

/** A worktree of the commit with its packages installed. */
function worktree(t: TestContext, layout: Files = {}): string {
  const root = fs.realpathSync(mkdtemp(t, 'starci-layout-'));
  write(root, { ...TRACKED, ...INSTALLED, ...layout });
  fs.mkdirSync(path.join(root, 'node_modules/@app'), { recursive: true });
  fs.symlinkSync(path.join(root, 'packages/shared'), path.join(root, 'node_modules/@app/shared'), 'junction');
  git(root, ['init', '-q']);
  git(root, ['add', '-A']);
  return root;
}

const sessionOf = (root: string, tracked: Files = TRACKED) => createFakeSession({ root, files: { ...tracked } });

/** What a run of `run.mjs` read, as its record holds it. */
function marksIn(root: string, tracked: Files = TRACKED): Promise<readonly string[]> {
  return withRecording(async (recording) => {
    const ran = spawnSync(process.execPath, ['run.mjs'], { cwd: root, env: recording.env(process.env, path.join(root, 'run.mjs')), encoding: 'utf8' });
    assert.equal(ran.status, 0, ran.stderr);
    const reads = recording.reads(sessionOf(root, tracked), {});
    assert.ok('marks' in reads, json(reads));
    return reads.marks;
  });
}

test('the reads of a run and their key are the same bytes in every layout of one install', { timeout: 300_000 }, async (t) => {
  const first = worktree(t), marks = await marksIn(first), key = keyOfMarks(sessionOf(first), 'base', marks);
  for (const wanted of ['package\tdep', 'package\t@far/away', 'package\tgone', 'installs\t@starci/kit', 'installs\t@app/shared']) assert.ok(marks.includes(wanted), `${wanted} in ${marks.join(' | ')}`);
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    const root = worktree(t, layout);
    assert.deepEqual(await marksIn(root), marks, name);
    assert.equal(keyOfMarks(sessionOf(root), 'base', marks), key, name);
  }
});

test('a package that changed, or that appeared where no folder was, moves the key of a run that found none there', { timeout: 300_000 }, async (t) => {
  const root = worktree(t), marks = await marksIn(root), before = keyOfMarks(sessionOf(root), 'base', marks);
  const after = (lock: Lock, installed: Files = {}): string => {
    const now = worktree(t, { ...locked(lock), ...installed });
    return keyOfMarks(sessionOf(now, { ...TRACKED, ...locked(lock) }), 'base', marks);
  };
  assert.equal(after(LOCK), before);
  assert.equal(after({ ...LOCK, 'node_modules/other': { version: '1.0.0', integrity: 'sha512-other1' } }), before, 'a package the run never asked for');
  const nested = `${WEB}/node_modules`;
  for (const [why, lock, installed] of [
    ['a raised package', { ...LOCK, 'node_modules/dep': { version: '2.0.0', integrity: 'sha512-dep2' } }, {}],
    ['another content under one version', { ...LOCK, 'node_modules/dep': { version: '1.0.0', integrity: 'sha512-dep3' } }, {}],
    ['a second install below the root', { ...LOCK, [`${nested}/dep`]: { version: '2.0.0', integrity: 'sha512-dep2' } }, {}],
    ['a second install of a package of ours', { ...LOCK, [`${nested}/@starci/kit`]: { version: '2.0.0', integrity: 'sha512-kit2' } }, { [`${nested}/@starci/kit/package.json`]: '{}' }],
    ['the types of a package that has its own', { ...LOCK, [`${nested}/@types/dep`]: { version: '1.0.0', integrity: 'sha512-types' } }, {}],
    ['a package the lockfile does not name', LOCK, { [`${nested}/dep/package.json`]: '{}' }],
    ['a declaration put beside the packages', LOCK, { [`${nested}/dep.d.ts`]: 'export {};\n' }],
    ['the package that was missing', { ...LOCK, 'node_modules/gone': { version: '1.0.0', integrity: 'sha512-gone' } }, {}],
    ['other declarations of a package of ours', LOCK, { 'node_modules/@starci/kit/index.d.ts': 'export declare const kit: string;\n' }],
  ] as const) assert.notEqual(after(lock, installed), before, why);
});

test('the paths the compiler tried are the same in every layout, and hold in all of them', { timeout: 300_000 }, async (t) => {
  const resolutionIn = async (root: string): Promise<Resolution> => {
    const run = createTscRunner({ appRoot: root, typescriptFrom: path.join(TYPESCRIPT, 'package.json'), execute: nativeTestNode });
    const outcome = await run({ name: WEB, tsconfig: `${WEB}/tsconfig.json` }, path.join(root, 'node_modules', '.tool-cache', 'web.tsbuildinfo'), true);
    assert.equal(outcome.status, 0, outcome.output);
    assert.ok(outcome.resolution);
    return outcome.resolution;
  };
  const first = worktree(t), tried = await resolutionIn(first);
  assert.equal(tried[`${WEB}/node_modules/`], 'missing');
  for (const [name, layout] of Object.entries(LAYOUTS)) {
    const root = worktree(t, layout);
    assert.ok(resolutionMatches(root, tried), name);
    assert.equal(json(await resolutionIn(root)), json(tried), name);
  }
  assert.ok(!resolutionMatches(worktree(t, { [`${WEB}/node_modules/dep/package.json`]: '{}' }), tried), 'a package that appeared below the root');
});

test('an install that is a link into another tree leaves no record, so its paths stand in none', (t) => {
  const root = worktree(t);
  fs.rmSync(path.join(root, 'node_modules'), { recursive: true, force: true });
  fs.symlinkSync(path.join(worktree(t), 'node_modules'), path.join(root, 'node_modules'), 'junction');
  const elsewhere = installElsewhere(root);
  assert.notEqual(elsewhere, null);
  const session = createDiskSession({ root, tracked: Object.keys(TRACKED), env: {}, progress: silentProgress, journalRoot: false, bypass: elsewhere !== null });
  session.replace('check/format', [{ path: 'run.mjs', step: 'prettier', hash: 'x', findings: [] }]);
  assert.deepEqual(session.flush().written, []);
  assert.equal(git(root, ['status', '--porcelain', '--', '.starcistacks']).stdout, '');
});

test('a build for one platform stands as the package it was built for, and a raise of any of them moves the key', async (t) => {
  const run = "import { createRequire } from 'node:module';\nfor (const name of ['native-win32', 'native-linux']) try { createRequire(import.meta.url)(name); break; } catch { /* another computer's */ }\n";
  const on = (platform: string): string => worktree(t, { 'run.mjs': run, [`node_modules/${platform}/index.js`]: 'module.exports = 1;\n' });
  const windows = on('native-win32'), linux = on('native-linux'), marks = await marksIn(windows);
  assert.deepEqual(await marksIn(linux), marks);
  assert.ok(marks.includes('package\tnative') && !marks.some((mark) => mark.includes('native-')), marks.join(' | '));
  assert.equal(keyOfMarks(sessionOf(linux), 'base', marks), keyOfMarks(sessionOf(windows), 'base', marks));
  const raised = locked({ ...LOCK, 'node_modules/native-linux': { ...LOCK['node_modules/native-linux'], integrity: 'sha512-linux2' } });
  write(linux, raised);
  assert.notEqual(keyOfMarks(sessionOf(linux, { ...TRACKED, ...raised }), 'base', marks), keyOfMarks(sessionOf(windows), 'base', marks));
  const readsOn = (root: string, platform: string): unknown => readsOfPaths(root, [path.join(root, 'node_modules', platform, 'index.js')]);
  assert.deepEqual(readsOn(linux, 'native-linux'), { packages: ['node_modules/native'], files: [] });
  assert.deepEqual(readsOn(windows, 'native-win32'), readsOn(linux, 'native-linux'));
});

test('a `node_modules` folder holds the packages an import can find, not the state of tools', (t) => {
  const root = mkdtemp(t, 'starci-layout-');
  write(root, { '.package-lock.json': '{}', '.bin/dep': '', '.cache/a/package.json': json({ name: 'a' }), '@empty/': '' });
  assert.deepEqual(packagesIn(root), []);
  assert.deepEqual(packagesIn(path.join(root, 'none')), []);
  write(root, { 'dep/index.js': '', '@far/away/index.js': '', '.prisma/client/package.json': json({ name: '.prisma/client' }) });
  assert.deepEqual(packagesIn(root).sort(), ['.prisma/client', '@far/away', 'dep']);
});
