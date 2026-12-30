// The lockfile of a managed sub-package, starter statics/seed layout, and gallery advisory readiness in `stack up`.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { bundledPresets } from '../managed/index.mjs';
import { managedFindings, type ManagedFinding } from '../managed/managed.mjs';
import { lockDifference, nestedLockDrift, nestedLockFix, nestedPackageDirs } from '../managed/nested-lock.mjs';
import { scaffoldApp } from '../scaffold/app.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { isAdvisoryRow, loadLocalConfig } from './local-config.mjs';
import { runSetup } from './local-prepare.mjs';
import { waitReady } from './local-up.mjs';
import { stackContext } from './context.mjs';
import type { StackIo } from './context.mjs';
import { specPins } from '../test/helpers/spec-pins.mjs';
import { sampleApp } from '../test/helpers/sample-app.mjs';
import { addGallerySite } from '../test/helpers/gallery-site.mjs';

const at = (root: string, ...parts: string[]): string => path.join(root, ...parts);

/** A starter that asked for the gallery site. */
async function withSite(t: TestContext): Promise<string> {
  const root = sampleApp(t);
  await addGallerySite(root);
  return root;
}

/** The starter as scaffoldApp has just written it, for the test of what it carries. */
function scaffolded(t: TestContext): string {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-nested-lock-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  return scaffoldApp({ name: 'demo', harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), into, presets: bundledPresets(), lock: (root) => { fs.writeFileSync(at(root, 'package-lock.json'), '{}\n'); return { ok: true }; }, initGit: init }).root;
}

/** The gallery lockfile an earlier render left: it records vite alone, not the @starci/gallery the render now adds. */
const staleGalleryLock = (root: string): void => {
  const manifest = JSON.parse(fs.readFileSync(at(root, 'fe', 'gallery', 'package.json'), 'utf8'));
  const { vite } = manifest.devDependencies;
  fs.writeFileSync(at(root, 'fe', 'gallery', 'package-lock.json'), `${JSON.stringify({ name: manifest.name, lockfileVersion: 3, requires: true, packages: { '': { name: manifest.name, devDependencies: { vite } } } })}\n`);
};

test('lockDifference names the dependency ranges the lockfile does not record, and a lockfile with no root entry', () => {
  const manifest = { dependencies: { a: '1.0.0' }, devDependencies: { b: '2.0.0', c: '3.0.0' } };
  assert.deepEqual(lockDifference(manifest, { packages: { '': { dependencies: { a: '1.0.0' }, devDependencies: { b: '2.0.0', c: '3.0.0' } } } }), []);
  assert.deepEqual(lockDifference(manifest, { packages: { '': { dependencies: { a: '1.0.0' }, devDependencies: { b: '2.1.0', z: '9.0.0' } } } }), ['b', 'c', 'z']);
  assert.deepEqual(lockDifference(manifest, { lockfileVersion: 1 }), ['lockfileVersion']);
  assert.deepEqual(nestedPackageDirs(['package.json', 'gallery/package.json', 'gallery/vite.config.js', 'desktop/package.json']), ['desktop', 'gallery']);
});

test('the managed check names a sub-package lockfile that no longer matches its package.json, with the command; a gallery with no lockfile is not judged', async (t) => {
  const root = await withSite(t);
  staleGalleryLock(root);
  assert.deepEqual(nestedLockDrift(root, ['fe/gallery/package.json']).map((item) => [item.dir, item.names]), [['fe/gallery', ['@starci/gallery']]]);
  const ofLock = async (): Promise<ManagedFinding[]> => (await managedFindings({ repoRoot: root, tracked: ['hfs.json'], presets: bundledPresets(), pins: specPins() })).filter((finding) => finding.path === 'fe/gallery/package-lock.json');
  const found = await ofLock();
  assert.deepEqual(found.map((finding) => [finding.code, finding.level]), [['HFS_MANAGED_FILE_DRIFT', 'error']]);
  assert.ok((found[0]?.message ?? '').includes(nestedLockFix('fe/gallery')), found[0]?.message);
  fs.rmSync(at(root, 'fe', 'gallery', 'package-lock.json'));
  assert.deepEqual(await ofLock(), []);
});

test('the starter carries statics/, the seed levels, and the managed static-assets job image without db or storage images', (t) => {
  const root = scaffolded(t);
  assert.ok(fs.existsSync(at(root, 'statics', '.gitkeep')), 'statics/ is tracked from the first commit');
  for (const level of ['.starcistacks/seeds', '.starcistacks/dev/app/seeds', '.starcistacks/prod/app/seeds']) {
    assert.ok(fs.existsSync(at(root, ...level.split('/'), 'seeds.yaml')), `${level}/seeds.yaml`);
    for (const folder of ['sql', 'data', 'files']) assert.ok(fs.readdirSync(at(root, ...level.split('/'), folder)).length > 0, `${level}/${folder} is tracked (a .gitkeep or the demo seed)`);
  }
  assert.ok(fs.existsSync(at(root, '.starcistacks', 'images', 'static-assets', 'Dockerfile')), 'the managed static-assets job image');
  assert.equal(fs.existsSync(at(root, '.starcistacks', 'images', 'db')), false, 'db runs the digest-pinned base image directly');
  assert.equal(fs.existsSync(at(root, '.starcistacks', 'images', 'storage')), false, 'storage runs the digest-pinned base image directly');
});

const stubCtx = (t: TestContext, io: StackIo = {}) => {
  const state = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-nested-lock-state-'));
  t.after(() => fs.rmSync(state, { recursive: true, force: true }));
  return stackContext({ env: { ...process.env, STARCI_LOCAL_ROOT: state } as NodeJS.ProcessEnv, sleep: () => Promise.resolve(), ...io });
};

test('isAdvisoryRow marks the gallery rows and nothing else', () => {
  assert.deepEqual(['gallery', 'gallery-install', 'gallery-live', 'api', 'web', 'web-live', 'xgallery'].map(isAdvisoryRow), [true, true, true, false, false, false, false]);
});

test('stack up: a failing gallery install is listed and the other setup commands still run; without the collector, and for any other command, it still stops', async (t) => {
  const local = loadLocalConfig({ repoRoot: await withSite(t), env: 'dev/app' });
  const ran: string[] = [];
  const spawn = ((_command: string, _args: string[], options: { cwd: string }) => {
    ran.push(path.basename(options.cwd));
    return path.basename(options.cwd) === 'gallery' ? { status: 1, stdout: '', stderr: 'npm error code ETARGET\n' } : { status: 0, stdout: '', stderr: '' };
  }) as unknown as StackIo['spawn'];
  const plain = { ...local, setup: local.setup.map((run) => ({ ...run, skipIfExists: null, heavy: 'none' as const })) };
  const advisory: string[] = [];
  const lines = await runSetup(stubCtx(t, { spawn }), plain, null, advisory);
  assert.deepEqual(advisory, ['gallery-install']);
  assert.ok(lines.some((line) => line.startsWith('FAIL  setup gallery-install:') && line.includes('ETARGET')), lines.join('\n'));
  assert.equal(ran.length, plain.setup.length, 'every declared setup command ran');
  await assert.rejects(runSetup(stubCtx(t, { spawn }), plain, null), /gallery-install/u, 'without a collector the failure stops as before');
  const own = plain.setup.find((run) => !isAdvisoryRow(run.name));
  if (own) await assert.rejects(runSetup(stubCtx(t, { spawn: (() => ({ status: 1, stdout: '', stderr: 'boom' })) as unknown as StackIo['spawn'] }), { ...plain, setup: [own] }, null, []), /boom/u, 'a non-gallery command is never advisory');
});

test('stack up: a gallery that does not answer is reported by name and listed, while a failing non-gallery readiness row stops up', async (t) => {
  const local = loadLocalConfig({ repoRoot: await withSite(t), env: 'dev/app' });
  let clock = 0;
  const answers = (down: readonly string[]): StackIo['fetch'] => ((url: string) => {
    const name = local.ready.find((row) => url === row.url.replaceAll(/\$\{port\.([a-z][a-z0-9-]*)\}/gu, (_whole, port: string) => String(local.ports[port])))?.name ?? '';
    return Promise.resolve({ status: down.includes(name) ? 502 : 200, text: () => Promise.resolve('') } as Response);
  }) as StackIo['fetch'];
  const ctx = (down: readonly string[]) => stubCtx(t, { fetch: answers(down), now: () => (clock += 400) });
  const advisory: string[] = [];
  const lines = await waitReady(ctx(['gallery-live']), local, 2, advisory);
  assert.deepEqual(advisory, ['gallery-live']);
  assert.equal(lines.filter((line) => line.startsWith('FAIL  ready gallery-live')).length, 1, lines.join('\n'));
  assert.ok(lines.filter((line) => line.startsWith('ok    ready')).length >= 1, 'the rows that answer are reported ok');
  const other = local.ready.find((row) => !isAdvisoryRow(row.name));
  assert.ok(other, 'the starter declares a non-gallery readiness row');
  await assert.rejects(waitReady(ctx([other.name]), local, 2, []), (error: { code?: string; message?: string }) => error.code === 'STACK_LOCAL_READY' && (error.message ?? '').includes(other.name));
});

test('stack up: the readiness window opens when the wait starts, so time up spent before it (a heavy-slot queue, the migrate) never shortens it', async (t) => {
  const local = loadLocalConfig({ repoRoot: sampleApp(t), env: 'dev/app' });
  // A lane pull on a busy host: compose up queued for a heavy slot and the migrate ran past the 180 s timeout before the api was spawned;
  // the api then needed about 40 s to boot and up refused STACK_LOCAL_READY on its first probe though the api was healthy.
  const upStarted = 0;
  let clock = upStarted + 200_000;
  const bootedAt = clock + 40_000;
  const answered = { status: 200, text: () => Promise.resolve('') } as Response;
  const fetch = (() => (clock >= bootedAt ? Promise.resolve(answered) : Promise.reject(new Error('fetch failed')))) as unknown as StackIo['fetch'];
  const ctx = stubCtx(t, { fetch, now: () => (clock += 1000) });
  const lines = await waitReady(ctx, local, 180, []);
  assert.ok(lines.length > 0 && lines.every((line) => line.startsWith('ok    ready')), lines.join(' | '));
});
