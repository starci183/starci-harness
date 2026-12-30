// `starci app db size`, `db dump --passphrase-env` and `db restore` on a real PostgreSQL (the pinned postgres:17-alpine, a scratch container; the psql and pg_dump
// run from that image because the host has none): the size answer, the dump -> wipe -> restore round trip, the passphrase (wrong, missing, weak, never printed,
// never in the file), the refusals (not empty, not the database the dump came from, a damaged or truncated file) and the one transaction (a restore that fails
// halfway leaves the target as it was, replace included). Without a Docker daemon there is no database to prove it on and the specs end at once.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/main.mjs';
import { RESULT_PREFIX } from './targets.mjs';

const DOCKER = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' }).status === 0;
const PASSPHRASE = 'correct horse battery staple 7';
const SECRET_ROW = 'Zażółć gęślą jaźń \' "quoted" \\ back';

interface Cluster { name: string; port: number }

function sh(command: string, args: string[], input?: string) {
  const run = spawnSync(command, args, { encoding: 'utf8', ...(input === undefined ? {} : { input }) });
  assert.equal(run.status, 0, `${command} ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
}

/** A scratch PostgreSQL 17 container, ready to answer, removed with the test. The probe goes over TCP: the image's init server listens on the socket only, so a socket probe passes just before the real server restarts. */
function cluster(t: TestContext, label: string): Cluster {
  const name = `starci-dbrestore-${label}-${process.pid}`;
  sh('docker', ['run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_PASSWORD=spec', '-p', '127.0.0.1::5432', 'postgres:17-alpine']);
  t.after(() => { spawnSync('docker', ['rm', '-f', '-v', name]); });
  const port = Number(/:(\d+)\s*$/mu.exec(sh('docker', ['port', name, '5432/tcp']).split('\n')[0] ?? '')?.[1]);
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (spawnSync('docker', ['exec', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-Atc', 'select 1'], { encoding: 'utf8' }).stdout.trim() === '1') return { name, port };
    spawnSync(process.execPath, ['-e', 'setTimeout(() => {}, 1000)']);
  }
  throw new Error('the scratch database accepted no connection');
}

const psql = (at: Cluster, database: string, sql: string): string => sh('docker', ['exec', '-i', at.name, 'psql', '-U', 'postgres', '-d', database, '-X', '-q', '-v', 'ON_ERROR_STOP=1', '-Atc', sql]);
const url = (at: Cluster, database: string): string => `postgresql://postgres:spec@127.0.0.1:${at.port}/${database}`;

/** The app: hfs.json declares core and licensing (one physical database: app1) and reports (another: app2). */
function app(t: TestContext): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-dbrestore-app-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'dumpapp', databases: {
    core: { schema: 'public', apps: ['api'] }, licensing: { schema: 'licensing', apps: ['api'] }, reports: { schema: 'reports', apps: ['api'] } } }));
  return root;
}

function seed(at: Cluster): void {
  for (const database of ['app1', 'app2', 'app3']) psql(at, 'postgres', `create database ${database}`);
  psql(at, 'app1', `create role app_owner; create table public.orders (id serial primary key, note text not null, pad text not null default '', at timestamptz default now()); alter table public.orders owner to app_owner;
    insert into public.orders (note, pad) select 'order ' || g, repeat(md5(g::text), 4) from generate_series(1, 20000) g; insert into public.orders (note) values ($q$${SECRET_ROW}$q$);
    create view public.order_notes as select id, note from public.orders;
    create schema licensing; create table licensing.keys (key text primary key, seats int not null); insert into licensing.keys values ('k1', 5), ('k2', 9);
    create function licensing.seats() returns bigint language sql as 'select sum(seats) from licensing.keys';`);
  psql(at, 'app2', "create schema reports; create table reports.daily (day date primary key, total numeric); insert into reports.daily values ('2026-12-01', 10.5), ('2026-12-02', 20.25);");
}

/** What a database holds, as text a comparison can use. */
const state = (at: Cluster, database: string): string => psql(at, database, `select coalesce(string_agg(table_schema || '.' || table_name, ',' order by table_schema, table_name), '') from information_schema.tables where table_schema not in ('pg_catalog', 'information_schema')`);

interface Run { code: number; stdout: string; stderr: string; result: Record<string, any> | undefined }

async function starci(cwd: string, at: Cluster, argv: string[], extra: Record<string, string> = {}): Promise<Run> {
  const env = { ...process.env, CORE_DB_URL: url(at, 'app1'), LICENSING_DB_URL: url(at, 'app1'), REPORTS_DB_URL: url(at, 'app2'), NIVO_BACKUP_PASSPHRASE: PASSPHRASE, ...extra };
  let stdout = '';
  let stderr = '';
  const code = await main(['db', ...argv], { cwd, env, stdout: (text) => { stdout += text; }, stderr: (text) => { stderr += text; } });
  const last = stdout.trim().split('\n').at(-1) ?? '';
  const result = last.startsWith(RESULT_PREFIX) ? JSON.parse(last.slice(RESULT_PREFIX.length)) : undefined;
  return { code, stdout, stderr, result };
}

const dump = async (root: string, at: Cluster, out: string, extra: Record<string, string> = {}): Promise<{ run: Run; file: string }> => {
  const run = await starci(root, at, ['dump', '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE', '--out', out], extra);
  assert.equal(run.code, 0, run.stderr);
  return { run, file: run.result?.file as string };
};

const T = { timeout: 600_000 };

test('size answers the bytes of every declared database, one row per physical database, as json and as a final result line', T, async (t) => {
  if (!DOCKER) return;
  const at = cluster(t, 'size');
  seed(at);
  const root = app(t);
  const text = await starci(root, at, ['size']);
  assert.equal(text.code, 0, text.stderr);
  assert.equal(text.result?.ok, true);
  assert.deepEqual(text.result?.databases.map((row: { names: string[]; database: string }) => [row.names, row.database]), [[['core', 'licensing'], 'app1'], [['reports'], 'app2']]);
  assert.ok(text.result?.databases.every((row: { bytes: number }) => row.bytes > 1_000_000));
  assert.equal(text.result?.totalBytes, text.result?.databases.reduce((sum: number, row: { bytes: number }) => sum + row.bytes, 0));
  const json = await starci(root, at, ['size', '--json', '--database', 'reports']);
  const answer = JSON.parse(json.stdout);
  assert.equal(answer.verb, 'db size');
  assert.deepEqual(answer.databases.map((row: { names: string[] }) => row.names), [['reports']]);
  const same = await starci(root, at, ['size', '--database', 'core', '--db-url-env', 'REPORTS_DB_URL']);
  assert.equal(same.result?.databases[0].database, 'app2');
  const unknown = await starci(root, at, ['size', '--database', 'nope']);
  assert.equal(unknown.code, 2);
  assert.equal(unknown.result?.code, 'DB_DATABASE_UNKNOWN');
});

test('dump then restore puts every database back exactly, the passphrase is in no output and no file, and the file holds no plaintext', T, async (t) => {
  if (!DOCKER) return;
  const at = cluster(t, 'round');
  seed(at);
  const root = app(t);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-dbrestore-out-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const { run, file } = await dump(root, at, out);
  assert.match(path.basename(file), /\.starcidb$/u);
  const bytes = fs.readFileSync(file);
  for (const needle of ['public.orders', 'licensing.keys', 'order 1', 'Zażółć', 'CREATE TABLE', PASSPHRASE]) assert.ok(!bytes.includes(Buffer.from(needle)), `${needle} is not in the file`);
  assert.deepEqual(fs.readdirSync(out).sort().map((name) => name.replace(/^.*(\.receipt\.json|\.starcidb)$/u, '$1')), ['.receipt.json', '.starcidb']);
  assert.ok(!fs.readFileSync(file.replace(/\.starcidb$/u, '.receipt.json'), 'utf8').includes(PASSPHRASE));
  assert.deepEqual(run.result?.databases.map((row: { names: string[]; tables: number }) => [row.names, row.tables]), [[['core', 'licensing'], 2], [['reports'], 1]]);
  const before = { app1: state(at, 'app1'), app2: state(at, 'app2'), orders: psql(at, 'app1', 'select md5(string_agg(id || note, \',\' order by id)) from public.orders') };
  // the wipe: both databases lose everything an app owns
  psql(at, 'app1', 'drop schema licensing cascade; drop schema public cascade; create schema public');
  psql(at, 'app2', 'drop schema reports cascade');
  assert.equal(state(at, 'app1'), '');
  const dry = await starci(root, at, ['restore', file, '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE']);
  assert.equal(dry.code, 0, dry.stderr);
  assert.equal(dry.result?.executed, false);
  assert.equal(state(at, 'app1'), '', 'a dry run changes nothing');
  const done = await starci(root, at, ['restore', file, '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE', '--execute']);
  assert.equal(done.code, 0, done.stderr);
  assert.equal(done.result?.executed, true);
  assert.equal(done.result?.verified, true);
  assert.equal(state(at, 'app1'), before.app1);
  assert.equal(state(at, 'app2'), before.app2);
  assert.equal(psql(at, 'app1', 'select md5(string_agg(id || note, \',\' order by id)) from public.orders'), before.orders);
  assert.equal(psql(at, 'app1', 'select licensing.seats()'), '14');
  assert.equal(psql(at, 'app1', "select relowner::regrole from pg_class where oid = 'public.orders'::regclass"), 'app_owner');
  assert.equal(psql(at, 'app1', 'select count(*) from public.order_notes'), '20001');
  for (const output of [run.stdout, run.stderr, dry.stdout, dry.stderr, done.stdout, done.stderr]) assert.ok(!output.includes(PASSPHRASE));
});

test('the passphrase: missing, too short, wrong and a damaged or truncated file are refused before any database is touched, and nothing prints it', T, async (t) => {
  if (!DOCKER) return;
  const at = cluster(t, 'pass');
  seed(at);
  const root = app(t);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-dbrestore-out-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const missing = await starci(root, at, ['dump', '--passphrase-env', 'NO_SUCH_PASSPHRASE', '--out', out]);
  assert.equal(missing.code, 2);
  assert.equal(missing.result?.code, 'DB_PASSPHRASE_MISSING');
  const weak = await starci(root, at, ['dump', '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE', '--out', out], { NIVO_BACKUP_PASSPHRASE: 'short' });
  assert.equal(weak.code, 2);
  assert.equal(weak.result?.code, 'DB_PASSPHRASE_WEAK');
  assert.ok(!weak.stderr.includes('short pass') && !weak.stdout.includes('"short"'));
  assert.deepEqual(fs.readdirSync(out), [], 'a refused dump leaves no file');
  const { file } = await dump(root, at, out);
  psql(at, 'app1', 'drop schema licensing cascade; drop schema public cascade; create schema public');
  const wrong = await starci(root, at, ['restore', file, '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE', '--execute'], { NIVO_BACKUP_PASSPHRASE: 'a different passphrase 1' });
  assert.equal(wrong.code, 2);
  assert.equal(wrong.result?.code, 'DB_PASSPHRASE_WRONG');
  assert.ok(!wrong.stderr.includes('a different passphrase 1'));
  assert.equal(state(at, 'app1'), '', 'the wrong passphrase touched nothing');
  const original = fs.readFileSync(file);
  const flipped = Buffer.from(original);
  flipped[flipped.length - 20] = (flipped[flipped.length - 20] ?? 0) ^ 0x01;
  fs.writeFileSync(path.join(out, 'flipped.starcidb'), flipped);
  fs.writeFileSync(path.join(out, 'cut.starcidb'), original.subarray(0, original.length - 40));
  fs.writeFileSync(path.join(out, 'plain.starcidb'), 'create table nope (id int);\n');
  for (const [name, code, exit] of [['flipped.starcidb', 'DB_DUMP_CORRUPT', 1], ['cut.starcidb', 'DB_DUMP_CORRUPT', 1], ['plain.starcidb', 'DB_DUMP_FORMAT', 2]] as const) {
    const run = await starci(root, at, ['restore', path.join(out, name), '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE', '--execute']);
    assert.equal(run.code, exit, `${name}: ${run.stderr}`);
    assert.equal(run.result?.code, code, name);
  }
  assert.equal(state(at, 'app1'), '', 'a damaged file touched nothing');
  const gone = await starci(root, at, ['restore', path.join(out, 'absent.starcidb'), '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE']);
  assert.equal(gone.code, 2);
  assert.equal(gone.result?.code, 'DB_DUMP_MISSING');
});

test('a target that is not empty or not the database the dump came from is refused until --replace, and --replace returns the exact state of the dump', T, async (t) => {
  if (!DOCKER) return;
  const at = cluster(t, 'refuse');
  seed(at);
  const root = app(t);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-dbrestore-out-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const { file } = await dump(root, at, out);
  const before = { app1: state(at, 'app1'), app2: state(at, 'app2') };
  const args = ['restore', file, '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE', '--execute'];
  const full = await starci(root, at, args);
  assert.equal(full.code, 2);
  assert.equal(full.result?.code, 'DB_RESTORE_NOT_EMPTY');
  assert.equal(state(at, 'app1'), before.app1);
  // an empty database that is not the one the dump came from (the URLs name app3, the dump holds app1)
  psql(at, 'app3', 'select 1');
  const elsewhere = await starci(root, at, args, { CORE_DB_URL: url(at, 'app3'), LICENSING_DB_URL: url(at, 'app3') });
  assert.equal(elsewhere.code, 2);
  assert.equal(elsewhere.result?.code, 'DB_RESTORE_WRONG_TARGET');
  assert.equal(state(at, 'app3'), '');
  // a newer version changed the database: a new table, a new schema, an edited row
  psql(at, 'app1', "create table public.extra (id int); create schema newer; create table newer.t (id int); update public.orders set note = 'edited' where id = 1; insert into public.orders (note) values ('late')");
  const replaced = await starci(root, at, [...args, '--replace']);
  assert.equal(replaced.code, 0, replaced.stderr);
  assert.deepEqual(replaced.result?.databases.map((row: { replaced: boolean }) => row.replaced), [true, true]);
  assert.equal(state(at, 'app1'), before.app1, 'extra and newer are gone');
  assert.equal(psql(at, 'app1', 'select count(*) from public.orders'), '20001');
  assert.equal(psql(at, 'app1', 'select note from public.orders where id = 1'), 'order 1');
  // --replace also accepts the other database: app3 receives the dump of app1
  const moved = await starci(root, at, [...args, '--replace', '--database', 'core'], { CORE_DB_URL: url(at, 'app3'), LICENSING_DB_URL: url(at, 'app3') });
  assert.equal(moved.code, 0, moved.stderr);
  assert.equal(state(at, 'app3'), before.app1);
});

test('a restore that fails halfway is one rolled-back transaction: the target keeps everything, replace included', T, async (t) => {
  if (!DOCKER) return;
  const source = cluster(t, 'tx-source');
  seed(source);
  const root = app(t);
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-dbrestore-out-'));
  t.after(() => fs.rmSync(out, { recursive: true, force: true }));
  const { file } = await dump(root, source, out);
  // a second cluster without the role app_owner: the dump's ALTER ... OWNER TO app_owner fails after part of the schema was created
  const target = cluster(t, 'tx-target');
  for (const database of ['app1', 'app2']) psql(target, 'postgres', `create database ${database}`);
  psql(target, 'app1', "create table public.keep (id int); insert into public.keep values (1), (2), (3)");
  psql(target, 'app2', 'select 1');
  const failing = await starci(root, target, ['restore', file, '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE', '--execute', '--replace', '--database', 'core']);
  assert.equal(failing.code, 1, failing.stdout + failing.stderr);
  assert.equal(failing.result?.code, 'DB_RESTORE_FAILED');
  assert.equal(psql(target, 'app1', 'select count(*) from public.keep'), '3', 'the drop of --replace was rolled back with the failed load');
  assert.equal(state(target, 'app1'), 'public.keep');
  const empty = await starci(root, target, ['restore', file, '--passphrase-env', 'NIVO_BACKUP_PASSPHRASE', '--execute', '--database', 'reports']);
  assert.equal(empty.code, 0, empty.stderr);
  assert.equal(state(target, 'app2'), 'reports.daily');
});
