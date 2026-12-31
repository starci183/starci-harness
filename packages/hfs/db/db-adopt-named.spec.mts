// proves: DB_MIGRATE_NOT_ADOPTED, DB_DATABASE_REQUIRED, DB_ADOPT_NO_BASELINE
// `db adopt` of an app that names its databases (hfs.json `databases`, db/adopt.mts): one database at a time by `--database`, through its own URL, schema
// and ledger. A database that holds tables while its ledger records none is refused by `db migrate`, and by `db adopt` unless a baseline or
// appliedThrough proves its history: nothing runs on it as if it were empty.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dbAdoptMain } from './adopt.mjs';
import { dbDumpMain } from './dump.mjs';
import { dbMigrateMain } from './migrate.mjs';
import type { Spawn } from '../stack/context.mjs';

const HFS = { hfs: 3, kind: 'app', project: 'proof', sides: { be: {} }, databases: { core: { schema: 'public', apps: ['api'] }, licensing: { schema: 'licensing', apps: ['license'] }, launch: { schema: 'launch', apps: ['license'] } } };
const URLS = { CORE_DB_URL: 'postgresql://core_migrator@127.0.0.1:5432/app', LICENSING_DB_URL: 'postgresql://licensing_migrator@127.0.0.1:5432/app', LAUNCH_DB_URL: 'postgresql://launch_migrator@127.0.0.1:5432/app' };

/** The physical database every declared database of the fixture lives in: the tables of each schema, and no ledger at all. */
interface Server { tables: Record<string, number>; writes: string[][] }

/** A fake psql over `server`: no ledger exists, each schema holds the tables counted for it, and every transaction is recorded. */
function fakeSpawn(server: Server): Spawn {
  return ((command: string, args: readonly string[]) => {
    if (command !== 'psql') return { status: 1, stdout: '', stderr: `unexpected ${command}` };
    const statements = args.filter((_arg, index) => args[index - 1] === '-c');
    if (args.includes('-1')) { server.writes.push(statements); return { status: 0, stdout: '', stderr: '' }; }
    const sql = statements[0] ?? '';
    const json = (rows: unknown[]): { status: number; stdout: string; stderr: string } => ({ status: 0, stdout: JSON.stringify(rows), stderr: '' });
    if (/to_regclass\(/u.test(sql)) return json([{ present: false }]);
    const schema = /n\.nspname = '([a-z_]+)'/u.exec(sql)?.[1];
    if (schema !== undefined) return json([{ count: server.tables[schema] ?? 0 }]);
    return json([]);
  }) as Spawn;
}

const write = (root: string, file: string, text: string): void => {
  fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
  fs.writeFileSync(path.join(root, file), text);
};

/** An app of three named databases, core and licensing built already, launch born empty. */
function world(t: TestContext) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-adopt-named-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  write(root, 'hfs.json', JSON.stringify(HFS));
  write(root, '.starcistacks/application-stacks.yaml', 'database:\n  target: stack\n');
  write(root, 'db/migrations/core/20261101000000_orders.sql', 'create table public.orders (id bigint primary key);\n');
  write(root, 'db/migrations/licensing/20261103000000_licenses.sql', 'create table licensing.licenses (id bigint primary key);\n');
  write(root, 'db/migrations/launch/20261106000000_launch.sql', 'create table launch.sites (id bigint primary key);\n');
  const server: Server = { tables: { public: 254, licensing: 3, launch: 0 }, writes: [] };
  const out: string[] = [];
  const err: string[] = [];
  const io = { cwd: root, env: { ...URLS }, stdout: (text: string) => { out.push(text); }, stderr: (text: string) => { err.push(text); }, stackIo: { spawn: fakeSpawn(server) } };
  const reset = (): void => { out.length = 0; err.length = 0; };
  return { root, server, io, out, err, reset, text: () => out.join('') + err.join('') };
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

test('a database with tables and no history of ours: migrate refuses it and says where the history belongs, and nothing runs', async (t) => {
  const w = world(t);
  assert.notEqual(await dbMigrateMain(['--database', 'core', '--execute'], w.io), 0);
  assert.match(w.text(), /DB_MIGRATE_NOT_ADOPTED: the schema public of database core holds 254 table\(s\) and starci_migrations\."core" records no migration[^\n]*starci app db adopt --database core/u);
  assert.deepEqual(w.server.writes, [], 'nothing applied');
});

test('a database with tables and no history of ours: adopt refuses it without a baseline or appliedThrough, and records nothing', async (t) => {
  const w = world(t);
  assert.notEqual(await dbAdoptMain(['--database', 'core', '--if-pending', '--execute'], w.io), 0);
  assert.match(w.text(), /DB_ADOPT_NO_BASELINE: the schema public of database core holds 254 table\(s\)[^\n]*starci_migrations\."core" records none of them[^\n]*database\.databases\.core\.baseline/u);
  assert.deepEqual(w.server.writes, []);
});

test('an empty schema is nothing to adopt: refused without --if-pending, green with it', async (t) => {
  const w = world(t);
  assert.notEqual(await dbAdoptMain(['--database', 'launch'], w.io), 0);
  assert.match(w.text(), /DB_ADOPT_EMPTY: the schema launch of database launch holds no tables[^\n]*starci app db migrate --database launch --execute/u);
  w.reset();
  assert.equal(await dbAdoptMain(['--database', 'launch', '--execute', '--if-pending'], w.io), 0, w.text());
  assert.match(w.text(), /the schema launch holds no tables: nothing to adopt/u);
  assert.deepEqual(w.server.writes, []);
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
