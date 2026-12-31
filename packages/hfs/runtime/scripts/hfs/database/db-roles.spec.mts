// proves: DB_MIGRATE_ROLE, DB_MIGRATE_ROLE
// The four standard roles of a database (runtime/scripts/hfs/database/db-roles.mts, db/roles-sql.mts): the names derived from hfs.json, the override and the
// pattern an app may set, their shape checks, the bootstrap SQL a superuser runs, the migrator-only rule of migrate and the dev passwords of the stack.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { defaultRoles, rolePatternProblem, rolesCollisionProblems, rolesOverrideProblems, rolesWith } from './db-roles.mjs';
import { databasesOf, databasesShapeProblems } from './databases.mjs';
import { declarationShapeProblems } from '../slot/declaration-shape.mjs';
import { PLATFORM_ROLE_NAMES } from './platform-roles.mjs';
import { rolesBootstrapSql } from '../../../../db/roles-sql.mjs';
import { asOwner, requireMigratorLogin } from '../../../../db/migrate.mjs';
import { withLogin } from '../../../../db/postgres.mjs';
import { appDatabase, devPassword, loginOf } from '../../../../stack/local-roles.mjs';
import os from 'node:os';

const BE_APPS = new Set(['api']);

test('the four roles derive from the database name, dashes as underscores', () => {
  assert.deepEqual({ ...defaultRoles('shop') }, { owner: 'shop_owner', migrator: 'shop_migrator', app: 'shop_app', readonly: 'shop_readonly' });
  assert.equal(defaultRoles('order-book').app, 'order_book_app');
});

test('an app may set the pattern, and override single names for the transition', () => {
  assert.equal(rolePatternProblem('{kind}_of_{db}'), null);
  assert.match(rolePatternProblem('{db}') ?? '', /\{db\} and \{kind\} once each/u);
  assert.match(rolePatternProblem('Shop-{db}_{kind}') ?? '', /lower-case/u);
  assert.equal(defaultRoles('shop', 'pg_{db}_{kind}').owner, 'pg_shop_owner');
  assert.equal(rolesWith('shop', { app: 'shop_be' }).app, 'shop_be');
  assert.equal(rolesWith('shop', { app: 'shop_be' }).owner, 'shop_owner');
  const [scope] = databasesOf({ databases: { shop: { schema: 'public', apps: ['api'], roles: { app: 'shop_be' } } }, db: { rolePattern: 'x_{db}_{kind}' } });
  assert.deepEqual({ ...scope?.roles }, { owner: 'x_shop_owner', migrator: 'x_shop_migrator', app: 'shop_be', readonly: 'x_shop_readonly' });
});

test('the override and the derived names are checked: valid, distinct, never a cluster role, one database each', () => {
  assert.deepEqual(rolesOverrideProblems('r', { app: 'shop_be' }), []);
  assert.match(rolesOverrideProblems('r', { app: 'Bad Name' })[0] ?? '', /not a role name/u);
  assert.match(rolesOverrideProblems('r', { app: 'postgres' })[0] ?? '', /role of the cluster/u);
  assert.match(rolesOverrideProblems('r', { app: PLATFORM_ROLE_NAMES[0] as string })[0] ?? '', /role of the cluster/u);
  assert.match(rolesOverrideProblems('r', { admin: 'x' })[0] ?? '', /not a role kind/u);
  const same = databasesOf({ databases: { shop: { schema: 'public', apps: ['api'], roles: { app: 'shop_owner' } } } });
  assert.match(rolesCollisionProblems(same)[0] ?? '', /app and owner are both shop_owner/u);
  const shared = databasesShapeProblems({ shop: { schema: 'public', apps: ['api'], roles: { app: 'one_app' } }, billing: { schema: 'billing', apps: ['api'], roles: { app: 'one_app' } } }, BE_APPS, true);
  assert.ok(shared.some((problem) => problem.includes('already uses')), shared.join('\n'));
  assert.deepEqual(databasesShapeProblems({ shop: { schema: 'public', apps: ['api'] }, billing: { schema: 'billing', apps: ['api'] } }, BE_APPS, true), []);
});

test('db.appRole moved: hfs.json refuses it and names databases.<name>.roles', () => {
  const problems = declarationShapeProblems({ hfs: 3, kind: 'app', project: 'shop', sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [] } }, db: { appRole: 'shop_be' }, databases: { shop: { schema: 'public', apps: ['api'] } } }, []);
  assert.ok(problems.some((problem) => problem.includes('db.appRole moved') && problem.includes('databases.<name>.roles')), problems.join('\n'));
});

test('the platform roles the rules and the bootstrap read are the roles db/bootstrap.sql creates', () => {
  const text = fs.readFileSync(path.join(import.meta.dirname, '..', '..', '..', '..', 'templates', 'app', 'db-bootstrap', 'db', 'bootstrap.sql'), 'utf8');
  const created = [...text.matchAll(/create role (\w+) nologin/gu)].map((match) => match[1]).sort();
  assert.deepEqual(created, [...PLATFORM_ROLE_NAMES].sort());
});

const roles = defaultRoles('shop');

test('the bootstrap creates the four roles, none a superuser, and gives the schema to the owner', () => {
  const sql = rolesBootstrapSql({ schema: 'shop', roles });
  // The owner cannot log in; BYPASSRLS lets its SECURITY DEFINER functions see rows under FORCE ROW LEVEL SECURITY.
  assert.match(sql, /CREATE ROLE "shop_owner" NOLOGIN INHERIT BYPASSRLS NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION/u);
  assert.match(sql, /CREATE ROLE "shop_migrator" LOGIN INHERIT NOSUPERUSER/u);
  assert.match(sql, /CREATE ROLE "shop_app" LOGIN NOINHERIT NOSUPERUSER/u);
  assert.match(sql, /CREATE ROLE "shop_readonly" LOGIN NOINHERIT NOSUPERUSER/u);
  assert.doesNotMatch(sql, /(?<!NO)SUPERUSER|(?<!NO)CREATEROLE/u);
  assert.equal(sql.match(/(?<!NO)BYPASSRLS/gu)?.length, 2, 'only the owner bypasses row level security (create, then pin)');
  assert.match(sql, /CREATE ROLE "shop_readonly" LOGIN NOINHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS/u);
  assert.match(sql, /GRANT "shop_owner" TO "shop_migrator"/u);
  assert.match(sql, /CREATE SCHEMA IF NOT EXISTS "shop" AUTHORIZATION "shop_owner"/u);
  assert.match(sql, /REVOKE CREATE ON SCHEMA public FROM PUBLIC/u);
  assert.match(sql, /IF NOT EXISTS \(SELECT 1 FROM pg_default_acl[^;]*THEN\s+GRANT SELECT ON ALL TABLES IN SCHEMA "shop" TO "shop_readonly"/u, 'only the first bootstrap reads the tables that already stand');
  assert.doesNotMatch(sql, /GRANT[^;]*(INSERT|UPDATE|DELETE)[^;]*TO "shop_app"/u, 'table DML of the app role is what the migrations grant explicitly');
  assert.ok(sql.startsWith('BEGIN;') && sql.trimEnd().endsWith('COMMIT;'));
});

test('the cdc role exists only for a database that declares cdc: LOGIN, REPLICATION, SELECT on the declared tables, nothing else', () => {
  assert.doesNotMatch(rolesBootstrapSql({ schema: 'shop', roles }), /shop_cdc/u);
  const cdc = { role: 'shop_cdc', tables: ['shop.items', 'shop.orders'] };
  const sql = rolesBootstrapSql({ schema: 'shop', roles, cdc, passwords: { cdc: 'cdc-password-1' } });
  assert.match(sql, /CREATE ROLE "shop_cdc" LOGIN NOINHERIT REPLICATION NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS/u);
  assert.match(sql, /ALTER ROLE "shop_cdc" PASSWORD 'cdc-password-1'/u);
  assert.match(sql, /GRANT USAGE ON SCHEMA "shop" TO "shop_cdc"/u);
  assert.match(sql, /GRANT SELECT ON ' \|\| '"shop"\."items"' \|\| ' TO "shop_cdc"/u);
  assert.doesNotMatch(sql, /GRANT (?!SELECT|USAGE|CONNECT)[^;]*"shop_cdc"/u);
  assert.doesNotMatch(sql, /DEFAULT PRIVILEGES[^;]*shop_cdc/u, 'only the declared tables, never a default privilege');
});

test('a new login role gets a server-generated password, a given one is set from custody, nothing else leaks', () => {
  const generated = rolesBootstrapSql({ schema: 'public', roles });
  assert.match(generated, /gen_random_uuid\(\)/u);
  assert.match(generated, /ALTER SCHEMA public OWNER TO "shop_owner"/u);
  const given = rolesBootstrapSql({ schema: 'shop', roles, passwords: { app: 'secret-app-pass' } });
  assert.match(given, /ALTER ROLE "shop_app" PASSWORD 'secret-app-pass'/u);
  assert.equal(given.split('secret-app-pass').length - 1, 1, 'the value is in one statement only');
  assert.throws(() => rolesBootstrapSql({ schema: 'shop', roles, passwords: { app: "bad'; drop" } }), /at least 8 characters/u);
  assert.throws(() => rolesBootstrapSql({ schema: 'shop', roles: { ...roles, app: 'x"; drop' } }), /plain SQL identifier/u);
});

test('platform roles and declared scope roles are ensured NOLOGIN, so a migration never creates one', () => {
  const sql = rolesBootstrapSql({ schema: 'shop', roles, platformRoles: true, extraRoles: ['tenant_scope'] });
  for (const name of PLATFORM_ROLE_NAMES) assert.match(sql, new RegExp(`CREATE ROLE "${name}" NOLOGIN NOINHERIT`, 'u'));
  assert.match(sql, /CREATE ROLE "tenant_scope" NOLOGIN NOINHERIT NOSUPERUSER/u);
});

test('DB_MIGRATE_ROLE: a migration connects as the migrator of its database and nothing else', () => {
  const [scope] = databasesOf({ databases: { shop: { schema: 'public', apps: ['api'] } } });
  const target = (user: string) => ({ url: `postgresql://${user}@127.0.0.1:5432/app`, how: 'double', env: {}, secrets: [] });
  assert.doesNotThrow(() => requireMigratorLogin(target('shop_migrator'), scope!));
  for (const user of ['postgres', 'shop_owner', 'shop_app']) assert.throws(() => requireMigratorLogin(target(user), scope!), (error: { code?: string; message?: string }) => error.code === 'DB_MIGRATE_ROLE' && /never as/u.test(String(error.message)));
  assert.equal(asOwner(scope!).sql, 'set local role "shop_owner"');
});

test('a container target is reached as another role by its URL alone, the superuser password never offered to it', () => {
  const own = { kind: 'url' as const, how: 'the container', url: 'postgresql://postgres@127.0.0.1:5432/app', env: {}, secrets: [], container: 'abc', own: true as const };
  const migrator = withLogin(own, 'shop_migrator');
  assert.equal(new URL(migrator.url).username, 'shop_migrator');
  assert.equal(migrator.own, true);
  assert.equal(new URL(own.url).username, 'postgres', 'the original target is untouched');
  assert.throws(() => withLogin(own, 'bad role'), /plain role name/u);
});

test('dev passwords derive per role from one root: distinct, stable, hex', () => {
  const a = devPassword('root-secret-value', 'shop_migrator');
  assert.match(a, /^[0-9a-f]{32}$/u);
  assert.equal(a, devPassword('root-secret-value', 'shop_migrator'));
  assert.notEqual(a, devPassword('root-secret-value', 'shop_readonly'));
  assert.notEqual(a, devPassword('other-root-value', 'shop_migrator'));
});

test('the dev stack serves the database its URL key names, with the migrator, the app and the readonly login of each declared database', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-local-roles-'));
  try {
    fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ databases: { shop: { schema: 'public', apps: ['api'] }, billing: { schema: 'billing', apps: ['api'], roles: { app: 'billing_be' } } } }));
    const key = (name: string) => ({ member: 'db', key: name });
    const database = { urlEnv: 'BILLING_DB_URL', password: key('ROOT'), adminPassword: key('ADMIN'), adminUser: 'postgres', appPassword: null };
    const local = { repoRoot: root, database } as unknown as Parameters<typeof appDatabase>[0];
    const custody = { values: new Map([['ROOT', 'root-secret-value'], ['ADMIN', 'admin-secret-value']]) } as unknown as Parameters<typeof loginOf>[2] extends never ? never : Parameters<typeof loginOf>[1];
    const billing = appDatabase(local);
    assert.equal(billing.name, 'billing');
    assert.equal(loginOf(local, custody, billing, 'app')?.user, 'billing_be');
    assert.equal(loginOf(local, custody, billing, 'migrator')?.user, 'billing_migrator');
    assert.equal(loginOf(local, custody, billing, 'admin')?.user, 'postgres');
    const [shop] = databasesOf(JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')));
    assert.equal(loginOf(local, custody, shop!, 'readonly')?.user, 'shop_readonly');
    assert.notEqual(loginOf(local, custody, shop!, 'migrator')?.password, loginOf(local, custody, shop!, 'readonly')?.password);
    assert.throws(() => appDatabase({ repoRoot: root, database: { ...database, urlEnv: 'OTHER_DB_URL' } } as unknown as Parameters<typeof appDatabase>[0]), /is the URL key of none of the databases this unit holds/u);
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
