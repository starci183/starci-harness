// proves: DB_PRIMARY_KEY_SHAPE
// A migration moved into its database's folder (R454: db/migrations/*.sql -> db/migrations/<name>/) stays a landed file: its R431 key-shape
// findings remain known items when git pairs it with its old path as a rename, or when its pre-move path db/migrations/<file> holds the same
// text at the merge-base; a moved file whose text changed, and a file the branch brought, are judged in full. The source lines of a reset
// baseline moved into the folder are matched against their pre-move migrations the same way.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtemp } from './helpers/tmpdir.mjs';
import { checkDatabase } from '../runtime/scripts/hfs/rules/database.mjs';
import { defaultGit } from '../runtime/scripts/hfs/rules/database-migrations.mjs';
import { migrationRenames, preMovePath, withLandedMigrationsKnown } from '../runtime/scripts/hfs/rules/database-landed.mjs';
import type { Finding } from '../runtime/scripts/hfs/rules/rule-types.mjs';

const FLAT_ORDERS = 'db/migrations/20260101120000_orders.sql';
const FLAT_ITEMS = 'db/migrations/20260102120000_items.sql';
const ORDERS = 'db/migrations/core/20260101120000_orders.sql';
const ITEMS = 'db/migrations/core/20260102120000_items.sql';
const ORDERS_SQL = 'create table public.orders (order_ref text primary key, note text);\nalter table public.orders enable row level security;\n';
const ITEMS_SQL = 'create table public.items (code text primary key, label text);\nalter table public.items enable row level security;\n';
const NOTES_SQL = 'create table public.notes (slug text primary key, body text);\nalter table public.notes enable row level security;\n';
const DATABASES = { core: { schema: 'public', apps: ['api'] } };
const HFS = (extra: Record<string, unknown> = {}) => JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', databases: DATABASES, ...extra });
const BASE = { 'hfs.json': JSON.stringify({ hfs: 3, kind: 'app', project: 'demo' }), [FLAT_ORDERS]: ORDERS_SQL, [FLAT_ITEMS]: ITEMS_SQL };

const run = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString();
const commit = (root: string, message: string) => { run(root, 'add', '-A'); run(root, '-c', 'user.email=spec@example.test', '-c', 'user.name=spec', 'commit', '-qm', message); };

/** An app whose main holds the flat chain `files`, then a branch `work` with `edits` applied (null deletes); committed when `commitEdits`. */
function app(t: TestContext, files: Record<string, string>, edits: Record<string, string | null>, { commitEdits = false } = {}): string {
  const root = mkdtemp(t, 'hfs-db-landed-moved-');
  const write = (file: string, text: string | null) => {
    const target = path.join(root, file);
    if (text === null) { fs.rmSync(target); return; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  run(root, 'init', '-q', '-b', 'main');
  for (const [file, text] of Object.entries(files)) write(file, text);
  commit(root, 'base');
  run(root, 'switch', '-qc', 'work');
  for (const [file, text] of Object.entries(edits)) write(file, text);
  if (commitEdits) commit(root, 'move');
  return root;
}

const tracked = (root: string): string[] => run(root, 'ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(Boolean);

/** The R431 primary-key findings of the work tree, after the landed downgrade, as `<level> <table>`. */
async function keyShape(root: string): Promise<string[]> {
  const files = tracked(root);
  const findings: Finding[] = (await checkDatabase({ repoRoot: root, files, git: defaultGit })).filter((finding) => finding.code === 'DB_PRIMARY_KEY_SHAPE');
  return withLandedMigrationsKnown(findings, { repoRoot: root }).map((finding) => `${finding.level} ${String(finding.table)}`).sort();
}

/** The flat chain moved into db/migrations/core/, with `extra` edits on top. */
const moved = (extra: Record<string, string | null> = {}) => ({ 'hfs.json': HFS(), [FLAT_ORDERS]: null, [FLAT_ITEMS]: null, [ORDERS]: ORDERS_SQL, [ITEMS]: ITEMS_SQL, ...extra });

test('the pre-move path of a migration, an archive file and a flat file', () => {
  assert.equal(preMovePath(ORDERS), FLAT_ORDERS);
  assert.equal(preMovePath('db/migrations/core/archive/20250101000000_old.sql'), 'db/migrations/archive/20250101000000_old.sql');
  assert.equal(preMovePath(FLAT_ORDERS), null);
});

test('a chain moved into its database folder and committed as renames keeps its landed key-shape items', async (t) => {
  const root = app(t, BASE, moved(), { commitEdits: true });
  const base = run(root, 'merge-base', 'HEAD', 'main').trim();
  assert.deepEqual([...migrationRenames(root, base, defaultGit)].sort(), [[ORDERS, FLAT_ORDERS], [ITEMS, FLAT_ITEMS]]);
  assert.deepEqual(await keyShape(root), ['info public.items', 'info public.orders']);
});

test('a move not yet committed is matched by its pre-move path', async (t) => {
  assert.deepEqual(await keyShape(app(t, BASE, moved())), ['info public.items', 'info public.orders']);
});

test('a rename to another file name is matched by git rename detection alone', async (t) => {
  const renamed = 'db/migrations/core/20260101120000_sales-orders.sql';
  const { [ORDERS]: _orders, ...chain } = moved({ [renamed]: ORDERS_SQL });
  const root = app(t, BASE, chain, { commitEdits: true });
  assert.equal(preMovePath(renamed), 'db/migrations/20260101120000_sales-orders.sql', 'the pre-move path does not exist at the base');
  assert.deepEqual(await keyShape(root), ['info public.items', 'info public.orders']);
});

test('a moved file whose text changed and a new file in the folder are judged in full', async (t) => {
  const edited = app(t, BASE, moved({ [ORDERS]: `${ORDERS_SQL}-- edited after the move\n` }), { commitEdits: true });
  assert.deepEqual(await keyShape(edited), ['error public.orders', 'info public.items']);
  const fresh = app(t, BASE, moved({ 'db/migrations/core/20260103120000_notes.sql': NOTES_SQL }));
  assert.deepEqual(await keyShape(fresh), ['error public.notes', 'info public.items', 'info public.orders']);
});

test('the source lines of a reset baseline in the folder match their pre-move migrations at the base', async (t) => {
  const baseline = 'db/migrations/core/20261130190000_baseline-reset.sql';
  const source = (name: string, text: string) => `-- starci:baseline-source ${name}\n${text}\n`;
  const text = `-- starci:baseline-reset demo-reset\n-- the chain concatenated\n\n${source('20260101120000_orders.sql', ORDERS_SQL)}${source('20260103120000_notes.sql', NOTES_SQL)}`;
  const reset = { baseline, ruling: 'demo-reset', date: '2026-11-30', reason: 'no environment holds data to keep' };
  const root = app(t, BASE, { 'hfs.json': HFS({ db: { baselineReset: reset } }), [FLAT_ORDERS]: null, [FLAT_ITEMS]: null, [ITEMS]: ITEMS_SQL, [baseline]: text });
  assert.deepEqual(await keyShape(root), ['error public.notes', 'info public.items', 'info public.orders'], 'orders is a landed source, notes a source the branch brought');
});
