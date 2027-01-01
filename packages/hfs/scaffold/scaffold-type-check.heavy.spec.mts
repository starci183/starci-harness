// scaffold-type-check.heavy.spec.mts - a freshly scaffolded app type-checks and builds on every side. The templates are
// written once and inherited by every new app, so a template that breaks types (a Grammar prop the contract lacks, a vendor type it
// cannot satisfy, an unused import) fails here, not in a product. The app is scaffolded into a temp folder, its `@starci`
// dependencies that the app compiles against are linked to the sibling packages of this repository (so the Grammar API the templates
// use is the one in the tree, not the last published one), and ONE `npm install` serves every assertion: `tsc` of the back end (app
// and tests), the build of the workspace packages, `tsc` and `next build` of each front-end app, and the back end build.
import { describe, test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import type { LockResult } from './app.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { scaffoldApp } from './app.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';

/** The sibling packages an app compiles against, each with the built output it needs (a package with nothing to build lists its manifest). */
const LINKED: Readonly<Record<string, string>> = {
  tsconfig: '../../tsconfig/package.json',
  grammar: '../../grammar/dist',
  heroicons: '../../heroicons/dist',
  'next-data': '../../next-data/dist',
  'next-i18n': '../../next-i18n/dist',
  'event-stream': '../../event-stream/dist',
  'jest-preset': '../../jest-preset/dist',
  'test-world': '../../test-world/dist',
  auth: '../../auth/dist',
  'object-storage': '../../object-storage/dist',
  common: '../../common/dist',
  'nest-kit': '../../nest-kit/dist',
  mail: '../../mail/dist',
  monitor: '../../monitor/dist',
  seed: '../../seed/dist',
};
const PACKAGES = path.resolve(import.meta.dirname, '..', '..');

/** The lockfile npm resolves is not under test; the install below writes the real one. */
const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};

/** The npm CLI script of the node that runs this spec, so no shell is involved. */
function npmCli(): string {
  const fromNpm = process.env['npm_execpath'];
  if (fromNpm !== undefined && /npm-cli\.[cm]?js$/.test(fromNpm)) return fromNpm;
  const bin = path.dirname(process.execPath);
  const found = [path.join(bin, 'node_modules', 'npm', 'bin', 'npm-cli.js'), path.join(bin, '..', 'lib', 'node_modules', 'npm', 'bin', 'npm-cli.js')].find((file) => fs.existsSync(file));
  assert.ok(found !== undefined, 'npm-cli.js is next to the node that runs the spec');
  return found;
}

/** Runs a node script in a folder without blocking the process, so independent checks overlap; rejects with the tail of its output when it exits non-zero. */
function runNode(cwd: string, script: string, args: readonly string[]): Promise<void> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [script, ...args], { cwd, env: { ...process.env, NEXT_TELEMETRY_DISABLED: '1', CI: '1' } });
    let output = '';
    child.stdout.on('data', (chunk: Buffer) => { output = `${output}${chunk.toString()}`.slice(-64_000); });
    child.stderr.on('data', (chunk: Buffer) => { output = `${output}${chunk.toString()}`.slice(-64_000); });
    child.on('error', reject);
    child.on('close', (status) => {
      if (status === 0) resolve();
      else reject(new Error(`${path.basename(script)} ${args.join(' ')} in ${path.relative(path.dirname(cwd), cwd)} exited ${String(status)}:
${output.slice(-6000)}`));
    });
  });
}

/** A registry connection that dropped mid-install: the network's fault, never the templates', so the install is tried again. */
const TRANSIENT_NETWORK = /ECONNRESET|ETIMEDOUT|ECONNREFUSED|EAI_AGAIN|ENOTFOUND|socket hang up|network read/;

/** The optional packages npm could not download and left out: it exits 0 and says so only in its log, and a build then lacks its native binding. */
const droppedOptionals = (logs: string): string[] => fs.readdirSync(logs)
  .flatMap((file) => [...fs.readFileSync(path.join(logs, file), 'utf8').matchAll(/reify failed optional dependency (.+)/gu)].map((match) => path.basename(match[1] ?? '')));

/** `npm install` in a folder, awaited; a transient registry network error or a dropped optional package is retried up to three attempts, any other failure is final. */
async function install(t: TestContext, cwd: string, args: readonly string[]): Promise<void> {
  for (let attempt = 1; ; attempt += 1) {
    const logs = mkdtemp(t, `starci-scaffold-npm-`);
    try {
      await runNode(cwd, npmCli(), [...args, '--fetch-retries=5', `--logs-dir=${logs}`]);
      const dropped = droppedOptionals(logs);
      if (dropped.length === 0) return;
      assert.ok(attempt < 3, `npm could not download ${dropped.join(', ')}`);
      for (const written of ['node_modules', 'package-lock.json']) fs.rmSync(path.join(cwd, written), { recursive: true, force: true });
    } catch (error) {
      if (attempt >= 3 || !(error instanceof Error) || !TRANSIENT_NETWORK.test(error.message)) throw error;
    }
  }
}

/** Every package.json of the app outside node_modules. */
const manifests = (folder: string): string[] =>
  fs.readdirSync(folder, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' || entry.name === '.git' ? [] : manifests(file);
    return entry.name === 'package.json' ? [file] : [];
  });

/** The dependencies only a lint, a format, a unit-test run, a code generation or a dev loop uses: a type-check and a build need none of them. */
const TOOLING: ReadonlySet<string> = new Set(['@typescript/native', 'oxlint', 'oxlint-tsgolint', '@graphql-codegen/cli', '@graphql-codegen/client-preset', 'eslint', 'eslint-plugin-react-hooks', 'husky', 'jest', 'prettier',
  'starci-harness', 'stylelint', 'ts-jest', 'ts-node-dev', 'tsconfig-paths', 'turbo']);

/** The sections of a manifest that name dependencies. */
interface Manifest { scripts?: Record<string, string>; dependencies?: Record<string, string>; devDependencies?: Record<string, string> }

/**
 * Points the `@starci` packages the app compiles against at this repository's built siblings (the Grammar API the templates use is the
 * one in the tree) and drops the tooling and the lint canons, so one small install serves every check.
 */
function linkSiblings(root: string): void {
  for (const file of manifests(root)) {
    const manifest = JSON.parse(fs.readFileSync(file, 'utf8')) as Manifest;
    for (const section of [manifest.dependencies, manifest.devDependencies]) {
      if (section === undefined) continue;
      for (const name of Object.keys(section)) {
        const sibling = name.startsWith('@starci/') ? name.slice('@starci/'.length) : undefined;
        if (sibling !== undefined && sibling in LINKED) section[name] = `file:${path.join(PACKAGES, sibling).split(path.sep).join('/')}`;
        else if (sibling !== undefined || TOOLING.has(name)) Reflect.deleteProperty(section, name);
      }
    }
    if (manifest.scripts !== undefined) Reflect.deleteProperty(manifest.scripts, 'prepare');
    fs.writeFileSync(file, `${JSON.stringify(manifest, null, 2)}
`);
  }
  fs.rmSync(path.join(root, 'package-lock.json'), { force: true });
}

const subfolders = (folder: string): string[] => (fs.existsSync(folder) ? fs.readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).map((entry) => path.join(folder, entry.name)).sort() : []);

/** A port nobody listens on now. */
const freePort = (): Promise<number> => new Promise((resolve, reject) => {
  const probe = createServer();
  probe.on('error', reject);
  probe.listen(0, '127.0.0.1', () => {
    const { port } = probe.address() as AddressInfo;
    probe.close(() => { resolve(port); });
  });
});

/**
 * The Grammar root of a new app stands around the chrome and the routed body with the app's router (contexts/code/fe.md). The built
 * app shows it: on a page of a prefixed language every internal address, the wordmark's too, leads with that language; a root without `useHref`, or a
 * chrome outside the root, leaves the bare path.
 */
async function assertRoutedLinks(app: string, next: string): Promise<void> {
  const origin = `http://localhost:${String(await freePort())}`;
  const server = spawn(process.execPath, [next, 'start', '-p', new URL(origin).port], { cwd: app, stdio: 'ignore', env: {
    ...process.env, NEXT_TELEMETRY_DISABLED: '1', NEXT_PUBLIC_SITE_URL: origin, NEXT_PUBLIC_API_URL: origin, NEXT_PUBLIC_GRAPHQL_URL: `${origin}/graphql` } });
  try {
    let page = '';
    for (let left = 120; page === '' && left > 0; left -= 1) {
      const answer = await fetch(`${origin}/en/auth/forgot`).catch(() => null);
      if (answer === null) await delay(500);
      else {
        page = await answer.text();
        assert.equal(answer.status, 200, page.slice(0, 2000));
      }
    }
    const hrefs = [...page.matchAll(/<a [^>]*?href="(\/[^"]*)"/gu)].map((match) => match[1] ?? '');
    assert.ok(hrefs.length > 0, 'the English page has internal links');
    assert.deepEqual(hrefs.filter((href) => href !== '/en' && !href.startsWith('/en/')), [], 'every internal link of an English page keeps the language');
  } finally { server.kill(); }
  assert.match(fs.readFileSync(path.join(app, 'src', 'components', 'providers', 'RoutedRoot', 'index.tsx'), 'utf8'), /<GrammarRoot navigate=\{[^}]+\} useHref=\{[^}]+\}>/u, 'the root takes the router, so a press does not load the document again');
}

/**
 * The checks of the app, overlapped where they are independent: the back end (type-check, then build) runs beside the front end (the
 * workspace packages build first, since the apps import their dist, then every app type-checks and builds at once). Nothing is skipped, so the coverage
 * is the same and the wall time is the slowest chain.
 */
async function checkApp(t: TestContext): Promise<void> {
  for (const [name, built] of Object.entries(LINKED)) assert.ok(fs.existsSync(path.resolve(import.meta.dirname, built)), `${name} is built (${built}): install and build the sibling package before this spec`);
  const { root } = scaffoldApp({ name: 'demo', into: mkdtemp(t, `starci-scaffold-types--`), harness: { version: '1.1.0-alpha.3' }, presets: bundledPresets(), lock: lockedOk, initGit: init });
  linkSiblings(root);
  const started = Date.now();
  await install(t, root, ['install', '--no-audit', '--no-fund', '--ignore-scripts', '--install-links=true', '--prefer-offline']);
  t.diagnostic(`npm install ${((Date.now() - started) / 1000).toFixed(0)}s`);
  /** One chain of checks, its wall time reported; a failure is kept with the chain's title so every failing chain is reported. */
  const chain = async (title: string, check: () => Promise<void>): Promise<string | null> => {
    const begun = Date.now();
    try { await check(); return null; } catch (error) { return `${title}: ${error instanceof Error ? error.message : String(error)}`; } finally { t.diagnostic(`${title} ${((Date.now() - begun) / 1000).toFixed(0)}s`); }
  };
  const bin = (...parts: string[]): string => path.join(root, 'node_modules', ...parts);
  const tsc = bin('typescript', 'bin', 'tsc');
  const next = bin('next', 'dist', 'bin', 'next');
  const failures = await Promise.all([
    chain('the back end type-checks (sources and specs) and builds', async () => {
      await Promise.all([
        runNode(root, tsc, ['-p', 'be/tsconfig.json']).then(async () => {
          if (fs.existsSync(path.join(root, 'be', 'src', 'tests', 'tsconfig.json'))) await runNode(root, tsc, ['-p', 'be/src/tests/tsconfig.json']);
        }),
        runNode(path.join(root, 'be'), tsc, ['-p', 'tsconfig.build.json']).then(() => runNode(path.join(root, 'be'), bin('tsc-alias', 'dist', 'bin', 'index.js'), ['-p', 'tsconfig.build.json'])),
      ]);
    }),
    chain('the front-end workspace packages build, then every app type-checks and builds', async () => {
      await Promise.all(subfolders(path.join(root, 'fe', 'packages')).map((folder) => runNode(folder, tsc, ['-p', 'tsconfig.build.json'])));
      await Promise.all(subfolders(path.join(root, 'fe', 'apps')).map(async (folder) => {
        await runNode(folder, tsc, ['--noEmit']);
        await runNode(folder, next, ['build']);
        if (path.basename(folder) === 'web') await assertRoutedLinks(folder, next);
      }));
    }),
  ]);
  // The compiler's own lines, whole: a compared list is cut to a few words by the reporter.
  const broken = failures.filter((failure) => failure !== null);
  assert.ok(broken.length === 0, broken.join('\n\n'));
}

describe('a fresh app type-checks and builds on every side', { concurrency: 2 }, () => {
  test(``, { timeout: 1_200_000 }, (t) => checkApp(t));
});
