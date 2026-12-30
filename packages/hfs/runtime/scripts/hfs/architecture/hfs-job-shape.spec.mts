// proves: BE_JOB_SHAPE
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const tsconfig = JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, experimentalDecorators: true, types: [], paths: { '@modules/*': ['./src/modules/*'] } },
  include: ['src/**/*', 'apps/**/*'],
});
const JOBS = `export abstract class FencedProcessor { abstract process(job: ClaimedJob): Promise<void> }
export interface JobStep { run(job: ClaimedJob): Promise<void> }
export interface ClaimedJob { jobId: string }
`;
const BASE: FileMap = {
  'tsconfig.json': tsconfig,
  'src/modules/platform/jobs/index.ts': JOBS,
  'src/modules/platform/jobs-reexport/index.ts': `export { FencedProcessor as Fenced, type JobStep as Step, type ClaimedJob } from "@modules/platform/jobs"\n`,
  '../node_modules/@starci/jobs/package.json': JSON.stringify({ name: '@starci/jobs', types: 'index.d.ts' }),
  '../node_modules/@starci/jobs/index.d.ts': 'export declare abstract class FencedProcessor {}\nexport interface JobStep { run(job: ClaimedJob): Promise<void> }\nexport interface ClaimedJob { jobId: string }\n',
};
const HEAD = `import type { ClaimedJob, JobStep } from "@modules/platform/jobs"\nimport { FencedProcessor } from "@modules/platform/jobs"\n`;
const PACKAGE_HEAD = `import { FencedProcessor, type ClaimedJob, type JobStep } from "@starci/jobs"\n`;
const PROCESSOR = 'src/features/jobs/send/transport/queue/send.processor.ts';
const STEP = 'src/features/jobs/send/steps/mail.step.ts';
const processor = (head = HEAD, name = 'SendProcessor') => `${head}export class ${name} extends FencedProcessor { async process(job: ClaimedJob): Promise<void> { void job } }\n`;
const step = (head = HEAD, name = 'MailStep') => `${head}export class ${name} implements JobStep { async run(job: ClaimedJob): Promise<void> { void job } }\n`;

const judge = (t: Parameters<typeof archFixture>[0], files: FileMap) =>
  findings(runArch(archFixture(t, { files: { ...BASE, ...files }, declaration: { patterns: ['fenced-job', 'queue'] } })), 'BE_JOB_SHAPE');

const legal: [string, FileMap][] = [
  ['a processor extends the fenced base in its job folder', { [PROCESSOR]: processor() }],
  ['a step implements JobStep in steps/', { [STEP]: step() }],
  ['platform/jobs owns the base class', { 'src/modules/platform/jobs/claim-runner.processor.ts': 'export abstract class Base { abstract process(): Promise<void> }\n' }],
  ['an ordinary domain class', { 'src/modules/domain/order/placing.service.ts': 'export class Plain { run(): number { return 1 } }\n' }],
  ['the base and JobStep of the package', { [PROCESSOR]: processor(PACKAGE_HEAD), [STEP]: step(PACKAGE_HEAD) }],
  ['aliased imports', {
    [PROCESSOR]: 'import { FencedProcessor as Base, type ClaimedJob } from "@modules/platform/jobs"\nexport class SendProcessor extends Base { async process(job: ClaimedJob): Promise<void> { void job } }\n',
    [STEP]: 'import type { JobStep as Flow, ClaimedJob } from "@modules/platform/jobs"\nexport class MailStep implements Flow { async run(job: ClaimedJob): Promise<void> { void job } }\n',
  }],
  ['bases reached through a re-export', {
    [PROCESSOR]: 'import { Fenced, type ClaimedJob } from "@modules/platform/jobs-reexport"\nexport class SendProcessor extends Fenced { async process(job: ClaimedJob): Promise<void> { void job } }\n',
    [STEP]: 'import type { Step, ClaimedJob } from "@modules/platform/jobs-reexport"\nexport class MailStep implements Step { async run(job: ClaimedJob): Promise<void> { void job } }\n',
  }],
];

for (const [name, files] of legal) {
  test(`BE_JOB_SHAPE accepts: ${name}`, (t) => assert.deepEqual(judge(t, files), []));
}

const bare = 'export class SendProcessor { async process(): Promise<void> {} }\n';
const refused: [string, FileMap, string, RegExp[]][] = [
  ['a processor without the fenced base', { [PROCESSOR]: bare }, PROCESSOR, [/does not extend `FencedProcessor`/]],
  ['a lookalike FencedProcessor of the app', { [PROCESSOR]: `abstract class FencedProcessor {}\nexport class SendProcessor extends FencedProcessor {}\n` }, PROCESSOR, [/`FencedProcessor` is a job processor/, /`SendProcessor` is a job processor/, /declares 2 classes/]],
  ['a processor named after another job', { 'src/features/jobs/send/transport/queue/other.processor.ts': processor(HEAD, 'OtherProcessor') }, 'src/features/jobs/send/transport/queue/other.processor.ts', [/`send\.processor\.ts`, but this file is `other\.processor\.ts`/]],
  ['a processor moved to another folder', { 'src/features/checkout/application/send.processor.ts': processor() }, 'src/features/checkout/application/send.processor.ts', [/outside `features\/jobs/]],
  ['a step that implements nothing', { [STEP]: 'export class MailStep { async run(): Promise<void> {} }\n' }, STEP, [/does not implement `JobStep`/]],
  ['a step moved to another folder', { 'src/features/checkout/application/mail.step.ts': step() }, 'src/features/checkout/application/mail.step.ts', [/outside `features\/jobs\/<job>\/steps/]],
  ['JobStep implemented outside a step file', { 'src/features/checkout/application/place-order.handler.ts': step(HEAD, 'Sneaky') }, 'src/features/checkout/application/place-order.handler.ts', [/outside `features\/jobs\/<job>\/steps/]],
  ['JobStep of the package outside a step file', { 'src/features/checkout/application/place-order.handler.ts': step(PACKAGE_HEAD, 'Sneaky') }, 'src/features/checkout/application/place-order.handler.ts', [/outside/]],
  ['JobStep implemented in a spec file', { 'src/features/checkout/application/place-order.spec.ts': step(HEAD, 'Fake') }, 'src/features/checkout/application/place-order.spec.ts', [/outside/]],
  ['a JobStep class expression', { 'src/features/checkout/application/place-order.handler.ts': `${HEAD}export const fake = class implements JobStep { async run(job: ClaimedJob): Promise<void> { void job } }\n` }, 'src/features/checkout/application/place-order.handler.ts', [/`this class` implements/]],
  ['a processor file with no class', { [PROCESSOR]: 'export const send = 1\n' }, PROCESSOR, [/declares 0 classes/]],
  ['a step file with no class', { [STEP]: 'export const mail = 1\n' }, STEP, [/declares 0 classes/]],
  ['a processor file with two classes', { [PROCESSOR]: `${processor()}export class Second extends FencedProcessor { async process(job: ClaimedJob): Promise<void> { void job } }\n` }, PROCESSOR, [/declares 2 classes/]],
  ['a step file with two classes', { [STEP]: `${step()}export class Helper implements JobStep { async run(job: ClaimedJob): Promise<void> { void job } }\n` }, STEP, [/declares 2 classes/]],
];

for (const [name, files, at, messages] of refused) {
  test(`BE_JOB_SHAPE refuses: ${name}`, (t) => {
    const found = judge(t, files);
    assert.deepEqual(found.map((item) => item.path), messages.map(() => at));
    for (const pattern of messages) assert.ok(found.some((item) => pattern.test(item.message)), `no finding matches ${pattern}: ${found.map((item) => item.message).join(' | ')}`);
  });
}
