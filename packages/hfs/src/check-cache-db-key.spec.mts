// The db record stands on the code that judges and on everything the db rules read: the inputs in the tree, at the base and at HEAD, and the release before this one.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { dbKeyExtras } from '../cache/drift-inputs.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

function repo(t: TestContext) {
  const root = mkdtemp(t, 'starci-db-key-');
  const git = (...args: string[]): string => execFileSync('git', ['-c', 'user.name=spec', '-c', 'user.email=spec@example.invalid', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false', ...args], { cwd: root, encoding: 'utf8' }).trim();
  const commit = (files: Record<string, string>): void => {
    for (const [file, text] of Object.entries(files)) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
    git('add', '-A');
    git('commit', '-qm', 'step');
  };
  git('init', '-q', '-b', 'work');
  return { root, git, commit };
}

test('the db key moves with the db files at HEAD and with the release the contract migrations are judged against, never with unrelated work', (t) => {
  const r = repo(t);
  r.commit({ 'hfs.json': '{}\n', 'db/migrations/20260101000000_create_note.sql': 'CREATE TABLE note (id int);\n' });
  const first = dbKeyExtras(r.root, 'none');
  assert.ok(first !== null);
  r.commit({ 'fe/page.ts': 'export const page = 1;\n' });
  assert.deepEqual(dbKeyExtras(r.root, 'none'), first, 'unrelated work');
  r.commit({ 'db/migrations/20260102000000_drop_note.contract.sql': 'DROP TABLE note;\n' });
  const second = dbKeyExtras(r.root, 'none');
  assert.notEqual(second?.['head-inputs'], first['head-inputs'], 'a migration committed: HEAD owns the append boundary');
  r.git('tag', 'v0.0.1', 'HEAD~1');
  assert.notEqual(dbKeyExtras(r.root, 'none')?.['release'], second?.['release'], 'a release tag appeared');
});

test('the db key holds the digest of the code that judges', (t) => {
  const r = repo(t);
  r.commit({ 'hfs.json': '{}\n' });
  assert.match(dbKeyExtras(r.root, 'none')?.['judge'] ?? '', /^[0-9a-f]{40,}$/u);
});

test('a quoted database path is part of the baseline even with Git path quoting on', t => {
  const r = repo(t);
  r.git('config', 'core.quotePath', 'true');
  const file = 'db/migrations/20260101000000_đơn.sql';
  r.commit({ 'hfs.json': '{}\n', [file]: 'SELECT 1;\n' });
  const before = dbKeyExtras(r.root, 'HEAD');
  r.commit({ [file]: 'SELECT 2;\n' });
  const after = dbKeyExtras(r.root, 'HEAD');
  assert.notEqual(after?.['base-inputs'], before?.['base-inputs']);
  assert.notEqual(after?.['head-inputs'], before?.['head-inputs']);
});
