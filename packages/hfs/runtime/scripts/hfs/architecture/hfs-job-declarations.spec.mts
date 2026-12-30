// proves: BE_JOB_NEXT_DECLARED BE_JOB_PROGRESS_SHAPE
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const tsconfig = JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, experimentalDecorators: true, types: [], paths: { '@modules/*': ['./src/modules/*'] } },
  include: ['src/**/*', 'apps/**/*'],
});
const PACKAGE = `export interface JobProgressTopic { readonly principalId: string; readonly root: string }
export interface JobDefinition<P extends object> { readonly name: string; readonly next: readonly string[]; guard?(payload: unknown): payload is P; readonly progress?: { topic(payload: P): JobProgressTopic } | undefined }
export declare const defineJob: <P extends object>(definition: any) => JobDefinition<P>
export interface JobFollowRequest { readonly caller: object; readonly principalId: string; readonly roots: readonly string[] }
export interface JobFollow { assertMayFollow(request: JobFollowRequest): Promise<void>; follow(request: JobFollowRequest): Promise<unknown> }
`;
const DOOR = 'src/features/realtime/job-progress/transport/sse/job-progress.controller.ts';
const JOBS = 'src/modules/queues/search/search.jobs.ts';
const QUEUE = 'src/modules/queues/search/other.jobs.ts';
const DOMAIN = 'src/modules/domain/order/placing.service.ts';
const GUARD = 'src/modules/domain/job-follow/job-follow.guard.ts';
const MARK = 'src/modules/domain/job-follow/job-follow.decorators.ts';
const APP = 'apps/core/src/app.module.ts';

const BASE: FileMap = {
  'tsconfig.json': tsconfig,
  '../node_modules/@starci/jobs/package.json': JSON.stringify({ name: '@starci/jobs', types: 'index.d.ts' }),
  '../node_modules/@starci/jobs/index.d.ts': PACKAGE,
  '../node_modules/@nestjs/core/package.json': JSON.stringify({ name: '@nestjs/core', types: 'index.d.ts' }),
  '../node_modules/@nestjs/core/index.d.ts': 'export declare const APP_GUARD: string\n',
  'src/modules/platform/jobs-reexport/index.ts': 'export { defineJob, type JobProgressTopic, type JobFollow } from "@starci/jobs"\nexport { defineJob as makeJob } from "@starci/jobs"\n',
};

const judge = (t: Parameters<typeof archFixture>[0], files: FileMap, rule: string) =>
  findings(runArch(archFixture(t, { files: { ...BASE, ...files }, declaration: { patterns: ['fenced-job', 'queue', 'realtime'] } })), rule);

// ---- next ----

const SEARCH = `import { defineJob } from "@starci/jobs"
export enum SearchJob { Run = "search.run", Facts = "search.facts" }
export const FACTS_JOB = defineJob({ name: SearchJob.Facts, next: [] })
export const RUN_JOB = defineJob({ name: SearchJob.Run, next: [SearchJob.Facts] })
`;
const declare = (next: string, head = 'import { defineJob } from "@starci/jobs"') => `${head}
import { SearchJob } from "./search.jobs"
export const OTHER_JOB = defineJob({ name: "search.other", next: ${next} })
`;
const nextKinds = (items: { message: string }[]) => items.map((item) => /array literal/.test(item.message) ? 'shape' : /statically readable/.test(item.message) ? 'literal' : /no `defineJob`/.test(item.message) ? 'unknown' : item.message);
const NEXT = 'BE_JOB_NEXT_DECLARED';

for (const next of ['[SearchJob.Facts]', '[SearchJob.Run, SearchJob.Facts]', '[]', '["search.facts"]', '["search.other"]']) {
  test(`${NEXT} accepts: next ${next}`, (t) => assert.deepEqual(judge(t, { [JOBS]: SEARCH, [QUEUE]: declare(next) }, NEXT), []));
}

test(`${NEXT} accepts a list outside the queues slot: nothing there is judged`, (t) =>
  assert.deepEqual(judge(t, { [JOBS]: SEARCH, [DOMAIN]: declare('["search.nothing"]').replace('./search.jobs', '@modules/queues/search/search.jobs') }, NEXT), []));

const refusedNext: [string, string, string][] = [
  ['an undeclared name', declare('["search.nothing"]'), 'unknown'],
  ['one undeclared name of two', declare('[SearchJob.Facts, "search.gone"]'), 'unknown'],
  ['a variable list', declare('LIST', 'import { defineJob } from "@starci/jobs"\nconst LIST: string[] = []'), 'shape'],
  ['a spread entry', declare('[...[SearchJob.Facts]]'), 'shape'],
  ['a computed name', declare('[("search." + "facts") as string]'), 'literal'],
  ['defineJob reached through a re-export', declare('["search.nothing"]', 'import { defineJob } from "@modules/platform/jobs-reexport"'), 'unknown'],
  ['an aliased defineJob', declare('["search.nothing"]', 'import { defineJob as declareJob } from "@starci/jobs"').replace('= defineJob(', '= declareJob('), 'unknown'],
];
const renamed = (code: string) => code.replace('= defineJob(', '= makeJob(').replace('= defineJob<', '= makeJob<');
refusedNext.push(['defineJob reached through a renaming barrel', renamed(declare('["search.nothing"]', 'import { makeJob } from "@modules/platform/jobs-reexport"')), 'unknown']);
for (const [name, code, kind] of refusedNext) {
  test(`${NEXT} refuses: ${name}`, (t) => assert.deepEqual(nextKinds(judge(t, { [JOBS]: SEARCH, [QUEUE]: code }, NEXT)), [kind]));
}

// ---- progress ----

const PROGRESS = 'BE_JOB_PROGRESS_SHAPE';
const job = (progress: string, head = 'import { defineJob, type JobProgressTopic } from "@starci/jobs"') => `${head}
const topic = (payload: { id: string }): JobProgressTopic => ({ principalId: payload.id, root: payload.id })
export const JOB = defineJob<{ id: string }>({ name: "search.view", next: []${progress} })
export const KEPT = topic
`;
const WITH = ', progress: { topic }';
const GUARDED: FileMap = {
  [MARK]: 'export const FollowsJobs = (target: object): void => void target\n',
  [GUARD]: `import type { JobFollow } from "@starci/jobs"
export class JobFollowGuard {
  constructor(private readonly jobs: JobFollow) {}
  canActivate(): Promise<void> { return this.jobs.assertMayFollow({ caller: {}, principalId: "p", roots: [] }) }
}
`,
  [APP]: 'import { APP_GUARD } from "@nestjs/core"\nimport { JobFollowGuard } from "../../../src/modules/domain/job-follow/job-follow.guard"\nexport const providers = [{ provide: APP_GUARD, useClass: JobFollowGuard }]\n',
};
const door = `import { FollowsJobs } from "../../../../../modules/domain/job-follow/job-follow.decorators"
@FollowsJobs
export class JobProgressController {}
`;
const plain = 'export class JobProgressController {}\n';
const SOUND: FileMap = { ...GUARDED, [QUEUE]: job(WITH), [DOOR]: door };
const progressKinds = (items: { path?: string | null | undefined; message: string }[]) => items.map((item) => `${item.path} ${
  /no job-progress door/.test(item.message) ? 'noDoor' : /nothing to follow/.test(item.message) ? 'noProgress' : /no access guard/.test(item.message) ? 'noGuard'
    : /follows jobs outside/.test(item.message) ? 'followElsewhere' : /JobProgressTopic/.test(item.message) ? 'topic' : item.message}`).sort();
const progress = (t: Parameters<typeof archFixture>[0], files: FileMap) => progressKinds(judge(t, files, PROGRESS));

const cases: [string, FileMap, string[]][] = [
  ['a job with progress behind its guarded door', SOUND, []],
  ['a job without progress and no door', { [QUEUE]: job('') }, []],
  ['progress: undefined and no door', { [QUEUE]: job(', progress: undefined') }, []],
  ['a principal-first topic of the package through a re-export', { ...SOUND, [QUEUE]: job(WITH, 'import { defineJob, type JobProgressTopic } from "@modules/platform/jobs-reexport"') }, []],
  ['a guard provided by useExisting', { ...SOUND, [APP]: (GUARDED[APP] as string).replace('useClass', 'useExisting') }, []],
  ['a job with progress and no door', { [QUEUE]: job(WITH) }, [`${QUEUE} noDoor`]],
  ['a door in another folder is no door', { ...GUARDED, [QUEUE]: job(WITH), 'src/features/realtime/job-progress/job-progress.controller.ts': plain }, [`${QUEUE} noDoor`]],
  ['a topic that declares no JobProgressTopic', { ...SOUND, [QUEUE]: job(', progress: { topic: (payload: { id: string }) => ({ principalId: payload.id, root: payload.id }) }') }, [`${QUEUE} topic`]],
  ['a progress with no topic', { ...SOUND, [QUEUE]: job(', progress: {}') }, [`${QUEUE} topic`]],
  ['a door with nothing to follow', { ...SOUND, [QUEUE]: job('') }, [`${DOOR} noProgress`]],
  ['a door with no registered guard', { ...SOUND, [APP]: 'export const providers = []\n' }, [`${DOOR} noGuard`, `${GUARD} followElsewhere`]],
  ['a guard that asks nothing', { ...SOUND, [GUARD]: 'export class JobFollowGuard {}\n' }, [`${DOOR} noGuard`]],
  ['a door without the mark of the guard', { ...SOUND, [DOOR]: plain }, [`${DOOR} noGuard`]],
  ['a guard that follows as well as asks', { ...SOUND, [GUARD]: (GUARDED[GUARD] as string).replace('return this.jobs.assertMayFollow(', 'void this.jobs.assertMayFollow({ caller: {}, principalId: "p", roots: [] }); return this.jobs.follow(') }, [`${GUARD} followElsewhere`]],
  ['another door follows jobs', { ...SOUND, 'src/features/realtime/orders/transport/sse/orders.controller.ts': 'import type { JobFollow } from "@modules/platform/jobs-reexport"\nexport class OrdersController { constructor(private readonly jobs: JobFollow) {}\n stream() { return this.jobs.follow({ caller: {}, principalId: "p", roots: [] }) } }\n' }, ['src/features/realtime/orders/transport/sse/orders.controller.ts followElsewhere']],
];
cases.push(['a topic through a renaming barrel', { ...SOUND, [QUEUE]: renamed(job(', progress: {}', 'import { makeJob } from "@modules/platform/jobs-reexport"\nimport type { JobProgressTopic } from "@starci/jobs"')) }, [`${QUEUE} topic`]]);
for (const [name, files, expected] of cases) {
  test(`${PROGRESS}: ${name}`, (t) => assert.deepEqual(progress(t, files), expected));
}
