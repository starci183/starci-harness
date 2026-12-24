// proves: DB_GRANT_SHAPE
// The grants between databases (slot app.db.grants, db/grants/<name>.sql): the three forms and nothing else, judged against hfs.json `databases` and the migrations,
// and the SQL the superuser bootstrap runs last. The Docker spec (when Docker answers) runs the real CLI on a split app: before the migrations the grants wait,
// after them the other database's app role calls the door and reads no table behind it.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { checkDatabase, dbPathFindings } from '../runtime/scripts/hfs/rules/database.mjs';
import { databasesOf } from '../runtime/scripts/hfs/databases.mjs';
import { readGrants } from '../runtime/scripts/hfs/db-grants.mjs';
import { grantsScript, waitingGrants } from '../db/grants-sql.mjs';
import { main } from './main.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const DECLARATION = { hfs: 3, kind: 'app', project: 'demo', databases: { accounts: { schema: 'accounts', apps: ['api'] }, core: { schema: 'public', apps: ['api'] } } };
const scopes = databasesOf(DECLARATION);
const DOOR = "create function public.door_user(p_id uuid) returns text language sql security definer set search_path = '' as $$ select name from public.people where id = p_id $$;\nrevoke execute on function public.door_user(uuid) from public;\n";
const CORE = `create table public.people (id uuid primary key, name text);\nalter table public.people enable row level security;\nalter table public.people force row level security;\ninsert into public.people (id, name) values ('00000000-0000-0000-0000-000000000001', 'An');\n${DOOR}create function public.plain_user() returns text language sql as $$ select 'x' $$;\n`;
const GRANTS = '-- accounts signs people in through the door of core\ngrant execute on function public.door_user to accounts_app;\ngrant usage on schema old_ledger to core_migrator;\ngrant select on table old_ledger.versions to core_migrator;\n';

function app(t: TestContext, grants = GRANTS): string {
  const root = mkdtemp(t, 'starci-db-grants-');
  const write = (file: string, text: string): void => { const target = path.join(root, ...file.split('/')); fs.mkdirSync(path.dirname(target), { recursive: true }); fs.writeFileSync(target, text); };
  write('hfs.json', JSON.stringify(DECLARATION));
  write('db/migrations/core/20261213000000_people.sql', CORE);
  write('db/migrations/accounts/20261213000000_items.sql', 'create table accounts.items (id uuid primary key);\n');
  write('db/grants/doors.sql', grants);
  return root;
}

async function findings(t: TestContext, grants: string): Promise<string[]> {
  const repoRoot = app(t, grants);
  const files = ['db/migrations/core/20261213000000_people.sql', 'db/migrations/accounts/20261213000000_items.sql', 'db/grants/doors.sql'];
  return (await checkDatabase({ repoRoot, files, git: () => ({ ok: false, stdout: '' }) })).filter((finding) => finding.path === 'db/grants/doors.sql').map((finding) => `${finding.code} ${finding.message}`);
}

test('DB_GRANT_SHAPE: the folder db/grants is a place for SQL, for kebab-named files alone', () => {
  assert.deepEqual(dbPathFindings(['db/grants/account-doors.sql']), []);
  for (const file of ['db/grants/Doors.sql', 'db/grants/core/doors.sql', 'db/grants.sql']) assert.deepEqual(dbPathFindings([file]).map((finding) => finding.code), ['DB_MIGRATION_PATH'], file);
});

test('DB_GRANT_SHAPE: the three forms pass', async (t) => {
  assert.deepEqual(await findings(t, GRANTS), []);
  assert.deepEqual(await findings(t, 'grant usage on schema public\n  to accounts_app;\nrevoke execute on function public.door_user from accounts_app;\n'), []);
});

test('DB_GRANT_SHAPE: any other statement is a finding on its line', async (t) => {
  for (const statement of [
    'create table public.x (id uuid primary key);', 'do $$ begin execute \'grant x\'; end $$;', 'grant all on schema public to accounts_app;', 'grant insert on table old_ledger.versions to core_migrator;',
    'grant execute on all functions in schema public to accounts_app;', 'grant execute on function public.door_user to accounts_app with grant option;', 'grant execute on function door_user to accounts_app;',
    'grant execute on function public.door_user from accounts_app;', 'grant core_owner to accounts_app;', 'grant execute on function public.door_user to accounts_app', 'grant execute on function "public".door_user to accounts_app;',
  ]) {
    const found = await findings(t, `-- one line\n${statement}\n`);
    assert.ok(found.length > 0 && found.every((line) => line.startsWith('DB_GRANT_SHAPE db/grants/doors.sql:2 ')), `${statement}: ${found.join('; ')}`);
  }
  assert.match((await findings(t, '-- nothing\n'))[0] ?? '', /holds no statement/u);
});

test('DB_GRANT_SHAPE: the role and the object are ones the declaration allows, and the function is a definer a migration creates', async (t) => {
  const cases: [string, RegExp][] = [
    ['grant execute on function public.door_user to stranger;', /neither the app role nor the migrator role/u],
    ['grant execute on function public.door_user to core_app;', /its own migrations grant/u],
    ['grant execute on function public.door_user to accounts_migrator;', /to an app role alone/u],
    ['grant execute on function auth.uid to accounts_app;', /shared or the system's/u],
    ['grant select on table public.people to accounts_app;', /contexts\/code\/be\/database\/grants\.yaml/u],
    ['grant select on table public.people to accounts_migrator;', /contexts\/code\/be\/database\/grants\.yaml/u],
    ['grant usage on schema old_ledger to accounts_app;', /usage is granted/u],
    ['grant execute on function public.no_door to accounts_app;', /no active migration of database core creates/u],
    ['grant execute on function public.plain_user to accounts_app;', /not SECURITY DEFINER/u],
  ];
  for (const [statement, message] of cases) {
    const found = await findings(t, `${statement}\n`);
    assert.equal(found.length, 1, statement);
    assert.match(found[0] ?? '', message, statement);
  }
});

test('the script holds the grants of the selected databases alone, and refuses a file of another shape before any SQL', (t) => {
  const root = app(t);
  const [accounts, core] = scopes;
  assert.match(grantsScript(root, scopes) ?? '', /^BEGIN;\nDO \$grant\$[\s\S]*COMMIT;\n$/u);
  assert.doesNotMatch(grantsScript(root, [accounts!]) ?? '', /core_migrator/u);
  assert.doesNotMatch(grantsScript(root, [core!]) ?? '', /accounts_app/u);
  assert.match(grantsScript(root, scopes, { quiet: true }) ?? '', /^BEGIN;\nSET LOCAL client_min_messages = warning;/u);
  fs.writeFileSync(path.join(root, 'db', 'grants', 'doors.sql'), 'drop table public.people;\n');
  assert.throws(() => grantsScript(root, scopes), /DB_GRANT_SHAPE|no statement of a grants file/u);
  fs.rmSync(path.join(root, 'db', 'grants'), { recursive: true });
  assert.equal(grantsScript(root, scopes), null);
  assert.deepEqual(waitingGrants('psql:x.sql:3: NOTICE:  grant waits: grant usage on schema a to b (the object does not exist yet)\nother\n'), ['grant usage on schema a to b (the object does not exist yet)']);
  assert.deepEqual(readGrants('\n\ngrant usage on schema a to b;').grants.map((grant) => grant.line), [3]);
});

const DOCKER = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' }).status === 0;

async function container(t: TestContext): Promise<{ name: string; port: number }> {
  const name = `starci-hx-grants-${process.pid}-${Date.now()}`;
  const run = spawnSync('docker', ['run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_PASSWORD=spec', '-p', '127.0.0.1::5432', 'postgres:17-alpine'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  t.after(() => { spawnSync('docker', ['rm', '-f', '-v', name]); });
  const port = Number(/:(\d+)\s*$/mu.exec(String(spawnSync('docker', ['port', name, '5432/tcp'], { encoding: 'utf8' }).stdout).split('\n')[0] ?? '')?.[1]);
  for (let attempt = 0; attempt < 90; attempt += 1) {
    // Over TCP: the image's init server listens on the socket only.
    if (spawnSync('docker', ['exec', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-Atc', 'select 1']).status === 0) return { name, port };
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('the scratch database accepted no connection');
}

test('bootstrap, migrate, bootstrap: the grants wait for the migrations, then open the door and no table; a door missing from a migrated database fails', { timeout: 600_000 }, async (t) => {
  if (!DOCKER) { t.skip('docker does not answer'); return; }
  const root = app(t);
  const { name, port } = await container(t);
  const url = (user: string, password: string): string => `postgresql://${user}:${password}@127.0.0.1:${port}/postgres`;
  const env = { ADMIN_DB_URL: url('postgres', 'spec'), CORE_DB_URL: url('core_migrator', 'core-password-1'), ACCOUNTS_DB_URL: url('accounts_migrator', 'accounts-password-1') };
  const cli = async (argv: string[]): Promise<{ code: number; text: string }> => {
    let text = '';
    const keep = (part: string): void => { text += part; };
    return { code: await main(argv, { cwd: root, env: { ...process.env, ...env }, stdout: keep, stderr: keep }), text };
  };
  const psql = (query: string): { status: number | null; stdout: string; stderr: string } => spawnSync('docker', ['exec', name, 'psql', '-U', 'postgres', '-v', 'ON_ERROR_STOP=1', '-Atc', query], { encoding: 'utf8' });
  const bootstrap = ['db', 'bootstrap', '--db-url-env', 'ADMIN_DB_URL', '--execute'];

  const first = await cli(bootstrap);
  assert.equal(first.code, 0, first.text);
  assert.match(first.text, /grant waits .*public\.door_user to accounts_app \(the object does not exist yet\)/u);
  for (const database of ['accounts', 'core']) {
    const migrated = await cli(['db', 'migrate', '--database', database, '--db-url-env', `${database.toUpperCase()}_DB_URL`, '--execute']);
    assert.equal(migrated.code, 0, migrated.text);
  }
  const call = "set role accounts_app; select public.door_user('00000000-0000-0000-0000-000000000001')";
  assert.match(psql(call).stderr, /permission denied for function door_user/u);
  for (let run = 0; run < 2; run += 1) {
    const again = await cli(bootstrap);
    assert.equal(again.code, 0, again.text);
    assert.doesNotMatch(again.text, /grant waits .*door_user/u);
    assert.match(again.text, /grant waits .*old_ledger/u);
  }
  assert.match(psql(call).stdout, /An/u);
  assert.match(psql('set role accounts_app; select * from public.people').stderr, /permission denied for table people/u);
  psql('create schema old_ledger; create table old_ledger.versions (version text)');
  assert.doesNotMatch((await cli(bootstrap)).text, /grant waits/u);
  assert.equal(psql('set role core_migrator; select count(*) from old_ledger.versions').status, 0);
  psql('drop function public.door_user(uuid)');
  const broken = await cli(bootstrap);
  assert.notEqual(broken.code, 0);
  assert.match(broken.text, /DB_GRANT_SHAPE: grant execute on public\.door_user to accounts_app: database core is fully migrated and holds no such object/u);
});
