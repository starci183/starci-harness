import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderRetention } from './add-queue.mjs';
import { addKind } from './add.mjs';
import { ensureQueuesCli } from './queues-cli.mjs';
import { skeletonOf, starterDeclaration } from './app.mjs';
import { refuseUntemplatedAdapter, AdapterRefusal } from './scaffold-gate.mjs';
import { derivePatternFileSlots } from './pattern-file-slots.mjs';
import { openHfs } from '../runtime/scripts/hfs/slot/slots.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { specPins } from '../test/helpers/spec-pins.mjs';

const fixture = (t: TestContext, schema = 'public') => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-queue-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({
    kind: 'app', hfs: 3, databases: { core: { schema, apps: ['api'] } },
    sides: { be: { apps: [{ name: 'api', kind: 'api' }], patterns: [], connections: [], kinds: [] }, fe: { apps: [{ name: 'web', kind: 'next' }], reads: ['be/contracts/'] } },
  }));
  return root;
};

test('derived pattern slots retain app-root migrations and the default back-end root', (t) => {
  const root = fixture(t);
  const source = `files:
# Comments do not end a YAML file tree.
  - path: src/modules/platform/jobs/jobs.config.ts
    slot: stale-be-slot
# The explicit root belongs to this entry, irrespective of field order.
  - path: db/migrations/core/20261024000000_queue.sql
    root: 'app'
    slot: stale-app-slot
  - path: src/modules/platform/jobs/index.ts
    slot: stale-be-slot
guidance:
  - path: an-unrelated-prose-path
`;
  const resolver = openHfs({ repoRoot: root });
  const classify = (file: string) => resolver.classifyPath(file).slot ?? null;
  const result = derivePatternFileSlots(source, classify);
  assert.deepEqual(result.problems, []);
  const derived = parseYaml(result.text);
  assert.deepEqual(derived.files.map((entry: { slot: string }) => entry.slot), ['be.platform.jobs', 'app.db.migrations', 'be.platform.jobs']);
  assert.deepEqual(derivePatternFileSlots(result.text, classify), result);
});

test('the starter carries the record guard and no sequential primitive', () => {
  const files = skeletonOf('be', { ...starterDeclaration('demo', undefined) }, {})
  assert.ok(!files.some(file => file.path === 'be/src/modules/platform/primitives/sequence.policy.ts'));
  assert.ok(!files.some(file => file.path === 'be/src/modules/platform/primitives/sequence.policy.spec.ts'));
  assert.ok(files.some(file => file.path === 'be/src/modules/platform/primitives/record.policy.ts'));
  const entry = files.find(file => file.path === 'be/src/modules/platform/primitives/index.ts');
  assert.ok(entry);
  assert.doesNotMatch(entry.content, /eachInOrder/);
  assert.match(entry.content, /export \{ isRecord \} from "\.\/record.policy"/);
});

test('an adapter refuses generation until the package carries the templates of its topic', () => {
  assert.throws(() => refuseUntemplatedAdapter({
    command: 'add queue', topics: [{ id: 'queues', doc: { adapter: {} } }],
  }), AdapterRefusal);
  assert.doesNotThrow(() => refuseUntemplatedAdapter({
    command: 'add queue', topics: [{ id: 'queues', doc: { adapter: {} } }], templated: ['queues'],
  }));
});

test('add queue writes the glue of @starci/jobs, its migration, a declared job and its producer', (t) => {
  const root = fixture(t);
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'demo', private: true, dependencies: { ioredis: '5.0.0' } }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'be', 'src', 'modules', 'platform', 'logging'), { recursive: true });
  // The capabilities the queue tree imports (the canon skeleton carries them) are present, or the verb refuses before writing.
  const platform = path.join(root, 'be', 'src', 'modules', 'platform');
  for (const capability of ['primitives', 'composition', 'config', 'errors', 'i18n', 'ids', 'clock', 'database']) {
    fs.mkdirSync(path.join(platform, capability), { recursive: true });
    fs.writeFileSync(path.join(platform, capability, 'index.ts'), 'export {}\n');
  }
  for (const file of ['correlation.policy.ts', 'correlation.port.ts']) fs.writeFileSync(path.join(platform, 'logging', file), 'export {}\n');
  fs.writeFileSync(path.join(platform, 'logging', 'logging.decorators.ts'), 'export const LOGGER = 1\nexport const InjectLogger = 1\nexport const CORRELATION_RUNNER = 1\nexport const InjectCorrelationRunner = 1\n');
  fs.writeFileSync(path.join(root, 'be', 'src', 'modules', 'platform', 'logging', 'index.ts'), 'export { InjectLogger, LOGGER } from "./logging.decorators"\n');
  const packageFile = path.join(root, 'package.json');
  const pkg = JSON.parse(fs.readFileSync(packageFile, 'utf8'));
  const window = { completedSeconds: 900, failedSeconds: 3600, doneDays: 12 };
  pkg.starci = { jobRetention: { schema: 'starci/job-retention', default: window, kinds: { receipts: window } } };
  fs.writeFileSync(packageFile, JSON.stringify(pkg));
  const result = addKind({ repoRoot: root, pins: specPins(), noun: 'queue', name: 'send-receipt', now: () => Date.UTC(2026, 9, 24) });
  assert.ok(result.created.includes('be/src/modules/platform/jobs/jobs.module.ts'));
  assert.match(fs.readFileSync(path.join(root, 'be/src/modules/platform/jobs/index.ts'), 'utf8'), /^export \{ InjectQueueOutbox \} from "\.\/jobs\.decorators"$/m);
  assert.doesNotMatch(fs.readFileSync(path.join(root, 'be/src/modules/platform/jobs/index.ts'), 'utf8'), /FencedProcessor|JOB_PRUNE/, 'what no job uses yet is not handed on');
  assert.equal(result.created.some(file => file.startsWith('be/src/modules/platform/queue/')), false, 'the queue is the package, never a copy');
  assert.deepEqual(result.created.filter(file => file.startsWith('db/')), ['db/migrations/core/20261024000000_jobs.sql', 'db/migrations/core/20261024000001_jobs-retry.sql', 'db/migrations/core/20261024000002_jobs-not-now.sql', 'db/migrations/core/20261024000003_jobs-nobody.sql', 'db/migrations/core/20261024000004_jobs-receipt.sql'], 'each migration of the package, in its order');
  assert.match(fs.readFileSync(path.join(root, 'be/src/modules/queues/send-receipt/send-receipt.contracts.ts'), 'utf8'), /export const SEND_RECEIPT_JOB: JobDefinition<SendReceiptPayload> = defineJob<SendReceiptPayload>/);
  assert.match(fs.readFileSync(path.join(root, 'be/src/modules/queues/send-receipt/send-receipt.queue.ts'), 'utf8'), /dedupeKey: SEND_RECEIPT_JOB\.onceKey\(payload\)/);
  assert.equal(result.created.some(file => file.endsWith('.entity.ts')), false, 'the outbox schema is SQL, never a TypeORM entity');
  assert.equal(result.created.some(file => file.startsWith('supabase/') || /pgmq/.test(file)), false);
  // The generated queue compiles: the declared Redis, the package at its pin (a client the app holds stays), the tokens the glue names.
  assert.ok(result.created.includes('hfs.json') && result.created.includes('package.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')).sides.be.backing, ['redis']);
  const dependencies = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies;
  assert.equal(dependencies.ioredis, '5.0.0');
  assert.equal(dependencies['@starci/jobs'], specPins()['@starci/jobs']!.version, 'exactly the pin of the harness');
  assert.equal(dependencies.bullmq, undefined);
  const logging = fs.readFileSync(path.join(root, 'be', 'src', 'modules', 'platform', 'logging', 'index.ts'), 'utf8');
  assert.match(logging, /export \{ CORRELATION_RUNNER, InjectLogger, LOGGER \} from "\.\/logging\.decorators"/);
  const retention = path.join(root, 'be/src/modules/platform/jobs/jobs.config.ts');
  assert.match(fs.readFileSync(retention, 'utf8'), /"receipts": .*doneDays: 12/);
  // Adding the first queue scaffolds the dedicated worker app when none is declared yet.
  assert.ok(result.created.includes('be/apps/worker/src/main.ts'));
  assert.ok(result.created.includes('be/apps/worker/src/app.module.ts'));
  assert.ok(result.created.includes('be/apps/worker/src/worker.env.ts'));
  assert.ok(result.created.includes('be/apps/worker/src/worker.options.ts'));
  assert.ok(result.created.includes('be/apps/worker/src/compose/platform.ts'));
  assert.ok(result.created.includes('be/apps/worker/src/compose/jobs.ts'));
  assert.ok(result.created.includes('be/apps/worker/Dockerfile'));
  assert.match(fs.readFileSync(path.join(root, 'be/apps/worker/src/main.ts'), 'utf8'), /NestFactory\.createApplicationContext/);
  const hfsAfter = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8'));
  assert.ok(hfsAfter.sides.be.apps.some((app: { name: string; kind: string }) => app.name === 'worker' && app.kind === 'worker'));
  assert.ok(hfsAfter.databases.core.apps.includes('worker'));
  const again = addKind({ repoRoot: root, pins: specPins(), noun: 'queue', name: 'send-invoice', now: () => Date.UTC(2026, 9, 25) });
  assert.equal(again.created.includes('package.json'), false, 'a second queue changes no manifest');
  assert.equal(again.created.some(file => file.startsWith('db/')), false, 'and copies no second migration');
  assert.match(fs.readFileSync(retention, 'utf8'), /"receipts": .*doneDays: 12/);
});

test('add job stands on @starci/jobs without a schedule of its own, and the queues CLI exposes prune', (t) => {
  const root = fixture(t, 'shop');
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'demo', private: true, dependencies: {} }, null, 2)}\n`);
  fs.mkdirSync(path.join(root, 'be', 'apps', 'cli', 'src', 'compose'), { recursive: true });
  fs.writeFileSync(path.join(root, 'be', 'apps', 'cli', 'src', 'main.ts'), 'export {}\n');
  fs.writeFileSync(path.join(root, 'be', 'apps', 'cli', 'src', 'compose', 'platform.ts'), [
    'import { DatabaseModule } from "@modules/platform/database"',
    'export const platformModules = () => [',
    '    DatabaseModule.register({ isGlobal: true }),',
    ']',
    '',
  ].join('\n'));
  fs.mkdirSync(path.join(root, 'be', 'src', 'features', 'cli'), { recursive: true });
  fs.writeFileSync(path.join(root, 'be', 'src', 'features', 'cli', 'cli.module.ts'), [
    'import { Module } from "@nestjs/common"',
    '@Module({ imports: [] })',
    'export class CliModule {}',
    '',
  ].join('\n'));
  fs.writeFileSync(path.join(root, 'be', 'nest-cli.json'), `${JSON.stringify({ projects: { api: { type: 'application', root: 'apps/api', entryFile: 'main', sourceRoot: 'apps/api/src' } } }, null, 2)}\n`);
  const platform = path.join(root, 'be', 'src', 'modules', 'platform');
  for (const capability of ['primitives', 'composition', 'config', 'errors', 'i18n', 'ids', 'clock', 'database', 'logging']) {
    fs.mkdirSync(path.join(platform, capability), { recursive: true });
    fs.writeFileSync(path.join(platform, capability, 'index.ts'), 'export {}\n');
  }
  for (const file of ['correlation.policy.ts', 'correlation.port.ts']) fs.writeFileSync(path.join(platform, 'logging', file), 'export {}\n');
  fs.writeFileSync(path.join(platform, 'logging', 'logging.decorators.ts'), 'export const LOGGER = 1\nexport const InjectLogger = 1\nexport const CORRELATION_RUNNER = 1\nexport const InjectCorrelationRunner = 1\n');

  const result = addKind({ repoRoot: root, pins: specPins(), noun: 'job', name: 'send-receipt', now: () => Date.UTC(2026, 9, 24) });
  const deps = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies;
  assert.equal(deps['@nestjs/schedule'], undefined);
  assert.equal(deps.cron, undefined);

  const [migration = '', retry = '', notNow = '', nobody = '', receipt = ''] = ['20261024000000_jobs', '20261024000001_jobs-retry', '20261024000002_jobs-not-now', '20261024000003_jobs-nobody', '20261024000004_jobs-receipt'].map((name) => fs.readFileSync(path.join(root, `db/migrations/core/${name}.sql`), 'utf8'));
  assert.doesNotMatch(migration, /job_ticks|job_tick_claim/);
  assert.match(migration, /create or replace function shop\.job_prune_by_kind/);
  assert.match(migration, /create table shop\.queue/);
  for (const text of [migration, retry, notNow, nobody, receipt]) assert.doesNotMatch(text, /@@|\bpublic\./, 'the schema of the database, never a fixed one');
  assert.match(retry, /create or replace function shop\.job_retry/);
  assert.match(notNow, /create or replace function shop\.job_put_back/);
  assert.match(receipt, /create or replace function shop\.job_effect_keep/);
  assert.match(nobody, /create index queue_unsent_idx on shop\.queue/);
  const worker = fs.readFileSync(path.join(root, 'be/apps/worker/src/compose/platform.ts'), 'utf8');
  assert.equal(worker.split('schema: "shop"').length, 2, 'the worker names it to the jobs');
  assert.match(worker, /\.\.\.options\.jobs,/);
  const cli = fs.readFileSync(path.join(root, 'be/apps/cli/src/compose/platform.ts'), 'utf8');
  assert.match(cli, /JobsModule\.register\(\{ isGlobal: true, mode: "client", connection: entityManagerToken\("core"\), schema: "shop" \}\)/);

  const nestCli = JSON.parse(fs.readFileSync(path.join(root, 'be/nest-cli.json'), 'utf8'));
  assert.equal(nestCli.projects.worker.root, 'apps/worker');

  assert.ok(result.created.includes('be/src/features/cli/queues/subs/prune.cli.ts'));
  assert.ok(result.created.includes('be/src/features/cli/queues/subs/prune.cli.spec.ts'));
  assert.match(fs.readFileSync(path.join(root, 'be/src/features/cli/queues/queues.cli.ts'), 'utf8'), /subCommands: \[PruneCli, ResumeCli, CloseSentCli\]/);
  assert.match(fs.readFileSync(path.join(root, 'be/src/features/cli/queues/queues.module.ts'), 'utf8'), /providers: \[QueuesCli, PruneCli, ResumeCli, CloseSentCli\]/);
  // A job is followed until it ended, and a restore has its command to close what was handed over before the backup.
  assert.ok(result.created.includes('be/src/features/cli/queues/subs/close-sent.cli.ts'));
  assert.ok(result.created.includes('be/src/features/cli/queues/subs/close-sent.cli.spec.ts'));
  assert.match(migration, /function shop\.queue_follow[\s\S]*function shop\.queue_end[\s\S]*function shop\.queue_close_sent[\s\S]*function shop\.jobs_schema_version/);
  assert.deepEqual(ensureQueuesCli(root), []);
});

test('add worker scaffolds the worker app and is idempotent on repeat', (t) => {
  const root = fixture(t);
  const hfs = JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8'));
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ ...hfs, project: 'demo' }));
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ name: 'demo', private: true, dependencies: {} }, null, 2)}\n`);
  const logging = path.join(root, 'be', 'src', 'modules', 'platform', 'logging');
  fs.mkdirSync(logging, { recursive: true });
  fs.writeFileSync(path.join(logging, 'index.ts'), 'export { LOGGER } from "./logging.decorators"\n');
  const first = addKind({ repoRoot: root, pins: specPins(), noun: 'worker', name: 'worker' });
  assert.ok(first.created.includes('be/apps/worker/src/main.ts'));
  assert.ok(first.created.includes('be/apps/worker/Dockerfile'));
  // The worker is monitored from its first day: the registration, the package at its pin and the correlation id it takes.
  assert.match(fs.readFileSync(path.join(root, 'be/apps/worker/src/compose/platform.ts'), 'utf8'), /MonitorModule\.register\(\{ isGlobal: true, \.\.\.options\.monitor, correlationId: currentCorrelationId, logger: LOGGER \}\)/);
  assert.match(fs.readFileSync(path.join(root, 'be/apps/worker/src/worker.env.ts'), 'utf8'), /parseMonitorConfig\(env, \{ app: "demo" \}\)/);
  assert.equal(JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies['@starci/monitor'], specPins()['@starci/monitor']!.version);
  assert.match(fs.readFileSync(path.join(logging, 'index.ts'), 'utf8'), /export \{ currentCorrelationId \} from "\.\/correlation\.policy"/);
  const second = addKind({ repoRoot: root, pins: specPins(), noun: 'worker', name: 'worker' });
  assert.deepEqual(second.created, []);
});

test('queue retention renders safe per-kind values and rejects ambiguous windows', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'templates/be/patterns/jobs/platform/jobs.config.ts.tpl'), 'utf8');
  const rule = { completedSeconds: 90, failedSeconds: 300, doneDays: 1 };
  const config = { schema: 'starci/job-retention', default: rule, kinds: { 'audit.rollup': { ...rule, doneDays: 30 } } };
  const result = renderRetention(config, source);
  assert.match(result, /^ {4}default: .*doneDays: 1 /m);
  assert.match(result, /"audit[.]rollup": .*doneDays: 30 /);
  assert.doesNotMatch(result, /platform\.jobs\.sweep/);
  assert.match(renderRetention({ ...config, kinds: {} }, source), /^ {4}kinds: \{\},$/m);
  for (const wrong of [null, { ...config, schema: 'wrong' }, { ...config, default: {} },
    { ...config, kinds: { 'invalid:name': rule } }, { ...config, kinds: { nightly: { ...rule, doneDays: 0 } } },
    { ...config, kinds: { nightly: { ...rule, completedSeconds: 1.5 } } }]) {
    assert.throws(() => renderRetention(wrong, source));
  }
});
