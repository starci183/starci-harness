// proves: DB_ADOPT_HISTORY_MISMATCH, DB_ADOPT_THROUGH_UNKNOWN
// The declared-history road of `db adopt` (db/adopt.mts adoptDeclaredHistory): a chain applied by hand (psql) to a database that has no ledger declares
// `database.databases.<name>.adopt.appliedThrough`, and adopt records every active migration through that stamp in ONE transaction without running any.
// No scratch container is started (a chart's migration Job runs it): the guard is the tables the chain leaves. A stamp too early (a later migration's
// table already exists), too late (a recorded migration's table is missing, or a table it drops remains) or unknown records nothing.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { dbAdoptMain, historyDifferences, tablesAfter } from '../db/adopt.mjs';
import { loadDatabase } from '../db/migrate.mjs';
import type { Spawn } from '../stack/context.mjs';

const HFS = { hfs: 3, kind: 'app', project: 'proof', sides: { be: {} }, databases: { launch: { schema: 'launch', apps: ['license'] }, licensing: { schema: 'licensing', apps: ['license'] } } };
const URLS = { LAUNCH_DB_URL: 'postgresql://launch_migrator@127.0.0.1:5432/control', LICENSING_DB_URL: 'postgresql://licensing_migrator@127.0.0.1:5432/control' };
const MIGRATIONS: Record<string, string> = {
  'db/migrations/launch/20261210140000_launch-schema.sql': 'create schema if not exists launch;\ncreate table launch.deployments (id uuid primary key);\n',
  'db/migrations/launch/20261210150000_launch-domains.sql': '-- create table launch.ghost (id int);\ncreate table launch.domains (id uuid primary key);\n',
  'db/migrations/launch/20261211090000_launch-customer-vps.sql': 'create table if not exists "launch"."vps" (id uuid primary key);\n',
  'db/migrations/licensing/20261210100000_licensing.sql': 'create schema if not exists licensing;\ncreate table licensing.customers (id uuid primary key);\n',
  'db/migrations/licensing/20261210130000_launch-deployments.sql': 'create table licensing.deployments (id uuid primary key);\n',
  'db/migrations/licensing/20261210140001_contract_launch-licensing-deployments-drop.sql': 'drop table licensing.deployments;\n',
};

interface Server { tables: string[]; ledgers: Map<string, string[]>; writes: string[][]; spawned: string[] }

/** A fake psql over `server` that answers the reads adopt makes and records each transaction; any other program is refused (no container starts). */
function fakeSpawn(server: Server): Spawn {
  return ((command: string, args: readonly string[]) => {
    server.spawned.push(command);
    if (command !== 'psql') return { status: 1, stdout: '', stderr: `unexpected ${command}` };
    const statements = args.filter((_arg, index) => args[index - 1] === '-c');
    if (args.includes('-1')) {
      server.writes.push(statements);
      for (const sql of statements) for (const match of sql.matchAll(/insert into (starci_migrations\."[a-z-]+") \(version, name\) values \('(\d+)'/gu)) server.ledgers.set(match[1] as string, [...(server.ledgers.get(match[1] as string) ?? []), match[2] as string]);
      return { status: 0, stdout: '', stderr: '' };
    }
    const sql = statements[0] ?? '';
    const json = (rows: unknown[]): { status: number; stdout: string; stderr: string } => ({ status: 0, stdout: JSON.stringify(rows), stderr: '' });
    const regclass = /to_regclass\('((?:[^']|'')+)'\)/u.exec(sql)?.[1]?.replaceAll("''", "'");
    if (regclass !== undefined) return json([{ present: server.ledgers.has(regclass) }]);
    const ledger = /select version from (starci_migrations\."[a-z-]+") order by version/u.exec(sql)?.[1];
    if (ledger !== undefined) return json((server.ledgers.get(ledger) ?? []).map((version) => ({ version })));
    if (sql.includes("n.nspname || '.' || c.relname")) return json(server.tables.map((name) => ({ name })));
    const schema = /n\.nspname = '([a-z_]+)'/u.exec(sql)?.[1];
    if (schema !== undefined) return json([{ count: server.tables.filter((name) => name.startsWith(`${schema}.`)).length }]);
    return json([]);
  }) as Spawn;
}

function world(t: TestContext, adopt: Record<string, string>, tables: string[]) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-adopt-declared-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  write('hfs.json', JSON.stringify(HFS));
  write('.starcistacks/application-stacks.yaml', `database:\n  target: external\n  databases:\n${Object.entries(adopt).map(([name, stamp]) => `    ${name}:\n      adopt: {appliedThrough: ${stamp}}\n`).join('')}`);
  for (const [file, sql] of Object.entries(MIGRATIONS)) write(file, sql);
  const server: Server = { tables, ledgers: new Map(), writes: [], spawned: [] };
  const out: string[] = [];
  const io = { cwd: root, env: { ...URLS }, stdout: (text: string) => { out.push(text); }, stderr: (text: string) => { out.push(text); }, stackIo: { spawn: fakeSpawn(server) } };
  return { root, server, io, text: () => out.join(''), reset: () => { out.length = 0; } };
}

const LIVE = ['launch.deployments', 'launch.domains', 'launch.vps', 'licensing.customers', 'public.http_security_rate_windows'];

test('appliedThrough is read from the database entry, a YAML number kept as its fourteen digits', (t) => {
  const w = world(t, { launch: '20261211090000' }, LIVE);
  assert.deepEqual(loadDatabase(w.root, 'launch').adopt, { legacyHistory: [], appliedThrough: '20261211090000' });
  assert.equal(loadDatabase(w.root, 'licensing').adopt.appliedThrough, null);
});

test('the tables a chain leaves follow create, drop and rename in order, and a commented-out statement names none', () => {
  const files = [{ sql: 'create table a.x (id int); create table a.y (id int);' }, { sql: '/* drop table a.x; */ alter table a.y rename to z; drop table if exists a.x;' }, { sql: 'create table w (id int);' }];
  assert.deepEqual([...tablesAfter(files, 'a')].sort(), ['a.w', 'a.z']);
  assert.deepEqual([...tablesAfter([{ sql: '-- create table a.q (id int);\n' }], 'a')], []);
  const live = new Set(['a.x']);
  assert.deepEqual(historyDifferences(files.slice(0, 1), files.slice(1), live, 'a'), { missing: ['a.y'], early: [], lingering: [] });
  assert.deepEqual(historyDifferences(files.slice(0, 2), [], new Set(['a.z', 'a.x']), 'a'), { missing: [], early: [], lingering: ['a.x'] });
  assert.deepEqual(historyDifferences(files.slice(0, 2), files.slice(2), new Set(['a.z', 'a.w']), 'a'), { missing: [], early: ['a.w'], lingering: [] });
});

test('a dry run proves the declared history and writes nothing; --execute records the chain through the stamp in one transaction, runs none, and starts no container', async (t) => {
  const w = world(t, { launch: '20261211090000', licensing: '20261210140001' }, LIVE);
  assert.equal(await dbAdoptMain(['--database', 'launch'], w.io), 0, w.text());
  assert.match(w.text(), /proof {10}every table the 3 migration\(s\) through 20261211090000 leave exists/u);
  assert.match(w.text(), /dry run: read-only/u);
  assert.deepEqual(w.server.writes, []);
  w.reset();
  assert.equal(await dbAdoptMain(['--database', 'launch', '--execute'], w.io), 0, w.text());
  assert.equal(w.server.writes.length, 1, 'one transaction');
  const transaction = w.server.writes[0] as string[] | undefined;
  assert.equal(transaction![0], 'set local role "launch_owner"', 'every write runs as the owner');
  assert.match(transaction![1]!, /create table if not exists starci_migrations\."launch"/u);
  assert.deepEqual(w.server.ledgers.get('starci_migrations."launch"'), ['20261210140000', '20261210150000', '20261211090000']);
  assert.equal(transaction!.some((sql) => /create table launch\./u.test(sql)), false, 'no migration runs');
  assert.deepEqual([...new Set(w.server.spawned)], ['psql']);
  w.reset();
  assert.equal(await dbAdoptMain(['--database', 'licensing', '--execute'], w.io), 0, w.text());
  assert.deepEqual(w.server.ledgers.get('starci_migrations."licensing"'), ['20261210100000', '20261210130000', '20261210140001']);
  w.reset();
  assert.equal(await dbAdoptMain(['--database', 'launch', '--if-pending', '--execute'], w.io), 0);
  assert.match(w.text(), /already holds 3 version\(s\): nothing to adopt/u);
  assert.equal(w.server.writes.length, 2, 'a second run records nothing');
});

test('a stamp too early, too late or unknown is refused DB_ADOPT_HISTORY_MISMATCH or DB_ADOPT_THROUGH_UNKNOWN and records nothing', async (t) => {
  const early = world(t, { launch: '20261210150000' }, LIVE);
  assert.notEqual(await dbAdoptMain(['--database', 'launch', '--execute'], early.io), 0);
  assert.match(early.text(), /DB_ADOPT_HISTORY_MISMATCH: .*only a migration after 20261210150000 creates launch\.vps, which the database already holds \(declare a later appliedThrough\)/u);
  const late = world(t, { launch: '20261211090000' }, LIVE.filter((table) => table !== 'launch.vps'));
  assert.notEqual(await dbAdoptMain(['--database', 'launch', '--execute'], late.io), 0);
  assert.match(late.text(), /the recorded migrations leave launch\.vps, which the database lacks \(declare an earlier appliedThrough\)/u);
  const dropped = world(t, { licensing: '20261210140001' }, [...LIVE, 'licensing.deployments']);
  assert.notEqual(await dbAdoptMain(['--database', 'licensing', '--execute'], dropped.io), 0);
  assert.match(dropped.text(), /a recorded migration drops or renames licensing\.deployments, which the database still holds/u);
  const unknown = world(t, { launch: '20261201000000' }, LIVE);
  assert.notEqual(await dbAdoptMain(['--database', 'launch', '--execute'], unknown.io), 0);
  assert.match(unknown.text(), /DB_ADOPT_THROUGH_UNKNOWN/u);
  for (const w of [early, late, dropped, unknown]) assert.deepEqual(w.server.writes, []);
});
