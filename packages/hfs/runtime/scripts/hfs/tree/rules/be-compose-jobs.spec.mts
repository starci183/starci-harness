import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../test/helpers/hfs-arch-fixture.mjs';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_JOB_RULES } from './be-compose-jobs.mjs';

const QUEUE = 'src/features/jobs/reindex/transport/queue';
const JOBS = 'src/modules/queues/search/search.jobs.ts';
const DOOR = 'src/features/realtime/job-progress/transport/sse/job-progress.controller.ts';
const GUARD = 'src/modules/domain/job-follow/job-follow.guard.ts';
const MARK = 'src/modules/domain/job-follow/job-follow.decorators.ts';
const ROOT = 'apps/core/src/app.module.ts';
const processor = (name: string, base = 'extends FencedProcessor') => `import { FencedProcessor } from '@starci/jobs';\nexport class ${name} ${base} {}\n`;
const job = (body: string, result = 'JobProgressTopic') => `import { defineJob, type JobProgressTopic } from '@starci/jobs';
const topic = (payload: { id: string }): ${result} => ({ id: payload.id });
export const RUN = defineJob({ name: 'search.run', next: ['search.facts'], ${body} });
export const FACTS = defineJob({ name: 'search.facts', next: [] });
export const KEPT = topic;
`;
const SOUND: FileMap = {
  [`${QUEUE}/reindex.processor.ts`]: processor('ReindexProcessor'),
  [JOBS]: job('progress: { topic },'),
  [DOOR]: "import { FollowsJobs } from '@modules/domain/job-follow/job-follow.decorators';\n@FollowsJobs\nexport class JobProgressController {}\n",
  [MARK]: 'export const FollowsJobs = (target: object): void => void target;\n',
  [GUARD]: "import type { JobFollow } from '@starci/jobs';\nexport class JobFollowGuard { constructor(private readonly jobs: JobFollow) {} }\n",
  [ROOT]: "import { APP_GUARD } from '@nestjs/core';\nimport { JobFollowGuard } from '@modules/domain/job-follow/job-follow.guard';\nexport const providers = [{ provide: APP_GUARD, useClass: JobFollowGuard }];\n",
};
const judge = (t: TestContext, files: FileMap) => said(judged(t, COMPOSE_JOB_RULES, { files: { ...SOUND, ...files }, declaration: { patterns: ['fenced-job', 'queue', 'realtime'] } }));

test('a fenced processor, a declared chain and a guarded progress door are silent', (t) => {
  assert.deepEqual(judge(t, {}), []);
});

test('a processor elsewhere, under another name, without the fence or beside a second class', (t) => {
  assert.deepEqual(judge(t, {
    [`${QUEUE}/reindex.processor.ts`]: `${processor('ReindexProcessor', '')}export class Second {}\n`,
    [`${QUEUE}/other.processor.ts`]: processor('OtherProcessor'),
    'src/modules/domain/orders/orders.processor.ts': processor('OrdersProcessor'),
    'src/modules/domain/orders/send.step.ts': "import type { JobStep } from '@starci/jobs';\nexport class SendStep implements JobStep {}\n",
  }), [
    `BE_JOB_SHAPE ${QUEUE}/other.processor.ts:2`,
    `BE_JOB_SHAPE ${QUEUE}/reindex.processor.ts:2`,
    `BE_JOB_SHAPE ${QUEUE}/reindex.processor.ts:3`,
    `BE_JOB_SHAPE ${QUEUE}/reindex.processor.ts:3`,
    'BE_JOB_SHAPE src/modules/domain/orders/orders.processor.ts:2',
    'BE_JOB_SHAPE src/modules/domain/orders/send.step.ts:2',
  ].sort());
});

test('a next that is no list of declared names', (t) => {
  assert.deepEqual(judge(t, {
    [JOBS]: job('progress: { topic },').replace("next: ['search.facts']", "next: ['search.gone',\n  ...[], LATER]"),
  }), [`BE_JOB_NEXT_DECLARED ${JOBS}:3`, `BE_JOB_NEXT_DECLARED ${JOBS}:4`, `BE_JOB_NEXT_DECLARED ${JOBS}:4`]);
});

test('a topic of another type and a second follower', (t) => {
  assert.deepEqual(judge(t, {
    [JOBS]: job('progress: { topic },', 'object'),
    'src/features/realtime/orders/transport/sse/orders.controller.ts': "import type { JobFollow } from '@starci/jobs';\nexport class OrdersController { constructor(private readonly jobs: JobFollow) {} }\n",
  }), ['BE_JOB_PROGRESS_SHAPE src/features/realtime/orders/transport/sse/orders.controller.ts:2', `BE_JOB_PROGRESS_SHAPE ${JOBS}:3`]);
});

test('a door without its guard, with nothing to follow, and progress without a door', (t) => {
  assert.deepEqual(judge(t, { [JOBS]: job(''), [ROOT]: 'export const providers = [];\n' }),
    [`BE_JOB_PROGRESS_SHAPE ${DOOR}:1`, `BE_JOB_PROGRESS_SHAPE ${DOOR}:2`, `BE_JOB_PROGRESS_SHAPE ${GUARD}:2`]);
  assert.deepEqual(judge(t, { [DOOR]: null }), [`BE_JOB_PROGRESS_SHAPE ${JOBS}:3`]);
});
