// proves: DB_CROSS_SCHEMA_REFERENCE
// proves: BE_CROSS_DATABASE_SQL
// `db-cross-schema-reference`: a migration of one declared database names nothing in the schema of another declared database. `be-cross-database-sql`: the backend module of one database writes no SQL against another's tables.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { checkDatabase } from '../runtime/scripts/hfs/rules/database.mjs';
import { crossDatabaseSqlFindings } from '../runtime/scripts/hfs/rules/database-cross-schema.mjs';

const ts = createRequire(import.meta.url)('typescript') as typeof import('typescript');
const DATABASES = { core: { schema: 'public', apps: ['api'] }, licensing: { schema: 'licensing', apps: ['api'] }, launch: { schema: 'launch', apps: ['api'] } };
const LAUNCH = 'db/migrations/launch/20261211180000_launch-jobs.sql';

function repoOf(t: TestContext, files: Record<string, string>, extra: Record<string, unknown> = {}) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-cross-schema-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  const declaration = { hfs: 3, kind: 'app', project: 'proof', databases: DATABASES, sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } }, ...extra };
  fs.writeFileSync(path.join(repoRoot, 'hfs.json'), JSON.stringify(declaration));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
    fs.writeFileSync(path.join(repoRoot, file), text);
  }
  return { repoRoot, declaration, files: Object.keys(files) };
}

async function judgeMigration(t: TestContext, sql: string, file = LAUNCH, extra: Record<string, unknown> = {}) {
  const { repoRoot, files } = repoOf(t, { [file]: sql }, extra);
  const findings = await checkDatabase({ repoRoot, files, git: () => ({ ok: false, stdout: '' }) });
  return findings.filter(({ code }) => code === 'DB_CROSS_SCHEMA_REFERENCE');
}

test('DB_CROSS_SCHEMA_REFERENCE@ names the file, the line and both databases for a foreign key', async (t) => {
  const findings = await judgeMigration(t, '-- references licensing.licenses in a comment\ncreate table launch.deployments (\n  id uuid primary key,\n  license_id uuid references licensing.licenses (id)\n);\n');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.path, LAUNCH);
  assert.equal(findings[0]?.line, 4);
  assert.match(findings[0]?.message ?? '', /database "launch"\) names licensing\.licenses/u);
  assert.match(findings[0]?.message ?? '', /database "licensing"/u);
});

test('DB_CROSS_SCHEMA_REFERENCE@ catches a view join, a function body, a trigger, an insert and a block comment is ignored', async (t) => {
  const sql = [
    'create view launch.v as select d.id from launch.deployments d join licensing.licenses l on l.id = d.license_id;',
    'create function launch.f() returns int language sql as $$ select count(*)::int from licensing.licenses $$;',
    'create function launch.g() returns trigger language plpgsql as $$ begin',
    '  insert into licensing.audit (id) values (new.id);',
    '  return new; end $$;',
    'create trigger t after insert on licensing.licenses for each row execute function launch.g();',
    'insert into licensing.licenses (id) select id from launch.deployments;',
    '/* from licensing.licenses */ select 1;',
  ].join('\n');
  const findings = await judgeMigration(t, sql);
  assert.deepEqual(findings.map(({ line }) => line), [1, 2, 4, 6, 7]);
});

test('DB_CROSS_SCHEMA_REFERENCE@ accepts own schema, the shared schemas, unqualified names and db.sharedSchemas', async (t) => {
  const sql = [
    'create table launch.a (id uuid primary key default extensions.uuid_generate_v4());',
    'create table launch.b (id uuid primary key, a_id uuid references launch.a (id));',
    'create trigger a_touch before update on launch.a for each row execute function launch.set_updated_at();',
    'create table launch.u (id uuid primary key, who uuid references auth.users (id), blob uuid references storage.objects (id));',
    'create view launch.v as select a.id from launch.a join pg_catalog.pg_class c on c.oid = a.id::oid;',
    'create view launch.w as select table_name from information_schema.tables;',
    'create table c (id uuid primary key);',
    'create view launch.x as select * from audit.events;',
  ].join('\n');
  assert.deepEqual(await judgeMigration(t, sql, LAUNCH, { db: { sharedSchemas: ['audit'] }, databases: { ...DATABASES, audit: { schema: 'audit', apps: ['api'] } } }), []);
});

const TOUCH = (schema: string) => `create function ${schema}.set_updated_at() returns trigger language plpgsql as $$ begin new.updated_at = now(); return new; end $$;`;

async function judgeMigrations(t: TestContext, files: Record<string, string>, extra: Record<string, unknown> = {}) {
  const repo = repoOf(t, files, extra);
  const findings = await checkDatabase({ repoRoot: repo.repoRoot, files: repo.files, git: () => ({ ok: false, stdout: '' }) });
  return findings.filter(({ code }) => code === 'DB_CROSS_SCHEMA_REFERENCE');
}

test('DB_CROSS_SCHEMA_REFERENCE@ private is the module that creates it: another module calling private.set_updated_at() is flagged, its own helper passes', async (t) => {
  const core = 'db/migrations/core/20261201000000_baseline.sql';
  const licensing = 'db/migrations/licensing/20261201000100_licensing.sql';
  const trigger = (schema: string, fn: string) => `create table ${schema}.a (id uuid primary key, updated_at timestamptz);\ncreate trigger a_touch before update on ${schema}.a for each row execute function ${fn}();`;
  const privateHelper = 'create schema if not exists private;\ncreate function private.set_updated_at() returns trigger language plpgsql as $$ begin return new; end $$;\n';
  const findings = await judgeMigrations(t, { [core]: privateHelper, [licensing]: trigger('licensing', 'private.set_updated_at') });
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.path, licensing);
  assert.match(findings[0]?.message ?? '', /database "licensing"\) names private\.set_updated_at, an object of the schema "private" of database "core"/u);
  assert.match(findings[0]?.message ?? '', /own module's schema/u);
  assert.doesNotMatch(findings[0]?.message ?? '', /shared helper in schema private/u);
  assert.deepEqual(await judgeMigrations(t, { [core]: privateHelper + trigger('public', 'private.set_updated_at'), [licensing]: `${TOUCH('licensing')}\n${trigger('licensing', 'licensing.set_updated_at')}` }), []);
});

test('DB_CROSS_SCHEMA_REFERENCE@ the built-in shared schemas are the superuser bootstrap\'s own (auth, storage, extensions) plus the catalogs, and private is not one', async () => {
  const { SHARED_SCHEMAS } = await import('../runtime/scripts/hfs/rules/database-cross-schema.mjs');
  const bootstrap = await import('../db/roles-sql.mjs');
  assert.deepEqual([...SHARED_SCHEMAS], [...bootstrap.SHARED_SCHEMAS, 'pg_catalog', 'information_schema']);
  assert.equal(SHARED_SCHEMAS.includes('private'), false);
});

test('DB_CROSS_SCHEMA_REFERENCE@ a module migration that creates a shared schema is refused, and a db.sharedSchemas entry stays legal across modules', async (t) => {
  const core = 'db/migrations/core/20261201000000_baseline.sql';
  const made = await judgeMigrations(t, { [LAUNCH]: 'create schema if not exists audit;\ncreate schema extensions;\ncreate table launch.a (id uuid primary key);' }, { db: { sharedSchemas: ['audit'] } });
  assert.deepEqual(made.map(({ line }) => line), [1, 2]);
  assert.match(made[0]?.message ?? '', /creates the schema "audit", which is shared/u);
  const ok = await judgeMigrations(t, { [core]: 'create table public.a (id uuid primary key);', [LAUNCH]: 'create view launch.v as select * from audit.events;' }, { db: { sharedSchemas: ['audit'] } });
  assert.deepEqual(ok, []);
});

test('DB_CROSS_SCHEMA_REFERENCE@ counts public only when another declared database lives in it', async (t) => {
  const sql = 'create table launch.a (id uuid primary key, u uuid references public.users (id));';
  assert.equal((await judgeMigration(t, sql)).length, 1);
  const noCore = { databases: { licensing: DATABASES.licensing, launch: DATABASES.launch } };
  assert.deepEqual(await judgeMigration(t, sql, LAUNCH, noCore), []);
});

test('DB_CROSS_SCHEMA_REFERENCE@ judges a database declared in public against the module schemas and skips the archive', async (t) => {
  const core = 'db/migrations/core/20261211180000_core-x.sql';
  assert.equal((await judgeMigration(t, 'create view public.v as select * from launch.deployments;', core)).length, 1);
  assert.deepEqual(await judgeMigration(t, 'create view launch.v as select * from licensing.licenses;', 'db/migrations/launch/archive/20261001000000_old.sql'), []);
});

const sources = (files: Record<string, string>, t: TestContext) => {
  const { repoRoot, declaration, files: listed } = repoOf(t, files);
  return crossDatabaseSqlFindings({ repoRoot, files: listed, declaration, ts });
};

test('BE_CROSS_DATABASE_SQL@ names the file, the line and both databases for SQL in a module of another database', (t) => {
  const findings = sources({
    'be/src/modules/domain/launch/deployments.store.ts': 'const A = "select 1";\nconst Q = `select d.id from launch.deployments d join licensing.licenses l on l.id = d.license_id where d.id = ${id}`;\n',
  }, t);
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.line, 2);
  assert.match(findings[0]?.message ?? '', /module of database "launch"\) names licensing\.licenses/u);
});

test('BE_CROSS_DATABASE_SQL@ accepts own schema, other layouts, specs, imports, prose and modules of no database', (t) => {
  const findings = sources({
    'be/src/modules/domain/launch/own.store.ts': 'const Q = "select id from launch.deployments";\nimport { x } from "licensing.contracts";\n// from licensing.licenses in a comment\n',
    'be/src/modules/domain/launch/own.store.spec.ts': 'const Q = "select id from licensing.licenses";\n',
    'be/src/modules/domain/billing/billing.store.ts': 'const Q = "select id from licensing.licenses";\n',
    'be/src/tests/world/world.ts': 'const Q = "select id from launch.deployments";\n',
  }, t);
  assert.deepEqual(findings, []);
});

test('BE_CROSS_DATABASE_SQL@ reads the module of a feature folder too', (t) => {
  const findings = sources({ 'be/src/features/api/licensing/transport/http/x.controller.ts': 'const Q = "insert into launch.deployments (id) values ($1)";\n' }, t);
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.otherDatabase, 'launch');
});
