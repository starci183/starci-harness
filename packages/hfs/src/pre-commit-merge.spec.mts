// The managed pre-commit hook during a merge: lint, prettier and the lint ratchet take only the files that differ from BOTH parents (the ones this commit
// itself wrote); a file taken unchanged from the other side was linted when it landed. The real hook runs in a real merge, with a fake npx that records.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { stagedTouched } from '../lint/ratchet.mjs';

const HOOK = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-commit', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace('{{header}}', '#');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const NPX = `#!/bin/sh
case "$*" in
  *"--gate lint"*) echo "$LINT" ;;
  *"--gate format"*) echo on ;;
  *"app check --staged"*) echo checked >> "$LOG" ;;
  *eslint*|*stylelint*|*prettier*) echo "$*" >> "$LOG" ;;
esac
`;
/** The files of the merge below: one only dev wrote, one only the lane wrote, one both wrote and the merge solved by hand. */
const FILES = ['be/from-dev.ts', 'be/from-lane.ts', 'be/solved by hand.ts', 'fe/from-dev.css', 'fe/from-lane.css', 'fe/solved.css'];

function mergeRepo(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-merge-hook-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const git = (...args: string[]) => spawnSync('git', args, { cwd: root, encoding: 'utf8', env, windowsHide: true });
  const ok = (...args: string[]): void => { const run = git(...args); assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`); };
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  const commit = (message: string): void => { ok('add', '-A'); ok('commit', '-q', '-m', message); };
  ok('init', '-q', '-b', 'lane');
  for (const [key, value] of [['user.name', 'x'], ['user.email', 'x@x.test'], ['core.autocrlf', 'false']] as const) ok('config', key, value);
  write('.gitignore', 'bin/\nlog\n');
  write('be/solved by hand.ts', 'base\n');
  write('fe/solved.css', 'base\n');
  commit('base');
  ok('checkout', '-q', '-b', 'dev');
  write('be/from-dev.ts', 'dev\n'); write('fe/from-dev.css', 'dev\n'); write('be/solved by hand.ts', 'dev\n'); write('fe/solved.css', 'dev\n');
  commit('dev');
  ok('checkout', '-q', 'lane');
  write('be/from-lane.ts', 'lane\n'); write('fe/from-lane.css', 'lane\n'); write('be/solved by hand.ts', 'lane\n'); write('fe/solved.css', 'lane\n');
  commit('lane');
  assert.notEqual(git('merge', '--no-commit', 'dev').status, 0, 'the two sides conflict');
  write('be/solved by hand.ts', 'both\n'); write('fe/solved.css', 'both\n');
  ok('add', '-A');
  write('bin/npx', NPX);
  fs.chmodSync(path.join(root, 'bin/npx'), 0o755);
  write('log', '');
  const hook = (lint: string): string => {
    write('log', '');
    const run = spawnSync('sh', ['-e', '-c', `PATH="$PWD/bin:$PATH"\n${HOOK}`], { cwd: root, encoding: 'utf8', env: { ...env, LINT: lint, LOG: `${root.replaceAll('\\', '/')}/log` }, windowsHide: true });
    assert.equal(run.status, 0, run.stderr);
    return fs.readFileSync(path.join(root, 'log'), 'utf8');
  };
  return { root, ok, write, hook };
}
const shFound = spawnSync('sh', ['-c', 'true']).status === 0;
const line = (log: string, tool: string): string => log.split('\n').filter((text) => text.includes(tool)).join('\n');

test('a merge commit lints and formats only what differs from both parents; the staged guard still runs', { skip: !shFound }, (t) => {
  const log = mergeRepo(t).hook('blocking');
  assert.match(log, /^checked$/mu);
  assert.equal(line(log, 'eslint').split(' -- ').at(-1), 'solved by hand.ts');
  assert.match(line(log, 'stylelint'), / -- stylelint solved\.css$/u);
  assert.equal(line(log, 'prettier').split(' -- ').at(-1), 'be/solved by hand.ts fe/solved.css');
});

test('the lint ratchet follows the same list in a merge', (t) => {
  const { root } = mergeRepo(t);
  assert.deepEqual(stagedTouched(root).map((touched) => touched.file), ['be/solved by hand.ts']);
});

test('outside a merge every staged file is taken', { skip: !shFound }, (t) => {
  const { root, ok, write, hook } = mergeRepo(t);
  ok('commit', '-q', '-m', 'merged');
  for (const file of FILES) write(file, 'next\n');
  ok('add', '-A');
  const log = hook('blocking');
  assert.equal(line(log, 'eslint').split(' -- ').at(-1), 'from-dev.ts from-lane.ts solved by hand.ts');
  assert.equal(line(log, 'prettier').split(' -- ').at(-1), FILES.join(' '));
  assert.equal(stagedTouched(root).length, FILES.filter((file) => file.endsWith('.ts')).length);
});
