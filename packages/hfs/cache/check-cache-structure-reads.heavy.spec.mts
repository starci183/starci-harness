// The edits of an app: a pin, a source, a commit, a migration.
// contexts/work/lane.md: a whole-program part of the structure step (cache/hfs-family.mts) is judged again when something its run read changed, and only then. The
// children run for real over a small app; the fingerprint stands still, so what is judged again is the key's doing alone.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git } from './git.mjs';
import { coveredBy } from './hfs-family.mjs';
import { write } from '../test/helpers/check-cache-structure-support.mjs';
import { ALL, APP, app, lock, manifest, parallelNode, runPass as pass, started, warmed } from '../test/helpers/check-cache-structure-reads-support.mjs';

/** The default app after its first pass, a copy for each case that starts there. */
const warmApp = warmed(app, started);

test('a raise repeats the analyses that loaded the package, a pin that nothing loads none', async (t) => {
  const { root, first } = await warmApp(t);
  assert.deepEqual(first, ALL);
  assert.deepEqual(await started(root), []);
  write(root, 'package.json', manifest('2'));
  write(root, 'package-lock.json', lock('1.0.0', '2.0.0'));
  assert.deepEqual(await started(root), [], 'no program reads that package, and no rule of a side the pins of the root');
  write(root, 'package-lock.json', lock('2.0.0', '2.0.0'));
  assert.deepEqual(await started(root), ['machine be'], 'the program of the machine loads its declarations; the unused-symbol analysis resolves the tracked sources alone');
});

test('an edit repeats its own side; a file outside the sides that a run read or looked for repeats the runs that did', async (t) => {
  const { root } = await warmApp(t);
  write(root, 'fe/src/list.ts', 'export const list = 3;\n');
  assert.deepEqual(await started(root), ['machine fe', 'unused-symbol fe']);
  write(root, 'docs/other.md', '# other\n');
  assert.deepEqual(await started(root), []);
  write(root, 'fe/src/__generated__/graphql.ts', 'export const generated = 2;\n');
  assert.deepEqual(await started(root), ['machine fe'], 'generated code counts for the run that read it: the unused-symbol analysis reads tracked files alone');
});

test('a commit changes what the machine is told of a file staged in one form and lying on disk in another', async (t) => {
  const { root } = await warmApp(t);
  const passed = async (): Promise<string[]> => {
    const labels: string[] = [];
    const child = parallelNode();
    await pass(root, { execute: async (request) => { labels.push(request.label); return child(request); }, realMachine: true });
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
  const { root } = await warmApp(t);
  const at = 'db/migrations/main/20260101000000_orders.sql';
  write(root, at, 'create table public.orders (id int primary key);\n');
  assert.deepEqual(await started(root), ['machine be'], 'a new one');
  assert.deepEqual(await started(root), []);
  write(root, at, 'create table public.orders (id int, code text unique);\n');
  assert.deepEqual(await started(root), ['machine be'], 'another text');
  fs.rmSync(path.join(root, ...at.split('/')));
  assert.deepEqual(await started(root), ['machine be'], 'none any more');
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
