// proves: DB_BOOTSTRAP_SELECTION, DB_BOOTSTRAP_SERVER, DB_SHARED_BOOTSTRAP_MISSING, DB_EXTENSION_ALLOWED
// `starci app db bootstrap`: the superuser step of databases that share one PostgreSQL database (shop and billing, each its own schema and its own
// `<db>_*` roles) and of an app whose databases live on different servers. Pure specs pin the selection, the refusals and the SQL; a scratch
// postgres:17-alpine container (when Docker answers) runs the real CLI: bootstrap, then each database migrated as its own migrator, then bootstrap again.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { main } from '../src/main.mjs';
import { cdcProblems, databasesOf, databasesShapeProblems, extensionsProblems } from '../runtime/scripts/hfs/database/databases.mjs';
import { passwordsOf, planBootstrap, selectionOf, serverOf } from './bootstrap.mjs';
import { SHARED_OWNER, sharedBootstrapSql } from './roles-sql.mjs';

const DOCKER = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' }).status === 0;
const TEMPLATE = path.join(import.meta.dirname, '..', 'templates', 'app', 'db-bootstrap', 'db', 'bootstrap.sql');
const scopes = databasesOf({ databases: { shop: { schema: 'shop', apps: ['api'] }, billing: { schema: 'billing', apps: ['api'] }, core: { schema: 'public', apps: ['api'] } } });
const URL_ON = (user: string, host: string, db = 'app'): string => `postgresql://${user}:pw-${user}-1234@${host}:5432/${db}`;
const SUPER = URL_ON('postgres', 'db-one');
const env = { SHOP_DB_URL: URL_ON('shop_migrator', 'db-one'), BILLING_DB_URL: URL_ON('billing_migrator', 'db-one'), CORE_DB_URL: URL_ON('core_migrator', 'db-two') };
const refusalOf = (action: () => unknown): string => { try { action(); } catch (error) { return `${(error as { code?: string }).code} ${(error as Error).message}`; } return 'no refusal'; };

test('the selection takes comma lists and repeats, and refuses a name that is not declared', () => {
  assert.deepEqual(selectionOf(scopes, ['--database', 'billing,shop', '--execute']), ['shop', 'billing']);
  assert.deepEqual(selectionOf(scopes, ['--database', 'shop', '--database', 'billing']), ['shop', 'billing']);
  assert.deepEqual(selectionOf(scopes, ['--execute']), []);
  assert.match(refusalOf(() => selectionOf(scopes, ['--database', 'nope'])), /^DB_BOOTSTRAP_SELECTION .*nope/u);
});

test('without a selection the verb refuses when the databases cannot be proven to share the server', () => {
  assert.match(refusalOf(() => planBootstrap(scopes, [], SUPER, env)), /^DB_BOOTSTRAP_SELECTION .*core/u);
  assert.match(refusalOf(() => planBootstrap(scopes, [], SUPER, { ...env, CORE_DB_URL: undefined })), /^DB_BOOTSTRAP_SELECTION .*CORE_DB_URL is not set/u);
  const together = { ...env, CORE_DB_URL: URL_ON('core_migrator', 'db-one') };
  assert.deepEqual(planBootstrap(scopes, [], SUPER, together).scopes.map((scope) => scope.name), ['shop', 'billing', 'core']);
});

test('a selection bootstraps only what it names, and refuses a selected database that is not on the server', () => {
  assert.deepEqual(planBootstrap(scopes, ['shop', 'billing'], SUPER, env).scopes.map((scope) => scope.name), ['shop', 'billing']);
  assert.match(refusalOf(() => planBootstrap(scopes, ['shop', 'core'], SUPER, env)), /^DB_BOOTSTRAP_SERVER .*core/u);
  assert.match(refusalOf(() => planBootstrap(scopes, ['shop'], URL_ON('postgres', 'db-one', 'other'), env)), /^DB_BOOTSTRAP_SERVER .*shop/u);
  assert.equal(serverOf('postgresql://u:p@Host:5432/app?sslmode=require'), serverOf('postgresql://x@host/app'));
});

test('the migrator password comes from its own URL, never printed by the plan; a weak one is refused', () => {
  const [shop] = scopes;
  assert.deepEqual(passwordsOf(shop!, env), { migrator: 'pw-shop_migrator-1234' });
  assert.deepEqual(passwordsOf(shop!, { ...env, SHOP_DB_APP_PASSWORD: 'app-password-1' }), { migrator: 'pw-shop_migrator-1234', app: 'app-password-1' });
  assert.match(refusalOf(() => passwordsOf(shop!, { ...env, SHOP_DB_APP_PASSWORD: "x'; drop" })), /^DB_BOOTSTRAP_PASSWORD/u);
});

test('the shared SQL runs db/bootstrap.sql once, hands its objects to one shared owner and makes every selected owner a member', () => {
  const sql = sharedBootstrapSql({ bootstrapSql: fs.readFileSync(TEMPLATE, 'utf8'), owners: ['shop_owner', 'billing_owner'] });
  assert.ok(sql.startsWith('BEGIN;') && sql.trimEnd().endsWith('COMMIT;'));
  assert.match(sql, new RegExp(`CREATE ROLE "${SHARED_OWNER}" NOLOGIN NOINHERIT`, 'u'));
  assert.match(sql, /create table if not exists auth\.users/u);
  for (const owner of ['shop_owner', 'billing_owner']) assert.match(sql, new RegExp(`GRANT "${SHARED_OWNER}" TO "${owner}"`, 'u'));
  for (const schema of ['auth', 'storage', 'extensions']) assert.match(sql, new RegExp(`ALTER SCHEMA "${schema}" OWNER TO "${SHARED_OWNER}"`, 'u'));
  assert.doesNotMatch(sql, /core_owner/u);
});

test('extensions and cdc are declared per database, shaped, and give the database its fifth role', () => {
  const [shop] = databasesOf({ databases: { shop: { schema: 'shop', apps: ['api'], extensions: ['vector', 'uuid-ossp'], cdc: { tables: ['items', 'audit.events'] } } } });
  assert.deepEqual([...shop!.extensions], ['vector', 'uuid-ossp']);
  assert.deepEqual({ role: shop!.cdc?.role, tables: [...(shop!.cdc?.tables ?? [])] }, { role: 'shop_cdc', tables: ['shop.items', 'audit.events'] });
  assert.equal(scopes[0]!.cdc, null);
  assert.deepEqual(extensionsProblems('x', ['vector']), []);
  assert.match(extensionsProblems('x', ['Vector; drop'])[0] ?? '', /unique list of extension names/u);
  assert.match(cdcProblems('x', { tables: [] })[0] ?? '', /non-empty unique list/u);
  assert.match(cdcProblems('x', { tabels: ['a'] })[0] ?? '', /nothing else/u);
  const block = { shop: { schema: 'shop', apps: ['api'], extensions: ['vector'], cdc: { tables: ['items'] } }, billing: { schema: 'billing', apps: ['api'], roles: { cdc: 'shop_cdc' }, cdc: { tables: ['bills'] } } };
  assert.ok(databasesShapeProblems(block, new Set(['api']), true).some((problem) => /shop_cdc/u.test(problem)), 'a cdc role belongs to one database');
  assert.deepEqual(databasesShapeProblems({ shop: block.shop }, new Set(['api']), true), []);
});

test('the shared SQL creates declared extensions in schema extensions as the superuser, with or without a db/bootstrap.sql', () => {
  const sql = sharedBootstrapSql({ bootstrapSql: null, extensions: ['vector', 'unaccent'], owners: ['shop_owner'] });
  assert.match(sql, /CREATE EXTENSION IF NOT EXISTS "vector" SCHEMA "extensions"/u);
  assert.match(sql, /CREATE EXTENSION IF NOT EXISTS "unaccent" SCHEMA "extensions"/u);
  assert.match(sql, /GRANT "starci_shared" TO "shop_owner"/u);
  assert.doesNotMatch(sql, /auth/u, 'no auth or storage schema without a db/bootstrap.sql');
});

const made: string[] = [];
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

/** An app declaring shop (schema shop) and billing (schema billing), each migration a table that points at auth.users, the way a Supabase-shaped app does. */
function app(): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-shared-boot-'));
  made.push(root);
  fs.mkdirSync(path.join(root, 'be'), { recursive: true });
  fs.writeFileSync(path.join(root, 'be', 'tsconfig.json'), '{}');
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'boot', databases: { shop: { schema: 'shop', apps: ['api'], extensions: ['pageinspect'], cdc: { tables: ['items'] } }, billing: { schema: 'billing', apps: ['api'] } } }));
  fs.mkdirSync(path.join(root, 'db', 'migrations', 'shop'), { recursive: true });
  fs.mkdirSync(path.join(root, 'db', 'migrations', 'billing'), { recursive: true });
  fs.copyFileSync(TEMPLATE, path.join(root, 'db', 'bootstrap.sql'));
  for (const name of ['shop', 'billing']) fs.writeFileSync(path.join(root, 'db', 'migrations', name, '20261213000000_items.sql'), `create table ${name}.items (id uuid primary key, user_id uuid references auth.users (id));\n`);
  // shop: a non-trusted extension (the superuser made it, the migration only names it), forced RLS with no policy, and a definer function of the owner.
  fs.writeFileSync(path.join(root, 'db', 'migrations', 'shop', '20261213000000_items.sql'), `create extension if not exists pageinspect with schema extensions;
create table shop.items (id uuid primary key, user_id uuid references auth.users (id));
alter table shop.items enable row level security;
alter table shop.items force row level security;
insert into shop.items (id) values ('00000000-0000-0000-0000-000000000001');
create function shop.count_items() returns bigint language sql security definer set search_path = '' as $$ select count(*) from shop.items $$;
`);
  return root;
}

async function cli(argv: string[], cwd: string, env: Record<string, string>): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await main(argv, { cwd, env: { ...process.env, ...env }, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
}

async function container(t: TestContext): Promise<{ name: string; port: number }> {
  const name = `starci-hx-boot-${process.pid}-${Date.now()}`;
  const run = spawnSync('docker', ['run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_PASSWORD=spec', '-p', '127.0.0.1::5432', 'postgres:17-alpine'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  t.after(() => { spawnSync('docker', ['rm', '-f', '-v', name]); });
  const port = Number(/:(\d+)\s*$/mu.exec(String(spawnSync('docker', ['port', name, '5432/tcp'], { encoding: 'utf8' }).stdout).split('\n')[0] ?? '')?.[1]);
  for (let attempt = 0; attempt < 90; attempt += 1) {
    // The probe goes over TCP: the image's init server listens on the socket only, so a socket probe passes just before the real server restarts.
    const ready = spawnSync('docker', ['exec', name, 'psql', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'postgres', '-Atc', 'select 1'], { encoding: 'utf8' });
    if (ready.status === 0 && ready.stdout.trim() === '1') return { name, port };
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  throw new Error('the scratch database accepted no connection');
}

/** The answer of one query as the superuser; the last line, so a `set role` before the select adds nothing. */
const sql = (name: string, query: string): string => spawnSync('docker', ['exec', name, 'psql', '-U', 'postgres', '-d', 'postgres', '-Atc', query], { encoding: 'utf8' }).stdout.trim().split('\n').slice(-1).join('');
/** Several rows of one query, one string. */
const rows = (name: string, query: string): string => spawnSync('docker', ['exec', name, 'psql', '-U', 'postgres', '-d', 'postgres', '-Atc', query], { encoding: 'utf8' }).stdout.trim().split('\n').join(',');

test('two databases in one PostgreSQL database: bootstrap once as the superuser, each migrates as its own migrator, bootstrap again is a no-op', { timeout: 600_000 }, async (t) => {
  if (!DOCKER) return;
  const { name, port } = await container(t);
  const root = app();
  const url = (user: string, password: string): string => `postgresql://${user}:${password}@127.0.0.1:${port}/postgres`;
  const environment = { STARCI_DB_CONTAINER: name, STARCI_DB_ARMED: '1', ADMIN_DB_URL: url('postgres', 'spec'), SHOP_DB_URL: url('shop_migrator', 'shop-pass-1234'), BILLING_DB_URL: url('billing_migrator', 'billing-pass-1234') };

  const dry = await cli(['db', 'bootstrap', '--db-url-env', 'ADMIN_DB_URL'], root, environment);
  assert.equal(dry.code, 0, dry.err);
  assert.match(dry.out, /dry run/u);
  assert.equal(sql(name, "select count(*) from pg_roles where rolname like 'shop_%'"), '0', 'a dry run creates nothing');
  assert.doesNotMatch(dry.out + dry.err, /shop-pass-1234|spec@/u);

  const first = await cli(['db', 'bootstrap', '--db-url-env', 'ADMIN_DB_URL', '--database', 'shop,billing', '--execute'], root, environment);
  assert.equal(first.code, 0, first.err + first.out);
  assert.doesNotMatch(first.out + first.err, /shop-pass-1234|billing-pass-1234/u);
  // A shared object that went missing is refused by name (a migrator never makes it); the superuser step puts it back.
  sql(name, 'drop schema storage cascade');
  sql(name, 'drop extension pageinspect');
  const missing = await cli(['db', 'migrate', '--database', 'shop', '--execute'], root, environment);
  assert.equal(missing.code, 2, missing.out + missing.err);
  assert.match(missing.err, /DB_SHARED_BOOTSTRAP_MISSING[\s\S]*extension pageinspect[\s\S]*starci app db bootstrap/u);
  const repair = await cli(['db', 'bootstrap', '--db-url-env', 'ADMIN_DB_URL', '--database', 'shop,billing', '--execute'], root, environment);
  assert.equal(repair.code, 0, repair.err + repair.out);
  for (const database of ['shop', 'billing']) {
    const migrated = await cli(['db', 'migrate', '--database', database, '--execute'], root, environment);
    assert.equal(migrated.code, 0, migrated.err + migrated.out);
  }
  assert.equal(sql(name, "select count(*) from information_schema.tables where table_name = 'items' and table_schema in ('shop', 'billing')"), '2');
  assert.equal(sql(name, "select pg_get_userbyid(relowner) from pg_class where oid = 'auth.users'::regclass"), SHARED_OWNER);
  assert.equal(sql(name, "select pg_get_userbyid(relowner) from pg_class where oid = 'billing.items'::regclass"), 'billing_owner');

  // Owner BYPASSRLS: the owner's definer function sees the row that forced RLS hides from the readonly role; the cdc role reads only its declared table.
  assert.equal(sql(name, 'set role shop_app; select shop.count_items()'), '1');
  assert.equal(sql(name, "select rolbypassrls::text || rolcanlogin::text from pg_roles where rolname = 'shop_owner'"), 'truefalse');
  assert.equal(rows(name, "select rolname || '=' || rolbypassrls::text from pg_roles where rolname in ('shop_readonly', 'shop_app', 'billing_owner', 'shop_migrator') order by rolname"), 'billing_owner=true,shop_app=false,shop_migrator=false,shop_readonly=false');
  assert.equal(sql(name, "select rolreplication::text || rolcanlogin::text from pg_roles where rolname = 'shop_cdc'"), 'truetrue');
  assert.equal(sql(name, "select count(*) from pg_roles where rolname = 'billing_cdc'"), '0');
  assert.equal(sql(name, "select has_table_privilege('shop_cdc', 'shop.items', 'select')::text || has_table_privilege('shop_cdc', 'shop.items', 'insert')::text || has_table_privilege('shop_cdc', 'billing.items', 'select')::text"), 'truefalsefalse');
  assert.equal(sql(name, 'set role shop_readonly; select count(*) from shop.items'), '0');

  // The second run changes nothing: same roles, same owners, same catalog.
  const snapshot = (): string => sql(name, "select md5(string_agg(x, '|' order by x)) from (select 'r:' || rolname || coalesce(rolpassword is not null, false)::text as x from pg_roles where rolname !~ '^pg_' union all select 'c:' || c.oid::regclass::text || pg_get_userbyid(c.relowner) || coalesce(c.relacl::text, '') from pg_class c join pg_namespace n on n.oid = c.relnamespace where n.nspname in ('auth', 'storage', 'extensions', 'shop', 'billing') union all select 's:' || nspname || pg_get_userbyid(nspowner) || coalesce(nspacl::text, '') from pg_namespace where nspname in ('auth', 'storage', 'extensions', 'shop', 'billing')) q");
  const before = snapshot();
  const second = await cli(['db', 'bootstrap', '--db-url-env', 'ADMIN_DB_URL', '--database', 'shop', '--database', 'billing', '--execute'], root, environment);
  assert.equal(second.code, 0, second.err + second.out);
  assert.equal(snapshot(), before);
  const again = await cli(['db', 'migrate', '--database', 'billing', '--execute'], root, environment);
  assert.equal(again.code, 0, again.err + again.out);

  // A right a migration took from the readonly login stays taken; a table it left alone stays readable.
  const readable = (table: string): string => sql(name, `select has_table_privilege('billing_readonly', '${table}', 'select')::text`);
  assert.equal(readable('billing.items'), 'true');
  fs.writeFileSync(path.join(root, 'db', 'migrations', 'billing', '20261214000000_secrets.sql'), 'create table billing.secrets (id uuid primary key);\nrevoke all on billing.secrets from billing_readonly;\n');
  const taken = await cli(['db', 'migrate', '--database', 'billing', '--execute'], root, environment);
  assert.equal(taken.code, 0, taken.err + taken.out);
  const third = await cli(['db', 'bootstrap', '--db-url-env', 'ADMIN_DB_URL', '--database', 'billing', '--execute'], root, environment);
  assert.equal(third.code, 0, third.err + third.out);
  assert.equal(readable('billing.secrets'), 'false');
  assert.equal(readable('billing.items'), 'true');

  // Nothing was created for a database that was not selected.
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'boot', databases: { shop: { schema: 'shop', apps: ['api'] }, billing: { schema: 'billing', apps: ['api'] }, core: { schema: 'public', apps: ['api'] } } }));
  const refused = await cli(['db', 'bootstrap', '--db-url-env', 'ADMIN_DB_URL', '--execute'], root, { ...environment, CORE_DB_URL: `postgresql://core_migrator@elsewhere:5432/postgres` });
  assert.equal(refused.code, 2);
  assert.match(refused.err, /DB_BOOTSTRAP_SELECTION/u);
  assert.equal(sql(name, "select count(*) from pg_roles where rolname like 'core_%'"), '0');
});
