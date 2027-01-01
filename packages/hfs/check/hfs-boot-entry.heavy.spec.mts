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
import { fileURLToPath } from 'node:url';
import { runBootEntryChecks } from './boot-entry-check.mjs';
import { BOOT_PROOF_TIMEOUT } from '../runtime/scripts/hfs/app/app-wiring.mjs';
import { appBootAsync, bootEntries, BOOT_ENTRY_FAILED, BOOT_ENTRY_UNJUDGED, type BootResult } from '../runtime/scripts/hfs/app/app-boot.mjs';
import { declarationShapeProblems } from '../runtime/scripts/hfs/slot/declaration-shape.mjs';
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

test('a failure outside the wiring leaves the entry unjudged, which is no proof: an error that names it with the declared values masked', async (t) => {
  const source = `import { Module, Injectable } from '@nestjs/common';
@Injectable() class Config { constructor() { throw new Error('bad config ' + process.env.DATABASE_URL + ' via postgres://admin:' + 'top' + 'secret' + '@h/x'); } }
@Module({ providers: [Config] }) export class AppModule {}`;
  const report = await appBootAsync(fixture(t, { [MODULE]: source }));
  assert.equal(report.ok, false);
  assert.equal(report.findings[0]?.code, BOOT_ENTRY_UNJUDGED);
  assert.equal(report.findings[0]?.level, 'error');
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

test('a worker that died, or that ran out of its time twice, reached no verdict, never a green: the dead one is an error, the late one a warning to run again', async (t) => {
  const context = fixture(t, { [MODULE]: 'export class AppModule {}\n' });
  const answering = (error?: NodeJS.ErrnoException): HeavyNodeRun => async () => ({ status: error === undefined ? 134 : null, signal: null, stdout: '', stderr: '', error });
  const died = await appBootAsync({ ...context, execute: answering() });
  assert.deepEqual([died.states, died.findings.map((item) => [item.code, item.level])], [[{ app: 'api', state: 'not judged' }], [[BOOT_ENTRY_UNJUDGED, 'error']]]);
  const late = await appBootAsync({ ...context, execute: answering(Object.assign(new Error('late'), { code: 'ETIMEDOUT' })) });
  assert.deepEqual([late.states, late.findings.map((item) => [item.code, item.level])], [[{ app: 'api', state: 'not judged' }], [[BOOT_PROOF_TIMEOUT, 'warning']]]);
});

test('a command line app is composed as nest-commander starts it, and what an app prints on the way is not its answer', async (t) => {
  const source = `import { Module, Injectable, Inject } from '@nestjs/common';
import { InjectCommander } from 'nest-commander';
console.log('composing');
@Injectable() class Verbs { constructor(@InjectCommander() readonly commander: unknown) { console.log('a verb'); } }
@Module({ providers: [Verbs] }) export class AppModule {}`;
  const context = fixture(t, { [MODULE]: source });
  const as = (kind: string): typeof context => ({ ...context, repo: { ...context.repo, sides: { be: { apps: context.repo.sides.be.apps.map((app) => ({ ...app, kind })) } } } });
  assert.deepEqual((await appBootAsync(as('cli'))).findings, []);
  assert.match((await appBootAsync(as('api'))).findings[0]?.message ?? '', /Commander/u);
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

const green = (app: string): BootResult => ({ ok: true, status: 'checked', apps: [app], findings: [], states: [{ app, state: 'green' }] });
const red = (app: string): BootResult => ({ ok: false, status: 'checked', apps: [app], states: [{ app, state: 'red' }], findings: [{ code: BOOT_ENTRY_FAILED, level: 'error', path: `be/apps/${app}/src/app.module.ts`, reason: 'Nest refused the composition', message: 'refused' }] });

/** An app root whose hfs.json declares a boot entry for each of `names`. */
function declaring(t: TestContext, names: readonly string[]): string {
  const root = mkdtemp(t, 'starci-boot-list-');
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ sides: { be: { apps: [...names.map((name) => ({ name, kind: 'api', boot: {} })), { name: 'plain', kind: 'api' }] } } }));
  return root;
}

test('the declared boot entries reach the runner together on every run and are told in the order of the declaration', async (t) => {
  const root = declaring(t, ['alpha', 'beta', 'gamma']);
  const run = async () => {
    const started: string[] = [], ended: string[] = [];
    const result = await runBootEntryChecks({ repoRoot: root, boot: async (repo) => {
      const app = bootEntries(repo)[0]?.app ?? '';
      started.push(app);
      if (app === 'alpha') await new Promise<void>((resolve) => setImmediate(resolve));
      ended.push(app);
      return app === 'gamma' ? red(app) : green(app);
    } });
    return { started, ended, ...result };
  };
  for (const _ of [1, 2]) {
    const { started, ended, lines, findings } = await run();
    assert.deepEqual(started, ['alpha', 'beta', 'gamma']);
    assert.deepEqual(ended, ['beta', 'gamma', 'alpha']);
    assert.deepEqual(lines, ['  boot entry alpha: green', '  boot entry beta: green', '  boot entry gamma: red']);
    assert.deepEqual(findings.map((item) => item.code), [BOOT_ENTRY_FAILED]);
  }
  assert.deepEqual(await runBootEntryChecks({ repoRoot: declaring(t, []), boot: () => assert.fail('no entry declared') }), { findings: [], lines: [] });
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
