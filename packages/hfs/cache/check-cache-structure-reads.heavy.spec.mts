// contexts/lane/cache/invalidated-by.yaml: a whole-program part of the structure step (cache/hfs-family.mts) is judged again when something its run read changed, and only then. The
// children run for real over a small app; the fingerprint stands still, so what is judged again is the key's doing alone.
import test, { after } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import { coveredBy } from './hfs-family.mjs';
import { runNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { analysisNode, appRepo, FILES, runPass, write } from '../test/helpers/check-cache-structure-support.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';

const manifest = (version: string): string => JSON.stringify({ name: 'app', private: true, scripts: { codegen: 'node codegen.mjs' }, dependencies: { used: version, unused: version } });
const lock = (used: string, unused: string): string => JSON.stringify({ lockfileVersion: 3, packages: { '': {}, 'node_modules/typescript': { version: '5.9.3' }, 'node_modules/used': { version: used, integrity: `sha512-u${used}` }, 'node_modules/unused': { version: unused, integrity: `sha512-n${unused}` } } });
const APP: Record<string, string> = {
  ...FILES,
  'package.json': manifest('1'), 'package-lock.json': lock('1.0.0', '1.0.0'),
  'be/src/uses.ts': "import { used } from 'used';\nexport const uses: number = used;\n",
};

function app(t: TestContext): string {
  const root = appRepo(t, APP);
  for (const name of ['used', 'unused']) {
    write(root, `node_modules/${name}/package.json`, JSON.stringify({ name, version: '1.0.0', types: 'index.d.ts' }));
    write(root, `node_modules/${name}/index.d.ts`, `export declare const ${name}: number;\n`);
  }
  return root;
}

/** The analyses one pass started. */
async function started(root: string): Promise<string[]> {
  git(root, ['add', '-A']);
  const labels: string[] = [];
  const child = analysisNode();
  const execute: HeavyNodeRun = async (request) => { labels.push(request.label); return child(request); };
  await runPass(root, { execute, realMachine: true });
  return labels.filter((label) => /machine|unused-symbol/u.test(label)).map((label) => label.replace('app check hfs ', '')).sort();
}
const ALL = ['machine be', 'machine fe', 'unused-symbol be', 'unused-symbol fe'];

/** What removes the warmed app when the run of this file ends. */
const cleanups: (() => unknown)[] = [];
after(async () => { for (const cleanup of cleanups) await cleanup(); });
let warmed: Promise<string> | undefined;

/** `app` after one pass of the real analyses (`started`), as a copy of its own: files, times, git and cache. The pass runs once, for the first test that asks; a failure to make it fails each that asks. */
async function warmApp(t: TestContext): Promise<string> {
  warmed ??= (async () => {
    const template = app({ after: (fn: () => unknown) => { cleanups.push(fn); } } as unknown as TestContext);
    await started(template);
    return template;
  })();
  const template = await warmed;
  const root = mkdtemp(t, 'hfs-structure-cache-');
  fs.cpSync(template, root, { recursive: true, preserveTimestamps: true });
  return root;
}

test('a raise repeats the analyses that loaded the package, a pin that nothing loads none', async (t) => {
  const root = app(t);
  assert.deepEqual(await started(root), ALL);
  assert.deepEqual(await started(root), []);
  write(root, 'package.json', manifest('2'));
  write(root, 'package-lock.json', lock('1.0.0', '2.0.0'));
  assert.deepEqual(await started(root), [], 'no program reads that package, and no rule of a side the pins of the root');
  write(root, 'package-lock.json', lock('2.0.0', '2.0.0'));
  assert.deepEqual(await started(root), ['machine be'], 'the program of the machine loads its declarations; the unused-symbol analysis resolves the tracked sources alone');
});

test('a doc comment in the declarations of a @starci package repeats nothing, a type in them or a file they lead to does', async (t) => {
  const root = appRepo(t, { ...APP, 'be/src/uses.ts': "import { ours } from '@starci/ours';\nexport const uses: number = ours;\n" });
  const at = 'node_modules/@starci/ours';
  write(root, `${at}/package.json`, JSON.stringify({ name: '@starci/ours', version: '1.0.0', types: 'index.d.ts' }));
  write(root, `${at}/index.d.ts`, 'export declare const ours: number;\n');
  write(root, `${at}/more.d.ts`, 'declare const more: number;\n');
  assert.deepEqual(await started(root), ALL);
  write(root, `${at}/index.d.ts`, '/** What it is for. */\nexport declare const ours: number;\n');
  assert.deepEqual(await started(root), [], 'no rule of the machine reads a comment of a package');
  write(root, `${at}/index.d.ts`, 'export declare const ours: 3;\n');
  assert.deepEqual(await started(root), ['machine be']);
  write(root, `${at}/index.d.ts`, '/// <reference path="./more.d.ts" />\nexport declare const ours: 3;\n');
  assert.deepEqual(await started(root), ['machine be'], 'a comment that names a file is no note');
});

test('an edit repeats its own side; a file outside the sides that a run read or looked for repeats the runs that did', async (t) => {
  const root = await warmApp(t);
  write(root, 'fe/src/list.ts', 'export const list = 3;\n');
  assert.deepEqual(await started(root), ['machine fe', 'unused-symbol fe']);
  write(root, 'docs/other.md', '# other\n');
  assert.deepEqual(await started(root), []);
  write(root, 'fe/src/__generated__/graphql.ts', 'export const generated = 2;\n');
  assert.deepEqual(await started(root), ['machine fe'], 'generated code counts for the run that read it: the unused-symbol analysis reads tracked files alone');
});

test('a commit changes what the machine is told of a file staged in one form and lying on disk in another', async (t) => {
  const root = await warmApp(t);
  const passed = async (): Promise<string[]> => {
    const labels: string[] = [];
    const child = analysisNode();
    await runPass(root, { execute: async (request) => { labels.push(request.label); return child(request); }, realMachine: true });
    return labels.filter((label) => /machine|unused-symbol/u.test(label)).map((label) => label.replace('app check hfs ', '')).sort();
  };
  const disk = APP['be/src/uses.ts'] as string;
  write(root, 'be/src/uses.ts', 'export const uses = 1;\n');
  git(root, ['add', '-A']);
  write(root, 'be/src/uses.ts', disk);
  assert.deepEqual(await passed(), ['machine be', 'unused-symbol be'], 'the staged text is in the key of the side');
  assert.deepEqual(await passed(), []);
  assert.ok(git(root, ['-c', 'user.name=spec', '-c', 'user.email=spec@example.com', '-c', 'core.hooksPath=none', 'commit', '-q', '-m', 'x']).ok);
  assert.deepEqual(await passed(), ['machine be'], 'the index and the disk are as they were, and nothing is staged any more');
});

test('a migration that appears, changes or goes repeats the back-end machine, which proves the keys of the tables from them', async (t) => {
  const root = await warmApp(t);
  const at = 'db/migrations/main/20260101000000_orders.sql';
  write(root, at, 'create table public.orders (id int primary key);\n');
  assert.deepEqual(await started(root), ['machine be'], 'a new one');
  assert.deepEqual(await started(root), []);
  write(root, at, 'create table public.orders (id int, code text unique);\n');
  assert.deepEqual(await started(root), ['machine be'], 'another text');
  fs.rmSync(path.join(root, ...at.split('/')));
  assert.deepEqual(await started(root), ['machine be'], 'none any more');
});

test('an analysis that cannot be followed is named with its reason and its seconds, a followed one is not', async (t) => {
  const root = app(t);
  const child = analysisNode();
  const lost: HeavyNodeRun = async (request) => child(request.label.endsWith('machine be') ? { ...request, env: { ...request.env, NODE_OPTIONS: '' } } : request);
  const { unfollowed } = (await runPass(root, { execute: lost, realMachine: true })).pass;
  // The double answers for the emit without a child, so nobody followed that one either.
  assert.deepEqual(unfollowed.map(({ name, why }) => [name, why]), [['contract emit', 'no child wrote its reads'], ['machine be', 'no child wrote its reads']]);
  assert.ok((unfollowed[0]?.seconds ?? 0) > 0);
  assert.deepEqual((await runPass(root, { execute: lost, realMachine: true })).pass.unfollowed, [], 'a verdict that stands repeats nothing');
});

test('an emit worker that died leaves no record of the contracts; one that refused the app does', async (t) => {
  const root = app(t);
  const emitted = async (status: number, stderr: string) => (await runPass(root, { execute: analysisNode(async () => ({ status, signal: null, stdout: '', stderr })) })).hfs.filter((record) => record.step === 'contract-emit').length;
  assert.equal(await emitted(134, ''), 0, 'killed');
  assert.equal(await emitted(1, 'FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory'), 0, 'its launcher answered for it');
  assert.equal(await emitted(1, 'TypeError: the resolver has no type'), 1, 'a real red');
});

test('a machine whose run was not followed is judged again for a migration as well', async (t) => {
  const root = app(t);
  await runPass(root);
  assert.deepEqual((await runPass(root)).calls, []);
  write(root, 'db/migrations/main/20260101000000_orders.sql', 'create table public.orders (id int primary key);\n');
  git(root, ['add', '-A']);
  assert.deepEqual((await runPass(root)).calls.length, 1);
});

test('a question to git is covered where the key of the side holds its answer, and nowhere else', () => {
  const covered = coveredBy({ key: 'k', sources: 's', inputs: ['be/src/a.ts'], hashes: {} }, 'be', '/app');
  const asks = (args: string[], cwd: string): boolean => covered.git?.(args, cwd) === true;
  assert.ok(asks(['rev-parse', '--show-toplevel'], path.resolve('/app/be')));
  assert.ok(asks(['diff', '--cached', '--name-only'], path.resolve('/app/be')));
  assert.equal(asks(['ls-files', '--others'], path.resolve('/app/be')), false, 'what is not tracked');
  assert.equal(asks(['diff', '--cached'], path.resolve('/app')), false, 'what is staged of the whole app');
  assert.equal(asks(['rev-parse', 'HEAD'], path.resolve('/app/be')), false, 'a commit');
  assert.equal(asks(['diff', 'origin/main'], path.resolve('/app/be')), false, 'another state than the index');
  assert.equal(asks(['config', '--get', 'core.hooksPath'], path.resolve('/app/be')), false);
});

test('a manifest lost after a worker read it leaves no broad record for the worker or its previous answer', async (t) => {
  const root = appRepo(t, { ...APP, 'be/apps/api/src/app.module.ts': 'export class AppModule {}\n' });
  const at = 'node_modules/@starci/kit/package.json';
  const helper = new URL('../runtime/scripts/lib/unpinned-manifest.mjs', import.meta.url);
  const script = `import fs from 'node:fs'; fs.globSync('*.txt'); import { unpinnedManifest } from ${JSON.stringify(helper.href)}; unpinnedManifest(${JSON.stringify(path.join(root, at))});`;
  const selected = (records: Awaited<ReturnType<typeof runPass>>['hfs']): string[] => records
    .filter(({ step, path: side }) => side === 'be' && ['contract-emit', 'machine', 'unused-symbol'].includes(step)).map(({ step }) => step).sort();
  const all = ['contract-emit', 'machine', 'unused-symbol'];
  assert.deepEqual(selected((await runPass(root, { realMachine: true })).hfs), all);
  write(root, 'be/src/uses.ts', 'export const uses = 2;\n');
  git(root, ['add', '-A']);
  const child = analysisNode();
  const execute: HeavyNodeRun = async (request) => {
    if (!request.label.startsWith('app emit ') && !request.label.endsWith(' be')) return child(request);
    write(root, at, '{}');
    const ran = runNode([`--import=data:text/javascript,${encodeURIComponent(script)}`, ...request.args], { cwd: request.cwd, env: request.env ?? {} });
    fs.unlinkSync(path.join(root, at));
    return { status: ran.status, signal: ran.signal, stdout: ran.stdout, stderr: ran.stderr, error: ran.error };
  };
  const lost = await runPass(root, { execute, realMachine: true });
  assert.equal(lost.pass.unfollowed.filter(({ why }) => why.includes('changed during the run')).length, 3);
  assert.deepEqual(selected(lost.hfs), []);
  assert.deepEqual(await emitted(root), ['api schema-worker.mjs']);
  assert.deepEqual(await emitted(root), []);
});

/** The contract workers one pass started. */
async function emitted(root: string): Promise<string[]> {
  git(root, ['add', '-A']);
  const labels: string[] = [];
  const child = analysisNode(async (request) => { const run = runNode(request.args, { cwd: request.cwd, env: request.env ?? {} }); return { status: run.status, signal: run.signal, stdout: run.stdout, stderr: run.stderr, error: run.error }; });
  await runPass(root, { execute: async (request) => { labels.push(request.label); return child(request); } });
  return labels.filter((label) => label.startsWith('app emit')).map((label) => label.replace('app emit ', '')).sort();
}

test('the contract of an app is emitted again for the packages its workers load and for what hfs.json says of the apps, not for another pin', async (t) => {
  const root = appRepo(t, { ...APP, 'be/apps/api/src/app.module.ts': 'export class AppModule {}\n' });
  assert.deepEqual(await emitted(root), ['api schema-worker.mjs']);
  assert.deepEqual(await emitted(root), []);
  write(root, 'package-lock.json', lock('2.0.0', '2.0.0'));
  assert.deepEqual(await emitted(root), [], 'no worker loads either package');
  write(root, 'package-lock.json', lock('2.0.0', '2.0.0').replace('5.9.3', '5.9.4'));
  assert.deepEqual(await emitted(root), ['api schema-worker.mjs'], 'the compiler the worker loads');
  const declared = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')) as { sides: { be: { apps: Record<string, string>[] } } };
  for (const one of declared.sides.be.apps) if (one['name'] === 'api') one['contract'] = 'rest';
  write(root, 'hfs.json', JSON.stringify(declared));
  assert.deepEqual(await emitted(root), ['api rest-worker.mjs'], 'the app declares another contract');
});

test('the wide key of a run nobody followed holds what installed @starci packages declare and what was generated', async (t) => {
  const root = app(t);
  const at = 'node_modules/@starci/ours';
  write(root, `${at}/package.json`, JSON.stringify({ name: '@starci/ours', version: '1.0.0', types: 'index.d.ts' }));
  write(root, `${at}/index.d.ts`, 'export declare const ours: number;\n');
  const locked = JSON.parse(fs.readFileSync(path.join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, unknown> };
  write(root, 'package-lock.json', JSON.stringify({ ...locked, packages: { ...locked.packages, [at]: { version: '1.0.0' } } }));
  const ignored = path.join(root, '.gitignore');
  write(root, '.gitignore', `${fs.existsSync(ignored) ? fs.readFileSync(ignored, 'utf8') : ''}\n__generated__\n`);
  const generated = 'packages/made/__generated__/schema.ts';
  write(root, generated, 'export type Made = number;\n');

  const child = analysisNode();
  const due = async (): Promise<boolean> => {
    git(root, ['add', '-A']);
    let ran = false;
    const lost: HeavyNodeRun = async (request) => { const machine = request.label.endsWith('machine be'); ran ||= machine; return child(machine ? { ...request, env: { ...request.env, NODE_OPTIONS: '' } } : request); };
    await runPass(root, { execute: lost, realMachine: true });
    return ran;
  };
  assert.equal(await due(), true);
  assert.equal(await due(), false, 'nothing changed');
  write(root, `${at}/index.d.ts`, 'export declare const ours: string;\n');
  assert.equal(await due(), true, 'a type a @starci package declares');
  assert.equal(await due(), false);
  write(root, generated, 'export type Made = string;\n');
  assert.equal(await due(), true, 'generated code');
});
