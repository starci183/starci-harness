// proves: BRANCH_MAIN_NOT_ON_DEV
// proves: BRANCH_MAIN_NOT_ON_DEV
// proves: BRANCH_DEV_NOT_ON_MAIN
// proves: BRANCH_DEV_NOT_ON_MAIN
// proves: BRANCH_MAIN_NOT_CHECKED_OUT
// proves: BRANCH_MAIN_NOT_CHECKED_OUT
// The two long-lived branches of an app (contexts/lane/branch/app-branches.yaml) held by the managed pre-push hook, run against disposable git repositories:
// main moves only to a commit on dev, dev always contains main, and a push of main is judged as main.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, push, ref, repository, ZERO } from './helpers/pre-push-fixture.mjs';

const HOOK = fs.readFileSync(new URL('../templates/app/hooks/husky/pre-push', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
const fixture = (t: TestContext) => repository(t, HOOK);
const commit = (root: string, text: string): string => {
  fs.writeFileSync(path.join(root, 'a.txt'), text);
  git(root, 'commit', '-qam', text);
  return git(root, 'rev-parse', 'HEAD');
};

test('the happy path: main fast-forwards to a commit on dev, judged as main by the full gate; dev runs the fast level, another branch its own profile', t => {
  const repo = fixture(t);
  const released = push(repo, [ref('refs/heads/main', repo.head, repo.older)]);
  assert.equal(released.status, 0, released.stderr);
  assert.match(released.stdout, /app check judged branch: main/);
  const worked = push(repo, [ref('refs/heads/dev', repo.head, repo.older)]);
  assert.equal(worked.status, 0, worked.stderr);
  assert.match(worked.stdout, /app check level dev/);
  const other = push(repo, [ref('refs/heads/ui/3', repo.head)]);
  assert.equal(other.status, 0);
  assert.match(other.stdout, /judged branch: \(the checkout\).*level full/);
});

test('the integration branch the lanes land into runs the fast level as dev does; any other branch is judged at the full level', t => {
  const repo = repository(t, HOOK, { landInto: 'dev2' });
  const landed = push(repo, [ref('refs/heads/dev2', repo.head, repo.older)]);
  assert.equal(landed.status, 0, landed.stderr);
  assert.match(landed.stdout, /app check level dev, push refs: .*refs\/heads\/dev2/);
  const together = push(repo, [ref('refs/heads/dev2', repo.head, repo.older), ref('refs/heads/dev', repo.head, repo.older)]);
  assert.match(together.stdout, /app check level dev/);
  const other = push(repo, [ref('refs/heads/dev3', repo.head)]);
  assert.match(other.stdout, /level full/);
  const plain = fixture(t);
  const elsewhere = push(plain, [ref('refs/heads/dev2', plain.head)]);
  assert.match(elsewhere.stdout, /level full/);
});

test('a push of main from a dev checkout, and a release tag, are judged as main whatever branch is checked out', t => {
  const repo = fixture(t);
  git(repo.root, 'checkout', '-q', 'dev');
  const tip = commit(repo.root, 'work on dev');
  git(repo.root, 'push', '-q', repo.origin, 'dev');
  const promoted = push(repo, [ref('refs/heads/main', tip, repo.head)]);
  assert.equal(promoted.status, 0, promoted.stderr);
  assert.match(promoted.stdout, /app check judged branch: main/);
  git(repo.root, 'tag', '-a', 'v1.0.0', tip, '-m', 'notes');
  const tagged = push(repo, [ref('refs/tags/v1.0.0', git(repo.root, 'rev-parse', 'refs/tags/v1.0.0'))]);
  assert.equal(tagged.status, 0, tagged.stderr);
  assert.match(tagged.stdout, /app check judged branch: main/);
});

test('BRANCH_MAIN_NOT_ON_DEV: main moves to a commit the dev of the remote holds, asked at the push; the dev of this checkout decides nothing', t => {
  const repo = fixture(t);
  const ahead = commit(repo.root, 'committed on main directly');
  const main = [ref('refs/heads/main', ahead, repo.head)];
  const direct = push(repo, main);
  assert.equal(direct.status, 1);
  assert.match(direct.stderr, /BRANCH_MAIN_NOT_ON_DEV: refs\/heads\/main is closed: the commit is not on origin\/dev/);
  git(repo.root, 'branch', '-f', 'dev', ahead);
  git(repo.root, 'update-ref', 'refs/remotes/origin/dev', ahead);
  const local = push(repo, main);
  assert.equal(local.status, 1, 'a local dev, or an old word of the remote one, does not make it a commit on dev');
  assert.match(local.stderr, /not on origin\/dev/);
  git(repo.root, 'push', '-q', repo.origin, `${ahead}:refs/heads/dev`);
  git(repo.root, 'branch', '-f', 'dev', repo.older);
  git(repo.root, 'update-ref', 'refs/remotes/origin/dev', repo.older);
  const stale = push(repo, main);
  assert.equal(stale.status, 0, `a dev that was not pulled here refuses nothing: ${stale.stderr}`);
});

test('BRANCH_MAIN_NOT_ON_DEV: a remote with no dev and a remote that cannot be read are refused; main alone into an empty remote is refused', t => {
  const repo = fixture(t);
  const main = [ref('refs/heads/main', repo.head, repo.older)];
  git(repo.root, 'push', '-q', repo.origin, ':refs/heads/dev');
  const none = push(repo, main);
  assert.equal(none.status, 1);
  assert.match(none.stderr, /BRANCH_MAIN_NOT_ON_DEV.*origin has no dev branch/);
  git(repo.root, 'remote', 'set-url', 'origin', `${repo.origin}-gone`);
  const unread = push(repo, main);
  assert.equal(unread.status, 1);
  assert.match(unread.stderr, /BRANCH_MAIN_NOT_ON_DEV.*origin\/dev could not be fetched/);
  const alone = push(repo, [ref('refs/heads/main', repo.head)]);
  assert.equal(alone.status, 1, 'main alone into an empty remote is refused');
  assert.match(alone.stderr, /BRANCH_MAIN_NOT_ON_DEV.*first push into an empty remote pushes main and dev together/);
});

test('the one bootstrap path: the first push into an empty remote pushes main and dev together, both at the same commit', t => {
  const repo = fixture(t);
  const together = push(repo, [ref('refs/heads/main', repo.head), ref('refs/heads/dev', repo.head)]);
  assert.equal(together.status, 0, together.stderr);
  const ahead = commit(repo.root, 'dev is one ahead');
  git(repo.root, 'branch', '-f', 'dev', ahead);
  const apart = push(repo, [ref('refs/heads/main', ahead), ref('refs/heads/dev', repo.older)]);
  assert.equal(apart.status, 1, 'main and dev at different commits are refused');
  const differ = push(repo, [ref('refs/heads/main', repo.head), ref('refs/heads/dev', ahead)]);
  assert.equal(differ.status, 1, 'the first push of main needs dev at the same commit as main');
  assert.match(differ.stderr, /BRANCH_MAIN_NOT_ON_DEV/);
});

test('main and dev pushed together: the dev being pushed is the dev main must be on', t => {
  const repo = fixture(t);
  const ahead = commit(repo.root, 'one commit for both');
  const both = push(repo, [ref('refs/heads/main', ahead, repo.head), ref('refs/heads/dev', ahead, repo.head)]);
  assert.equal(both.status, 0, both.stderr);
  const apart = push(repo, [ref('refs/heads/main', ahead, repo.head), ref('refs/heads/dev', repo.head, repo.older)]);
  assert.equal(apart.status, 1);
  assert.match(apart.stderr, /BRANCH_MAIN_NOT_ON_DEV.*not on the dev pushed with it/);
});

test('BRANCH_MAIN_NOT_CHECKED_OUT: the commit of a main push is the checked-out HEAD, the tree the check judges', t => {
  const repo = fixture(t);
  const result = push(repo, [ref('refs/heads/main', repo.older, repo.older)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /BRANCH_MAIN_NOT_CHECKED_OUT: refs\/heads\/main is closed: it is not the checked-out commit/);
});

test('BRANCH_DEV_NOT_ON_MAIN: dev that lacks main, diverges from it or is deleted is refused; dev ahead of main passes', t => {
  const repo = fixture(t);
  const behind = push(repo, [ref('refs/heads/dev', repo.older, repo.head)]);
  assert.equal(behind.status, 1);
  assert.match(behind.stderr, /BRANCH_DEV_NOT_ON_MAIN: refs\/heads\/dev is closed: dev does not contain main/);
  git(repo.root, 'checkout', '-q', '-b', 'fork', repo.older);
  const diverged = commit(repo.root, 'diverged from main');
  assert.match(push(repo, [ref('refs/heads/dev', diverged, repo.head)]).stderr, /BRANCH_DEV_NOT_ON_MAIN/);
  const deleted = push(repo, [ref('refs/heads/dev', ZERO, repo.head)]);
  assert.equal(deleted.status, 1);
  assert.match(deleted.stderr, /a push never deletes dev/);
  git(repo.root, 'checkout', '-q', 'main');
  git(repo.root, 'checkout', '-q', '-b', 'ahead');
  const forward = commit(repo.root, 'dev ahead of main');
  assert.equal(push(repo, [ref('refs/heads/dev', forward, repo.head)]).status, 0);
  git(repo.root, 'update-ref', 'refs/remotes/origin/main', forward);
  const origin = push(repo, [ref('refs/heads/dev', repo.head, repo.head)]);
  assert.equal(origin.status, 1, 'dev must contain the main origin holds too');
  assert.match(origin.stderr, /does not contain origin\/main/);
});
