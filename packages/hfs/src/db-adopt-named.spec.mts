// proves: DB_MIGRATE_NOT_ADOPTED, DB_DATABASE_REQUIRED, DB_ADOPT_NO_BASELINE, DB_ADOPT_LEDGER_AMBIGUOUS
// `db adopt` of an app that names its databases (hfs.json `databases`, `db-databases-missing`; db/adopt.mts, db/ledger-move.mts): one database at a time by
// `--database`, through its own URL, schema and ledger. A database migrated before `db-databases-missing` keeps its history in the one legacy ledger every database
// shared (supabase_migrations.schema_migrations): adopt moves the rows of ITS files there into starci_migrations."<name>" (by stamp, or across a
// rename the move made, found by git), leaves the other databases' rows and the legacy table alone, and migrate then finds the database migrated.
// The fixture is a git repository whose migrations moved from the flat db/migrations/ into core/, licensing/ and launch/, one of them renamed.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dbAdoptMain } from '../db/adopt.mjs';
import { dbDumpMain } from '../db/dump.mjs';
import { dbMigrateMain, loadDatabase, migrateDatabase } from '../db/migrate.mjs';
import { LEGACY_LEDGER, planLedgerMove } from '../db/ledger-move.mjs';
import type { Claims } from '../db/ledger-move.mjs';
import { stackContext } from '../stack/context.mjs';
import type { Spawn } from '../stack/context.mjs';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';

const HFS = { hfs: 3, kind: 'app', project: 'proof', sides: { be: {} }, databases: { core: { schema: 'public', apps: ['api'] }, licensing: { schema: 'licensing', apps: ['license'] }, launch: { schema: 'launch', apps: ['license'] } } };
const URLS = { CORE_DB_URL: 'postgresql://core_migrator@127.0.0.1:5432/app', LICENSING_DB_URL: 'postgresql://licensing_migrator@127.0.0.1:5432/app', LAUNCH_DB_URL: 'postgresql://launch_migrator@127.0.0.1:5432/app' };
const RENAMED_SQL = 'create table public.notes (id bigint primary key, body text not null, created_at timestamptz not null default now());\n';

/** The physical database every declared database of the fixture lives in: the legacy ledger, each database's ledger and the tables of each schema. */
interface Server { legacy: Array<{ version: string; name: string }> | null; ledgers: Map<string, Map<string, string>>; tables: Record<string, number>; writes: string[][] }

const git = (root: string, ...args: string[]): void => {
  const run = spawnSync('git', ['-c', 'user.email=proof@example.test', '-c', 'user.name=proof', '-c', 'commit.gpgsign=false', ...args], { cwd: root, encoding: 'utf8', env: withoutGitLocalEnv(process.env) });
  assert.equal(run.status, 0, run.stderr);
};

const write = (root: string, file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};

/** A fake psql over `server`; git runs for real (the rename detection of the move reads the fixture's history). */
function fakeSpawn(server: Server): Spawn {
  return ((command: string, args: readonly string[], options: { cwd?: string } = {}) => {
    if (command === 'git') return spawnSync('git', args as string[], { cwd: options.cwd, encoding: 'utf8', env: withoutGitLocalEnv(process.env) });
    if (command !== 'psql') return { status: 1, stdout: '', stderr: `unexpected ${command}` };
    const statements = args.filter((_arg, index) => args[index - 1] === '-c');
    if (args.includes('-1')) {
      server.writes.push(statements);
      for (const sql of statements) {
        for (const match of sql.matchAll(/create table if not exists (starci_migrations\."[a-z-]+")/gu)) if (!server.ledgers.has(match[1] as string)) server.ledgers.set(match[1] as string, new Map());
        for (const match of sql.matchAll(/insert into (starci_migrations\."[a-z-]+") \(version, name\) values \('(\d+)', '([^']*)'\)/gu)) server.ledgers.get(match[1] as string)?.set(match[2] as string, match[3] as string);
      }
      return { status: 0, stdout: '', stderr: '' };
    }
    const sql = statements[0] ?? '';
    const json = (rows: unknown[]): { status: number; stdout: string; stderr: string } => ({ status: 0, stdout: JSON.stringify(rows), stderr: '' });
    const regclass = /to_regclass\('((?:[^']|'')+)'\)/u.exec(sql)?.[1]?.replaceAll("''", "'");
    if (regclass === LEGACY_LEDGER) return json([{ present: server.legacy !== null }]);
    if (regclass !== undefined) return json([{ present: server.ledgers.has(regclass) }]);
    if (sql.includes(`from ${LEGACY_LEDGER}`)) return json(server.legacy ?? []);
    const ledger = /select version from (starci_migrations\."[a-z-]+") order by version/u.exec(sql)?.[1];
    if (ledger !== undefined) return json([...(server.ledgers.get(ledger)?.keys() ?? [])].sort().map((version) => ({ version })));
    const schema = /n\.nspname = '([a-z_]+)'/u.exec(sql)?.[1];
    if (schema !== undefined) return json([{ count: server.tables[schema] ?? 0 }]);
    return json([]);
  }) as Spawn;
}

/**
 * The app after the move: core/ holds orders and orders-total (moved as they were) and new-name (moved AND renamed from 20261104000000_old-name),
 * licensing/ holds licenses, launch/ holds a migration added after the move. The legacy ledger recorded every flat file plus one row of a migration
 * no folder holds any more; no ledger of a database exists yet.
 */
function world(t: TestContext, legacy: Server['legacy'] = [
  { version: '20261001000000', name: 'pre-reset' }, { version: '20261101000000', name: 'orders' }, { version: '20261102000000', name: 'orders-total' },
  { version: '20261103000000', name: 'licenses' }, { version: '20261104000000', name: 'old-name' },
]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-adopt-named-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'hfs.json', JSON.stringify(HFS));
  write(root, '.starcistacks/application-stacks.yaml', 'database:\n  target: stack\n');
  write(root, 'db/migrations/20261101000000_orders.sql', 'create table public.orders (id bigint primary key);\n');
  write(root, 'db/migrations/20261102000000_orders-total.sql', 'alter table public.orders add column total bigint;\n');
  write(root, 'db/migrations/20261103000000_licenses.sql', 'create schema if not exists licensing;\ncreate table licensing.licenses (id bigint primary key);\n');
  write(root, 'db/migrations/20261104000000_old-name.sql', RENAMED_SQL);
  git(root, 'init', '-q', '-b', 'main');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'flat migrations');
  for (const dir of ['core', 'licensing']) fs.mkdirSync(path.join(root, 'db/migrations', dir), { recursive: true });
  git(root, 'mv', 'db/migrations/20261101000000_orders.sql', 'db/migrations/core/20261101000000_orders.sql');
  git(root, 'mv', 'db/migrations/20261102000000_orders-total.sql', 'db/migrations/core/20261102000000_orders-total.sql');
  git(root, 'mv', 'db/migrations/20261104000000_old-name.sql', 'db/migrations/core/20261105000000_new-name.sql');
  git(root, 'mv', 'db/migrations/20261103000000_licenses.sql', 'db/migrations/licensing/20261103000000_licenses.sql');
  write(root, 'db/migrations/launch/20261106000000_launch.sql', 'create schema if not exists launch;\ncreate table launch.sites (id bigint primary key);\n');
  git(root, 'add', '-A');
  git(root, 'commit', '-q', '-m', 'named databases');
  const server: Server = { legacy, ledgers: new Map(), tables: { public: 254, licensing: 3, launch: 0 }, writes: [] };
  const out: string[] = [];
  const err: string[] = [];
  const io = { cwd: root, env: { ...URLS }, stdout: (text: string) => { out.push(text); }, stderr: (text: string) => { err.push(text); }, stackIo: { spawn: fakeSpawn(server) } };
  const ctx = stackContext({ cwd: root, env: { ...URLS }, spawn: fakeSpawn(server) });
  const reset = (): void => { out.length = 0; err.length = 0; };
  return { root, server, io, ctx, out, err, reset, text: () => out.join('') + err.join('') };
}

test('a multi-database app names the database it adopts: without --database adopt is refused DB_DATABASE_REQUIRED and touches nothing', async (t) => {
  const w = world(t);
  assert.notEqual(await dbAdoptMain([], w.io), 0);
  assert.match(w.text(), /DB_DATABASE_REQUIRED: the app declares 3 databases \(core, licensing, launch\): name one with --database <name>/u);
  w.reset();
  assert.notEqual(await dbAdoptMain(['--database', 'billing'], w.io), 0);
  assert.match(w.text(), /DB_DATABASE_UNKNOWN/u);
  w.reset();
  assert.notEqual(await dbAdoptMain(['--database', 'core', '--env', 'dev', '--db-url-env', 'CORE_DB_URL'], w.io), 0);
  assert.match(w.text(), /--env .* and --db-url-env .* are alternatives/u);
  assert.deepEqual(w.server.writes, []);
});

test('migrate refuses a moved database whose history is still in the legacy ledger, and names the per-database adopt command', async (t) => {
  const w = world(t);
  assert.notEqual(await dbMigrateMain(['--database', 'core'], w.io), 0);
  assert.match(w.text(), /DB_MIGRATE_NOT_ADOPTED: the schema public of database core already holds 254 table\(s\)[^\n]*the legacy ledger supabase_migrations\.schema_migrations still holds 5 row\(s\)[^\n]*starci app db adopt --database core/u);
  assert.deepEqual(w.server.writes, [], 'nothing applied');
});

test('adopt --database core moves only the rows of core\'s files into starci_migrations."core" (a renamed file by its git rename), dry run first, then migrate finds core migrated', async (t) => {
  const w = world(t);
  assert.equal(await dbAdoptMain(['--database', 'core'], w.io), 0, w.text());
  assert.match(w.text(), /database {7}core \(schema public, ledger starci_migrations\."core"\)/u);
  assert.match(w.text(), /legacy ledger {2}supabase_migrations\.schema_migrations holds 5 row\(s\): 3 of core \(the files of db\/migrations\/core\/[^)]*\), 1 of other databases, 1 of no migration file/u);
  assert.match(w.text(), /20261104000000 old-name -> 20261105000000 new-name \(moved and renamed\)/u);
  assert.match(w.text(), /dry run: read-only/u);
  assert.deepEqual(w.server.writes, [], 'the dry run writes nothing');
  w.reset();
  assert.equal(await dbAdoptMain(['--database', 'core', '--execute', '--json'], w.io), 0, w.text());
  const answer = JSON.parse(w.out.join(''));
  assert.equal(answer.adopted, true);
  assert.equal(answer.road, 'ledger-move');
  assert.deepEqual(answer.moved, ['20261101000000', '20261102000000', '20261105000000']);
  assert.deepEqual([...(w.server.ledgers.get('starci_migrations."core"') ?? new Map())], [['20261101000000', 'orders'], ['20261102000000', 'orders-total'], ['20261105000000', 'new-name']]);
  assert.equal(w.server.writes.length, 1, 'the move is ONE transaction');
  assert.equal(w.server.legacy?.length, 5, 'the legacy ledger is left as it is');
  assert.equal((await migrateDatabase(w.ctx, loadDatabase(w.root, 'core'))).data?.done, true, 'migrate finds core migrated');
  w.reset();
  assert.equal(await dbAdoptMain(['--database', 'core'], w.io), 0);
  assert.match(w.text(), /starci_migrations\."core" already holds 3 version\(s\): nothing to adopt/u, 'a second adopt finds the ledger and adopts nothing');
});

test('adopt --database licensing moves its own row; launch, a database born after the move, holds no tables: refused without --if-pending, green with it', async (t) => {
  const w = world(t);
  assert.equal(await dbAdoptMain(['--database', 'licensing', '--execute'], w.io), 0, w.text());
  assert.match(w.text(), /3 of other databases, 1 of no migration file/u);
  assert.deepEqual([...(w.server.ledgers.get('starci_migrations."licensing"')?.keys() ?? [])], ['20261103000000']);
  assert.equal(w.server.ledgers.has('starci_migrations."core"'), false, 'core is not touched');
  w.reset();
  assert.notEqual(await dbAdoptMain(['--database', 'launch'], w.io), 0);
  assert.match(w.text(), /DB_ADOPT_EMPTY: the schema launch of database launch holds no tables[^\n]*starci app db migrate --database launch --execute/u);
  w.reset();
  assert.equal(await dbAdoptMain(['--database', 'launch', '--execute', '--if-pending'], w.io), 0, w.text());
  assert.match(w.text(), /the schema launch holds no tables: nothing to adopt/u);
  assert.equal(w.server.ledgers.has('starci_migrations."launch"'), false);
});

test('a database with tables, an empty ledger, no legacy row of its own and no baseline is refused DB_ADOPT_NO_BASELINE with the reason and the entry to declare', async (t) => {
  const w = world(t, null);
  assert.notEqual(await dbAdoptMain(['--database', 'core', '--if-pending', '--execute'], w.io), 0);
  assert.match(w.text(), /DB_ADOPT_NO_BASELINE: the schema public of database core holds 254 table\(s\), starci_migrations\."core" is empty and there is no legacy ledger supabase_migrations\.schema_migrations[^\n]*database\.databases\.core\.baseline/u);
  assert.deepEqual(w.server.writes, []);
});

test('a legacy row two databases claim moves only where its recorded name is that database\'s file; the same name in both is ambiguous', () => {
  const mine: Claims = new Map([['20261101000000', { version: '20261101000000', name: 'orders' }]]);
  const theirs: Claims = new Map([['20261101000000', { version: '20261101000000', name: 'licenses' }]]);
  const ours = planLedgerMove([{ version: '20261101000000', name: 'orders' }], mine, new Map([['licensing', theirs]]));
  assert.deepEqual(ours.moves.map((item) => item.to.version), ['20261101000000']);
  const other = planLedgerMove([{ version: '20261101000000', name: 'licenses' }], mine, new Map([['licensing', theirs]]));
  assert.deepEqual([other.moves.length, other.ambiguous.length], [0, 1], 'the row names the other database\'s file: not ours, and never moved silently');
  const twin = planLedgerMove([{ version: '20261101000000', name: 'orders' }], mine, new Map([['licensing', new Map([['20261101000000', { version: '20261101000000', name: 'orders' }]])]]));
  assert.deepEqual([twin.moves.length, twin.ambiguous.length], [0, 1]);
});

test('dump --database names that database\'s own connection (<N>_DB_URL); with --db-url-env too it is refused', async (t) => {
  const w = world(t);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-adopt-named-dump-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  assert.notEqual(await dbDumpMain(['--database', 'licensing', '--db-url-env', 'X_URL', '--out', out], w.io), 0);
  assert.match(w.text(), /--database \(its <N>_DB_URL\) and --db-url-env both name the connection/u);
  w.reset();
  const io = { ...w.io, env: { CORE_DB_URL: URLS.CORE_DB_URL } };
  assert.notEqual(await dbDumpMain(['--database', 'licensing', '--out', out], io), 0);
  assert.match(w.text(), /LICENSING_DB_URL is not set/u, 'the URL of licensing is its own key');
});
