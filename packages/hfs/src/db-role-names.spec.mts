// proves: DB_ROLE_NAME, DB_ROLE_NAME
// `db-app-role`, the standard-roles half: a migration names only the configured roles of its database and never creates a role. Judged through checkDatabase
// over real temporary repositories with made-up databases (shop, billing).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkDatabase } from '../runtime/scripts/hfs/rules/database.mjs';
import { withoutGitLocalEnv } from '../runtime/scripts/lib/git.mjs';

const made: string[] = [];
test.after(() => { for (const dir of made) fs.rmSync(dir, { recursive: true, force: true }); });

/** A repository declaring `databases`, each with its migrations by file. */
function repoWith(databases: Record<string, unknown>, files: Record<string, string>, extra: Record<string, unknown> = {}): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-db-role-names-'));
  made.push(dir);
  fs.writeFileSync(path.join(dir, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'roles', databases, sides: { be: { apps: [] }, fe: { apps: [] } }, ...extra }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, file)), { recursive: true });
    fs.writeFileSync(path.join(dir, file), text);
  }
  execFileSync('git', ['-C', dir, 'init', '-b', 'main', '-q'], { env: withoutGitLocalEnv(process.env), stdio: ['ignore', 'pipe', 'pipe'] });
  return dir;
}

const SHOP = 'db/migrations/shop/20260101120000_items.sql';
const BILLING = 'db/migrations/billing/20260101120000_invoices.sql';
const FLAT = SHOP.replace('shop/', '');
const GUARD = "do $$ begin if not exists (select 1 from pg_catalog.pg_roles where rolname = 'shop_app') then create role shop_app login noinherit nosuperuser nobypassrls nocreatedb nocreaterole; end if; end; $$;";

/** Record a real base so a missing, changed or moved blob has its normal Git meaning. */
function commitFiles(dir: string): void {
  const git = (...args: string[]) => execFileSync('git', ['-C', dir, ...args], { env: withoutGitLocalEnv(process.env), stdio: 'pipe' });
  git('add', '--', 'db', 'hfs.json');
  git('-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.test', 'commit', '-qm', 'record history');
}

function movedRepo(sql: string): string {
  const repo = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [FLAT]: sql });
  commitFiles(repo);
  fs.mkdirSync(path.dirname(path.join(repo, SHOP)), { recursive: true });
  fs.renameSync(path.join(repo, FLAT), path.join(repo, SHOP));
  return repo;
}

test('a unique move retains its stamp, its bootstrap guard and the append boundary', async () => {
  const repoRoot = movedRepo(GUARD);
  const relevant = async (files: string[]) => (await checkDatabase({ repoRoot, files })).map((entry) => entry.code)
    .filter((code) => code === 'DB_ROLE_NAME' || code === 'DB_MIGRATION_SHAPE');
  assert.deepEqual(await relevant([SHOP]), []);
  const early = SHOP.replace('120000', '080000');
  fs.writeFileSync(path.join(repoRoot, early), 'select 1;');
  assert.ok((await relevant([SHOP, early])).includes('DB_MIGRATION_SHAPE'));
  fs.unlinkSync(path.join(repoRoot, early));
  commitFiles(repoRoot);
  assert.deepEqual(await relevant([SHOP]), []);
  fs.appendFileSync(path.join(repoRoot, SHOP), '\nselect 2;');
  assert.ok((await relevant([SHOP])).includes('DB_MIGRATION_SHAPE'));
  assert.ok((await relevant([SHOP])).includes('DB_ROLE_NAME'));
});

test('a copied or edited flat migration is not the landed one, and a flat chain may go whole', async () => {
  const repoRoot = movedRepo(GUARD);
  const copy = SHOP.replace('shop/', 'billing/');
  fs.mkdirSync(path.dirname(path.join(repoRoot, copy)), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, copy), GUARD);
  assert.ok((await checkDatabase({ repoRoot, files: [SHOP, copy] })).some((entry) => entry.code === 'DB_MIGRATION_SHAPE'));
  assert.deepEqual((await checkDatabase({ repoRoot, files: [] })).filter((entry) => entry.code === 'DB_MIGRATION_SHAPE'), [], 'taking landed files away is the choice of the author');
  fs.appendFileSync(path.join(repoRoot, SHOP), '\n-- edited');
  const findings = await checkDatabase({ repoRoot, files: [SHOP] });
  assert.ok(findings.some((entry) => entry.code === 'DB_MIGRATION_SHAPE'));
  assert.ok(findings.some((entry) => entry.code === 'DB_ROLE_NAME'));
});

test('new role creation and guards that do not prove the bootstrap condition still fail', async () => {
  const fresh = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [SHOP]: GUARD });
  assert.ok((await codes(fresh, [SHOP])).length > 0);
  for (const sql of ['create role shop_app;', GUARD.replace('pg_catalog.', 'other.'), GUARD.replace(') then', ' limit 0) then'),
    GUARD.replaceAll('shop_app', 'shop_owner'), GUARD.replace('nosuperuser', 'superuser'), GUARD.replace('end if;', 'end if; create role shop_app;')]) {
    assert.ok((await codes(movedRepo(sql), [SHOP])).length > 0, sql);
  }
});
const items = (role: string) => `create table public.items (id uuid primary key); alter table public.items enable row level security; alter table public.items force row level security; create policy items_all on public.items for all to ${role} using (id is not null) with check (id is not null); grant select on public.items to ${role};`;

async function codes(repo: string, files: string[]): Promise<Array<{ code: string; message: string }>> {
  return (await checkDatabase({ repoRoot: repo, files })).filter((finding) => finding.code === 'DB_ROLE_NAME') as Array<{ code: string; message: string }>;
}

test('DB_ROLE_NAME: a migration granting to the configured app role passes, and to another name is a finding that names the configured roles', async () => {
  const good = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [SHOP]: items('shop_app') });
  assert.deepEqual(await codes(good, [SHOP]), []);
  const bad = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [SHOP]: items('shop_be') });
  const findings = await codes(bad, [SHOP]);
  assert.ok(findings.length >= 1);
  assert.match(findings[0]?.message ?? '', /names the role shop_be, which is none of the configured roles of this database \(shop_owner, shop_migrator, shop_app, shop_readonly\)/u);
});

test('DB_ROLE_NAME: the override is the documented path, and the pattern renames every database', async () => {
  const overridden = repoWith({ shop: { schema: 'public', apps: ['api'], roles: { app: 'shop_be' } } }, { [SHOP]: items('shop_be') });
  assert.deepEqual(await codes(overridden, [SHOP]), []);
  const patterned = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [SHOP]: items('db_shop_app') }, { db: { rolePattern: 'db_{db}_{kind}' } });
  assert.deepEqual(await codes(patterned, [SHOP]), []);
});

test('DB_ROLE_NAME: each database is judged against its own roles', async () => {
  const databases = { shop: { schema: 'public', apps: ['api'] }, billing: { schema: 'billing', apps: ['api'] } };
  const repo = repoWith(databases, { [SHOP]: items('shop_app'), [BILLING]: items('shop_app') });
  const findings = await codes(repo, [SHOP, BILLING]);
  assert.equal(findings.length >= 1, true);
  assert.ok(findings.every((finding) => finding.message.includes('billing_app')), 'only the billing migration is wrong, and the message lists billing roles');
});

test('DB_ROLE_NAME: a role literal in a policy expression is judged like a grant', async () => {
  const policy = `create table public.items (id uuid primary key); alter table public.items enable row level security; alter table public.items force row level security; create policy items_all on public.items for all to shop_app using (current_user = 'old_app') with check (id is not null);`;
  const repo = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [SHOP]: policy });
  assert.ok((await codes(repo, [SHOP])).some((finding) => finding.message.includes('names the role old_app')));
});

test('DB_ROLE_NAME: create role in a migration is a finding, in a guarded DO block too; platform roles, public and pg_* are not judged', async () => {
  const create = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [SHOP]: 'create role shop_app login noinherit nobypassrls;' });
  assert.ok((await codes(create, [SHOP])).some((finding) => finding.message.includes('create role shop_app in a migration: roles belong to the bootstrap')));
  const guarded = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [SHOP]: "do $$ begin if not exists (select 1 from pg_roles where rolname = 'shop_app') then create role shop_app login noinherit nobypassrls; end if; end $$;" });
  assert.ok((await codes(guarded, [SHOP])).length >= 1);
  const free = repoWith({ shop: { schema: 'public', apps: ['api'] } }, { [SHOP]: 'grant usage on schema public to public, anon, authenticated, pg_read_all_data; grant usage on schema public to shop_readonly;' });
  assert.deepEqual(await codes(free, [SHOP]), []);
});
