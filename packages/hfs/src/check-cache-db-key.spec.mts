// The db record stands on the code that judges and on everything the db rules read: the inputs in the tree, at the base and at HEAD, and the release before this one.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import type { CacheRecord, CheckSession } from '../cache/types.mjs';
import { localRecordsOf, replaceLocalRecords } from '../cache/records.mjs';
import { silentProgress } from '../cache/progress.mjs';
import { createDiskSession } from '../cache/session.mjs';
import { checkDatabase } from '../runtime/scripts/hfs/rules/database.mjs';
import { DB_FOLDER, dbKeyExtras, runDbFamily } from '../cache/db-family.mjs';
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

test('a cached path issue is reported and recorded with the current wording, including after a repeat', async (t) => {
  const r = repo(t);
  const tracked = ['hfs.json', 'supabase', 'outside.sql', 'db/unplaced.sql', 'db/bootstrap.sql'];
  r.commit(Object.fromEntries(tracked.map(file => [file, file === 'hfs.json' ? '{}' : 'SELECT 1;'])));
  const options = { root: r.root, tracked, env: { STARCI_CACHE_HOME: path.join(r.root, 'node_modules', '.tool-cache') }, progress: silentProgress, journalRoot: false as const, fingerprint: { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] } };
  const check = (session: CheckSession) => runDbFamily(session, { repoRoot: r.root, tracked });
  const warm = createDiskSession(options);
  const original = await check(warm);
  const paths = original.findings.filter(finding => finding.code === 'DB_MIGRATION_PATH');
  assert.deepEqual(paths.map(item => item.path), ['supabase', 'outside.sql', 'db/unplaced.sql']);
  assert.deepEqual(original.findings, await checkDatabase({ repoRoot: r.root, files: tracked }));
  // The previous release named the very same issues differently. Its text is history, never today's answer.
  const oldWords = (name: string, value: unknown) => name === 'message' ? 'prior wording' : value;
  const records = localRecordsOf(warm, DB_FOLDER).map(record => record.step === 'db-path'
    ? JSON.parse(JSON.stringify(record, oldWords)) as CacheRecord
    : record);
  replaceLocalRecords(warm, DB_FOLDER, records);
  assert.deepEqual(warm.flush().warnings, []);
  for (const first of [true, false]) {
    const session = createDiskSession(options);
    const { findings, report } = await check(session);
    assert.equal(report.checked, 0);
    assert.deepEqual(findings, original.findings);
    assert.equal(report.newFindings, first ? paths.length : 0);
    assert.equal(report.fixedFindings, first ? paths.length : 0);
    assert.equal(report.knownFindings, findings.length - report.newFindings);
    assert.deepEqual(session.flush().warnings, []);
  }
});

test('SQL checks reuse equivalent or frontend-only hfs.json edits and see database edits immediately', async (t) => {
  const r = repo(t);
  const migration = 'db/migrations/core/20260101000000_create-note.sql';
  const tracked = ['hfs.json', 'db/unplaced.sql', migration];
  r.commit({ 'hfs.json': '{}\n', 'db/unplaced.sql': 'SELECT 1;\n', [migration]: 'CREATE TABLE public.note (id int);\n' });
  const options = { root: r.root, tracked, env: { STARCI_CACHE_HOME: path.join(r.root, 'node_modules', '.tool-cache') }, progress: silentProgress, journalRoot: false as const, fingerprint: { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] } };
  const run = async (fresh = false) => {
    const session = createDiskSession({ ...options, ...(fresh ? { full: new Set(['db'] as const) } : {}) });
    const result = await runDbFamily(session, { repoRoot: r.root, tracked });
    assert.deepEqual(session.flush().warnings, []);
    return result;
  };
  assert.equal((await run()).report.checked, tracked.length);
  const check = async (text: string, expected: number) => {
    fs.writeFileSync(path.join(r.root, 'hfs.json'), text);
    const changed = await run();
    const repeat = await run();
    const fresh = await run(true);
    assert.equal(changed.report.checked, expected, text);
    assert.equal(repeat.report.checked, 0);
    assert.equal(fresh.report.checked, tracked.length);
    assert.ok(fresh.findings.some((f) => f.code === 'DB_MIGRATION_PATH'));
    assert.deepEqual(changed.findings, fresh.findings);
    assert.deepEqual(repeat.findings, fresh.findings);
    return changed.findings;
  };
  await check('  {}\n', 0);
  r.git('branch', 'main');
  await check('{}\n', tracked.length); // A merge base is now available.
  await check('  {}\n', 0);
  r.git('add', '--', 'hfs.json');
  r.git('commit', '-qm', 'declaration only');
  await check('  {}\n', 0);
  r.git('branch', '-f', 'main', 'HEAD');
  await check('  {}\n', 0);
  const file = path.join(r.root, migration);
  const original = fs.readFileSync(file);
  fs.appendFileSync(file, 'SELECT 1;\n');
  r.git('add', '--', migration);
  r.git('commit', '-qm', 'migration only');
  fs.writeFileSync(file, original);
  await check('  {}\n', tracked.length);
  r.git('branch', '-f', 'main', 'HEAD');
  const landed = await check('  {}\n', tracked.length);
  assert.ok(landed.some((f) => f.code === 'DB_MIGRATION_SHAPE' && f.path === migration && f.message?.includes('on main')));
  r.git('branch', 'origin/main', 'main');
  const selected = await check('  {}\n', tracked.length);
  assert.ok(selected.some((f) => f.code === 'DB_MIGRATION_SHAPE' && f.path === migration && f.message?.includes('on origin/main')));
  const frontend = await check('{"sides":{"fe":{"optionalSlots":["repo.packages"]}}}', 0);
  assert.ok(!frontend.some((f) => f.code === 'DB_MIGRATION_PUBLIC_SCHEMA'));
  const database = await check('{"databases":{"core":{"schema":"core"}}}', tracked.length);
  assert.ok(database.some((f) => f.code === 'DB_MIGRATION_PUBLIC_SCHEMA'));
  await check('{"databases":{"core":{"schema":"core"}},"db":{"forceRls":["note"]}}', tracked.length);
  await check('{"db":{"forceRls":["note"]},"databases":{"core":{"schema":"core"}}}', 0);
  await check('{"db":', tracked.length);
  await check('{"db":{', tracked.length);
});

test('SQL reuse checks the exact declaration snapshot before lookup and before writing', async (t) => {
  const r = repo(t);
  const file = path.join(r.root, 'hfs.json');
  const tracked = ['hfs.json', 'db/unplaced.sql'];
  r.commit({ 'hfs.json': '{}', 'db/unplaced.sql': 'SELECT 1;\n' });
  const options = { root: r.root, tracked, env: { STARCI_CACHE_HOME: path.join(r.root, 'node_modules', '.tool-cache') }, progress: silentProgress, journalRoot: false as const, fingerprint: { parts: [{ name: 'hfs', sha256: 'h1' }], portable: true, localReasons: [] } };
  const check = (session: CheckSession) => runDbFamily(session, { repoRoot: r.root, tracked });
  const first = createDiskSession(options);
  let changed = false;
  await check({ ...first, unchanged: (paths, captured) => {
    if (paths.includes('hfs.json') && paths.includes('db/unplaced.sql')) {
      changed = true;
      fs.writeFileSync(file, ' {}');
    }
    return first.unchanged(paths, captured);
  } });
  assert.ok(changed);
  assert.equal(localRecordsOf(first, DB_FOLDER).some((record) => record.step === 'db-rules'), false);
  assert.deepEqual(first.flush().warnings, []);
  const warm = createDiskSession(options);
  assert.equal((await check(warm)).report.checked, tracked.length);
  assert.deepEqual(warm.flush().warnings, []);
  const moved = createDiskSession(options);
  fs.writeFileSync(file, '  {}');
  assert.equal((await check(moved)).report.checked, tracked.length);
  assert.equal((await check(createDiskSession(options))).report.checked, 0);
});
