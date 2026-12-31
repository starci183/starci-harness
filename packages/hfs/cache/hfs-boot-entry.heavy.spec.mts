// proves: BE_BOOT_ENTRY_FAILED
// proves: BE_BOOT_ENTRY_UNJUDGED
// `be-boot-entry-failed`: a back-end app that declares a boot entry (hfs.json sides.be.apps[].boot) is composed for real without listening (the incident: a provider
// injecting a token its module did not export passed every gate and failed the stack seed), and the stack's withheld output names its error lines
// only, redacted (error-tail.mts). The boot runs through the real Nest of this package's devDependencies, so the fixtures live under packages/hfs.
import test, { after, describe } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { createFakeSession } from './fake-session.mjs';
import { BOOT_ENTRY_STEP, runBootEntryChecks } from './boot-entry-check.mjs';
import { VERDICT_FOLDER } from './check-verdicts.mjs';
import type { CacheRecord } from './types.mjs';
import { BOOT_PROOF_TIMEOUT } from '../runtime/scripts/hfs/app-wiring.mjs';
import { appBootAsync, bootEntries, BOOT_ENTRY_FAILED, BOOT_ENTRY_UNJUDGED, type BootResult } from '../runtime/scripts/hfs/app-boot.mjs';
import { declarationShapeProblems } from '../runtime/scripts/hfs/declaration-shape.mjs';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { errorTail, maskValues, withTail } from '../runtime/scripts/lib/error-tail.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { nodeApart } from '../test/fixtures/node-apart.mts';

const FIXTURES = fileURLToPath(new URL('../.runtime/tmp-docs/', import.meta.url));
after(() => {
  try { fs.rmdirSync(FIXTURES); fs.rmdirSync(path.dirname(FIXTURES)); } catch { /* another test run owns files in it */ }
});
const MODULE = 'apps/api/src/app.module.ts';
const config = { compilerOptions: { target: 'ES2022', module: 'CommonJS', experimentalDecorators: true, emitDecoratorMetadata: true, esModuleInterop: true, skipLibCheck: true } };
const SECRET = 'hunter2-stub-value';

/** The incident: a provider injects a token its own module does not import, because the module that provides it does not export it. */
const unexported = (exported: boolean): string => `import { Module, Injectable, Inject } from '@nestjs/common';
const OPTIONS = Symbol('options');
@Module({ providers: [{ provide: OPTIONS, useValue: {} }]${exported ? ', exports: [OPTIONS]' : ''} }) class OptionsModule {}
@Injectable() class Statics { constructor(@Inject(OPTIONS) readonly options: unknown) {} }
@Module({ imports: [OptionsModule], providers: [Statics] }) class StaticsModule {}
@Module({ imports: [StaticsModule] }) export class AppModule {}`;

const childEnv = (env: NodeJS.ProcessEnv | undefined): NodeJS.ProcessEnv => ({ ...env, ...(process.env.SystemRoot === undefined ? {} : { SystemRoot: process.env.SystemRoot }) });

/** The real child, unmetered: the heavy governor is the CLI's, the child itself is what the spec runs. It does not block, so compositions run side by side. */
const execute: HeavyNodeRun = (request) => nodeApart({ ...request, env: childEnv(request.env) });

/** The same child, waited for on the spec's thread: for the test that needs one composition recorded before the next starts. */
const blocking: HeavyNodeRun = async (request) => {
  const run = spawnSync(process.execPath, request.args, { cwd: request.cwd, env: childEnv(request.env), encoding: 'utf8', timeout: request.timeoutMs });
  return { status: run.status, signal: run.signal, stdout: run.stdout, stderr: run.stderr, error: run.error };
};

function fixture(t: TestContext, files: Record<string, string>, boot: unknown = { env: { DATABASE_URL: `postgres://app:${SECRET}@db/x` } }) {
  fs.mkdirSync(FIXTURES, { recursive: true });
  const dir = fs.mkdtempSync(path.join(FIXTURES, 'boot-entry-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 }));
  const repo = { kind: 'app', sides: { be: { apps: [{ name: 'api', kind: 'api', ...(boot === null ? {} : { boot }) }] } } };
  const all: Record<string, unknown> = { 'hfs.json': repo, 'be/tsconfig.json': config, ...Object.fromEntries(Object.entries(files).map(([file, text]) => [`be/${file}`, text])) };
  for (const [file, value] of Object.entries(all)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), typeof value === 'string' ? value : JSON.stringify(value));
  }
  return { repoRoot: dir, repo, execute };
}

// Every test composes a fixture of its own.
describe('the composition of a boot entry', { concurrency: 3 }, () => {

test('a boot entry whose module does not export what a provider injects fails with Nest\'s own message; the exported one composes', async (t) => {
  const red = await appBootAsync(fixture(t, { [MODULE]: unexported(false) }));
  assert.equal(red.ok, false);
  assert.equal(red.findings.length, 1);
  assert.equal(red.findings[0]?.code, BOOT_ENTRY_FAILED);
  assert.equal(red.findings[0]?.path, `be/${MODULE}`);
  assert.match(red.findings[0]?.message ?? '', /Nest can't resolve dependencies of the Statics/u);
  assert.deepEqual(red.apps, ['api']);
  assert.ok(Array.isArray(red.loaded) && red.loaded.length > 0);
  const green = await appBootAsync(fixture(t, { [MODULE]: unexported(true) }));
  assert.equal(green.ok, true);
  assert.deepEqual(green.findings, []);
});

test('lifecycle hooks never run and the network is shut: a database connect in onModuleInit does not fail a composable entry', async (t) => {
  const source = `import { Module, Injectable } from '@nestjs/common';
import net from 'node:net';
@Injectable() class Pool { onModuleInit() { net.connect(5432, '127.0.0.1'); throw new Error('connected'); } }
@Module({ providers: [Pool] }) export class AppModule {}`;
  const report = await appBootAsync(fixture(t, { [MODULE]: source }));
  assert.deepEqual(report.findings, []);
});

test('a failure outside the wiring is a warning that names it with the declared values masked, never an error', async (t) => {
  const source = `import { Module, Injectable } from '@nestjs/common';
@Injectable() class Config { constructor() { throw new Error('bad config ' + process.env.DATABASE_URL + ' via postgres://admin:' + 'top' + 'secret' + '@h/x'); } }
@Module({ providers: [Config] }) export class AppModule {}`;
  const report = await appBootAsync(fixture(t, { [MODULE]: source }));
  assert.equal(report.ok, true);
  assert.equal(report.findings[0]?.code, BOOT_ENTRY_UNJUDGED);
  assert.equal(report.findings[0]?.level, 'warning');
  assert.match(report.findings[0]?.message ?? '', /bad config/u);
  assert.doesNotMatch(report.findings[0]?.message ?? '', new RegExp(`${SECRET}|topsecret`, 'u'));
});

test('the entry may name a factory that returns the root, and its module and export; the child gets the declared env only', async (t) => {
  const source = `import { Module, Injectable } from '@nestjs/common';
@Injectable() class Env { constructor() { if (process.env.PORT !== '3000' || process.env.NODE_ENV !== 'test' || process.env.HOME !== undefined) throw new Error('env'); } }
@Module({ providers: [Env] }) class Root {}
export const bootRoot = async () => Root;`;
  const report = await appBootAsync(fixture(t, { 'apps/api/src/boot.ts': source }, { module: 'apps/api/src/boot.ts', factory: 'bootRoot', env: { PORT: '3000' } }));
  assert.deepEqual(report.findings, []);
  assert.equal(bootEntries({ sides: { be: { apps: [{ name: 'api', boot: { env: { PORT: '3000' } } }] } } })[0]?.module, 'apps/api/src/app.module.ts');
});

test('a large app is judged: the list of what its composition loaded may be longer than a megabyte', async (t) => {
  const loaded = Array.from({ length: 20_000 }, (_, at) => `D:/work/demo/node_modules/some-package/dist/folder/module-${String(at)}.js`);
  const stdout = JSON.stringify({ ok: true, loaded });
  assert.ok(stdout.length > 1024 * 1024);
  const limited: HeavyNodeRun = async (request) => (stdout.length > (request.maxBuffer ?? 1024 * 1024)
    ? { status: null, signal: 'SIGTERM', stdout: '', stderr: '', error: Object.assign(new Error('ENOBUFS'), { code: 'ENOBUFS' }) }
    : { status: 0, signal: null, stdout, stderr: '' });
  const report = await appBootAsync({ ...fixture(t, { [MODULE]: 'export class AppModule {}\n' }), execute: limited });
  assert.deepEqual(report.states, [{ app: 'api', state: 'green' }]);
});

test('a missing module file is an error and an app that declares no boot entry is not run', async (t) => {
  const missing = await appBootAsync(fixture(t, {}));
  assert.equal(missing.findings[0]?.code, BOOT_ENTRY_FAILED);
  assert.match(missing.findings[0]?.message ?? '', /names a module file the app does not hold/u);
  const none = await appBootAsync({ ...fixture(t, { [MODULE]: unexported(false) }, null), execute: async () => assert.fail('no entry declared, no child') });
  assert.equal(none.status, 'skipped');
});

test('hfs.json declares boot on a be app as { module?, export?, factory?, env?, timeoutMs? } and refuses the rest', () => {
  const declared = (boot: unknown, side: 'be' | 'fe' = 'be') => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api', ...(side === 'be' ? { boot } : {}) }] }, fe: { apps: [{ name: 'web', kind: 'next', ...(side === 'fe' ? { boot } : {}) }], grammar: 'core' } } }, ['be', 'fe']).filter((problem) => problem.includes('boot'));
  assert.deepEqual(declared({ module: 'apps/api/src/seed.module.ts', export: 'SeedModule', env: { PORT: '3000' } }), []);
  assert.deepEqual(declared({ factory: 'bootRoot' }), []);
  assert.deepEqual(declared({ factory: 'bootRoot', timeoutMs: 60000 }), []);
  assert.equal(declared({ timeoutMs: 100 }).length, 1);
  assert.equal(declared({ timeoutMs: '60000' }).length, 1);
  assert.equal(declared({ module: '../app.module.ts' }).length, 1);
  assert.equal(declared({ module: 'apps/api/src/app.module.js' }).length, 1);
  assert.equal(declared({ export: 'a', factory: 'b' }).length, 1);
  assert.equal(declared({ env: { port: '1' } }).length, 1);
  assert.equal(declared({ env: { PORT: 3000 } }).length, 1);
  assert.equal(declared({ unknown: true }).length, 1);
  assert.equal(declared({}, 'fe').length, 1);
});

const BE_FILES = { 'be/package.json': JSON.stringify({ name: 'be' }), 'be/src/app.ts': 'export {};\n', 'package-lock.json': '{}', 'hfs.json': JSON.stringify({ sides: { be: { apps: [{ name: 'api', kind: 'api', boot: {} }] } } }) };
const green = (): BootResult => ({ ok: true, status: 'checked', apps: ['api'], findings: [], loaded: [], states: [{ app: 'api', state: 'green' }] });
const red = (): BootResult => ({ ok: false, status: 'checked', apps: ['api'], loaded: [], states: [{ app: 'api', state: 'red' }], findings: [{ code: BOOT_ENTRY_FAILED, level: 'error', path: 'be/apps/api/src/app.module.ts', reason: 'Nest refused the composition', message: 'does not compose' }] });

async function check(t: TestContext, stored: readonly CacheRecord[], files: Record<string, string>, boot: () => BootResult) {
  const root = mkdtemp(t, 'starci-boot-entry-');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const session = { ...createFakeSession({ files, records: { [VERDICT_FOLDER]: stored } }), root };
  let runs = 0;
  const result = await runBootEntryChecks({ repoRoot: root, session, boot: () => { runs += 1; return boot(); } });
  return { runs, result, records: [...(session.replaced.get(VERDICT_FOLDER) ?? [])] };
}

test('independent boot entries reach the runner together, return in declaration order and reuse only judged answers', async (t) => {
  const root = mkdtemp(t, 'starci-boot-list-');
  const apps = ['alpha', 'beta', 'gamma'].map((name) => ({ name, kind: 'api', boot: {} }));
  const files = { ...BE_FILES, 'hfs.json': JSON.stringify({ sides: { be: { apps } } }) };
  fs.writeFileSync(path.join(root, 'hfs.json'), files['hfs.json']);
  const run = async (stored: readonly CacheRecord[]) => {
    const started: string[] = [], ended: string[] = [];
    const session = { ...createFakeSession({ files, records: { [VERDICT_FOLDER]: stored } }), root };
    const result = await runBootEntryChecks({ repoRoot: root, session, boot: async (repo) => {
      const app = bootEntries(repo)[0]?.app ?? '';
      started.push(app);
      if (app === 'alpha') await new Promise<void>((resolve) => setImmediate(resolve));
      ended.push(app);
      return { ...green(), apps: [app], states: [{ app, state: app === 'gamma' ? 'not judged' : 'green' }] };
    } });
    return { started, ended, lines: result.lines, records: [...(session.replaced.get(VERDICT_FOLDER) ?? [])] };
  };
  const first = await run([]);
  assert.deepEqual(first.started, ['alpha', 'beta', 'gamma']);
  assert.deepEqual(first.ended, ['beta', 'gamma', 'alpha']);
  assert.deepEqual(first.lines, ['  boot entry alpha: green', '  boot entry beta: green', '  boot entry gamma: not judged']);
  assert.equal(first.records.length, 2);
  assert.deepEqual((await run(first.records)).started, ['gamma']);
  const session = { ...createFakeSession({ files }), root };
  await assert.rejects(runBootEntryChecks({ repoRoot: root, session, boot: async (repo) => {
    const app = bootEntries(repo)[0]?.app ?? '';
    if (app === 'alpha') throw Object.assign(new Error('measured'), { code: 'HEAVY_MEASURED' });
    await new Promise<void>((resolve) => setImmediate(resolve));
    return { ...green(), apps: [app], states: [{ app, state: 'green' }] };
  } }), /measured/u);
  assert.deepEqual((await run(session.replaced.get(VERDICT_FOLDER) ?? [])).started, ['alpha']);
});

test('the boot entry is a verdict of check/build, run by the hfs gate: its error reaches the findings, an unchanged side reuses it and an app that stops declaring it drops it', async (t) => {
  const first = await check(t, [], BE_FILES, red);
  assert.equal(first.runs, 1);
  assert.deepEqual(first.result.findings.map((item) => item.code), [BOOT_ENTRY_FAILED]);
  assert.deepEqual(first.result.lines, ['  boot entry api: red']);
  assert.deepEqual(first.records.map((record) => record.step), [BOOT_ENTRY_STEP]);
  const again = await check(t, first.records, BE_FILES, red);
  assert.equal(again.runs, 0, 'nothing it reads changed');
  assert.deepEqual(again.result.findings.map((item) => item.code), [BOOT_ENTRY_FAILED]);
  assert.deepEqual(again.result.lines, ['  boot entry api: red (reused, nothing it reads changed)']);
  const changed = await check(t, first.records, { ...BE_FILES, 'be/src/app.ts': 'export const x = 1;\n' }, green);
  assert.equal(changed.runs, 1, 'a back-end change runs it again');
  assert.deepEqual(changed.result.findings, []);
  assert.deepEqual(changed.result.lines, ['  boot entry api: green']);
  const undeclared = await check(t, first.records, { ...BE_FILES, 'hfs.json': JSON.stringify({ sides: { be: { apps: [{ name: 'api', kind: 'api' }] } } }) }, green);
  assert.equal(undeclared.runs, 0);
  assert.deepEqual(undeclared.result, { findings: [], lines: [] });
  assert.deepEqual(undeclared.records, []);
  const timeout = (): BootResult => ({ ...green(), ok: true, findings: [{ code: BOOT_PROOF_TIMEOUT, level: 'warning', path: 'be/apps/api/src/app.module.ts', reason: 'proof worker timed out', message: 'timed out' }], states: [{ app: 'api', state: 'not judged' }] });
  assert.deepEqual((await check(t, [], BE_FILES, timeout)).records, [], 'a timeout is never stored');
});

test('a worker that died, or a composition that failed before its wiring was judged, leaves no verdict: the next run composes again and finds the fault', async (t) => {
  const unjudged = { code: BOOT_ENTRY_UNJUDGED, level: 'warning' as const, path: 'be/apps/api/src/app.module.ts', reason: 'no verdict', message: 'no verdict' };
  const died = (): BootResult => ({ ...green(), findings: [unjudged], loaded: null, states: [{ app: 'api', state: 'not judged' }] });
  const outside = (): BootResult => ({ ...died(), loaded: [] });
  for (const without of [died, outside]) {
    const first = await check(t, [], BE_FILES, without);
    assert.deepEqual(first.records, []);
    const second = await check(t, first.records, BE_FILES, red);
    assert.equal(second.runs, 1);
    assert.deepEqual(second.result.findings.map((item) => item.code), [BOOT_ENTRY_FAILED]);
  }
  const kept = await check(t, [], BE_FILES, green);
  const old = kept.records.map((record) => ({ ...record, data: { red: false, message: JSON.stringify({ findings: [unjudged], states: [{ app: 'api', state: 'not judged' }] }) } }));
  assert.equal((await check(t, old, BE_FILES, red)).runs, 1, 'a record of an older harness that says it judged nothing');
  assert.deepEqual((await check(t, kept.records, BE_FILES, died)).runs, 0, 'a verdict that stands is used');
});

test('a boot worker of the real check that ends with 134 and no output leaves no verdict', async (t) => {
  const dead: HeavyNodeRun = async () => ({ status: 134, signal: null, stdout: '', stderr: '' });
  const first = await boots(t, TWO_APPS, [], dead);
  assert.deepEqual(first.records, []);
  assert.deepEqual((await boots(t, TWO_APPS, first.records)).ran, ['api', 'jobs']);
});

/** Two apps that share one module; what each boot reads is its own. */
const TWO_APPS = {
  'hfs.json': JSON.stringify({ kind: 'app', sides: { be: { apps: [{ name: 'api', kind: 'api', boot: {} }, { name: 'jobs', kind: 'api', boot: {} }] } } }),
  'be/tsconfig.json': JSON.stringify(config),
  'be/src/shared.ts': `import { Module } from '@nestjs/common';\n@Module({}) export class SharedModule {}\n`,
  'be/apps/api/src/app.module.ts': `import { Module } from '@nestjs/common';\nimport { SharedModule } from '../../../src/shared';\nimport { ApiModule } from './own/api.module';\n@Module({ imports: [SharedModule, ApiModule] }) export class AppModule {}\n`,
  'be/apps/api/src/own/api.module.ts': `import { Module } from '@nestjs/common';\n@Module({}) export class ApiModule {}\n`,
  'be/apps/jobs/src/app.module.ts': `import { Module } from '@nestjs/common';\nimport { SharedModule } from '../../../src/shared';\n@Module({ imports: [SharedModule] }) export class AppModule {}\n`,
  'be/src/nobody.ts': 'export {};\n',
  'package-lock.json': JSON.stringify({ packages: { 'node_modules/@starci/hfs': { version: '1.0.0' } } }),
};

function bootFixture(t: TestContext, files: Record<string, string>) {
  fs.mkdirSync(FIXTURES, { recursive: true });
  const root = fs.mkdtempSync(path.join(FIXTURES, 'boot-entries-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 25 }));
  // A repository of its own, as an app is: git cannot list what it ignores from inside a folder it ignores.
  const made = spawnSync('git', ['init', '--quiet', root], { encoding: 'utf8' });
  assert.equal(made.status, 0, made.stderr);
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

async function boots(t: TestContext, files: Record<string, string>, stored: readonly CacheRecord[] = [], worker: HeavyNodeRun = execute, root = bootFixture(t, files)) {
  const session = createFakeSession({ root, files, records: { [VERDICT_FOLDER]: stored } });
  const { lines } = await runBootEntryChecks({ repoRoot: root, session, execute: worker });
  return { lines, ran: lines.filter((line) => !line.includes('reused')).map((line) => line.replace(/^ *boot entry (\w+):.*$/u, '$1')), records: [...(session.replaced.get(VERDICT_FOLDER) ?? [])] };
}

test('an edit after one boot finishes while another waits cannot inherit the earlier verdict', async (t) => {
  const root = bootFixture(t, TWO_APPS);
  const files: Record<string, string> = { ...TWO_APPS };
  const input = path.join(root, 'be', MODULE);
  delete files[`be/${MODULE}`]; // Present on disk before either boot, absent from the index.
  fs.utimesSync(input, 1, 1);
  const worker: HeavyNodeRun = async (request) => {
    if (request.args[2]?.includes('apps/jobs/')) {
      // blocking uses spawnSync. Let the API's recording finish in the current turn before the edit.
      await new Promise<void>((resolve) => setImmediate(resolve));
      fs.writeFileSync(input, unexported(false));
    }
    return blocking(request);
  };
  const first = await boots(t, files, [], worker, root);
  assert.deepEqual(first.lines, ['  boot entry api: green', '  boot entry jobs: green']);
  assert.equal(first.records.length, 2);
  const next = await boots(t, files, first.records, execute, root);
  assert.deepEqual(next.lines, ['  boot entry api: red', '  boot entry jobs: green (reused, nothing it reads changed)']);
});

test('each app is composed again only for what its own composition read', async (t) => {
  const first = await boots(t, TWO_APPS);
  assert.deepEqual(first.lines, ['  boot entry api: green', '  boot entry jobs: green']);
  const again = async (change: Record<string, string>): Promise<string[]> => (await boots(t, { ...TWO_APPS, ...change }, first.records)).ran;
  // Each change is judged against the same first records in a copy of its own, so they are composed side by side.
  const changes: readonly (readonly [change: Record<string, string>, ran: string[], why?: string])[] = [
    [{}, []],
    [{ 'package-lock.json': JSON.stringify({ packages: { 'node_modules/@starci/hfs': { version: '2.0.0' } } }) }, [], 'a raise of the harness'],
    [{ 'be/src/nobody.ts': 'export const x = 1;\n' }, [], 'a file no composition loads'],
    [{ 'be/apps/api/src/own/api.module.ts': `${TWO_APPS['be/apps/api/src/own/api.module.ts']}export const x = 1;\n` }, ['api']],
    [{ 'be/src/shared.ts': `${TWO_APPS['be/src/shared.ts']}export const x = 1;\n` }, ['api', 'jobs']],
    [{ 'be/apps/api/src/own.ts': 'export {};\n' }, ['api'], 'a file that appears beside one it resolved'],
    [{ 'be/tsconfig.json': JSON.stringify({ compilerOptions: { ...config.compilerOptions, emitDecoratorMetadata: false } }) }, ['api', 'jobs']],
    [{ 'hfs.json': TWO_APPS['hfs.json'].replace('"jobs","kind":"api","boot":{}', '"jobs","kind":"api","boot":{"env":{"PORT":"1"}}') }, ['jobs'], 'its own declaration'],
  ];
  const ran = await Promise.all(changes.map(([change]) => again(change)));
  for (const [at, [, expected, why]] of changes.entries()) assert.deepEqual(ran[at], expected, why);
});

});

test('the error tail keeps error lines and frames only, masks every opened value in each form and never prints an env dump or URL credentials', () => {
  const value = 'p@ss w0rd/value';
  const output = {
    stdout: ['seeding the workspace', `DATABASE_URL=postgres://app:${value}@db/x`, 'ok done'].join('\n'),
    stderr: [
      "Error: Nest can't resolve dependencies of the PackageStaticsService (?).",
      `    at Object.<anonymous> (/app/be/dist/seed.js:10:5) while opening ${encodeURIComponent(value)} for ${JSON.stringify(value).slice(1, -1)}`,
      'Error: connect ECONNREFUSED postgres://svc:hunter2@db:5432/app',
      'UnknownDependenciesException: could not resolve',
      'a plain line that says nothing',
    ].join('\n'),
  };
  const tail = errorTail(output, [value, 'ab']);
  assert.deepEqual(tail.map((line) => line.replace(/\[redacted[^\]]*\]/gu, '[x]')), [
    "Error: Nest can't resolve dependencies of the PackageStaticsService (?).",
    '    at Object.<anonymous> (/app/be/dist/seed.js:10:5) while opening [x] for [x]',
    'Error: connect ECONNREFUSED postgres://svc:[x]@db:5432/app',
    'UnknownDependenciesException: could not resolve',
  ]);
  assert.equal(tail.join('\n').includes('hunter2'), false);
  assert.equal(tail.join('\n').includes(value), false);
  assert.deepEqual(errorTail({ stdout: 'all fine\nDATABASE_URL=Error=1', stderr: '' }), []);
  assert.equal(maskValues('a ab abc', ['ab', 'abc']), 'a ab [redacted]');
  assert.equal(withTail('failed; its output is withheld', { stdout: 'nothing', stderr: '' }), 'failed; its output is withheld');
  assert.match(withTail('failed; its output is withheld', { stdout: '', stderr: 'TypeError: x is not a function' }), /^failed; its output is withheld\nerror lines of its output \(secret values masked\):\n {2}TypeError: x is not a function$/u);
});
