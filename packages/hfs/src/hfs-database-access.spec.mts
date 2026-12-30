// proves: DB_APP_ROLE, DB_APP_ROLE
// proves: DB_FORCE_RLS_DEFAULT, DB_FORCE_RLS_DEFAULT
// proves: DB_POLICY_TAUTOLOGY, DB_POLICY_TAUTOLOGY
// proves: DB_VIEW_UNSAFE, DB_VIEW_UNSAFE
// proves: DB_RLS_REQUIRED, DB_RLS_REQUIRED
// proves: DB_DEFINER_REVOKE, DB_DEFINER_REVOKE
// proves: DB_STORAGE_PREFIX, DB_STORAGE_PREFIX
// The complete migration set is judged through checkDatabase, using real temporary repositories and its
// production Git runner. Each rule has violating and passing SQL fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkDatabase } from '../runtime/scripts/hfs/rules/database.mjs';
import { declarationShapeProblems } from '../runtime/scripts/hfs/declaration-shape.mjs';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';

interface CaseOptions { contents?: Record<string, string>; db?: Record<string, unknown> }
/** A rule case: its name, the migration, whether it violates, and the declaration or extra migrations it runs under. */
type Case = [name: string, sql: string, violates: boolean, options?: CaseOptions];

const made: string[] = [];
const MIGRATION = 'db/migrations/20260101120000_access.sql';
const NEXT_MIGRATION = 'db/migrations/20260102120000_hardening.sql';

test.after(() => {
  for (const dir of made) fs.rmSync(dir, { recursive: true, force: true });
});

function fixtureRepo(contents: Record<string, string>, db: Record<string, unknown> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-db-access-'));
  made.push(dir);
  // The database `shop` declares its app role by the override path (db-roles.mts); a case's `db.appRole` is that role.
  const { appRole, ...dbBlock } = db as { appRole?: string } & Record<string, unknown>;
  const declaration = {
    hfs: 3, kind: 'app', project: 'access', db: dbBlock,
    databases: { shop: { schema: 'public', apps: [], roles: { app: appRole ?? 'app_be' } } },
    sides: { be: { apps: [] }, fe: { apps: [] } },
  };
  fs.writeFileSync(path.join(dir, 'hfs.json'), JSON.stringify(declaration));
  for (const [file, text] of Object.entries(contents)) {
    const target = path.join(dir, ...file.split('/'));
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  execFileSync('git', ['-C', dir, 'init', '-b', 'main', '-q'], {
    env: withoutGitLocalEnv(process.env), stdio: ['ignore', 'pipe', 'pipe'],
  });
  return dir;
}

async function findingsFor(sql: string, options: CaseOptions = {}) {
  const contents = { [MIGRATION]: sql, ...options.contents };
  const repoRoot = fixtureRepo(contents, options.db);
  return checkDatabase({ repoRoot, files: Object.keys(contents) });
}

async function expectCode(code: string, sql: string, violates: boolean, options?: CaseOptions) {
  const findings = await findingsFor(sql, options);
  const matching = findings.filter((finding) => finding.code === code);
  assert.equal(matching.length > 0, violates, JSON.stringify(findings, null, 2));
  for (const finding of matching) {
    assert.equal(finding.level, 'error');
    assert.ok(finding.path.startsWith('db/migrations/'));
  }
}

const table = `
create table public.items (id uuid primary key, user_id uuid not null, tenant_id uuid);
alter table public.items enable row level security;
`;
const listed = {};
const memberPolicy = (predicate: string, action = 'select') => `${table}
create policy items_member_${action} on public.items for ${action} to authenticated
  ${action === 'insert' ? 'with check' : 'using'} (${predicate});`;
const publicRead = `${table}
create policy items_public_read on public.items for select to anon using (true);
`;
const definer = `
create function public.identity(subject uuid) returns uuid language sql security definer
set search_path = '' as $$ select subject $$;
`;

const roleCases: Case[] = [
  ['superuser application role', 'create role app_be login noinherit nobypassrls superuser;', true],
  ['bypassrls application role', 'create role app_be login noinherit bypassrls;', true],
  ['inherited privileges', 'create role app_be login inherit nobypassrls;', true],
  ['least privilege role', 'create role app_be login noinherit nobypassrls nosuperuser;', false],
  ['grant all on a schema', 'grant all on schema public to app_be;', true],
  ['grant all on every table', 'grant all on all tables in schema public to app_be;', true],
  ['grant all on one table', `${table} grant all privileges on public.items to app_be;`, true],
  ['bounded table and schema grants', `${table} grant usage on schema public to app_be; grant select, insert, update, delete on public.items to app_be;`, false],
  ['alter role to bypassrls', 'create role app_be login noinherit nobypassrls; alter role app_be bypassrls;', true],
  ['declared role is checked', 'create role backend login noinherit bypassrls;', true, { db: { appRole: 'backend' } }],
  ['another role is independent', 'create role maintenance superuser;', false],
  ['usage on schema auth', 'grant usage on schema auth to app_be;', true],
  ['select on auth.users', 'grant select on table auth.users to app_be;', true],
  ['insert and update on auth.identities', 'grant insert, update on auth.identities to app_be;', true],
  ['a column grant on auth.users', 'grant update (email) on auth.users to app_be;', true],
  ['every table in schema auth', 'grant select on all tables in schema auth to app_be;', true],
  ['every sequence in schema auth', 'grant usage on all sequences in schema auth to app_be;', true],
  ['default privileges in schema auth', 'alter default privileges in schema auth grant select on tables to app_be;', true],
  ['the declared role is the one judged on schema auth', 'grant usage on schema auth to backend;', true, { db: { appRole: 'backend' } }],
  ['the browser roles keep their schema auth grants', 'grant usage on schema auth to anon, authenticated, service_role;', false],
  ['a public table is not schema auth', `${table} grant select on public.items to app_be;`, false],
  ['a partial revoke leaves the rest of the grant', 'grant select, insert on auth.users to app_be; revoke insert on auth.users from app_be;', true],
  ['the account doors are the way in', `${definer} revoke execute on function public.identity(uuid) from public, anon, authenticated; grant execute on function public.identity(uuid) to app_be;`, false],
];

const owned = `${table} alter table public.items owner to app_be;`;
const forceCases: Case[] = [
  ['owner role needs force RLS', owned, true],
  ['owner role enables force RLS', `${owned} alter table public.items force row level security;`, false],
  ['SET ROLE determines the creator', `set role app_be; ${table} reset role;`, true],
  ['SET ROLE with force RLS', `set role app_be; ${table} alter table public.items force row level security; reset role;`, false],
  ['reasoned table exemption', owned, false, { db: { forceRlsExemptions: [{ table: 'public.items', reason: 'The documented owner path must bypass its own RLS.' }] } }],
  ['empty exemption reason is refused', owned, true, { db: { forceRlsExemptions: [{ table: 'public.items', reason: '' }] } }],
  ['whitespace exemption reason is refused', owned, true, { db: { forceRlsExemptions: [{ table: 'public.items', reason: '   ' }] } }],
  ['unrelated exemption cannot cover the table', owned, true, { db: { forceRlsExemptions: [{ table: 'public.other', reason: 'Owner maintenance.' }] } }],
  ['another owner has no default-force obligation', `${table} alter table public.items owner to migration_owner;`, false],
];

const scopeRoles = [{ role: 'app_engine', reason: 'the engine role entered per transaction' }];
const scoped = { db: { scopeSettings: ['app.workspace_id'], scopeRoles } };
const engineRole = 'create role app_engine nologin noinherit nobypassrls;';
const engineScope = "create function public.engine_workspace() returns uuid language sql stable as $$ select nullif(current_setting('app.workspace_id', true), '')::uuid $$;";
const engineOther = "create function public.engine_workspace() returns uuid language sql stable as $$ select nullif(current_setting('app.other_id', true), '')::uuid $$;";
const enginePolicy = (predicate: string, roles = 'app_engine') => `${engineRole} ${table.replace('tenant_id uuid)', 'tenant_id uuid, workspace_id uuid)')}
create policy items_engine_select on public.items for select to ${roles} using (${predicate});`;

const policyCases: Case[] = [
  ['literal true', memberPolicy('true'), true, listed],
  ['non-null column', memberPolicy('id is not null'), true, listed],
  ['self equality', memberPolicy('user_id = user_id'), true, listed],
  ['constant equality', memberPolicy('1 = 1'), true, listed],
  ['OR true bypasses the principal', memberPolicy('user_id = auth.uid() or true'), true, listed],
  ['principal being present does not filter a row', memberPolicy('auth.uid() is not null'), true, listed],
  ['with check is independently judged', `${table} create policy items_member_update on public.items for update to authenticated using (user_id = auth.uid()) with check (id is not null);`, true, listed],
  ['principal identity equality', memberPolicy('user_id = auth.uid()'), false, listed],
  ['JWT claim equality', memberPolicy("tenant_id::text = (auth.jwt() ->> 'tenant_id')"), false, listed],
  ['request claims equality', memberPolicy("tenant_id::text = (current_setting('request.jwt.claims', true)::jsonb ->> 'tenant_id')"), false, listed],
  ['SQL helper carries the principal', `create function private.principal_id() returns uuid language sql as $$ select auth.uid() $$; ${memberPolicy('user_id = private.principal_id()')}`, false, listed],
  ['ordinary helper is not a principal source', `create function private.constant_id() returns uuid language sql as $$ select null::uuid $$; ${memberPolicy('user_id = private.constant_id()')}`, true, listed],
  ['trusted application role may accept every row', `${table} create policy items_app_be_all on public.items for all to app_be using (id is not null) with check (id is not null);`, false],
  ['intentional public read', publicRead, false],
  ['readonly role may read every row', `${table} create policy items_readonly_select on public.items for select to shop_readonly using (true);`, false],
  ['readonly and app role may read every row', `${table} create policy items_reader_select on public.items for select to shop_readonly, app_be using (true);`, false],
  ['readonly role may not write every row', `${table} create policy items_readonly_update on public.items for update to shop_readonly using (true) with check (true);`, true, listed],
  ['readonly role all-command policy is judged', `${table} create policy items_readonly_all on public.items for all to shop_readonly using (true);`, true, listed],
  ['a browser role is no trusted reader', `${table} create policy items_anon_select on public.items for select to anon using (true);`, true, listed],
  ['declared scope setting through a SQL function', `${engineScope} ${enginePolicy('workspace_id = public.engine_workspace()')}`, false, scoped],
  ['declared scope setting read directly', enginePolicy("workspace_id = nullif(current_setting('app.workspace_id', true), '')::uuid"), false, scoped],
  ['declared scope setting is no principal when undeclared', `${engineScope} ${enginePolicy('workspace_id = public.engine_workspace()')}`, true, listed],
  ['an undeclared setting is no principal', enginePolicy("workspace_id = nullif(current_setting('app.other_id', true), '')::uuid"), true, scoped],
  ['declared scope function that reads an undeclared setting', `${engineOther} ${enginePolicy('workspace_id = public.engine_workspace()')}`, true, scoped],
  ['literal true for the engine role', enginePolicy('true'), true, scoped],
  ['declared scope or true bypasses the principal', `${engineScope} ${enginePolicy('workspace_id = public.engine_workspace() or true')}`, true, scoped],
  ['declared scope present does not filter a row', `${engineScope} ${enginePolicy('public.engine_workspace() is not null')}`, true, scoped],
  ['declared scope compared with itself', `${engineScope} ${enginePolicy('public.engine_workspace() = public.engine_workspace()')}`, true, scoped],
  ['declared scope for a browser role', `${engineScope} ${enginePolicy('workspace_id = public.engine_workspace()', 'authenticated')}`, true, scoped],
  ['declared scope for the anonymous role', `${engineScope} ${enginePolicy('workspace_id = public.engine_workspace()', 'anon')}`, true, scoped],
  ['declared scope in a policy of mixed roles', `${engineScope} ${enginePolicy('workspace_id = public.engine_workspace()', 'app_engine, authenticated')}`, true, scoped],
  ['declared scope for a role not declared as a scope role', `${engineScope} ${enginePolicy('workspace_id = public.engine_workspace()', 'app_reader')}`, true, scoped],
  ['declared scope compared with the owning column on the right', `${engineScope} ${enginePolicy('public.engine_workspace() = workspace_id')}`, false, scoped],
  ['declared scope may be one conjunct beside other filters', `${engineScope} ${enginePolicy('id is not null and workspace_id = public.engine_workspace()')}`, false, scoped],
  ['declared scope compared with a column that does not own the row', `${engineScope} ${enginePolicy('id = public.engine_workspace()')}`, true, scoped],
  ['declared scope compared with another owner column', `${engineScope} ${enginePolicy('tenant_id = public.engine_workspace()')}`, true, scoped],
  ['declared scope beside a non-null column test', `${engineScope} ${enginePolicy('id is not null and public.engine_workspace() is not null')}`, true, scoped],
  ['declared scope in a non-equality comparison', `${engineScope} ${enginePolicy('workspace_id <> public.engine_workspace()')}`, true, scoped],
  ['declared scope column list names the owning column', `${engineScope} ${enginePolicy('tenant_id = public.engine_workspace()')}`, false, { db: { scopeSettings: ['app.workspace_id'], scopeRoles, scopeColumns: ['tenant_id'] } }],
  ['public read suffix cannot authorize writes', `${table} create policy items_public_read on public.items for insert to anon with check (true);`, true],
];

const viewCases: Case[] = [
  ['exposed owner view', `${table} create view public.item_view as select id from public.items;`, true],
  ['exposed materialized view', `${table} create materialized view public.item_view as select id from public.items;`, true],
  ['invoker view', `${table} create view public.item_view with (security_invoker = true) as select id from public.items;`, false],
  ['explicit non-invoker view', `${table} create view public.item_view with (security_invoker = false) as select id from public.items;`, true],
  ['revoke all browser privileges', `${table} create view public.item_view as select id from public.items; revoke all on public.item_view from anon, authenticated;`, false],
  ['revoke SELECT browser privileges', `${table} create materialized view public.item_view as select id from public.items; revoke select on public.item_view from anon, authenticated;`, false],
  ['independent browser revokes', `${table} create view public.item_view as select id from public.items; revoke select on public.item_view from anon; revoke select on public.item_view from authenticated;`, false],
  ['partial browser revoke', `${table} create view public.item_view as select id from public.items; revoke all on public.item_view from anon;`, true],
  ['revoking writes does not revoke reads', `${table} create view public.item_view as select id from public.items; revoke insert on public.item_view from anon, authenticated;`, true],
  ['private owner view', `${table} create view private.item_view as select id from public.items;`, false],
];

const rlsCases: Case[] = [
  ['disable exposed RLS', `${table} alter table public.items disable row level security;`, true],
  ['remove exposed forced RLS', `${table} alter table public.items force row level security; alter table public.items no force row level security;`, true],
  ['enabled RLS', table, false],
  ['private table moved into exposed schema', 'create table private.items (id uuid); alter table private.items set schema public;', true],
  ['moved table enables RLS at its destination', 'create table private.items (id uuid); alter table private.items set schema public; alter table public.items enable row level security;', false],
  ['private RLS weakening', 'create table private.items (id uuid); alter table private.items disable row level security;', false],
];

const definerCases: Case[] = [
  ['authenticated revoke is missing', `${definer} revoke execute on function public.identity(uuid) from public, anon;`, true],
  ['all browser roles revoked', `${definer} revoke execute on function public.identity(uuid) from public, anon, authenticated;`, false],
  ['private definer', "create function private.identity(subject uuid) returns uuid language sql security definer set search_path = '' as $$ select subject $$;", false],
  ['ALTER FUNCTION activates the definer rule', "create function public.identity(subject uuid) returns uuid language sql security invoker set search_path = '' as $$ select subject $$; alter function public.identity(uuid) security definer; revoke execute on function public.identity(uuid) from public, anon;", true],
  ['ALTER FUNCTION with complete revocation', "create function public.identity(subject uuid) returns uuid language sql security invoker set search_path = '' as $$ select subject $$; alter function public.identity(uuid) security definer; revoke execute on function public.identity(uuid) from public, anon, authenticated;", false],
  ['invoker function does not need revocation', 'create function public.identity(subject uuid) returns uuid language sql security invoker as $$ select subject $$;', false],
];

const storagePolicy = (predicate: string, action = 'select') => `create policy objects_member_${action} on storage.objects for ${action} to authenticated ${action === 'insert' ? 'with check' : 'using'} (${predicate});`;
const storageCases: Case[] = [
  ['private bucket without owner prefix', storagePolicy("bucket_id = 'avatars'"), true],
  ['private bucket ownership prefix', storagePolicy("bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text"), false],
  ['insert with ownership prefix', storagePolicy("bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text", 'insert'), false],
  ['insert without ownership prefix', storagePolicy("bucket_id = 'avatars'", 'insert'), true],
  ['public bucket exemption', storagePolicy("bucket_id = 'brand_public'"), false],
  ['wrong path component', storagePolicy("bucket_id = 'avatars' and (storage.foldername(name))[2] = auth.uid()::text"), true],
  ['constant owner prefix', storagePolicy("bucket_id = 'avatars' and (storage.foldername(name))[1] = 'everyone'"), true],
  ['OR true bypasses prefix', storagePolicy("(bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text) or true"), true],
  ['OR private bucket bypasses prefix', storagePolicy("(bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text) or bucket_id = 'documents'"), true],
  ['every OR branch enforces ownership or public bucket', storagePolicy("(bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text) or bucket_id = 'brand_public'"), false],
];

const ruleCases: [string, Case[]][] = [
  ['DB_APP_ROLE', roleCases], ['DB_FORCE_RLS_DEFAULT', forceCases],
  ['DB_POLICY_TAUTOLOGY', policyCases], ['DB_VIEW_UNSAFE', viewCases],
  ['DB_RLS_REQUIRED', rlsCases], ['DB_DEFINER_REVOKE', definerCases],
  ['DB_STORAGE_PREFIX', storageCases],
];

const historicalCases: [name: string, code: string, initial: string, hardening: string, violates?: boolean][] = [
  ['a later migration revokes the grants on schema auth', 'DB_APP_ROLE', 'grant usage on schema auth to app_be; grant select, insert, update on table auth.users to app_be; grant select, insert on table auth.identities to app_be;', 'revoke all on table auth.users from app_be; revoke all on table auth.identities from app_be; revoke usage on schema auth from app_be;'],
  ['a later migration leaves the schema usage in place', 'DB_APP_ROLE', 'grant usage on schema auth to app_be; grant select on table auth.users to app_be;', 'revoke select on table auth.users from app_be;', true],
  ['a later migration grants again after the revoke', 'DB_APP_ROLE', 'grant select on table auth.users to app_be; revoke all on table auth.users from app_be;', 'grant select on table auth.users to app_be;', true],
  ['view access revoked by the next migration', 'DB_VIEW_UNSAFE', `${table} create view public.item_view as select id from public.items;`, 'revoke select on public.item_view from anon, authenticated;'],
  ['definer revoke completed by the next migration', 'DB_DEFINER_REVOKE', `${definer} revoke execute on function public.identity(uuid) from public, anon;`, 'revoke execute on function public.identity(uuid) from authenticated;'],
  ['definer schema revoke completed by the next migration', 'DB_DEFINER_REVOKE', `${definer} revoke execute on function public.identity(uuid) from public, anon;`, 'revoke all on all functions in schema public from authenticated;'],
  ['later grant reopens definer execution', 'DB_DEFINER_REVOKE', `${definer} revoke execute on function public.identity(uuid) from public, anon, authenticated;`, 'grant execute on function public.identity(uuid) to authenticated;', true],
  ['later revoke of another overload does not close definer execution', 'DB_DEFINER_REVOKE', `${definer} revoke execute on function public.identity(uuid) from public, anon;`, 'revoke execute on function public.identity(text) from authenticated;', true],
  ['later invoker declaration retires definer execution obligation', 'DB_DEFINER_REVOKE', `${definer} revoke execute on function public.identity(uuid) from public, anon;`, 'alter function public.identity(uuid) security invoker;'],
  ['later function drop retires definer execution obligation', 'DB_DEFINER_REVOKE', `${definer} revoke execute on function public.identity(uuid) from public, anon;`, 'drop function public.identity(uuid);'],
  ['later promotion checks previously created function', 'DB_DEFINER_REVOKE', "create function public.identity(subject uuid) returns uuid language sql security invoker set search_path = '' as $$ select subject $$;", "alter function public.identity(uuid) security definer; alter function public.identity(uuid) set search_path = ''; revoke execute on function public.identity(uuid) from public, anon;", true],
  ['promotion preserves earlier authenticated revocation', 'DB_DEFINER_REVOKE', "create function public.identity(subject uuid) returns uuid language sql security invoker set search_path = '' as $$ select subject $$; revoke execute on function public.identity(uuid) from authenticated;", "alter function public.identity(uuid) security definer; alter function public.identity(uuid) set search_path = ''; revoke execute on function public.identity(uuid) from public, anon;"],
];

const cleanSql = `
${owned}
alter table public.items force row level security;
create policy items_app_be_all on public.items for all to app_be
using (id is not null) with check (id is not null);
grant usage on schema public to app_be;
grant select, insert, update, delete on public.items to app_be;
create view public.item_view with (security_invoker = true) as select id from public.items;
${definer}
revoke execute on function public.identity(uuid) from public, anon, authenticated;
create table public.countries (id uuid primary key default gen_random_uuid(), code text not null unique);
alter table public.countries enable row level security;
create policy countries_public_read on public.countries for select to anon using (true);
grant select on public.countries to anon;
${storagePolicy("bucket_id = 'avatars' and (storage.foldername(name))[1] = auth.uid()::text")}
`;

for (const [code, cases] of ruleCases) {
  for (const [name, sql, violates, options] of cases) {
    test(`${code}@${name}`, () => expectCode(code, sql, violates, options));
  }
}
for (const [name, code, initial, hardening, violates = false] of historicalCases) {
  test(`${code}@${name}`, () => expectCode(code, initial, violates, {
    contents: { [NEXT_MIGRATION]: hardening },
  }));
}
test(`database access@a complete hardened migration has no findings`, async () => {
  assert.deepEqual(await findingsFor(cleanSql), []);
});

// The catalog's proof discovery reads literal test blocks: one violating and one passing block name each `db-app-role` code.
test(`DB_APP_ROLE@a superuser application role is refused and a least-privilege one passes`, async () => {
  await expectCode('DB_APP_ROLE', 'create role app_be login noinherit nobypassrls superuser;', true);
  await expectCode('DB_APP_ROLE', 'create role app_be login noinherit nobypassrls nosuperuser;', false);
});
test(`DB_APP_ROLE@a CREATE ROLE inside an IF NOT EXISTS guarded DO block is read like a top-level one`, async () => {
  const guarded = (attributes: string) => `do $$ begin if not exists (select 1 from pg_roles where rolname = 'app_be') then create role app_be ${attributes}; end if; end $$;`;
  await expectCode('DB_APP_ROLE', guarded('login noinherit nobypassrls'), false);
  await expectCode('DB_APP_ROLE', guarded('login noinherit bypassrls'), true);
  await expectCode('DB_APP_ROLE', guarded('nologin noinherit'), true);
});
test(`DB_APP_ROLE@a guarded scope role block is read with the scope role attributes`, async () => {
  const scoped = { db: { scopeRoles: [{ role: 'app_engine' }] } };
  const guarded = (attributes: string) => `do $$ begin if not exists (select 1 from pg_roles where rolname = 'app_engine') then create role app_engine ${attributes}; end if; end $$;`;
  await expectCode('DB_APP_ROLE', guarded('nologin noinherit nobypassrls'), false, scoped);
  await expectCode('DB_APP_ROLE', guarded('nologin noinherit bypassrls'), true, scoped);
});
test(`DB_APP_ROLE@an unguarded DO block with a dynamic EXECUTE is refused as unreadable`, async () => {
  await expectCode('DB_APP_ROLE', "do $$ begin execute format('create role %I login noinherit', 'app_be'); end $$;", true);
  await expectCode('DB_APP_ROLE', "do $$ begin if not exists (select 1 from pg_roles where rolname = 'app_be') then execute 'create role app_be login noinherit bypassrls'; end if; end $$;", true);
});
test(`DB_FORCE_RLS_DEFAULT@an app-role-owned table without force RLS is refused and with it passes`, async () => {
  await expectCode('DB_FORCE_RLS_DEFAULT', owned, true);
  await expectCode('DB_FORCE_RLS_DEFAULT', `${owned} alter table public.items force row level security;`, false);
});

test('the declaration takes db.scopeSettings as dotted custom settings and refuses request claims, bare names and other shapes', () => {
  const sides = { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core' } };
  const declared = (scopeSettings: unknown) => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo', db: { scopeSettings }, sides }, ['be', 'fe']).filter((problem) => problem.startsWith('db.'));
  const withRoles = (scopeSettings: unknown) => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo', db: { scopeSettings, scopeRoles }, sides }, ['be', 'fe']).filter((problem) => problem.startsWith('db.'));
  assert.deepEqual(withRoles(['app.workspace_id']), []);
  assert.equal(declared(['app.workspace_id']).length, 1, 'settings without scope roles');
  const roles = (list: unknown) => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo', db: { scopeRoles: list }, sides }, ['be', 'fe']).filter((problem) => problem.startsWith('db.'));
  assert.deepEqual(roles(scopeRoles), []);
  for (const bad of [[], ['app_engine'], [{ role: 'app_engine' }], [{ role: 'App', reason: 'x' }], [{ role: 'a', reason: ' ' }], [{ role: 'a', reason: 'x', more: 1 }]]) assert.equal(roles(bad).length, 1, JSON.stringify(bad));
  const columns = (scopeColumns: unknown) => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo', db: { scopeColumns }, sides }, ['be', 'fe']).filter((problem) => problem.startsWith('db.'));
  assert.deepEqual(columns(['workspace_id']), []);
  for (const bad of [[], ['Workspace'], 'workspace_id', ['a.b']]) assert.equal(columns(bad).length, 1, JSON.stringify(bad));
  for (const bad of [['workspace_id'], ['request.jwt.claims'], ['App.Workspace'], 'app.workspace_id', [''], [1]]) {
    assert.equal(withRoles(bad).length, 1, JSON.stringify(bad));
  }
});

const policy = `${table.replace('tenant_id uuid)', 'tenant_id uuid, workspace_id uuid)')} create policy items_engine_select on public.items for select to app_engine using (workspace_id = public.engine_workspace());`;
const cases: [name: string, sql: string, violates: boolean][] = [
  ['a scope role created NOLOGIN NOINHERIT NOBYPASSRLS', `${engineRole} ${policy}`, false],
  ['a scope role created with LOGIN', `create role app_engine login noinherit nobypassrls; ${policy}`, true],
  ['a scope role created with BYPASSRLS', `create role app_engine nologin noinherit bypassrls; ${policy}`, true],
  ['a scope role created inheriting', `create role app_engine nologin inherit nobypassrls; ${policy}`, true],
  ['a scope role created without stating its attributes', `create role app_engine; ${policy}`, true],
  ['a scope role altered to LOGIN', `${engineRole} alter role app_engine login; ${policy}`, true],
  ['a scope role never created by a migration', policy, true],
  ['a scope role granted to the application role', `${engineRole} create role app_be login noinherit; grant app_engine to app_be; ${policy}`, false],
  ['a scope role granted to another role', `${engineRole} create role app_reader login noinherit; grant app_engine to app_reader; ${policy}`, true],
  ['a scope role granted to the application role and another', `${engineRole} create role app_be login noinherit; create role app_reader; grant app_engine to app_be, app_reader; ${policy}`, true],
  ['a scope role granted to the browser role', `${engineRole} grant app_engine to authenticated; ${policy}`, true],
  ['a scope role granted to PUBLIC', `${engineRole} grant app_engine to public; ${policy}`, true],
];
for (const [name, sql, violates] of cases) {
  test(`DB_APP_ROLE@${name}`, async () => {
    await expectCode('DB_APP_ROLE', `${engineScope} ${sql}`, violates, scoped);
  });
}

test('the be side takes sides.be.engineOwned as one capability, its tables, the table whose partitions it owns, a view prefix and a manifest, and refuses any other shape', () => {
  const engine = { capability: 'entity-engine', tables: ['records', 'record_links'], partitionsOf: 'records', views: 'v_*', manifest: 'ext/entities.manifest.json' };
  const problems = (engineOwned: unknown, side: 'be' | 'fe' = 'be') => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo',
    sides: { be: { apps: [{ name: 'api', kind: 'api' }], ...(side === 'be' ? { engineOwned } : {}) }, fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core', ...(side === 'fe' ? { engineOwned } : {}) } } }, ['be', 'fe']).filter((problem) => problem.includes('engineOwned'));
  assert.deepEqual(problems(engine), []);
  assert.equal(problems(engine, 'fe').length, 1);
  for (const bad of [{ ...engine, capability: 'Entity_Engine' }, { ...engine, tables: [] }, { ...engine, partitionsOf: 'other' }, { ...engine, views: 'v_' }, { ...engine, manifest: '../x.json' },
    { ...engine, manifest: 'x.txt' }, { ...engine, extra: 1 }, { capability: 'entity-engine' }, 'records']) assert.equal(problems(bad).length, 1, JSON.stringify(bad));
});

test('the be side takes sides.be.ddlRenderers as unique root-package paths with a reason, a * only in the file name', () => {
  const renderer = { path: 'packages/sdk/src/entity/render*.ts', reason: 'renders the DDL that a cli command writes as new migrations' };
  const problems = (ddlRenderers: unknown, side: 'be' | 'fe' = 'be') => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo',
    sides: { be: { apps: [{ name: 'api', kind: 'api' }], ...(side === 'be' ? { ddlRenderers } : {}) }, fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core', ...(side === 'fe' ? { ddlRenderers } : {}) } } }, ['be', 'fe']).filter((problem) => problem.includes('ddlRenderers'));
  assert.deepEqual(problems([renderer]), []);
  assert.equal(problems([renderer], 'fe').length, 1);
  for (const bad of [[{ ...renderer, path: 'src/render.ts' }], [{ ...renderer, path: 'packages/a/../b/render.ts' }], [{ ...renderer, path: 'packages/*/src/render.ts' }], [{ ...renderer, reason: ' ' }],
    [renderer, renderer], [{ path: renderer.path }], [{ ...renderer, extra: 1 }], 'packages/a/render.ts']) assert.equal(problems(bad).length, 1, JSON.stringify(bad));
});

test('the be side takes sides.be.receiptPorts as {class, method, repeat, reason} or {class, method, many: true, reason}, each class and method once, and no other side does (`be-webhook-scope`)', () => {
  const problems = (receiptPorts: unknown, side: 'be' | 'fe' = 'be') => declarationShapeProblems({ hfs: 3, kind: 'app', project: 'demo',
    sides: { be: { apps: [{ name: 'api', kind: 'api' }], ...(side === 'be' ? { receiptPorts } : {}) }, fe: { apps: [{ name: 'web', kind: 'next' }], grammar: 'core', ...(side === 'fe' ? { receiptPorts } : {}) } } }, ['be', 'fe'])
    .filter((problem: string) => problem.includes('receiptPorts'));
  const port = { class: 'ReceiptPort', method: 'receive', repeat: 'undefined', reason: 'writes the delivery once under its unique key; undefined on a repeat' };
  assert.deepEqual(problems([port, { ...port, method: 'accept', repeat: 'false' }]), []);
  for (const bad of [[], 'ReceiptPort.receive', [{ ...port, repeat: 'null' }], [{ ...port, repeat: false }], [{ ...port, class: 'receiptPort' }], [{ ...port, method: 'Receive' }], [{ ...port, reason: 'short' }],
    [{ class: 'ReceiptPort', method: 'receive', repeat: 'undefined' }], [{ ...port, off: true }], [port, port]]) assert.equal(problems(bad).length, 1, JSON.stringify(bad));
  assert.equal(problems([port], 'fe').length, 1, 'a front end receives no delivery');
  // the multi-event form: many true answers the list of new events, so a repeat is the empty list and no repeat answer is given
  const many = { class: 'FeedReceiptPort', method: 'receiveAll', many: true, reason: 'writes each event of the delivery once under its unique key; answers the new ones' };
  assert.deepEqual(problems([port, many]), []);
  for (const bad of [[{ ...many, repeat: 'undefined' }], [{ ...many, repeat: 'false' }], [{ ...many, many: false }], [{ ...many, many: 'true' }], [{ ...many, many: 1 }],
    [{ ...port, many: true }], [{ ...port, many: false }], [{ class: many.class, method: many.method, many: true }], [many, { ...port, class: many.class, method: many.method }]]) assert.equal(problems(bad).length, 1, JSON.stringify(bad));
});
