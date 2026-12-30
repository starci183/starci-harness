// proves: DB_MIGRATION_SHAPE, DB_MIGRATION_SHAPE
// proves: DB_MIGRATION_PATH, DB_MIGRATION_PATH
// proves: DB_MIGRATIONS_LAYOUT, DB_MIGRATIONS_LAYOUT
// What a migration drops, and whether a chain is kept, shortened or folded into one file, is the choice of its author: no rule judges it. The place stays
// judged (schema SQL lies in db/migrations/<database>/ of a declared database), and so does the text of a landed migration that is still in the
// tree, under its own name or another one, because `starci app db migrate` compares versions only and would skip an edit without a word.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { mkdtemp } from './helpers/tmpdir.mjs';
import { a15Findings } from '../runtime/scripts/hfs/rules/a15-findings.mjs';
import { checkDatabase, dbPathFindings } from '../runtime/scripts/hfs/rules/database.mjs';
import { databasesOf } from '../runtime/scripts/hfs/databases.mjs';
import { databasesFindings } from '../runtime/scripts/hfs/rules/databases.mjs';
import { declarationShapeProblems } from '../runtime/scripts/hfs/declaration-shape.mjs';

const ORDERS = 'db/migrations/core/20260101120000_orders.sql';
const NOTES = 'db/migrations/core/20260102120000_notes.sql';
const FOLDED = 'db/migrations/core/20260103120000_baseline.sql';
const READER = 'be/src/modules/domain/orders/persistence/orders.sql.ts';
const TABLE = (name: string) => `create table public.${name} (id uuid primary key, note text);\nalter table public.${name} enable row level security;\n`;
const HFS = JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', databases: { core: { schema: 'public', apps: ['api'] } }, sides: { be: { apps: [] }, fe: { apps: [] } } });
const CHAIN = { 'hfs.json': HFS, [ORDERS]: TABLE('orders'), [NOTES]: TABLE('notes') };

const run = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString();
const commit = (root: string) => { run(root, 'add', '-A'); run(root, '-c', 'user.email=spec@example.test', '-c', 'user.name=spec', 'commit', '-qm', 'step'); };

/** An app whose main holds `files`, then a branch `work` with `edits` applied (null deletes), committed when `committed`. */
function app(t: TestContext, files: Record<string, string>, edits: Record<string, string | null>, committed = false): string {
  const root = mkdtemp(t, 'hfs-db-authors-choice-');
  const write = (file: string, text: string | null) => {
    const target = path.join(root, file);
    if (text === null) { fs.rmSync(target); return; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  run(root, 'init', '-q', '-b', 'main');
  for (const [file, text] of Object.entries(files)) write(file, text);
  commit(root);
  run(root, 'switch', '-qc', 'work');
  for (const [file, text] of Object.entries(edits)) write(file, text);
  if (committed) commit(root);
  return root;
}

/** Every finding of the database rules on the work tree, as `<code> <path>`. */
async function judged(root: string): Promise<string[]> {
  const files = run(root, 'ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter((file) => file !== '' && fs.existsSync(path.join(root, file)));
  const input = { repoRoot: root, files, all: files, repo: { kind: 'app' as const }, isRoot: true, inScope: () => true };
  const findings = [...await checkDatabase({ repoRoot: root, files }), ...a15Findings(input).filter((finding) => finding.code.startsWith('DB_'))];
  return findings.map((finding) => `${finding.code} ${finding.path}`).sort();
}

test('an ordinary migration may drop, rename, retype and narrow, whoever still reads the target', async (t) => {
  const sql = [
    'alter table public.orders drop column note;',
    'alter table public.notes rename column note to body;',
    'alter table public.notes alter column body type integer using length(body);',
    'alter table public.notes alter column body set not null;',
    'drop table if exists public.retired;',
    'drop function if exists public.old_door(uuid);',
    'truncate table public.notes;',
  ].join('\n');
  const reader = `export const NOTE = ${JSON.stringify('select note from public.orders')};\n`;
  assert.deepEqual(await judged(app(t, { ...CHAIN, [READER]: reader }, { 'db/migrations/core/20260103120000_drop-note.sql': `${sql}\n` })), []);
});

test('a chain folded into one file passes, before its commit and after it, whatever its stamp', async (t) => {
  const text = `${TABLE('orders')}${TABLE('notes')}`;
  for (const file of [FOLDED, 'db/migrations/core/20250101000000_baseline.sql']) {
    for (const committed of [false, true]) {
      assert.deepEqual(await judged(app(t, CHAIN, { [ORDERS]: null, [NOTES]: null, [file]: text }, committed)), [], `${file} ${String(committed)}`);
    }
  }
});

test('one landed file may go, and a new migration still sorts after the ones that stay', async (t) => {
  assert.deepEqual(await judged(app(t, CHAIN, { [NOTES]: null })), []);
  const early = 'db/migrations/core/20250101000000_early.sql';
  assert.deepEqual(await judged(app(t, CHAIN, { [NOTES]: null, [early]: 'select 1;\n' })), [`DB_MIGRATION_SHAPE ${early}`]);
});

test('a landed file edited in place is refused, with the reason', async (t) => {
  const root = app(t, CHAIN, { [NOTES]: `${TABLE('notes')}alter table public.notes drop column note;\n` }, true);
  assert.deepEqual(await judged(root), [`DB_MIGRATION_SHAPE ${NOTES}`]);
  const [finding] = await checkDatabase({ repoRoot: root, files: [ORDERS, NOTES] });
  assert.match(String(finding?.message), /differs from its content on main; .*compares versions only/u);
});

test('a landed version with another text is that edit under another name: a rename, a fold that takes over a version, a restamp and a move', async (t) => {
  const edited = `${TABLE('notes')}select 1;\n`;
  const renamed = 'db/migrations/core/20260102120000_memos.sql';
  assert.deepEqual(await judged(app(t, CHAIN, { [NOTES]: null, [renamed]: TABLE('notes') }, true)), [], 'the same text under another name');
  assert.deepEqual(await judged(app(t, CHAIN, { [NOTES]: null, [renamed]: edited }, true)), [`DB_MIGRATION_SHAPE ${renamed}`]);
  const over = 'db/migrations/core/20260102120000_baseline.sql';
  assert.deepEqual(await judged(app(t, CHAIN, { [ORDERS]: null, [NOTES]: null, [over]: `${TABLE('orders')}${TABLE('notes')}` }, true)), [`DB_MIGRATION_SHAPE ${over}`]);
  const restamped = 'db/migrations/core/20260104120000_notes.sql';
  assert.deepEqual(await judged(app(t, CHAIN, { [NOTES]: null, [restamped]: `-- starci:restamp 20260102120000 20260104120000\n${TABLE('notes')}` }, true)), []);
  assert.deepEqual(await judged(app(t, CHAIN, { [NOTES]: null, [restamped]: `-- starci:restamp 20260102120000 20260104120000\n${edited}` }, true)), [`DB_MIGRATION_SHAPE ${restamped}`]);
  const flat = { 'hfs.json': HFS, 'db/migrations/20260101120000_orders.sql': TABLE('orders') };
  assert.deepEqual(await judged(app(t, flat, { 'db/migrations/20260101120000_orders.sql': null, [ORDERS]: `${TABLE('orders')}select 1;\n` }, true)), [`DB_MIGRATION_SHAPE ${ORDERS}`]);
});

test('an archive folder is never judged: its files may change or go', async (t) => {
  const archived = 'db/migrations/core/archive/20250101120000_ancient.sql';
  assert.deepEqual(await judged(app(t, { ...CHAIN, [archived]: 'select 1;\n' }, { [archived]: 'select 2;\n' }, true)), []);
  assert.deepEqual(await judged(app(t, { ...CHAIN, [archived]: 'select 1;\n' }, { [archived]: null }, true)), []);
});

test('schema SQL outside db/migrations/<database>/ is refused, db/pending/ included', (t) => {
  for (const file of ['db/pending/core/drop-note.sql', 'db/drop-note.sql', 'scripts/fix.sql', 'supabase/migrations/20260101120000_x.sql']) {
    assert.deepEqual(dbPathFindings([file]).map((finding) => finding.code), ['DB_MIGRATION_PATH'], file);
  }
  assert.deepEqual(dbPathFindings([ORDERS, 'db/bootstrap.sql']), []);
  const layout = (files: string[]) => databasesFindings({ repoRoot: app(t, CHAIN, {}), files, repo: { kind: 'app', declaredSides: ['be'], databases: databasesOf(JSON.parse(HFS)) } })
    .filter((finding) => finding.code === 'DB_MIGRATIONS_LAYOUT').map((finding) => finding.path);
  assert.deepEqual(layout([ORDERS, 'db/migrations/20260101120000_flat.sql', 'db/migrations/other/20260101120000_x.sql']), ['db/migrations/20260101120000_flat.sql', 'db/migrations/other/20260101120000_x.sql']);
  assert.deepEqual(layout([ORDERS]), []);
});

test('a declaration that still carries a removed key is told to delete it', () => {
  const problems = (db: Record<string, unknown>) => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo', db, sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core' } } }, ['be', 'fe']).filter((problem) => problem.startsWith('db'));
  assert.deepEqual(problems({}), []);
  for (const key of ['destructiveRulings', 'baselineReset']) {
    const found = problems({ [key]: [] });
    assert.equal(found.length, 1, key);
    assert.match(String(found[0]), new RegExp(`^db\\.${key} is gone: .*delete the key$`, 'u'));
  }
});
