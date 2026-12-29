// job-progress-scaffold.spec.mts - `starci app add job-progress`: the one job door of an app and what the api app registers beside it.
// Without the error kinds of @starci/jobs a refused follower is answered 500 and not 403.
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
import { specPins } from './helpers/spec-pins.mjs';

const SCAFFOLDED = Date.parse('2026-10-25T00:00:00Z');
const PLATFORM = 'be/apps/api/src/compose/platform.ts';
const APP = 'be/apps/api/src/app.module.ts';
const read = (root: string, file: string): string => fs.readFileSync(path.join(root, ...file.split('/')), 'utf8').replace(/\r\n/g, '\n');
const write = (root: string, file: string, text: string): void => fs.writeFileSync(path.join(root, ...file.split('/')), text);

function appWithJobs(t: TestContext, { registered = true } = {}): string {
  const into = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-job-progress-'));
  t.after(() => fs.rmSync(into, { recursive: true, force: true }));
  const { root } = scaffoldApp({
    name: 'demo', into, harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), presets: bundledPresets(), initGit: init, now: () => new Date(SCAFFOLDED),
    lock: (app: string) => { fs.writeFileSync(path.join(app, 'package-lock.json'), '{}\n'); return { ok: true as const }; },
  });
  // the worker service of the deployable stack, which `add job` wires to Redis
  const stack = '.starcistacks/prod/app/infra/swarm/stack.yaml';
  const worker = '  worker:\n    image: "demo/worker:v0.0.0@sha256:0000000000000000000000000000000000000000000000000000000000000000"\n    networks: [app]\n';
  write(root, stack, read(root, stack).replace(/\nnetworks:\n/, `\n${worker}networks:\n`));
  addKind({ repoRoot: root, pins: specPins(), noun: 'job', name: 'send-receipt', options: { noTypes: true }, now: () => SCAFFOLDED + 60_000 });
  if (registered) write(root, PLATFORM, read(root, PLATFORM).replace('    CqrsModule.register', '    JobsModule.register({ isGlobal: true, mode: "client" }),\n    CqrsModule.register'));
  return root;
}

const add = (root: string) => addKind({ repoRoot: root, noun: 'job-progress', name: 'job-progress', now: () => SCAFFOLDED + 120_000 });

test('add job-progress registers the JOBS and QUEUE error kinds and messages, so a refused follower is answered 403', (t) => {
  const root = appWithJobs(t);
  add(root);
  const platform = read(root, PLATFORM);
  const kinds = platform.slice(platform.indexOf('kinds: ['), platform.indexOf(']', platform.indexOf('kinds: [')));
  assert.match(kinds, /JOBS_ERROR_KINDS/);
  assert.match(kinds, /QUEUE_ERROR_KINDS/);
  assert.match(platform, /bundles: \[JOBS_MESSAGES, /);
  assert.doesNotMatch(platform, /QUEUE_MESSAGES/, '@starci/jobs exports none: its JOBS_MESSAGES holds the queue codes');
  assert.match(platform, /^import \{ [^}]*JOBS_ERROR_KINDS, QUEUE_ERROR_KINDS, JOBS_MESSAGES \} from "@modules\/platform\/jobs"$/m, 'one import per module');
  assert.match(read(root, 'be/src/modules/platform/jobs/index.ts'), /export \{ JOBS_ERROR_KINDS, JOBS_MESSAGES, QUEUE_ERROR_KINDS \} from "@starci\/jobs"/);
});

test('add job-progress names the access to the follow service and registers the guard after AuthGuard', (t) => {
  const root = appWithJobs(t);
  const result = add(root);
  assert.match(read(root, PLATFORM), /JobsModule\.register\(\{followAccess: JobFollowAccessService, |JobsModule\.register\(\{ ?followAccess: JobFollowAccessService,/);
  const app = read(root, APP);
  assert.ok(app.indexOf('useClass: JobFollowGuard') > app.indexOf('useClass: AuthGuard'), 'the guard runs after the sign-in guard');
  assert.match(read(root, 'be/apps/api/src/compose/domain.ts'), /JobFollowModule\.register\(\{ isGlobal: true \}\)/);
  assert.match(read(root, 'be/apps/api/src/compose/api.ts'), /JobProgressSseModule\.register\(\{\}\)/);
  assert.ok(result.created.includes('be/src/features/realtime/job-progress/transport/sse/job-progress.controller.ts'));
  assert.ok(JSON.parse(read(root, 'hfs.json')).sides.be.kinds.includes('realtime'));
});

test('add job-progress is refused whole where the api app composes no JobsModule', (t) => {
  const root = appWithJobs(t, { registered: false });
  const before = read(root, PLATFORM);
  assert.throws(() => add(root), { code: 'HFS_ADD_WIRE_MISSING' });
  assert.equal(read(root, PLATFORM), before);
  assert.equal(fs.existsSync(path.join(root, 'be/src/modules/domain/job-follow')), false);
});

test('add job-progress gives platform/jobs its own injector of the follow service, also where the package one was passed on', (t) => {
  const root = appWithJobs(t);
  const index = 'be/src/modules/platform/jobs/index.ts';
  write(root, index, read(root, index).replace('export { FencedProcessor, defineJob }', 'export { FencedProcessor, InjectJobFollow, defineJob }'));
  add(root);
  assert.match(read(root, index), /^export \{ FencedProcessor, defineJob \} from "@starci\/jobs"$/m);
  assert.match(read(root, index), /^export \{ InjectJobFollow \} from "\.\/jobs\.decorators"$/m);
  assert.match(read(root, index), /^export type \{ JobFollow, JobFollowAccess, JobFollowMessage, JobFollowRequest, JobProgressTopic \} from "@starci\/jobs"$/m);
  assert.match(read(root, 'be/src/modules/platform/jobs/jobs.decorators.ts'), /injector<JobFollow>\(JOB_FOLLOW\)/);
});
