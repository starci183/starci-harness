// The managed pre-commit hook hands its files to a tool in batches of 50. The first batch that is red, or that the queue of the host refused, ends the hook:
// no other batch and no later step starts. The real hook runs in a real repository, with a fake npx that records each call and fails the ones it is told to.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const HOOK = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-commit', import.meta.url), 'utf8').replace(/\r\n/g, '\n').replace('{{header}}', '#');
const env = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_')));
const NPX = `#!/bin/sh
case "$*" in
  *"--gate lint"*) echo blocking ;;
  *"--gate format"*) echo on ;;
  *"app check --staged"*) ;;
  *) for tool in turbo eslint stylelint prettier; do
       case " $* " in *" $tool "*) echo "$tool" >> "$LOG"; if [ "$tool" = "$RED" ]; then exit 1; fi; exit 0 ;; esac
     done ;;
esac
`;
const shFound = spawnSync('sh', ['-c', 'true']).status === 0;

/** A repository whose next commit has 120 files of one kind, and how the hook ends there when the tool `red` fails: its exit and the tools it called. */
function stagedRepo(t: TestContext, nameOf: (at: number) => string): (red: string) => { status: number | null; called: string[] } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-first-red-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const ok = (...args: string[]): void => { const run = spawnSync('git', args, { cwd: root, encoding: 'utf8', env, windowsHide: true }); assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`); };
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  ok('init', '-q', '-b', 'lane');
  for (const [key, value] of [['user.name', 'x'], ['user.email', 'x@x.test'], ['core.autocrlf', 'false']] as const) ok('config', key, value);
  write('.gitignore', 'bin/\nlog\n');
  write('eslint.config.mjs', '');
  write('fe/packages/kit/package.json', '{}');
  ok('add', '-A');
  ok('commit', '-q', '-m', 'base');
  for (let at = 0; at < 120; at += 1) write(nameOf(at), 'next\n');
  ok('add', '-A');
  write('bin/npx', NPX);
  fs.chmodSync(path.join(root, 'bin/npx'), 0o755);
  return (red) => {
    write('log', '');
    const run = spawnSync('sh', ['-e', '-c', `PATH="$PWD/bin:$PATH"\n${HOOK}`], { cwd: root, encoding: 'utf8', env: { ...env, RED: red, LOG: `${root.replaceAll('\\', '/')}/log` }, windowsHide: true });
    return { status: run.status, called: fs.readFileSync(path.join(root, 'log'), 'utf8').split('\n').filter((line) => line !== '') };
  };
}

const CASES: readonly { readonly kind: string; readonly nameOf: (at: number) => string; readonly green: readonly string[]; readonly red: Readonly<Record<string, readonly string[]>> }[] = [
  { kind: 'back-end sources', nameOf: (at) => `be/f${at}.ts`, green: ['eslint', 'prettier'], red: { eslint: ['eslint'], prettier: ['eslint', 'eslint', 'eslint', 'prettier'] } },
  { kind: 'front-end sources', nameOf: (at) => `fe/f${at}.ts`, green: ['turbo', 'eslint', 'prettier'], red: { turbo: ['turbo'], eslint: ['turbo', 'eslint'] } },
  { kind: 'package sources', nameOf: (at) => `packages/f${at}.ts`, green: ['turbo', 'eslint', 'prettier'], red: { turbo: ['turbo'], eslint: ['turbo', 'eslint'] } },
  { kind: 'style sheets', nameOf: (at) => `fe/f${at}.css`, green: ['stylelint', 'prettier'], red: { stylelint: ['stylelint'] } },
];

for (const { kind, nameOf, green, red } of CASES) {
  test(`the first red batch of ${kind} ends the hook: no other batch, no later step`, { skip: !shFound }, (t) => {
    const hook = stagedRepo(t, nameOf);
    const passed = hook('none');
    assert.equal(passed.status, 0);
    for (const tool of green) assert.equal(passed.called.filter((name) => name === tool).length, 3, `120 files are three batches of ${tool}`);
    for (const [tool, called] of Object.entries(red)) {
      const ended = hook(tool);
      assert.notEqual(ended.status, 0, `a red ${tool} refuses the commit`);
      assert.deepEqual(ended.called, called, `a red ${tool}`);
    }
  });
}
