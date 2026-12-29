// hfs-add-queue.spec.mts - `starci app add queue|job` in an app (R212): the queue is the BullMQ adapter
// on the declared Redis, so the verb writes its trees with a Supabase migration in place of the TypeORM schema files, declares
// redis in sides.be.backing with @starci/jobs, and renders the one persisted Redis into every docker-swarm environment of the
// stack while keeping the owner's comments. The scaffolded app judged after the verb gains only the scenario proofs it owes.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { scaffoldApp } from '../scaffold/app.mjs';
import { addKind } from '../scaffold/add.mjs';
import { addNounSides } from '../runtime/scripts/hfs/side-gate.mjs';
import { refuseUntemplatedAdapter, AdapterRefusal } from '../scaffold/scaffold-gate.mjs';
import { YamlBlockEdit } from '../scaffold/yaml-block-edit.mjs';
import { specPins } from './helpers/spec-pins.mjs';

type CodedError = Error & { code?: string };
const SCAFFOLDED = Date.parse('2026-10-25T00:00:00Z');
const lockedOk = (root: string) => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true as const };
};

function liteApp(t: TestContext) {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-add-queue-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  const { root } = scaffoldApp({
    name: 'demo', into, harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), presets: bundledPresets(), lock: lockedOk, initGit: init,
    now: () => new Date(SCAFFOLDED),
  });
  return root;
}

const read = (root: string, file: string) => fs.readFileSync(path.join(root, ...file.split('/')), 'utf8');
const yamlOf = (root: string, file: string) => parseYaml(read(root, file));

function withWorkerService(root: string): string {
  const production = '.starcistacks/prod/app/infra/swarm/stack.yaml';
  const worker = '  worker:\n    image: "demo/worker:v0.0.0@sha256:0000000000000000000000000000000000000000000000000000000000000000"\n    networks: [app]\n';
  fs.writeFileSync(path.join(root, ...production.split('/')), read(root, production).replace(/\nnetworks:\n/, `\n${worker}networks:\n`));
  return production;
}

test('add queue on a Redis an earlier capability declared still adds @starci/jobs and renders the Redis the stack lacks', (t) => {
  const root = liteApp(t);
  withWorkerService(root);
  const declaration = JSON.parse(read(root, 'hfs.json'));
  declaration.sides.be.backing = ['redis'];
  fs.writeFileSync(path.join(root, 'hfs.json'), `${JSON.stringify(declaration, null, 2)}\n`);
  const pkg = JSON.parse(read(root, 'package.json'));
  pkg.dependencies = { ...pkg.dependencies, ioredis: '5.4.1' };
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`);

  addKind({ repoRoot: root, pins: specPins(), noun: 'queue', name: 'receipt', options: { noTypes: true }, now: () => SCAFFOLDED + 60_000 });

  const after = JSON.parse(read(root, 'package.json'));
  assert.equal(after.dependencies['@starci/jobs'], specPins()['@starci/jobs']!.version, 'the queue stands on the package, so it is pinned although redis was declared');
  assert.equal(after.dependencies.bullmq, undefined, 'BullMQ is a dependency of the package, never of the app');
  assert.equal(after.dependencies.ioredis, '5.4.1');
  assert.deepEqual(JSON.parse(read(root, 'hfs.json')).sides.be.backing, ['redis']);
  assert.equal(yamlOf(root, '.starcistacks/application-stacks.yaml').components.redis.role, 'stateful');
  assert.match(yamlOf(root, '.starcistacks/prod/app/infra/swarm/stack.yaml').services.redis.command.join(' '), /--appendonly yes/);
});

test('add queue wires the worker service that runs the queue while leaving api outbox-only', (t) => {
  const root = liteApp(t);
  const declaration = JSON.parse(read(root, 'hfs.json'));
  declaration.sides.be.apps.push({ name: 'worker', kind: 'worker' });
  fs.writeFileSync(path.join(root, 'hfs.json'), `${JSON.stringify(declaration, null, 2)}\n`);
  const production = withWorkerService(root);

  addKind({ repoRoot: root, pins: specPins(), noun: 'queue', name: 'receipt', options: { noTypes: true }, now: () => SCAFFOLDED + 60_000 });

  const stack = yamlOf(root, production);
  assert.deepEqual(stack.services.worker.networks, ['app', 'backing'], 'worker joins the internal backing network');
  assert.equal(stack.services.worker.environment.QUEUE_REDIS_HOST, 'redis');
  assert.equal(stack.services.worker.environment.QUEUE_REDIS_PASSWORD_FILE, '/run/secrets/redis-password');
  assert.deepEqual(stack.services.worker.secrets.at(-1), { source: 'redis-password', target: 'redis-password' });
  assert.deepEqual(stack.services.api.networks, ['app'], 'api stays outbox-only and does not join backing for queue Redis');
  assert.equal(stack.services.api.environment?.QUEUE_REDIS_HOST, undefined);
  const grants = yamlOf(root, '.starcistacks/application-stacks.yaml').environments['prod/app'].deploy.secrets.grants;
  assert.deepEqual(grants.find((grant: { service: string }) => grant.service === 'worker'), { service: 'worker', from: [{ member: 'redis-password' }] });
  assert.equal(grants.find((grant: { service: string }) => grant.service === 'api').from.some((entry: { member: string }) => entry.member === 'redis-password'), false);
  const dev = yamlOf(root, '.starcistacks/application-stacks.yaml').environments['dev/app'];
  assert.equal(dev.local.ports.redis, 56379, 'the dev environment runs the declared Redis on its own loopback port');
  assert.ok(dev.local.services.some((service: { name: string }) => service.name === 'redis'));
  assert.equal(dev.local.processes.find((run: { name: string }) => run.name === 'api').env?.QUEUE_REDIS_PORT, undefined);
  assert.equal(yamlOf(root, '.starcistacks/dev/app/infra/compose/compose.yaml').services.redis.ports[0], '127.0.0.1:${STACK_PORT_REDIS}:6379');
  assert.equal(yamlOf(root, '.starcistacks/dev/app/infra/compose/compose.yaml').volumes['redis-data'] !== undefined, true);
});

test('add queue refuses a stack with no service of a worker app before writing anything', (t) => {
  const root = liteApp(t);
  const hfs = read(root, 'hfs.json');
  assert.throws(() => addKind({ repoRoot: root, pins: specPins(), noun: 'queue', name: 'receipt', options: { noTypes: true }, now: () => SCAFFOLDED + 60_000 }),
    (error: CodedError) => error.code === 'HFS_ADD_STACK_SHAPE' && /prod\/app\/infra\/swarm\/stack\.yaml has no service of a back-end worker app \(worker\)/.test(error.message));
  assert.equal(read(root, 'hfs.json'), hfs);
});

test('add queue refuses an app that still carries a queue platform of its own before writing anything', (t) => {
  const root = liteApp(t);
  withWorkerService(root);
  const own = path.join(root, 'be', 'src', 'modules', 'platform', 'queue');
  fs.mkdirSync(own, { recursive: true });
  fs.writeFileSync(path.join(own, 'index.ts'), 'export {}\n');
  const [hfs, pkg] = [read(root, 'hfs.json'), read(root, 'package.json')];
  for (const noun of ['queue', 'job']) {
    assert.throws(() => addKind({ repoRoot: root, pins: specPins(), noun, name: 'receipt', options: { noTypes: true }, now: () => SCAFFOLDED + 60_000 }),
      (error: CodedError) => error.code === 'HFS_ADD_JOBS_OWN_PLATFORM' && /Adopt the package first/.test(error.message));
  }
  assert.deepEqual([read(root, 'hfs.json'), read(root, 'package.json')], [hfs, pkg]);
  assert.equal(fs.existsSync(path.join(root, 'be', 'src', 'modules', 'queues')), false);
});

test('the adapter gate refuses only the adapted topics the package carries no templates for', () => {
  const topics = [{ id: 'queues', doc: { adapter: {} } }, { id: 'jobs', doc: { adapter: {} } }, { id: 'saga', doc: { adapter: {} } }];
  assert.throws(() => refuseUntemplatedAdapter({ topics, command: 'add saga', templated: ['jobs', 'queues'] }),
    (error: CodedError) => error instanceof AdapterRefusal && /no templates for saga;/.test(error.message));
  assert.doesNotThrow(() => refuseUntemplatedAdapter({ topics: topics.slice(0, 2), command: 'add job', templated: ['jobs', 'queues'] }));
});

/** The nouns a finding or a failure code tells an author to hand to `starci app add`. */
const nounsNamedByFindings = (): string[] => {
  const runtime = path.resolve(import.meta.dirname, '..', 'runtime');
  const rules = path.join(runtime, 'scripts', 'hfs', 'rules');
  const files = [path.join(runtime, 'modules', 'core', 'failure-codes.yaml'), ...fs.readdirSync(rules).filter((name) => name.endsWith('.mts')).map((name) => path.join(rules, name))];
  return [...new Set(files.flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/`?starci app add ([a-z]+)/g)].map((match) => match[1]!)))];
};

test('no finding sends an author to a noun `starci app add` refuses for want of templates', (t) => {
  const root = liteApp(t);
  const options = { service: 'DemoService=@modules/domain/demo', connection: 'core', event: 'demo-paid', from: 'demo', owner: 'demo', failed: 'demo-failed', done: 'demo-done' };
  const refused = (noun: string): boolean => {
    if (addNounSides(noun).length === 0) return true;
    try { addKind({ repoRoot: root, pins: specPins(), noun, name: 'probe', options, now: () => SCAFFOLDED + 60_000 }); } catch (error) { return error instanceof AdapterRefusal; }
    return false;
  };
  assert.equal(refused('realtime'), true, 'the probe sees a refused noun');
  assert.deepEqual(nounsNamedByFindings().filter(refused), []);
});

test('a stack edit that does not reproduce the expected document refuses before writing', () => {
  const text = '# owner note\nservices:\n  api:\n    networks: [app]\n';
  const edit = new YamlBlockEdit(text, 'stack.yaml');
  edit.extendFlow(['services', 'api', 'networks'], 'backing');
  assert.throws(() => edit.text(), (error: CodedError) => error.code === 'HFS_ADD_STACK_SHAPE');
  edit.value.services.api.networks.push('backing');
  assert.equal(edit.text(), '# owner note\nservices:\n  api:\n    networks: [app, backing]\n');
  assert.throws(() => new YamlBlockEdit(text, 'stack.yaml').append(['volumes'], 'data: {}\n'), (error: CodedError) => error.code === 'HFS_ADD_STACK_SHAPE');
  const grants = new YamlBlockEdit('grants:\n  - service: web\n    from: []\n  - service: api\n    from:\n      - member: a\n', 'g.yaml');
  grants.append(['grants', { item: 'service', is: 'api' }, 'from'], '- member: b\n');
  grants.value.grants[1].from.push({ member: 'b' });
  assert.equal(grants.text(), 'grants:\n  - service: web\n    from: []\n  - service: api\n    from:\n      - member: a\n      - member: b\n');
});

test('add job lays the glue of @starci/jobs, scaffolds the worker app and the cli queues group, and copies no platform', (t) => {
  const root = liteApp(t);
  withWorkerService(root);
  addKind({ repoRoot: root, pins: specPins(), noun: 'cli', name: 'migrate', now: () => SCAFFOLDED + 30_000 });

  addKind({ repoRoot: root, pins: specPins(), noun: 'job', name: 'digest', options: { noTypes: true }, now: () => SCAFFOLDED + 60_000 });

  const jobs = 'be/src/modules/platform/jobs';
  assert.deepEqual(fs.readdirSync(path.join(root, ...jobs.split('/')), { recursive: true }).map((file) => String(file).replaceAll('\\', '/')).sort(),
    ['index.ts', 'job-operations.decorators.ts', 'job-work.decorators.ts', 'jobs.config.ts', 'jobs.decorators.ts', 'jobs.module-definition.ts', 'jobs.module.ts', 'jobs.options.ts'], 'the glue, and no part of the machinery');
  assert.equal(fs.existsSync(path.join(root, 'be/src/modules/platform/queue')), false);
  assert.match(read(root, `${jobs}/jobs.module.ts`), /PackageJobsModule\.register\(\{ \.\.\.settings, host: HOST, retention: JOB_RETENTION, isGlobal: false \}\)/);
  const migrations = fs.readdirSync(path.join(root, 'db', 'migrations', 'core')).filter((file) => file.endsWith('.sql'));
  assert.ok(migrations.some((file) => /create or replace function public\.job_prune_by_kind/.test(read(root, `db/migrations/core/${file}`))), 'the jobs migration carries job_prune_by_kind');
  assert.ok(migrations.some((file) => /create or replace function public\.job_park[\s\S]*create or replace function public\.job_resume/.test(read(root, `db/migrations/core/${file}`))), 'the jobs migration carries the park and the resume');
  assert.equal(migrations.some((file) => /job_tick_claim|job_ticks/.test(read(root, `db/migrations/core/${file}`))), false, 'the jobs migration carries no job_tick_claim');
  const after = JSON.parse(read(root, 'package.json'));
  assert.equal(after.dependencies['@nestjs/schedule'], undefined);
  assert.equal(after.dependencies.cron, undefined);
  assert.ok(fs.existsSync(path.join(root, 'be/apps/worker/src/main.ts')), 'worker app entrypoint is scaffolded');
  assert.ok(fs.existsSync(path.join(root, 'be/apps/worker/Dockerfile')), 'worker Dockerfile is scaffolded');
  const hfsAfter = JSON.parse(read(root, 'hfs.json'));
  assert.ok(hfsAfter.sides.be.apps.some((app: { name: string; kind: string }) => app.name === 'worker' && app.kind === 'worker'));
  assert.match(read(root, 'be/src/features/cli/queues/subs/prune.cli.ts'), /@SubCommand\(\{ name: "prune"/);
  assert.match(read(root, 'be/src/features/cli/queues/queues.cli.ts'), /subCommands: \[PruneCli, ResumeCli, CloseSentCli\]/);
  // The step after a database restore has its command.
  assert.match(read(root, 'be/src/features/cli/queues/subs/close-sent.cli.ts'), /@SubCommand\(\{ name: "close-sent"/);
  assert.ok(fs.existsSync(path.join(root, 'be/src/features/cli/queues/subs/close-sent.cli.spec.ts')));
  const copies = migrations.filter((file) => read(root, `db/migrations/core/${file}`).includes('create or replace function public.jobs_schema_version(')).sort();
  assert.deepEqual(copies.map((file) => file.slice('00000000000000_'.length)), ['jobs.sql', 'jobs-retry.sql', 'jobs-not-now.sql', 'jobs-nobody.sql', 'jobs-receipt.sql'], 'one copy of each migration of the package, in its order');
});
