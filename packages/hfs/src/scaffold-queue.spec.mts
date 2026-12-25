import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { renderRetention } from '../scaffold/add-queue.mjs';
import { addKind } from '../scaffold/add.mjs';
import { ensureQueuesCli } from '../scaffold/queues-cli.mjs';
import { skeletonOf, starterDeclaration } from '../scaffold/app.mjs';
import { refuseUntemplatedAdapter, AdapterRefusal } from '../scaffold/scaffold-gate.mjs';
import { derivePatternFileSlots } from '../scaffold/pattern-file-slots.mjs';
import { openHfs } from '../runtime/scripts/hfs/slots.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';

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
  - path: src/modules/platform/queue/queue.service.ts
    slot: stale-be-slot
# The explicit root belongs to this entry, irrespective of field order.
  - path: db/migrations/core/20261024000000_queue.sql
    root: 'app'
    slot: stale-app-slot
  - path: src/modules/platform/queue/queue.policy.ts
    slot: stale-be-slot
guidance:
  - path: an-unrelated-prose-path
`;
  const resolver = openHfs({ repoRoot: root });
  const classify = (file: string) => resolver.classifyPath(file).slot ?? null;
  const result = derivePatternFileSlots(source, classify);
  assert.deepEqual(result.problems, []);
  const derived = parseYaml(result.text);
  assert.deepEqual(derived.files.map((entry: { slot: string }) => entry.slot), ['be.platform.queue', 'app.db.migrations', 'be.platform.queue']);
  assert.deepEqual(derivePatternFileSlots(result.text, classify), result);
});

test('the starter carries the record guard and leaves the sequential primitive to the queue generator that consumes it', () => {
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

test('add queue writes the BullMQ adapter and the SQL outbox migration', (t) => {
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
  const result = addKind({ repoRoot: root, noun: 'queue', name: 'send-receipt', now: () => Date.UTC(2026, 9, 24) });
  assert.ok(result.created.includes('be/src/modules/platform/queue/bullmq-queue-transport.client.ts'));
  assert.ok(result.created.includes('be/src/modules/platform/queue/errors/queue.error.ts'));
  assert.ok(result.created.includes('be/src/modules/platform/queue/messages/queue.messages.ts'));
  assert.ok(result.created.includes('db/migrations/core/20261024000000_queue-outbox.sql'));
  assert.equal(result.created.some(file => file.endsWith('.entity.ts')), false, 'the outbox schema is SQL, never a TypeORM entity');
  assert.equal(result.created.some(file => file.startsWith('supabase/') || /pgmq/.test(file)), false);
  // The generated queue compiles: the declared Redis, its clients at their pins (one the app holds stays), the correlation helpers.
  assert.ok(result.created.includes('hfs.json') && result.created.includes('package.json'));
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')).sides.be.backing, ['redis']);
  const dependencies = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies;
  assert.equal(dependencies.ioredis, '5.0.0');
  assert.match(String(dependencies.bullmq), /^\d+\.\d+\.\d+$/);
  const logging = fs.readFileSync(path.join(root, 'be', 'src', 'modules', 'platform', 'logging', 'index.ts'), 'utf8');
  assert.match(logging, /export \{ CORRELATION_RUNNER, InjectCorrelationRunner, InjectLogger, LOGGER \} from "\.\/logging\.decorators"/);
  assert.match(logging, /export type \{ CorrelationRunner \} from "\.\/correlation\.port"/);
  const retention = path.join(root, 'be/src/modules/platform/queue/retention.policy.ts');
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
  // Cron schedulers are supported in BullMQ transport and contracts.
  const contracts = fs.readFileSync(path.join(root, 'be/src/modules/platform/queue/queue.contracts.ts'), 'utf8');
  assert.match(contracts, /readonly cron: string/);
  const client = fs.readFileSync(path.join(root, 'be/src/modules/platform/queue/bullmq-queue-transport.client.ts'), 'utf8');
  assert.match(client, /pattern: scheduler\.cron, tz: scheduler\.tz \?\? "UTC"/);
  const again = addKind({ repoRoot: root, noun: 'queue', name: 'send-invoice', now: () => Date.UTC(2026, 9, 25) });
  assert.equal(again.created.includes('package.json'), false, 'a second queue changes no manifest');
});

test('add job installs JobPruneService without @nestjs/schedule or job_ticks, and queues CLI exposes prune', (t) => {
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

  const result = addKind({ repoRoot: root, noun: 'job', name: 'send-receipt', now: () => Date.UTC(2026, 9, 24) });
  assert.ok(result.created.includes('be/src/modules/platform/jobs/job-prune.service.ts'));
  assert.ok(result.created.includes('be/src/modules/platform/jobs/job-prune.service.spec.ts'));
  assert.equal(fs.existsSync(path.join(root, 'be/src/modules/platform/jobs/job-tick.service.ts')), false);
  assert.equal(fs.existsSync(path.join(root, 'be/src/modules/platform/jobs/job-ticks.contracts.ts')), false);
  const deps = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).dependencies;
  assert.equal(deps['@nestjs/schedule'], undefined);
  assert.equal(deps.cron, undefined);

  const jobsModule = fs.readFileSync(path.join(root, 'be/src/modules/platform/jobs/jobs.module.ts'), 'utf8');
  assert.doesNotMatch(jobsModule, /ScheduleModule|JobTickService/);
  assert.match(jobsModule, /exports: \[JOB_CLAIMS, JobPruneService, JobClosureService, ParkedJobResumeRequestsService\]/);
  const jobsIndex = fs.readFileSync(path.join(root, 'be/src/modules/platform/jobs/index.ts'), 'utf8');
  assert.match(jobsIndex, /export \{ JOBS_PRUNE_BATCH, JobPruneService \} from "\.\/job-prune\.service"/);

  const migration = fs.readFileSync(path.join(root, 'db/migrations/core/20261024000000_queue-outbox-jobs.sql'), 'utf8');
  assert.doesNotMatch(migration, /job_ticks|job_tick_claim/);
  assert.match(migration, /create function shop\.job_prune_by_kind/);
  assert.match(migration, /create function shop\.job_held_until[\s\S]*grant execute on function shop\.job_held_until/);
  assert.match(migration, /create table shop\.queue/);
  assert.doesNotMatch(migration, /@@|\bpublic\./, 'the schema of the database, never a fixed one');
  const worker = fs.readFileSync(path.join(root, 'be/apps/worker/src/compose/platform.ts'), 'utf8');
  assert.equal(worker.split('schema: "shop"').length, 3, 'the worker names it to the queue and to the jobs');
  const cli = fs.readFileSync(path.join(root, 'be/apps/cli/src/compose/platform.ts'), 'utf8');
  assert.equal(cli.split('schema: "shop"').length, 3, 'the cli names it to both');

  const nestCli = JSON.parse(fs.readFileSync(path.join(root, 'be/nest-cli.json'), 'utf8'));
  assert.equal(nestCli.projects.worker.root, 'apps/worker');

  assert.ok(result.created.includes('be/src/features/cli/queues/subs/prune.cli.ts'));
  assert.ok(result.created.includes('be/src/features/cli/queues/subs/prune.cli.spec.ts'));
  assert.match(fs.readFileSync(path.join(root, 'be/src/features/cli/queues/queues.cli.ts'), 'utf8'), /subCommands: \[PruneCli, ResumeCli, CloseSentCli\]/);
  assert.match(fs.readFileSync(path.join(root, 'be/src/features/cli/queues/queues.module.ts'), 'utf8'), /providers: \[QueuesCli, PruneCli, ResumeCli, CloseSentCli\]/);
  // A job is followed until it ended, and a restore has its command to close what was handed over before the backup.
  assert.ok(result.created.includes('be/src/modules/platform/jobs/job-closure.service.ts'));
  assert.ok(result.created.includes('be/src/modules/platform/jobs/job-closure.service.spec.ts'));
  assert.ok(result.created.includes('be/src/features/cli/queues/subs/close-sent.cli.ts'));
  assert.ok(result.created.includes('be/src/features/cli/queues/subs/close-sent.cli.spec.ts'));
  assert.match(jobsIndex, /export \{ JobClosureService \} from "\.\/job-closure\.service"/);
  assert.match(migration, /create function shop\.queue_follow[\s\S]*create function shop\.queue_end[\s\S]*create function shop\.queue_close_sent[\s\S]*create function shop\.job_row_over/);
  assert.deepEqual(ensureQueuesCli(root), []);
});

test('add worker scaffolds the worker app and is idempotent on repeat', (t) => {
  const root = fixture(t);
  const first = addKind({ repoRoot: root, noun: 'worker', name: 'worker' });
  assert.ok(first.created.includes('be/apps/worker/src/main.ts'));
  assert.ok(first.created.includes('be/apps/worker/Dockerfile'));
  const second = addKind({ repoRoot: root, noun: 'worker', name: 'worker' });
  assert.deepEqual(second.created, []);
});

test('queue retention renders safe per-kind values and rejects ambiguous windows', () => {
  const source = fs.readFileSync(path.join(process.cwd(), 'templates/be/patterns/queues/platform/retention.policy.ts.tpl'), 'utf8');
  const rule = { completedSeconds: 90, failedSeconds: 300, doneDays: 1 };
  const config = { schema: 'starci/job-retention', default: rule, kinds: { 'audit.rollup': { ...rule, doneDays: 30 } } };
  const result = renderRetention(config, source);
  assert.match(result, /const standard: JobRetention = .*doneDays: 1 /);
  assert.match(result, /"audit[.]rollup": .*doneDays: 30 /);
  assert.doesNotMatch(result, /const maintenance/);
  for (const wrong of [null, { ...config, schema: 'wrong' }, { ...config, default: {} },
    { ...config, kinds: { 'invalid:name': rule } }, { ...config, kinds: { nightly: { ...rule, doneDays: 0 } } },
    { ...config, kinds: { nightly: { ...rule, completedSeconds: 1.5 } } }]) {
    assert.throws(() => renderRetention(wrong, source));
  }
});
