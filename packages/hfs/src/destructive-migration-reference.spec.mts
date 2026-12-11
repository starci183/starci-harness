// DB_MIGRATION_DESTRUCTIVE: a contract migration that drops a column is blocked only by a be/src source that still names that
// column together with its own table in one SQL statement; a same-named column in another query is not a reference.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { destructiveMigrationFindings } from '../runtime/scripts/hfs/rules/database-migrations.mjs';

const MIGRATION = 'db/migrations/20261101000906_origin-columns_contract_drop.sql';

/** The findings of `migration` (SQL text) against be/src sources `{ path: text }` in a fresh app root. */
function judge(t: TestContext, migration: string, sources: Record<string, string>, additionalMigrations: Record<string, string> = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-destructive-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const files = { [MIGRATION]: migration, ...additionalMigrations, ...sources };
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const migrations = Object.keys(files).filter((file) => file.startsWith('db/migrations/')).sort();
  return destructiveMigrationFindings({ repoRoot: root, migrations, files: Object.keys(files) });
}

const sql = (text: string) => `export const QUERY = ${JSON.stringify(text)};\n`;
const dropOrigin = 'alter table public.transactions drop column origin;\n';

test('a same-named column of another table is not a reference of the dropped column', (t) => {
  const findings = judge(t, dropOrigin, { 'be/src/modules/domain/notes/persistence/notes.sql.ts': sql('select public.notes.origin from public.notes') });
  assert.deepEqual(findings, []);
});

test('the same table and the same column is a reference', (t) => {
  const findings = judge(t, dropOrigin, { 'be/src/modules/domain/ledger/persistence/transactions.sql.ts': sql('select public.transactions.origin from public.transactions') });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'DB_MIGRATION_DESTRUCTIVE');
  assert.equal(findings[0].reference, 'be/src/modules/domain/ledger/persistence/transactions.sql.ts');
});

test('an unqualified column beside a mention of its table is a reference', (t) => {
  const findings = judge(t, dropOrigin, { 'be/src/modules/domain/ledger/persistence/transactions.sql.ts': sql('select origin, amount from transactions where id = $1') });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].object, 'public.transactions.origin');
});

test('a table drop still matches any source naming the table', (t) => {
  const findings = judge(t, 'drop table public.notes;\n', { 'be/src/modules/domain/notes/persistence/notes.sql.ts': sql('select id from notes') });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].object, 'public.notes');
});

const PUBLIC_API = 'be/src/tests/fixtures/persistence/public-api.sql.ts';
const originDrops = ['tasks', 'events_in', 'items'].map((table) =>
  `ALTER TABLE public.${table} DROP CONSTRAINT IF EXISTS ${table}_origin_check, DROP COLUMN origin;`).join('\n');
const publicApiQueries = [
  'SELECT id, need, company, channel, stage FROM public.items WHERE workspace_id = $1::uuid AND id = $2::uuid',
  'SELECT id, action, status, item_id, event_in_id FROM public.tasks WHERE workspace_id = $1::uuid',
  'SELECT id, event_id, body, item_id FROM public.events_in WHERE workspace_id = $1::uuid',
  'SELECT id, title, content, origin FROM public.documents WHERE workspace_id = $1::uuid AND id = $2::uuid',
];
const schemaMigrations = {
  'db/migrations/20261026000000_baseline.sql': 'CREATE TABLE public.documents (id uuid, origin text);',
  'db/migrations/20261104000500_source-metadata.sql': 'ALTER TABLE public.documents ADD COLUMN IF NOT EXISTS topic text;',
};

test('public API queries of an app do not attribute surviving documents.origin to three dropped columns', (t) => {
  const source = publicApiQueries.map((query, index) => `export const QUERY_${index} = sql\`${query}\`;`).join('\n');
  assert.deepEqual(judge(t, originDrops, { [PUBLIC_API]: source }, schemaMigrations), []);
});

test('separate statements in one SQL literal do not combine table and column names', (t) => {
  assert.deepEqual(judge(t, originDrops, { [PUBLIC_API]: sql(publicApiQueries.join(';\n')) }, schemaMigrations), []);
});

test('a real removed origin read in the public API fixture stays red', (t) => {
  const source = publicApiQueries.map(sql).join('\n') + sql('SELECT origin FROM public.tasks');
  const findings = judge(t, originDrops, { [PUBLIC_API]: source }, schemaMigrations);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].code, 'DB_MIGRATION_DESTRUCTIVE');
  assert.equal(findings[0].object, 'public.tasks.origin');
  assert.equal(findings[0].reference, PUBLIC_API);
});

test('dropping the surviving document column is still destructive', (t) => {
  const findings = judge(t, 'ALTER TABLE public.documents DROP COLUMN origin;', {
    [PUBLIC_API]: sql(publicApiQueries.join(';\n')),
  }, schemaMigrations);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].object, 'public.documents.origin');
});

for (const expression of [
  'sql`SELECT origin ${projection} FROM public.transactions WHERE id = ${id}`',
  "'SELECT origin ' + 'FROM public.transactions'",
  'sql`SELECT ${"origin"} FROM public.transactions`',
  'sql`SELECT ${sql`origin`} FROM public.transactions`',
  'sql`SELECT ${("origin" as const)} FROM public.transactions`',
  'sql`SELECT ${("origin" satisfies string)} FROM public.transactions`',
  'sql`SELECT ${("origin"!)} FROM public.transactions`',
]) {
  test(`a real column read across SQL expression fragments stays red: ${expression}`, (t) => {
    const findings = judge(t, dropOrigin, { [PUBLIC_API]: `export const QUERY = ${expression};` });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].object, 'public.transactions.origin');
  });
}

test('entity table decorators and column identifiers remain associated', (t) => {
  const findings = judge(t, dropOrigin, {
    'be/src/modules/domain/ledger/transactions.entity.ts': '@Entity("transactions") export class Transaction { @Column() origin: string; }',
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].object, 'public.transactions.origin');
});

for (const source of [
  "const projection = 'SELECT origin '; export const QUERY = projection + 'FROM public.transactions';",
  'const column = "origin"; const alias = column; export const QUERY = sql`SELECT ${alias} FROM public.transactions`;',
  'const column = "id"; function query() { const column = "origin"; return sql`SELECT ${column} FROM public.transactions`; }',
  'const first = second; const second = first; export const QUERY = sql`SELECT origin, ${first} FROM public.transactions`;',
]) {
  test(`a genuine column read assembled from local bindings stays red: ${source}`, (t) => {
    const findings = judge(t, dropOrigin, { [PUBLIC_API]: source });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].object, 'public.transactions.origin');
  });
}

test('a shadowed SQL fragment does not borrow the outer column name', (t) => {
  const source = 'const column = "origin"; function query() { const column = "id"; return sql`SELECT ${column} FROM public.transactions`; }';
  assert.deepEqual(judge(t, dropOrigin, { [PUBLIC_API]: source }), []);
});

test('dropping a constraint does not remove a surviving column of the same name', (t) => {
  assert.deepEqual(judge(t, 'ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS origin;', {
    [PUBLIC_API]: sql('SELECT origin FROM public.documents'),
  }, schemaMigrations), []);
});

test('a real constraint dependency remains red', (t) => {
  const findings = judge(t, 'ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS origin;', {
    [PUBLIC_API]: sql('INSERT INTO public.documents (id) VALUES ($1) ON CONFLICT ON CONSTRAINT origin DO NOTHING'),
  }, schemaMigrations);
  assert.equal(findings.length, 1);
  assert.equal(findings[0].object, 'public.documents.origin');
});

test('dropping a constraint still requires a contract migration', (t) => {
  const file = 'db/migrations/20261101000907_remove-constraint.sql';
  const findings = judge(t, '', {}, { [file]: 'ALTER TABLE public.documents DROP CONSTRAINT IF EXISTS origin;' });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].path, file);
});

test('a constraint and column sharing a name do not hide a real column drop', (t) => {
  const findings = judge(t, 'ALTER TABLE public.documents DROP CONSTRAINT origin, DROP COLUMN origin;', {
    [PUBLIC_API]: sql('SELECT origin FROM public.documents'),
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].object, 'public.documents.origin');
  assert.equal(findings[0].reference, PUBLIC_API);
});

test('an entity named constraint remains a dependency', (t) => {
  const findings = judge(t, 'ALTER TABLE public.documents DROP CONSTRAINT sources_origin_key;', {
    'be/src/modules/domain/documents/documents.entity.ts': '@Entity("documents") @Unique("sources_origin_key", ["origin"]) export class Source { origin: string; }',
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].reference, 'be/src/modules/domain/documents/documents.entity.ts');
});

test('a same-named constraint belonging to another table is not a dependency', (t) => {
  assert.deepEqual(judge(t, 'ALTER TABLE public.documents DROP CONSTRAINT origin;', {
    [PUBLIC_API]: sql('INSERT INTO public.items (id) VALUES ($1) ON CONFLICT ON CONSTRAINT origin DO NOTHING'),
  }), []);
});

test('a column and a different named constraint in one query are distinct dependencies', (t) => {
  assert.deepEqual(judge(t, 'ALTER TABLE public.documents DROP CONSTRAINT origin;', {
    [PUBLIC_API]: sql('INSERT INTO public.documents (origin) VALUES ($1) ON CONFLICT ON CONSTRAINT sources_key DO NOTHING'),
  }), []);
});

for (const statement of [
  'SET CONSTRAINTS sources_origin_key DEFERRED',
  'SET CONSTRAINTS other_key, public.sources_origin_key IMMEDIATE',
]) {
  test(`a named constraint dependency without a table stays red: ${statement}`, (t) => {
    const findings = judge(t, 'ALTER TABLE public.documents DROP CONSTRAINT sources_origin_key;', {
      [PUBLIC_API]: sql(statement),
    });
    assert.equal(findings.length, 1);
    assert.equal(findings[0].reference, PUBLIC_API);
  });
}

test('a later additive migration cannot excuse data loss in an expansion migration', (t) => {
  const findings = judge(t, '', {}, {
    'db/migrations/20261101000907_remove-origin.sql': dropOrigin,
    'db/migrations/20261101000908_restore-origin.sql': 'ALTER TABLE public.transactions ADD COLUMN IF NOT EXISTS origin text;',
  });
  assert.equal(findings.length, 1);
  assert.equal(findings[0].path, 'db/migrations/20261101000907_remove-origin.sql');
  assert.equal(findings[0].object, 'public.transactions.origin');
});

const NONE = '-- nothing contracted here\n';
const EXPAND = 'db/migrations/20261109100225_jobs-run-id.sql';
const expand = (t: TestContext, text: string, earlier: Record<string, string> = {}) => judge(t, NONE, {}, { [EXPAND]: text, ...earlier });

test('SET NOT NULL on a column the same migration added earlier is not destructive', (t) => {
  assert.deepEqual(expand(t, 'alter table public.jobs add column job_id uuid;\nupdate public.jobs set job_id = id;\nalter table public.jobs alter column job_id set not null;\n'), []);
  assert.deepEqual(expand(t, 'alter table public.jobs add column if not exists job_id uuid, alter column job_id set not null;\n'), []);
  assert.deepEqual(expand(t, 'create table public.runs (id uuid primary key, note text);\nalter table public.runs alter column note set not null;\n'), []);
});

test('SET NOT NULL or a type change on a column an earlier migration added, or one this migration did not add, stays destructive', (t) => {
  const pre = expand(t, 'alter table public.jobs alter column job_id set not null;\n');
  assert.equal(pre.length, 1);
  assert.equal(pre[0].object, 'public.jobs.job_id');
  const earlier = expand(t, 'alter table public.jobs alter column job_id set not null;\n', { 'db/migrations/20261109100000_jobs-add.sql': 'alter table public.jobs add column job_id uuid;\n' });
  assert.equal(earlier.length, 1);
  const otherColumn = expand(t, 'alter table public.jobs add column job_id uuid;\nalter table public.jobs alter column owner_id set not null;\nalter table public.runs alter column job_id set not null;\n');
  assert.deepEqual(otherColumn.map((finding: { object?: string }) => finding.object).sort(), ['public.jobs.owner_id', 'public.runs.job_id']);
  const dropped = expand(t, 'alter table public.jobs add column job_id uuid;\nalter table public.jobs drop column job_id;\n');
  assert.equal(dropped.length, 1);
});

const DROP_QUEUE = 'drop table public.queue;\n';
const entity = (decorator: string) => `import { Column, Entity } from "typeorm";\n\n${decorator}\nexport class JobOutbox {\n  @Column() queue!: string;\n}\n`;

test('a column named like a dropped table is no reference to that table, a table name an entity spells is', (t) => {
  const path = 'be/src/modules/jobs/job-outbox.entity.ts';
  assert.deepEqual(judge(t, DROP_QUEUE, { [path]: entity('@Entity("job_outbox")') }), []);
  assert.deepEqual(judge(t, DROP_QUEUE, { [path]: entity('@Entity({ schema: "public", name: "job_outbox" })') }), []);
  for (const decorator of ['@Entity("queue")', '@Entity({ name: "queue" })', '@Entity("public.queue")']) {
    const findings = judge(t, DROP_QUEUE, { [path]: entity(decorator) });
    assert.equal(findings.length, 1, decorator);
    assert.equal(findings[0].reference, path);
  }
  // an entity that spells no table name keeps the conservative identifier match
  assert.equal(judge(t, DROP_QUEUE, { [path]: entity('@Entity()') }).length, 1);
});

// ---- schema-qualified names (R454): NIVO declares three databases, core (schema public), licensing (schema licensing) and launch (schema launch),
// each with its migrations under db/migrations/<name>/, and both licensing and launch hold a table named deployments.

const NIVO_HFS = JSON.stringify({ databases: { core: { schema: 'public', apps: ['api'] }, licensing: { schema: 'licensing', apps: ['license'] }, launch: { schema: 'launch', apps: ['license'] } } });
const LICENSING_DROP = 'db/migrations/licensing/20261210140001_contract_launch-licensing-deployments-drop.sql';
const LAUNCH_ENTITY = 'be/src/modules/domain/launch/persistence/entities/deployment.entity.ts';
const deploymentEntity = (decorator: string) => `import { Column, Entity, PrimaryColumn } from "typeorm"\n\n${decorator}\nexport class DeploymentEntity {\n  @PrimaryColumn({ name: "id", type: "uuid" }) id!: string\n  @Column({ name: "domain", type: "text" }) domain!: string\n}\n`;

/** The findings of a whole app tree `{ path: text }` (hfs.json, migrations and be/src sources) in a fresh app root. */
function judgeTree(t: TestContext, files: Record<string, string>) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-destructive-schema-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return destructiveMigrationFindings({ repoRoot: root, migrations: Object.keys(files).filter((file) => file.startsWith('db/migrations/')).sort(), files: Object.keys(files) });
}

test('NIVO: dropping licensing.deployments is not blocked by the entity of launch.deployments, a table of the same name in another schema', (t) => {
  assert.deepEqual(judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: 'drop table licensing.deployments;\n', [LAUNCH_ENTITY]: deploymentEntity('@Entity({ schema: "launch", name: "deployments" })') }), []);
  assert.deepEqual(judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: 'drop table licensing.deployments;\n', [LAUNCH_ENTITY]: deploymentEntity('@Entity("launch.deployments")') }), []);
  assert.deepEqual(judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: 'drop table licensing.deployments;\n', [LAUNCH_ENTITY]: deploymentEntity('@Entity("deployments", { schema: "launch" })') }), []);
});

test('an entity of the dropped table in its own schema still blocks the drop', (t) => {
  for (const decorator of ['@Entity({ schema: "licensing", name: "deployments" })', '@Entity("licensing.deployments")']) {
    const findings = judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: 'drop table licensing.deployments;\n', [LAUNCH_ENTITY]: deploymentEntity(decorator) });
    assert.equal(findings.length, 1, decorator);
    assert.equal(findings[0].code, 'DB_MIGRATION_DESTRUCTIVE');
    assert.equal(findings[0].object, 'licensing.deployments');
    assert.equal(findings[0].reference, LAUNCH_ENTITY);
  }
});

test('an unqualified name of a migration lives in the schema of its database folder', (t) => {
  assert.deepEqual(judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: 'drop table deployments;\n', [LAUNCH_ENTITY]: deploymentEntity('@Entity({ schema: "launch", name: "deployments" })') }), []);
  const own = judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: 'drop table deployments;\n', [LAUNCH_ENTITY]: deploymentEntity('@Entity({ schema: "licensing", name: "deployments" })') });
  assert.equal(own.length, 1);
  assert.equal(own[0].object, 'deployments');
});

test('a column drop compares the schema of its table too', (t) => {
  const drop = 'alter table licensing.deployments drop column domain;\n';
  assert.deepEqual(judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: drop, [LAUNCH_ENTITY]: deploymentEntity('@Entity({ schema: "launch", name: "deployments" })') }), []);
  assert.equal(judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: drop, [LAUNCH_ENTITY]: deploymentEntity('@Entity({ schema: "licensing", name: "deployments" })') }).length, 1);
});

test('SQL sources: a name a declared schema qualifies is that schema only; an unqualified name may be any schema and stays a reference', (t) => {
  const source = 'be/src/modules/domain/launch/persistence/deployments.sql.ts';
  const judgeSql = (query: string) => judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: 'drop table licensing.deployments;\n', [source]: sql(query) });
  assert.deepEqual(judgeSql('select d.id from launch.deployments d where d.id = $1'), []);
  assert.equal(judgeSql('select id from licensing.deployments where id = $1').length, 1);
  assert.equal(judgeSql('select id from deployments where id = $1').length, 1, 'the search path decides an unqualified name: conservative');
});

test('an entity that names no schema: the one database of a single-database app, else any schema', (t) => {
  const single = JSON.stringify({ databases: { core: { schema: 'public', apps: ['api'] } } });
  const drop = 'db/migrations/core/20261210140001_contract_audit-notes-drop.sql';
  const notes = 'be/src/modules/domain/notes/note.entity.ts';
  assert.deepEqual(judgeTree(t, { 'hfs.json': single, [drop]: 'drop table audit.notes;\n', [notes]: deploymentEntity('@Entity("notes")') }), [], 'the entity maps public.notes');
  assert.equal(judgeTree(t, { 'hfs.json': single, [drop]: 'drop table notes;\n', [notes]: deploymentEntity('@Entity("notes")') }).length, 1);
  assert.equal(judgeTree(t, { 'hfs.json': NIVO_HFS, [LICENSING_DROP]: 'drop table licensing.deployments;\n', [LAUNCH_ENTITY]: deploymentEntity('@Entity("deployments")') }).length, 1, 'three databases: the entity may be any of them');
});

test('a replacement chain stays inside one database: a create of the same name in another database replaces nothing', (t) => {
  const recreate = 'db/migrations/launch/20261210150000_launch-deployments.sql';
  const findings = judgeTree(t, {
    'hfs.json': NIVO_HFS,
    'db/migrations/licensing/20261210130000_licensing-deployments.sql': 'create table licensing.deployments (id uuid primary key, domain text);\n',
    [LICENSING_DROP]: 'drop table licensing.deployments;\n',
    [recreate]: '-- replaces: deployments\ncreate table deployments (id uuid primary key);\n',
    [LAUNCH_ENTITY]: deploymentEntity('@Entity({ schema: "licensing", name: "deployments" })'),
  });
  assert.deepEqual(findings.map((finding: { code: string; file?: string; level?: string }) => [finding.code, finding.level ?? 'error']).sort(), [['DB_MIGRATION_DESTRUCTIVE', 'error'], ['DB_MIGRATION_DESTRUCTIVE', 'error']]);
  assert.ok(findings.some((finding: { message: string }) => /no earlier migration of its database drops deployments/u.test(finding.message)));
  assert.ok(findings.some((finding: { object?: string }) => finding.object === 'licensing.deployments'), 'the licensing drop is judged as a plain drop');
});

test('a replacement chain inside one database still holds: the drop is info when the new table keeps every column read', (t) => {
  const findings = judgeTree(t, {
    'hfs.json': NIVO_HFS,
    'db/migrations/licensing/20261210130000_licensing-deployments.sql': 'create table licensing.deployments (id uuid primary key, domain text);\n',
    [LICENSING_DROP]: 'drop table licensing.deployments;\n',
    'db/migrations/licensing/20261210150000_licensing-deployments-again.sql': '-- replaces: deployments\ncreate table licensing.deployments (id uuid primary key, domain text);\n',
    [LAUNCH_ENTITY]: deploymentEntity('@Entity({ schema: "licensing", name: "deployments" })'),
  });
  assert.deepEqual(findings.map((finding: { code: string; level?: string }) => [finding.code, finding.level]), [['DB_MIGRATION_DESTRUCTIVE', 'info']]);
});
