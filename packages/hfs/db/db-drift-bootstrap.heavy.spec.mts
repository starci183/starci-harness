// proves: BE_ENTITY_SCHEMA_DRIFT, DB_DRIFT_MIGRATION_FAILED, DB_DRIFT_BOOTSTRAP_FAILED
// `starci app db drift` applies the chain to an empty database the way a deployed one is built: the superuser bootstrap first (the four roles of each
// declared database, its schema, the declared extensions, the shared objects of db/bootstrap.sql, the cdc role), then every migration as the owner. A baseline
// that names `<db>_app`, `<db>_readonly`, an extension or the cdc role therefore applies to an empty database; before, it failed with `role "core_app" does not
// exist`. The specs run the real CLI against a scratch postgres:17-alpine container (when Docker answers).
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { main } from '../src/main.mjs';

const FIXTURES = path.join(import.meta.dirname, '..', 'test', 'fixtures', 'db-drift');
const APP = path.join(FIXTURES, 'app');
const TEMPLATE = path.join(import.meta.dirname, '..', 'templates', 'app', 'db-bootstrap', 'db', 'bootstrap.sql');
const DOCKER = spawnSync('docker', ['version', '--format', '{{.Server.Version}}'], { encoding: 'utf8' }).status === 0;
const ENTITIES = path.join('be', 'src', 'modules', 'platform', 'database', 'entities.ts');

/** The baseline of a core database: the orders table of the fixture entity, a policy `to core_app`, grants to core_readonly, a declared extension and the cdc table. */
const BASELINE = `${fs.readFileSync(path.join(APP, 'db', 'migrations', 'core', '20261029000000_orders.sql'), 'utf8')}
alter table public.orders enable row level security;
create policy orders_app on public.orders for all to core_app using (true) with check (true);
grant select on public.orders to core_readonly;
grant select, insert, update, delete on public.orders to core_app;
create table public.documents (id uuid primary key default gen_random_uuid(), user_id uuid references auth.users (id), body text);
create extension if not exists pageinspect with schema extensions;
`;

/** A copy of the fixture app (inside the package, so its be/ still reaches typeorm and pg) with the standard db/bootstrap.sql and the given databases. */
function app(t: TestContext, databases: Record<string, unknown>, files: Record<string, string>, entities = true): string {
  const root = fs.mkdtempSync(path.join(FIXTURES, '.run-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.cpSync(APP, root, { recursive: true });
  fs.rmSync(path.join(root, 'db', 'migrations'), { recursive: true });
  fs.copyFileSync(TEMPLATE, path.join(root, 'db', 'bootstrap.sql'));
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'drift', databases }));
  if (!entities) fs.writeFileSync(path.join(root, ENTITIES), 'export const entities = []\n');
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

async function container(t: TestContext): Promise<{ name: string; url: string }> {
  const name = `starci-hx-driftboot-${process.pid}-${Date.now()}`;
  const run = spawnSync('docker', ['run', '-d', '--rm', '--name', name, '-e', 'POSTGRES_PASSWORD=spec', '-p', '127.0.0.1::5432', 'postgres:17-alpine'], { encoding: 'utf8' });
  assert.equal(run.status, 0, run.stderr);
  t.after(() => { spawnSync('docker', ['rm', '-f', '-v', name]); });
  const port = Number(/:(\d+)\s*$/mu.exec(String(spawnSync('docker', ['port', name, '5432/tcp'], { encoding: 'utf8' }).stdout).split('\n')[0] ?? '')?.[1]);
  const { Client } = createRequire(path.join(APP, 'be', 'package.json'))('pg');
  const connection = { host: '127.0.0.1', port, user: 'postgres', password: 'spec', database: 'postgres' };
  for (let attempt = 0; attempt < 90; attempt += 1) {
    const candidate = new Client(connection);
    candidate.on('error', () => {});
    try { await candidate.connect(); await candidate.query('select 1'); await candidate.end(); return { name, url: `postgresql://postgres:spec@127.0.0.1:${port}/postgres` }; }
    catch { await candidate.end().catch(() => {}); await new Promise((resolve) => setTimeout(resolve, 1000)); }
  }
  throw new Error('the scratch database accepted no connection');
}

async function drift(cwd: string, url: string): Promise<{ code: number; out: string; err: string }> {
  let out = '';
  let err = '';
  const code = await main(['db', 'drift', '--db-url-env', 'DRIFT_DB_URL', '--json'], { cwd, env: { ...process.env, DRIFT_DB_URL: url }, stdout: (text) => { out += text; }, stderr: (text) => { err += text; } });
  return { code, out, err };
}

/** The answer of one query as the superuser. */
const sql = (name: string, query: string): string => spawnSync('docker', ['exec', name, 'psql', '-U', 'postgres', '-d', 'postgres', '-Atc', query], { encoding: 'utf8' }).stdout.trim();

test('a baseline naming core_app, core_readonly, an extension and the cdc table applies to an empty database and is green', { timeout: 600_000 }, async (t) => {
  if (!DOCKER) return;
  const { name, url } = await container(t);
  const root = app(t, { core: { schema: 'public', apps: ['api'], extensions: ['pageinspect'], cdc: { tables: ['orders'] } } }, { 'db/migrations/core/20261213100000_baseline.sql': BASELINE });
  const run = await drift(root, url);
  assert.equal(run.code, 0, run.err + run.out);
  assert.deepEqual(JSON.parse(run.out).findings, []);
  // The objects are the owner's, as under `db migrate`: the migrations ran as core_owner, the shared objects belong to starci_shared.
  assert.equal(sql(name, "select pg_get_userbyid(relowner) from pg_class where oid = 'public.orders'::regclass"), 'core_owner');
  assert.equal(sql(name, "select pg_get_userbyid(relowner) from pg_class where oid = 'auth.users'::regclass"), 'starci_shared');
  assert.equal(sql(name, "select has_table_privilege('core_cdc', 'public.orders', 'select')::text"), 'true');
  // A second run on the same (now populated) database is refused as not empty, never a wrong verdict.
  assert.match((await drift(root, url)).err, /DB_DRIFT_TARGET_NOT_EMPTY/u);
});

test('two databases sharing one PostgreSQL database both pass, each as its own owner, the shared objects made once', { timeout: 600_000 }, async (t) => {
  if (!DOCKER) return;
  const { name, url } = await container(t);
  const chain = (schema: string, role: string): string => `create table ${schema}.items (id uuid primary key, user_id uuid references auth.users (id));
grant select on ${schema}.items to ${role}_readonly;
alter table ${schema}.items enable row level security;
create policy items_app on ${schema}.items to ${role}_app using (true);
`;
  const root = app(t, { shop: { schema: 'shop', apps: ['api'] }, billing: { schema: 'billing', apps: ['api'], extensions: ['pageinspect'] } },
    { 'db/migrations/shop/20261213100000_baseline.sql': chain('shop', 'shop'), 'db/migrations/billing/20261213100000_baseline.sql': chain('billing', 'billing') }, false);
  const run = await drift(root, url);
  assert.equal(run.code, 0, run.err + run.out);
  assert.equal(sql(name, "select string_agg(pg_get_userbyid(relowner), ',' order by relnamespace::regnamespace::text) from pg_class where oid in ('shop.items'::regclass, 'billing.items'::regclass)"), 'billing_owner,shop_owner');
  assert.equal(sql(name, "select count(*) from pg_namespace where nspname in ('auth', 'storage', 'extensions')"), '3');
});

test('a migration that is wrong in itself is still red as DB_DRIFT_MIGRATION_FAILED, not hidden by the bootstrap', { timeout: 600_000 }, async (t) => {
  if (!DOCKER) return;
  const { url } = await container(t);
  const root = app(t, { core: { schema: 'public', apps: ['api'] } }, { 'db/migrations/core/20261213100000_baseline.sql': 'create table public.t (id int);\ngrant select on public.t to nobody_such_role;\n' }, false);
  const run = await drift(root, url);
  assert.equal(run.code, 1, run.err + run.out);
  assert.match(run.err + run.out, /DB_DRIFT_MIGRATION_FAILED[\s\S]*20261213100000_baseline\.sql does not apply[\s\S]*nobody_such_role/u);
});

test('a database that is not reached as a superuser is refused with DB_DRIFT_BOOTSTRAP_FAILED', { timeout: 600_000 }, async (t) => {
  if (!DOCKER) return;
  const { name, url } = await container(t);
  sql(name, "create role plain login password 'plain-pass-1' nosuperuser");
  const root = app(t, { core: { schema: 'public', apps: ['api'] } }, { 'db/migrations/core/20261213100000_baseline.sql': 'select 1;\n' }, false);
  const run = await drift(root, url.replace('postgres:spec', 'plain:plain-pass-1'));
  assert.equal(run.code, 1, run.err + run.out);
  assert.match(run.err + run.out, /DB_DRIFT_BOOTSTRAP_FAILED/u);
});
