// proves: DB_PRIMARY_KEY_SHAPE, DB_MIGRATION_DESTRUCTIVE
// proves: LITE_DB_MIGRATION
// The declared baseline of a chain reset (hfs.json db.baselineReset) is judged as the chain it reproduces, source by source: a finding on a
// source equal to its migration on the base is that landed file's known item (R431 key shape, R259 destructive DDL), a source the branch
// brought or any other line is judged in full, and a contract source keeps the proofs of a contract migration, the previous release's
// sources included. The pending contract file of the reset's step 5 lives at db/pending/<database>/<kebab>.sql, which LITE_DB_MIGRATION accepts.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { mkdtemp } from './helpers/tmpdir.mjs';
import { checkDatabase, liteDbPathFindings } from '../runtime/scripts/hfs/rules/database.mjs';
import { contractReleaseFindings, defaultGit, destructiveMigrationFindings } from '../runtime/scripts/hfs/rules/database-migrations.mjs';
import { withLandedMigrationsKnown } from '../runtime/scripts/hfs/rules/database-landed.mjs';
import type { Finding } from '../runtime/scripts/hfs/rules/rule-types.mjs';

const ORDERS = 'db/migrations/core/20260101120000_orders.sql';
const CONTRACT = 'db/migrations/core/20260102120000_orders_contract_drop-note.sql';
const BASELINE = 'db/migrations/core/20261130190000_baseline-reset.sql';
const ORDERS_SQL = 'create table public.orders (order_ref text primary key, legacy text, note text);\nalter table public.orders enable row level security;\nalter table public.orders drop column legacy;\n';
const CONTRACT_SQL = 'alter table public.orders drop column note;\n';
const ITEMS_SQL = 'create table public.items (code text primary key, old text);\nalter table public.items enable row level security;\nalter table public.items drop column old;\n';
const DATABASES = { core: { schema: 'public', apps: ['api'] } };
const RESET = { baseline: BASELINE, ruling: 'demo-reset', date: '2026-11-30', reason: 'no environment holds data to keep' };
const HFS = JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', databases: DATABASES, db: { baselineReset: RESET } });
const source = (name: string, text: string) => `-- starci:baseline-source ${name}\n${text}\n`;
const baselineOf = (...sources: string[]) => `-- starci:baseline-reset demo-reset\n-- the chain concatenated\n\n${sources.join('')}`;
const run = (root: string, ...args: string[]) => execFileSync('git', args, { cwd: root, stdio: 'pipe' }).toString();
const commit = (root: string, message: string) => { run(root, 'add', '-A'); run(root, '-c', 'user.email=spec@example.test', '-c', 'user.name=spec', 'commit', '-qm', message); };

/** An app whose main holds `files`, then a branch `work` with `edits` applied (null deletes), uncommitted. */
function app(t: TestContext, files: Record<string, string>, edits: Record<string, string | null>, tag?: string): string {
  const root = mkdtemp(t, 'hfs-db-reset-judged-');
  const write = (file: string, text: string | null) => {
    const target = path.join(root, file);
    if (text === null) { fs.rmSync(target); return; }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  };
  run(root, 'init', '-q', '-b', 'main');
  for (const [file, text] of Object.entries(files)) write(file, text);
  commit(root, 'base');
  if (tag) run(root, 'tag', tag);
  run(root, 'switch', '-qc', 'work');
  for (const [file, text] of Object.entries(edits)) write(file, text);
  return root;
}

const tracked = (root: string): string[] => run(root, 'ls-files', '--cached', '--others', '--exclude-standard').split('\n').filter(Boolean);

/** The key-shape and destructive findings of the working tree, after the landed downgrade. */
async function judged(root: string): Promise<Finding[]> {
  const files = tracked(root);
  const migrations = files.filter((file) => file.startsWith('db/migrations/')).sort();
  const findings = [
    ...(await checkDatabase({ repoRoot: root, files, git: defaultGit })).filter((finding) => finding.code === 'DB_PRIMARY_KEY_SHAPE'),
    ...destructiveMigrationFindings({ repoRoot: root, migrations, files }),
  ];
  return withLandedMigrationsKnown(findings, { repoRoot: root });
}

const levels = (findings: Finding[]) => findings.map((finding) => `${finding.level} ${finding.code} ${String(finding.table ?? finding.object)}`).sort();
const BASE = { 'hfs.json': JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', databases: DATABASES }), [ORDERS]: ORDERS_SQL, [CONTRACT]: CONTRACT_SQL };

test('a source equal to its landed migration keeps the landed known items; a source the branch brought is judged in full', async (t) => {
  const branchOnly = source('20260103120000_items.sql', ITEMS_SQL);
  const root = app(t, BASE, { 'hfs.json': HFS, [ORDERS]: null, [CONTRACT]: null, [BASELINE]: baselineOf(source('20260101120000_orders.sql', ORDERS_SQL), source('20260102120000_orders_contract_drop-note.sql', CONTRACT_SQL), branchOnly) });
  const findings = await judged(root);
  assert.deepEqual(levels(findings), [
    'error DB_MIGRATION_DESTRUCTIVE public.items.old',
    'error DB_PRIMARY_KEY_SHAPE public.items',
    'info DB_MIGRATION_DESTRUCTIVE public.orders.legacy',
    'info DB_PRIMARY_KEY_SHAPE public.orders',
  ], 'the contract source drops an unreferenced column, so it has no finding at all');
  const legacy = findings.find((finding) => finding.object === 'public.orders.legacy');
  assert.equal(legacy?.path, BASELINE);
  assert.match(String(legacy?.message), /^db\/migrations\/core\/20261130190000_baseline-reset\.sql:7 \(source core\/20260101120000_orders\.sql\) destructively changes public\.orders\.legacy/u);
  assert.match(String(legacy?.message), /\(known: line 7 of the reset baseline .+ is its source 20260101120000_orders\.sql, unchanged from that migration on main/u);
});

test('a source that differs from its landed migration is no landed file: its findings block', async (t) => {
  const root = app(t, BASE, { 'hfs.json': HFS, [ORDERS]: null, [CONTRACT]: null, [BASELINE]: baselineOf(source('20260101120000_orders.sql', `${ORDERS_SQL}-- edited\n`), source('20260102120000_orders_contract_drop-note.sql', CONTRACT_SQL)) });
  assert.deepEqual(levels(await judged(root)), ['error DB_MIGRATION_DESTRUCTIVE public.orders.legacy', 'error DB_PRIMARY_KEY_SHAPE public.orders']);
});

test('a contract source still read at HEAD blocks, and without the declaration the baseline is one non-contract file', async (t) => {
  const reader = { 'be/src/features/orders/orders.sql.ts': `export const NOTE = ${JSON.stringify('select note from public.orders')};\n` };
  const sources = [source('20260101120000_orders.sql', ORDERS_SQL), source('20260103120000_orders_contract_drop-note.sql', CONTRACT_SQL)];
  const read = app(t, BASE, { ...reader, 'hfs.json': HFS, [ORDERS]: null, [CONTRACT]: null, [BASELINE]: baselineOf(...sources) });
  assert.match(String((await judged(read)).find((finding) => finding.object === 'public.orders.note')?.message), /\(source core\/20260103120000_orders_contract_drop-note\.sql\) destructively changes public\.orders\.note; be\/src\/features\/orders\/orders\.sql\.ts still references this object/u);
  const undeclared = app(t, BASE, { [ORDERS]: null, [CONTRACT]: null, [BASELINE]: baselineOf(...sources) });
  assert.ok((await judged(undeclared)).every((finding) => finding.level === 'error' && !String(finding.message).includes('(source ')), 'no declaration: no sources, nothing landed');
});

test('a contract source new since the previous release is proven against that release, like a contract migration', async (t) => {
  const reader = 'be/src/features/orders/orders.sql.ts';
  const old = { [reader]: `export const ORDER = ${JSON.stringify('select order_ref, note from public.orders')};\n` };
  const dropRef = source('20260104120000_orders_contract_drop-ref.sql', 'alter table public.orders drop column order_ref;\n');
  const root = app(t, { ...BASE, ...old }, { 'hfs.json': HFS, [ORDERS]: null, [CONTRACT]: null, [reader]: null, [BASELINE]: baselineOf(source('20260101120000_orders.sql', ORDERS_SQL), source('20260102120000_orders_contract_drop-note.sql', CONTRACT_SQL), dropRef) }, 'v1.0.0');
  commit(root, 'reset');
  const findings = await contractReleaseFindings({ repoRoot: root, migrations: [BASELINE], git: defaultGit });
  assert.deepEqual(findings.map((finding) => [finding.code, finding.path, finding.object, finding.release]), [['DB_MIGRATION_DESTRUCTIVE', BASELINE, 'public.orders.order_ref', 'v1.0.0']], 'the contract source the release already holds is not judged again; the new one is');
  assert.match(String(findings[0]?.message), /\(source core\/20260104120000_orders_contract_drop-ref\.sql\) destroys public\.orders\.order_ref, which the previous release v1\.0\.0 still references/u);
});

test('the pending contract file of a reset is db/pending/<database>/<kebab>.sql; any other SQL under db/ stays refused', () => {
  assert.deepEqual(liteDbPathFindings(['db/pending/core/old-waits-drop.sql']), []);
  for (const file of ['db/pending/core/old-waits-drop.contract.sql', 'db/pending/core/nested/drop.sql', 'db/pending/core/Drop.sql', 'db/pending/drop.sql']) {
    assert.deepEqual(liteDbPathFindings([file]).map((finding) => finding.code), ['LITE_DB_MIGRATION'], file);
  }
});
