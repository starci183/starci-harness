// The managed pre-push hook scans every commit the remote does not hold yet, each by itself, on any branch: an app has no commit hook, and a secret that a later
// commit removes would be published all the same. Run against disposable git repositories; no value is ever printed.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { scanCommits } from '../runtime/scripts/guards/push-scan.mjs';
import { pushRefusals } from '../runtime/scripts/guards/release-push-gate.mjs';
import { git, push, ref, repository, ZERO, type PrePushRepository } from './helpers/pre-push-fixture.mjs';

const HOOK = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-push', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
const VALUE = ['q7Rk2', 'vB9xT', '4mZp8', 'LwN3c'].join('');
const SECRET = `const databasePassword = '${VALUE}';\n`;
const lane = (t: TestContext): PrePushRepository => {
  const repo = repository(t, HOOK);
  git(repo.root, 'checkout', '-q', '-b', 'lane/x', 'dev');
  return repo;
};
const commit = ({ root }: PrePushRepository, file: string, text: string | null): string => {
  if (text === null) fs.rmSync(path.join(root, file)); else fs.writeFileSync(path.join(root, file), text);
  git(root, 'add', '-A', '--', file);
  git(root, 'commit', '-q', '-m', 'work');
  return git(root, 'rev-parse', 'HEAD');
};
const refusals = (repo: PrePushRepository, tip: string, remote: string, remoteSha = ZERO): string[] => pushRefusals({ cwd: repo.root, remote, text: `refs/heads/lane/x ${tip} refs/heads/lane/x ${remoteSha}\n` });

test('a lane whose commits add nothing secret is pushed', t => {
  const repo = lane(t);
  const pushed = push(repo, [ref('refs/heads/lane/x', commit(repo, 'b.ts', 'export const b = 1;\n'))]);
  assert.equal(pushed.status, 0, pushed.stderr);
});

test('a secret one commit of a lane adds and the next removes refuses the push, names file and line and never the value', t => {
  const repo = lane(t);
  commit(repo, 'config.ts', `// first line\n${SECRET}`);
  const tip = commit(repo, 'config.ts', '// first line\n');
  const pushed = push(repo, [ref('refs/heads/lane/x', tip)]);
  assert.equal(pushed.status, 1);
  assert.match(pushed.stderr, /refs\/heads\/lane\/x.*in the commits it brings: .*config\.ts:2/);
  assert.match(pushed.stderr, /a later commit that removes it leaves it in the history/);
  assert.ok(!(pushed.stderr + pushed.stdout).includes(VALUE), 'the value is never printed');
});

test('an env file added and removed inside a lane refuses the push by its name', t => {
  const repo = lane(t);
  commit(repo, '.env', 'MODE=local\n');
  assert.match(refusals(repo, commit(repo, '.env', null), 'origin').join('\n'), /\.env/);
});

test('a commit the remote already holds is not scanned again, a remote pushed to by its address counts what it has', t => {
  const repo = lane(t);
  const old = commit(repo, 'config.ts', SECRET);
  const tip = commit(repo, 'config.ts', '// clean\n');
  assert.equal(refusals(repo, tip, 'origin').length, 1);
  assert.deepEqual(refusals(repo, tip, repo.origin, old), [], 'the address of a remote: the commits after the one it has');
  git(repo.root, 'update-ref', 'refs/remotes/origin/lane/x', old);
  assert.deepEqual(refusals(repo, tip, 'origin'), []);
  assert.deepEqual(refusals(repo, ZERO, 'origin', tip), [], 'deleting a branch brings no commit');
});

test('a merge is scanned for what it writes by hand, and the first commit of a repository is scanned whole', t => {
  const repo = lane(t);
  commit(repo, 'b.ts', 'lane\n');
  git(repo.root, 'checkout', '-q', '-b', 'side', 'dev');
  commit(repo, 'b.ts', 'side\n');
  git(repo.root, 'checkout', '-q', 'lane/x');
  const merge = spawnSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t.t', 'merge', '--no-commit', 'side'], { cwd: repo.root, encoding: 'utf8', windowsHide: true });
  assert.equal(merge.status, 1, `the two sides conflict: ${merge.stderr}`);
  const merged = commit(repo, 'b.ts', SECRET);
  const known = [`${merged}^1`, `${merged}^2`];
  assert.deepEqual(scanCommits({ cwd: repo.root, to: merged, known }).findings.map((finding) => finding.file), ['b.ts']);
  git(repo.root, 'checkout', '-q', '--orphan', 'fresh');
  const first = commit(repo, 'b.ts', `${SECRET}// root\n`);
  assert.equal(scanCommits({ cwd: repo.root, to: first, known: [] }).ok, false);
});

test('commits that cannot be read are not called clean', t => {
  const repo = lane(t);
  assert.match(refusals(repo, 'a'.repeat(40), 'origin').join('\n'), /the commits it brings could not run/);
});
