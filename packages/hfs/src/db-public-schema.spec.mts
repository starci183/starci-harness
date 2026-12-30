// proves: DB_MIGRATION_PUBLIC_SCHEMA
// `db-migration-public-schema`: a migration of a database declared in a schema other than `public` creates or alters nothing in `public`.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkDatabase } from '../runtime/scripts/hfs/rules/database.mjs';

const FILE = 'db/migrations/launch/20261211180000_launch-jobs.sql';

async function judge(t: TestContext, sql: string, schema = 'launch', file = FILE) {
  const repoRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-proof-public-schema-'));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  fs.writeFileSync(path.join(repoRoot, 'hfs.json'), JSON.stringify({
    hfs: 3, kind: 'app', project: 'proof',
    databases: { launch: { schema, apps: ['api'] } },
    sides: { be: { apps: [{ name: 'api', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } },
  }));
  fs.mkdirSync(path.dirname(path.join(repoRoot, file)), { recursive: true });
  fs.writeFileSync(path.join(repoRoot, file), sql);
  const findings = await checkDatabase({ repoRoot, files: [file], git: () => ({ ok: false, stdout: '' }) });
  return findings.filter(({ code }) => code === 'DB_MIGRATION_PUBLIC_SCHEMA');
}

test('DB_MIGRATION_PUBLIC_SCHEMA@ names the file, the line and the module schema', async (t) => {
  const findings = await judge(t, '-- a comment about public.queue\ncreate schema if not exists launch;\ncreate table public.queue (id uuid primary key);\n');
  assert.equal(findings.length, 1);
  assert.equal(findings[0]?.path, FILE);
  assert.equal(findings[0]?.line, 3);
  assert.match(findings[0]?.message ?? '', /creates table public\.queue/u);
  assert.match(findings[0]?.message ?? '', /write launch\.queue/u);
});

test('DB_MIGRATION_PUBLIC_SCHEMA@ catches index, function, view, sequence, type, alter and trigger on public', async (t) => {
  const sql = [
    'create index jobs_idx on public.jobs (id);',
    'create or replace function public.touch() returns trigger language plpgsql as $$ begin return new; end $$;',
    'create view public.v as select 1;',
    'create sequence public.s;',
    "create type public.kind as enum ('a');",
    'alter table public.jobs add column x int;',
    'create trigger t before update on public.jobs for each row execute function launch.touch();',
  ].join('\n');
  const findings = await judge(t, sql);
  assert.deepEqual(findings.map(({ line }) => line), [1, 2, 3, 4, 5, 6, 7]);
});

test('DB_MIGRATION_PUBLIC_SCHEMA@ accepts schema-qualified names, grants on public and extension function calls', async (t) => {
  const sql = [
    'create schema if not exists launch;',
    'create table launch.queue (id uuid primary key default public.gen_random_uuid());',
    'create index queue_idx on launch.queue (id);',
    'revoke create on schema public from app_be;',
    'grant usage on schema public to app_be;',
  ].join('\n');
  assert.deepEqual(await judge(t, sql), []);
});

test('DB_MIGRATION_PUBLIC_SCHEMA@ leaves a database declared in public alone', async (t) => {
  assert.deepEqual(await judge(t, 'create table public.queue (id uuid primary key);', 'public'), []);
});
