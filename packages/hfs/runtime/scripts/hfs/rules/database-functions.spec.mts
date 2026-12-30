// proves: DB_FUNCTION_MISSING
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { databaseFunctionFindings } from './database-functions.mjs';
import { mkdtemp } from '../../../../test/helpers/tmpdir.mjs';

const TEMPLATES = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..', '..', 'templates', 'be', 'patterns');
const template = (file: string): string => fs.readFileSync(path.join(TEMPLATES, file), 'utf8').replaceAll('@@schema@@', 'public');
const OUTBOX = 'be/src/modules/platform/queue/queue-outbox.service.ts';
const CORE = 'db/migrations/core/20261201000000_queue.sql';
const databases = { core: { schema: 'public', apps: ['api'] }, shop: { schema: 'shop', apps: ['shop-api'] } };

function judge(t: TestContext, tree: Record<string, string>, be: object = {}): string[] {
  const root = mkdtemp(t, 'database-functions-');
  for (const [file, text] of Object.entries(tree)) { fs.mkdirSync(path.join(root, path.dirname(file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  return databaseFunctionFindings({ repoRoot: root, files: Object.keys(tree), declaration: { hfs: 3, kind: 'app', project: 'demo', databases, sides: { be } }, ts }).map((finding) => `${finding.code} ${finding.message}`);
}

/** What an app that still has its own jobs platform writes: one call in the open, the others through a helper. */
const CLAIMS = `const call = (name: string, args: unknown[]) => callDbFunction(tx, name, args)
${['job_claim', 'job_heartbeat', 'job_advance', 'job_complete', 'job_fail', 'job_park', 'job_resume', 'job_awaiting_fix'].map((name) => `call(\`\${schema}.${name}\`, [])`).join('\n')}
`;

test('DB_FUNCTION_MISSING: an outbox without its migration is refused, and passes with the migration of the jobs package', (t) => {
  const code = { [OUTBOX]: 'export const write = (schema: string) => callDbFunction(tx, `${schema}.queue_write`, [])\n' };
  const missing = judge(t, code);
  assert.equal(missing.length, 1);
  assert.match(missing[0] ?? '', /DB_FUNCTION_MISSING .*queue-outbox\.service\.ts:\d+ calls <schema>\.queue_write/u);
  assert.deepEqual(judge(t, { ...code, [CORE]: template('jobs/platform/jobs.sql.tpl') }), []);
});

test('DB_FUNCTION_MISSING: every function of a jobs platform is seen, also through a helper', (t) => {
  const code = { 'be/src/modules/platform/jobs/job-claim.service.ts': CLAIMS };
  const missing = judge(t, code).join('\n');
  for (const name of ['job_claim', 'job_heartbeat', 'job_advance', 'job_complete', 'job_fail', 'job_park', 'job_resume', 'job_awaiting_fix']) assert.match(missing, new RegExp(`<schema>\\.${name},`, 'u'));
  assert.deepEqual(judge(t, { ...code, [CORE]: template('jobs/platform/jobs.sql.tpl') }), []);
});

test('DB_FUNCTION_MISSING: a schema option needs the name in some schema; a later drop, an archive or a comment creates nothing', (t) => {
  const code = { [OUTBOX]: 'export const run = (schema: string) => callDbFunction(tx, `${schema}.queue_write`, [])\n' };
  const create = 'create or replace function "shop"."queue_write"(p text) returns void language sql as $$ select 1 $$;\n';
  assert.match(judge(t, code)[0] ?? '', /<schema>\.queue_write/u);
  assert.deepEqual(judge(t, { ...code, 'db/migrations/shop/20261201000000_queue.sql': create }), []);
  assert.deepEqual(judge(t, { ...code, 'db/migrations/shop/20261201000000_queue.sql': create.replace('"shop"', 'shop_jobs') }), [], 'a schema of the capability itself');
  assert.equal(judge(t, { ...code, 'db/migrations/shop/20261201000000_queue.sql': create, 'db/migrations/shop/20261202000000_drop.sql': 'drop function shop.queue_write(text);\n' }).length, 1);
  assert.equal(judge(t, { ...code, 'db/migrations/archive/20261201000000_queue.sql': create }).length, 1);
  assert.equal(judge(t, { ...code, 'db/migrations/shop/20261201000000_queue.sql': `-- ${create}` }).length, 1);
});

test('DB_FUNCTION_MISSING: an app function is judged, an extension function, a built-in and a spec are not', (t) => {
  const be = { dbFunctions: [{ name: 'shop.total', reason: 'r' }, { name: 'extensions.similarity', reason: 'r' }] };
  const call = 'callDbFunction(tx, "shop.total", []); callDbFunction(tx, "extensions.similarity", []); callDbFunction(tx, "pg_notify", [])\n';
  const found = judge(t, { 'be/src/a.ts': call, 'be/src/a.spec.ts': call }, be);
  assert.equal(found.length, 1);
  assert.match(found[0] ?? '', /be\/src\/a\.ts:1 calls shop\.total/u);
});
