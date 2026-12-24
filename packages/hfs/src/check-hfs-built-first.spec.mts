// The workspace packages a side reads through a build output are built before the architecture machine judges the side (cache/prepare.mts, cache/run.mts
// `runAnalysesStep`). The machine resolves the types of what it proves; against a missing `dist` it proved fewer contracts, so a warm round on a fresh tree
// (structure before the `types` step had built anything) and the gate after it wrote two records under one key, and the release saw its tree dirty after a
// green warm round. Proved here: two runs on one tree, the first with no `dist` and the second with the packages already built, write byte-identical hfs
// records; a change to a built package's tracked source re-keys the side that reads it; a failed build writes no whole-program record.
import test, { type TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { silentProgress } from '../cache/progress.mjs';
import { createDiskSession } from '../cache/session.mjs';
import { unmadeOf, prepareInputs } from '../cache/prepare.mjs';
import type { AppPassParts } from '../cache/run.mjs';
import { sideKey } from '../cache/side-key.mjs';
import type { CommandRun } from '../cache/steps.mjs';
import type { MachineFn } from '../runtime/scripts/hfs/check.mjs';
import { trackedFiles } from '../runtime/scripts/hfs/check.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { analysisNode, appRepo, FILES, PORTABLE, structurePass, write } from './check-cache-structure-support.mjs';

const json = (value: unknown): string => `${JSON.stringify(value)}\n`;
const DIST = 'packages/lib/dist/index.d.ts';

/** The fixture app with a root workspace package `packages/lib` that exports its build output (`dist/`), which the back end reads. */
const WITH_LIB: Record<string, string> = {
  ...FILES,
  'package.json': json({ name: 'demo', private: true, workspaces: ['packages/*'] }),
  '.gitignore': '__generated__/\nnode_modules/\ndist/\n',
  'packages/lib/package.json': json({ name: '@demo/lib', private: true, types: './dist/index.d.ts', main: './dist/index.js', scripts: { build: 'tsc' } }),
  'packages/lib/src/index.ts': 'export interface Payload { readonly id: string }\n',
};

/** A machine whose report depends on what is on disk, as the real one's coverage does: it proves the contract only when the library's declarations exist. */
const diskMachine = (root: string, seen: boolean[]): MachineFn => ({ repositoryRoot }) => {
  const built = fs.existsSync(path.join(root, DIST));
  if (path.basename(repositoryRoot) === 'be') seen.push(built);
  return { ok: true, files: 1, kinds: [], violations: [], errors: [], coverage: { details: built ? [] : ['be/src/notes.ts cannot prove the public input type of Notes.take'] } } as never;
};

/** One structure step over `root`; the command port "builds" the library by writing its declarations (or fails), and logs its calls. */
async function step(root: string, home: string, options: { fail?: boolean } = {}): Promise<{ calls: string[]; seen: boolean[]; parts: AppPassParts }> {
  const tracked = trackedFiles(root);
  const session = createDiskSession({ root, tracked, env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE });
  const parts: AppPassParts = {};
  const calls: string[] = [];
  const seen: boolean[] = [];
  const command: CommandRun = async (request) => {
    calls.push(`${path.relative(root, request.cwd).split(path.sep).join('/')}: ${request.argv.join(' ')}`);
    if (options.fail) return { status: 1, stdout: '', stderr: 'error TS2304\n' };
    write(root, DIST, 'export interface Payload { readonly id: string }\n');
    write(root, 'packages/lib/dist/index.js', 'export {};\n');
    return { status: 0, stdout: '', stderr: '' };
  };
  const prepared = await prepareInputs({ session, repoRoot: root, tracked, env: { STARCI_CACHE_HOME: home }, run: command });
  parts.pass = await structurePass(session, { repoRoot: root, tracked, hfs: true, secrets: false, presets: bundledPresets(), harness: { version: '0.0.0' }, execute: analysisNode(), unmade: unmadeOf(prepared), machine: diskMachine(root, seen) });
  const flushed = session.flush();
  if (flushed.warnings.length > 0) throw new Error(flushed.warnings.join('; '));
  return { calls, seen, parts };
}

/** The bytes of every committed hfs record file. */
const recordBytes = (root: string): Map<string, string> => {
  const folder = path.join(root, '.starcistacks', 'cache', 'check', 'hfs');
  const found = new Map<string, string>();
  const walk = (dir: string): void => {
    if (!fs.existsSync(dir)) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) walk(full); else found.set(path.relative(folder, full).split(path.sep).join('/'), fs.readFileSync(full, 'utf8'));
    }
  };
  walk(folder);
  return found;
};

/** The record files whose bytes differ between two runs, each with its first differing line (empty when the runs wrote the same bytes). */
const differing = (left: Map<string, string>, right: Map<string, string>): string[] => [...new Set([...left.keys(), ...right.keys()])].sort().flatMap((file) => {
  if (left.get(file) === right.get(file)) return [];
  const a = (left.get(file) ?? '').split('\n');
  const b = (right.get(file) ?? '').split('\n');
  const at = a.findIndex((line, index) => line !== b[index]);
  return [`${file}: ${(a[at] ?? '<none>').slice(0, 300)} | ${(b[at] ?? '<none>').slice(0, 300)}`];
});

const machineRecord = (root: string): string | undefined => [...recordBytes(root).values()].flatMap((text) => text.split('\n')).find((line) => line.includes('"step":"machine"') && line.includes('"path":"be"'));

/** A cache home outside the repository (one inside it would be an untracked root entry the hfs rules report). */
function cacheHome(t: TestContext): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-built-first-home-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function lib(t: TestContext): { root: string; home: string } {
  return { root: appRepo(t, WITH_LIB), home: cacheHome(t) };
}

test('the structure step builds the packages a side reads before the machine judges it, and not again while their stamp holds', async (t) => {
  const { root, home } = lib(t);
  assert.ok(!fs.existsSync(path.join(root, DIST)), 'a fresh tree holds no build output');
  const first = await step(root, home);
  assert.equal(first.calls.filter((call) => call === 'packages/lib: npm run build').length, 1, 'the library is built first');
  assert.deepEqual(first.seen, [true], 'the machine judged the back end with the declarations present');
  assert.ok(machineRecord(root)?.includes('"details":[]'), 'the record holds the coverage of the built program');
  const second = await step(root, home);
  assert.deepEqual(second.calls, [], 'a fresh stamp and present outputs build nothing');
});

test('two runs on one tree write byte-identical records: one on a fresh tree, one after the packages were built (the warm round and the gate)', async (t) => {
  const { root, home: warmHome } = lib(t);
  await step(root, warmHome);
  const warm = recordBytes(root);
  // The warm round's later `types` step builds the library (whatever the structure step did), so the gate finds its declarations on disk.
  write(root, DIST, 'export interface Payload { readonly id: string }\n');
  write(root, 'packages/lib/dist/index.js', 'export {};\n');
  // The gate: the same tree, the packages built, and every record recomputed (a new cache home has no stamps; the records are removed).
  fs.rmSync(path.join(root, '.starcistacks'), { recursive: true, force: true });
  await step(root, cacheHome(t));
  assert.deepEqual(differing(warm, recordBytes(root)), [], 'the warm round and the gate write the same bytes');
  // And the reverse order: a stale or absent dist at the warm round is rebuilt from the tracked sources first.
  fs.rmSync(path.join(root, 'packages', 'lib', 'dist'), { recursive: true, force: true });
  fs.rmSync(path.join(root, '.starcistacks'), { recursive: true, force: true });
  await step(root, warmHome);
  assert.deepEqual(differing(warm, recordBytes(root)), [], 'a removed dist is rebuilt before the machine reads it');
});

test('a built package\'s tracked source is part of the key of the side that reads it; its build output is not', async (t) => {
  const { root, home } = lib(t);
  await step(root, home);
  const keyOf = (): string => sideKey(root, createDiskSession({ root, tracked: trackedFiles(root), env: {}, progress: silentProgress, journalRoot: false, fingerprint: PORTABLE }).index, 'be').key;
  const before = keyOf();
  write(root, 'packages/lib/dist/index.d.ts', 'export interface Payload { readonly id: number }\n');
  assert.equal(keyOf(), before, 'the build output is no input');
  write(root, 'packages/lib/src/index.ts', 'export interface Payload { readonly id: number }\n');
  assert.notEqual(keyOf(), before, 'an edit of the package source re-keys the back end');
});

test('a failed build leaves the whole-program parts unjudged, by name and without a record; the other rules still run', async (t) => {
  const { root, home } = lib(t);
  const run = await step(root, home, { fail: true });
  assert.ok(run.parts.pass !== undefined, 'the structure pass ran');
  assert.deepEqual(run.seen, [], 'the machine is not asked about a program that is not whole');
  assert.deepEqual([...run.parts.pass?.heavySkipped ?? []].sort(), ['contract-emit', 'machine (be)', 'machine (fe)', 'unused-symbol (be)', 'unused-symbol (fe)']);
  assert.equal(machineRecord(root), undefined, 'the machine of an incomplete program is not recorded');
  await step(root, home);
  assert.ok(machineRecord(root)?.includes('"details":[]'), 'the next run with the package built writes the true record');
});
