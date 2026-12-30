// queues-cli.spec.mts - `cli queues resume [--job <id>]` of an app (contexts/code/be/jobs/hand-back.yaml): rendered once the app has both its cli app
// and its jobs platform, whichever `add` comes second, with the cli app's platform group composing the outbox writer and the jobs
// capability's resume requests; an existing group is never overwritten, and a cli tree the renderer cannot read is refused.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { bundledPresets } from '../managed/index.mjs';
import { scaffoldApp } from '../scaffold/app.mjs';
import { addKind } from '../scaffold/add.mjs';
import { CLOSED_JOBS_ITEMS, ensureQueuesCli } from '../scaffold/queues-cli.mjs';
import { specPins } from './helpers/spec-pins.mjs';

type CodedError = Error & { code?: string };
const SCAFFOLDED = Date.parse('2026-11-04T00:00:00Z');
const PLATFORM = 'be/apps/cli/src/compose/platform.ts';
const CLI_MODULE = 'be/src/features/cli/cli.module.ts';

function liteApp(t: TestContext): string {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-queues-cli-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  const { root } = scaffoldApp({
    name: 'demo', into, harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), presets: bundledPresets(),
    lock: (dir: string) => { fs.writeFileSync(path.join(dir, 'package-lock.json'), '{}\n'); return { ok: true as const }; }, initGit: init,
    now: () => new Date(SCAFFOLDED),
  });
  const production = '.starcistacks/prod/app/infra/swarm/stack.yaml';
  const worker = '  worker:\n    image: "demo/worker:v0.0.0@sha256:0000000000000000000000000000000000000000000000000000000000000000"\n    networks: [app]\n';
  fs.writeFileSync(path.join(root, ...production.split('/')), read(root, production).replace(/\nnetworks:\n/, `\n${worker}networks:\n`));
  return root;
}

const read = (root: string, relative: string): string => fs.readFileSync(path.join(root, ...relative.split('/')), 'utf8');
const addCli = (root: string) => addKind({ repoRoot: root, pins: specPins(), noun: 'cli', name: 'migrate', now: () => SCAFFOLDED + 30_000 });
const addJob = (root: string) => {
  addKind({ repoRoot: root, pins: specPins(), noun: 'queue', name: 'receipt', options: { noTypes: true }, now: () => SCAFFOLDED + 60_000 });
  return addKind({ repoRoot: root, pins: specPins(), noun: 'job', name: 'digest', options: { noTypes: true }, now: () => SCAFFOLDED + 120_000 });
};

const assertRendered = (root: string): void => {
  assert.match(read(root, 'be/src/features/cli/queues/subs/resume.cli.ts'), /@SubCommand\(\{ name: "resume"/);
  assert.match(read(root, 'be/src/features/cli/queues/subs/resume.cli.ts'), /this\.requests\.request\(options\?\.job\)/);
  // after a restore the staff of the app have to hear of every closed job: the command says where the app names how, and fails until it does
  assert.match(read(root, 'be/src/features/cli/queues/subs/close-sent.cli.ts'), /JOBS_CONFIG_CLOSED_JOBS[\s\S]*`closedJobs`[\s\S]*closeSentInto\(process\.stdout\)/);
  assert.match(read(root, CLI_MODULE), /QueuesModule\.register\(\{\}\)/);
  const platform = read(root, PLATFORM);
  assert.match(platform, /^import \{ DatabaseModule, entityManagerToken \} from "@modules\/platform\/database"$/m);
  assert.match(platform, /^ {4}JobsModule\.register\(\{ isGlobal: true, mode: "client", connection: entityManagerToken\("core"\), schema: "public" \}\),$/m);
  assert.doesNotMatch(platform, /QueueModule/);
  assert.doesNotMatch(platform, /HTTP_ERROR_KINDS|HTTP_MESSAGES/);
};

test('add job renders the queues group into an app that has its cli app, and a second render changes nothing', (t) => {
  const root = liteApp(t);
  addCli(root);
  assert.equal(fs.existsSync(path.join(root, 'be', 'src', 'features', 'cli', 'queues')), false, 'no jobs platform yet, no group');
  const { created, notes } = addJob(root);
  assert.ok(notes?.includes(CLOSED_JOBS_ITEMS), 'the owner hears of the open place at once');
  assert.ok(created.includes('be/src/features/cli/queues/subs/resume.cli.spec.ts'));
  assert.ok(created.includes(PLATFORM));
  assertRendered(root);
  const platform = read(root, PLATFORM);
  assert.deepEqual(ensureQueuesCli(root), [], 'an existing group is the app\'s');
  assert.equal(read(root, PLATFORM), platform);
});

test('add cli renders the queues group into an app that has its jobs platform, with the cli module-definitions it composes', (t) => {
  const root = liteApp(t);
  addJob(root);
  const { created, notes } = addCli(root);
  assert.ok(notes?.includes(CLOSED_JOBS_ITEMS));
  assert.ok(created.includes('be/src/features/cli/queues/queues.cli.ts'));
  for (const file of ['be/src/features/cli/cli.module-definition.ts', 'be/src/features/cli/migrate/migrate.module-definition.ts', 'be/src/features/cli/seed/seed.module-definition.ts']) {
    assert.ok(created.includes(file), file);
  }
  assert.match(read(root, 'be/src/features/cli/seed/seed.module.ts'), /export class SeedModule extends ConfigurableModuleClass \{\}/);
  // The cli's wiring proof doubles the data source of the named database, through the token function of platform/database (`be-connection-duplicate`).
  assert.match(read(root, 'be/src/tests/fixtures/builders/cli.builder.ts'), /token: dataSourceToken\("core"\)/);
  // The runners are provided with their two injected values and exported to the cli groups that run them.
  const database = read(root, 'be/src/modules/platform/database/database.module.ts');
  assert.match(database, /\{ provide: MIGRATION_COMMAND, useValue: DB_PUSH_COMMAND \},\n {16}\{ provide: SEED_ROOT, useValue: SEED_ROOT_DEFAULT \},/);
  assert.match(database, /exports: \[[^\]]*\.\.\.managers\.map\(\(manager\) => manager\.provide\),\n {16}MigrationRunnerService,\n {16}SeedRunnerService,/);
  assertRendered(root);
});

test('add cli <group> registers the group in a cli feature root Prettier laid out one member a line', (t) => {
  const root = liteApp(t);
  addCli(root);
  const file = path.join(root, ...CLI_MODULE.split('/'));
  fs.writeFileSync(file, read(root, CLI_MODULE).replace('@Module({ imports: [MigrateModule.register({}), SeedModule.register({})] })',
    '@Module({\n    imports: [\n        MigrateModule.register({}),\n        SeedModule.register({}),\n    ],\n})'));
  addKind({ repoRoot: root, pins: specPins(), noun: 'cli', name: 'reports', options: { service: 'IdsService=@modules/platform/ids' }, now: () => SCAFFOLDED + 90_000 });
  assert.match(read(root, CLI_MODULE), /@Module\(\{ imports: \[MigrateModule\.register\(\{\}\), SeedModule\.register\(\{\}\), ReportsModule\.register\(\{\}\)\] \}\)/);
  assert.match(read(root, CLI_MODULE), /^import \{ ReportsModule \} from "\.\/reports\/reports\.module"$/m);
});

test('an app missing either half renders nothing, and a cli tree the renderer cannot read is refused', (t) => {
  const root = liteApp(t);
  assert.deepEqual(ensureQueuesCli(root), []);
  addJob(root);
  assert.deepEqual(ensureQueuesCli(root), [], 'no cli app yet');
  addCli(root);
  const group = path.join(root, 'be', 'src', 'features', 'cli', 'queues');
  const refused = (code: string) => (error: CodedError) => error.code === code;
  const retry = (edit: () => void, code: string) => {
    fs.rmSync(group, { recursive: true, force: true });
    edit();
    assert.throws(() => ensureQueuesCli(root), refused(code));
  };
  const platform = path.join(root, ...PLATFORM.split('/'));
  const cliModule = path.join(root, ...CLI_MODULE.split('/'));
  const kept = fs.readFileSync(platform, 'utf8');
  retry(() => fs.writeFileSync(platform, kept.replace('import { DatabaseModule, entityManagerToken } from "@modules/platform/database"\n', '')), 'HFS_ADD_WIRE_INVALID');
  retry(() => fs.writeFileSync(platform, 'export const platformModules = () => null\n'), 'HFS_ADD_WIRE_INVALID');
  retry(() => fs.rmSync(platform), 'HFS_ADD_WIRE_MISSING');
  fs.writeFileSync(platform, kept);
  retry(() => fs.rmSync(cliModule), 'HFS_ADD_WIRE_MISSING');
});

test('a platform group that already composes a capability gains only what it lacks', (t) => {
  const root = liteApp(t);
  addJob(root);
  addCli(root);
  const group = path.join(root, 'be', 'src', 'features', 'cli', 'queues');
  fs.rmSync(group, { recursive: true, force: true });
  ensureQueuesCli(root);
  const platform = read(root, PLATFORM);
  assert.equal(platform.split('JobsModule.register(').length, 2);
  assert.equal(platform.split('import { JobsModule }').length, 2);
});
