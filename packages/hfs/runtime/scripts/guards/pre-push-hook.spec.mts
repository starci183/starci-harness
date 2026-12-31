// The managed hook executes the bundled policy against real commits and outgoing ranges.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { git, push, ref, repository, ZERO } from '../../../test/helpers/pre-push-fixture.mjs';
import { APP } from '../../../test/helpers/hfs-cli-fixture.mjs';

const HOOK = fs.readFileSync(new URL('../../../templates/app/hooks/husky/pre-push', import.meta.url), 'utf8').split('\n').slice(1).join('\n');
const fixture = (t: TestContext) => repository(t, HOOK);

test('fast-forward main needs no annotated tag or release record, including the first push of main and dev together', t => {
  const repo = fixture(t);
  const first = push(repo, [ref('refs/heads/main', repo.head, ZERO), ref('refs/heads/dev', repo.head, ZERO)]);
  assert.equal(first.status, 0, first.stderr);
  const next = push(repo, [ref('refs/heads/main', repo.head, repo.older)]);
  assert.equal(next.status, 0, next.stderr);
});

test('the pushed main commit is the commit the check judges: a commit that is not checkout HEAD is refused', t => {
  const repo = fixture(t);
  const result = push(repo, [ref('refs/heads/main', repo.older), ref('refs/heads/dev', repo.older)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /BRANCH_MAIN_NOT_CHECKED_OUT/);
});

test('main deletion, rewind, divergent history and an unavailable remote tip refuse the push', t => {
  const repo = fixture(t);
  git(repo.root, 'checkout', '-q', '-b', 'other', repo.older);
  fs.writeFileSync(path.join(repo.root, 'a.txt'), 'divergent');
  git(repo.root, 'commit', '-qam', 'divergent');
  const divergent = git(repo.root, 'rev-parse', 'HEAD');
  for (const [local, remote] of [[ZERO, repo.head], [repo.older, repo.head], [divergent, repo.head], [repo.head, 'a'.repeat(40)]] as [string, string][]) {
    const result = push(repo, [ref('refs/heads/main', local, remote)]);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, /RIGHTS_PUSH_NOT_RELEASE/);
  }
});

test('a dirty secret range and an unreadable range fail closed without printing a value', t => {
  const repo = fixture(t);
  fs.writeFileSync(path.join(repo.root, '.env'), 'fixture only\n');
  git(repo.root, 'add', '.env');
  git(repo.root, 'commit', '-qm', 'forbidden file');
  git(repo.root, 'branch', '-f', 'dev');
  const head = git(repo.root, 'rev-parse', 'HEAD');
  const result = push(repo, [ref('refs/heads/main', head, repo.head)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /secret scan found.*\.env/);
  assert.doesNotMatch(result.stderr, /fixture only/);
  const unavailable = push(repo, [ref('refs/heads/main', 'b'.repeat(40))]);
  assert.equal(unavailable.status, 1);
  // The record gate runs first and reads the pushed commit too: a range nobody can read is refused there, before the secret scan.
  assert.match(unavailable.stderr, /the shapes could not be read.*refusing the push/);
});

test('annotated v tags can name any commit; lightweight tags and tag deletions refuse', t => {
  const repo = fixture(t);
  git(repo.root, 'tag', '-a', 'v0.3.4', repo.older, '-m', 'notes');
  const tag = git(repo.root, 'rev-parse', 'refs/tags/v0.3.4');
  assert.equal(push(repo, [ref('refs/tags/v0.3.4', tag)]).status, 0);
  git(repo.root, 'tag', 'v0.3.5');
  for (const [name, sha] of [['v0.3.5', repo.head], ['v0.3.4', ZERO]] as [string, string][]) {
    const result = push(repo, [ref(`refs/tags/${name}`, sha)]);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /RIGHTS_PUSH_NOT_RELEASE/);
  }
});

test('a push the bundled gate allows is still refused when the dependency push gate refuses', t => {
  const repo = repository(t, HOOK, { depsExit: 1 });
  const result = push(repo, [ref('refs/heads/main', repo.head, repo.older)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /DEPS_PIN_UNPUBLISHED/);
});

test('a push the bundled and dependency gates allow is still refused when the check is red', t => {
  const repo = repository(t, HOOK, { checkExit: 1 });
  const result = push(repo, [ref('refs/heads/main', repo.head, repo.older)]);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /app check: red/);
});

test('backups retain their push and delete behavior; another allowed ref cannot hide a main refusal', t => {
  const repo = fixture(t);
  for (const sha of [repo.head, ZERO]) assert.equal(push(repo, [ref('refs/backup/lane', sha)]).status, 0);
  const result = push(repo, [ref('refs/backup/lane', repo.head), ref('refs/heads/main', ZERO, repo.head)]);
  assert.equal(result.status, 1);
});

test('a repository that lands before its full check has nothing judged on a push of dev, and main is judged as always', t => {
  const repo = repository(t, HOOK.replace('{{devPush}}', 'unjudged'), { depsExit: 1 });
  const dev = push(repo, [ref('refs/heads/dev', repo.head, repo.older)]);
  assert.equal(dev.status, 0, dev.stderr);
  assert.doesNotMatch(`${dev.stdout}${dev.stderr}`, /DEPS_PIN_UNPUBLISHED/);
  for (const refs of [[ref('refs/heads/main', repo.head, repo.older)], [ref('refs/heads/main', repo.head, repo.older), ref('refs/heads/dev', repo.head, repo.older)], [ref('refs/heads/lane/x', repo.head, ZERO)]]) {
    const judged = push(repo, refs);
    assert.equal(judged.status, 1, judged.stderr);
    assert.match(judged.stderr, /DEPS_PIN_UNPUBLISHED/);
  }
});

test('a page without its shape.yaml leaves with no push, a push of dev nobody else judges included', t => {
  const repo = repository(t, HOOK.replace('{{devPush}}', 'unjudged'));
  const page = 'fe/apps/web/src/features/pages/HomePage';
  fs.writeFileSync(path.join(repo.root, 'hfs.json'), JSON.stringify(APP));
  fs.mkdirSync(path.join(repo.root, page), { recursive: true });
  fs.writeFileSync(path.join(repo.root, page, 'index.tsx'), 'export const HomePage = () => null\n');
  git(repo.root, 'add', 'fe');
  git(repo.root, 'commit', '-qm', 'a page');
  const lacking = push(repo, [ref('refs/heads/dev', git(repo.root, 'rev-parse', 'HEAD'), repo.head)]);
  assert.equal(lacking.status, 1, lacking.stderr);
  assert.match(lacking.stderr, /HFS_SLOT_REQUIRED_MISSING[\s\S]*fe\/apps\/web\/src\/features\/pages\/HomePage\/shape\.yaml/);
  fs.writeFileSync(path.join(repo.root, page, 'shape.yaml'), '');
  git(repo.root, 'add', 'fe');
  git(repo.root, 'commit', '-qm', 'its record');
  const whole = push(repo, [ref('refs/heads/dev', git(repo.root, 'rev-parse', 'HEAD'), repo.head)]);
  assert.equal(whole.status, 0, whole.stderr);
});
