// The lint ratchet of the staged files (`starci app check --ratchet`) during a merge takes only the files that differ from BOTH parents, the ones the merge
// itself writes; a file taken unchanged from the other side was judged when it landed.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { stagedTouched } from './ratchet.mjs';
import { git } from '../test/helpers/pre-push-fixture.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';

test('in a merge the ratchet takes the file solved by hand alone; after it, every staged source file', (t) => {
  const root = mkdtemp(t, 'hfs-ratchet-merge-');
  const write = (file: string, text: string): void => { fs.mkdirSync(path.join(root, 'be'), { recursive: true }); fs.writeFileSync(path.join(root, 'be', file), text); };
  const commit = (message: string): void => { git(root, 'add', '-A'); git(root, 'commit', '-q', '-m', message); };
  git(root, 'init', '-q', '-b', 'lane');
  write('both.ts', 'base\n');
  commit('base');
  git(root, 'checkout', '-q', '-b', 'dev');
  write('dev.ts', 'dev\n'); write('both.ts', 'dev\n');
  commit('dev');
  git(root, 'checkout', '-q', 'lane');
  write('lane.ts', 'lane\n'); write('both.ts', 'lane\n');
  commit('lane');
  assert.equal(spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.t', 'merge', '--no-commit', 'dev'], { cwd: root, windowsHide: true }).status, 1, 'the two sides conflict');
  write('both.ts', 'solved\n');
  git(root, 'add', '-A');
  assert.deepEqual(stagedTouched(root).map((touched) => touched.file), ['be/both.ts']);
  git(root, 'commit', '-q', '-m', 'merged');
  for (const file of ['both.ts', 'dev.ts', 'lane.ts']) write(file, 'next\n');
  git(root, 'add', '-A');
  assert.deepEqual(stagedTouched(root).map((touched) => touched.file), ['be/both.ts', 'be/dev.ts', 'be/lane.ts']);
});
