// proves: STACKS_RELEASE_UNDECLARED
// proves: BACKUP_UNDECLARED
// proves: BACKUP_PROOF_MISSING
// proves: STACKS_MODEL_UNAVAILABLE
// proves: HFS_SCHEDULE_UNDECLARED
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { releaseBackupIssues, scheduleIssues, stacksReleaseFindings } from './stacks-release.mjs';
import type { Parsed } from '../rule-types.mjs';
import { swarmModelIssues } from '../../../lib/swarm-stack.mjs';

const DECLARATION = '.starcistacks/application-stacks.yaml';
const STACK = '.starcistacks/prod/app/infra/swarm/stack.yaml';
const COMMAND = 'node be/dist/apps/cli/main.js report';
const CRON = '0 3 * * *';
const PINNED = 'app/api@sha256:' + 'a'.repeat(64);

/** A release evidence fixture: the repository the finders judge, with the declaration documents the tests mutate. */
interface Fixture {
  repoRoot: string;
  files: string[];
  repo: { profile: string; };
  // reason: parsed-input boundary; the declaration documents are mutated into shapes the schema refuses, so no fixed shape describes them
  doc: Parsed;
  spec: Parsed;
  model: Parsed;
  environment: string;
}

function writeTracked(value: Fixture, file: string, content: string | Buffer) {
  const target = path.join(value.repoRoot, file);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, content);
  if (!value.files.includes(file)) value.files.push(file);
}

function saveDeclaration(value: Fixture) {
  writeTracked(value, DECLARATION, JSON.stringify(value.doc));
  writeTracked(value, STACK, JSON.stringify(value.model));
}

function withFixture(run: (value: Fixture) => void) {
  const base = path.resolve(os.tmpdir()), repoRoot = fs.mkdtempSync(path.join(base, 'hfs-release-'));
  const release = {
    imagesLock: 'evidence/images.lock', pointer: 'evidence/current.json',
    previous: 'evidence/previous.json', healthAssertions: ['api-ready', 'authenticated-smoke'],
  };
  const backup = ['automation', 'db'].map(component => ({
    component, target: 'encrypted-offsite', retention: '30d', owner: 'operations',
    restoreProof: 'evidence/' + component + '-restore.md',
  }));
  const spec = { runtime: 'docker-swarm', composeFiles: ['infra/swarm/stack.yaml'], components: { api: {}, automation: {} }, release, backup };
  const doc = {
    components: {
      api: { role: 'service', image: PINNED },
      automation: { role: 'sidecar', database: { provider: 'sqlite', volume: 'automation-data' }, volumes: ['automation-data'] },
      unused: { role: 'stateful' },
    },
    backing: { db: { provider: 'postgres', component: 'db' } },
    stacks: { app: { summary: 'the app' } }, environments: { 'prod/app': spec },
  };
  const model = { services: { api: { image: PINNED }, automation: { volumes: ['automation-data:/data'] } }, volumes: { 'automation-data': {} } };
  const value = { repoRoot, files: [], repo: { profile: 'app' }, doc, spec, model, environment: 'prod/app' };
  try {
    for (const file of [release.imagesLock, release.pointer, release.previous, ...backup.map(entry => entry.restoreProof)])
      writeTracked(value, file, 'Public release or successful isolated restore evidence.');
    saveDeclaration(value);
    run(value);
  } finally {
    assert.ok(repoRoot.startsWith(base + path.sep));
    fs.rmSync(repoRoot, { recursive: true, force: true });
  }
}

const releaseCode = (value: Fixture, code: string) => releaseBackupIssues(value).filter(issue => issue.code === code);
const findCode = (value: Fixture, code: string) => stacksReleaseFindings(value).filter(finding => finding.code === code);

function jobFixture(value: Fixture) {
  value.doc.components.report = { role: 'job', mode: 'replicated-job', schedule: CRON };
  value.spec.components.report = {};
  value.model.services.report = { deploy: { mode: 'replicated-job' }, command: ['node', 'dist/apps/cli/main.js', 'report'] };
  value.doc.jobs = { 'daily-report': { component: 'report', schedule: CRON, command: COMMAND } };
}

const finderMutations = [
  { code: 'STACKS_RELEASE_UNDECLARED', violate(value: Fixture) { delete value.spec.release; } },
  { code: 'BACKUP_UNDECLARED', violate(value: Fixture) { value.spec.backup = value.spec.backup.filter((entry: { component: string }) => entry.component !== 'db'); } },
  { code: 'BACKUP_PROOF_MISSING', violate(value: Fixture) { delete value.spec.backup[0].restoreProof; } },
];

for (const { code, violate } of finderMutations) {
  test(`${code}@tracked declared release and backup evidence passes the finder`, () => {
    withFixture((value: Fixture) => {
      assert.deepEqual(stacksReleaseFindings(value).filter(finding => finding.code === code), []);
    });
  });

  test(`${code}@tracked violating release or backup evidence fails the finder`, () => {
    withFixture((value: Fixture) => {
      violate(value);
      saveDeclaration(value);
      assert.ok(stacksReleaseFindings(value).some(finding => finding.code === code));
    });
  });
}

test(`HFS_SCHEDULE_UNDECLARED@tracked declared replicated CLI job passes the finder`, () => {
  withFixture((value: Fixture) => {
    jobFixture(value);
    saveDeclaration(value);
    assert.deepEqual(stacksReleaseFindings(value).filter(finding => finding.code === 'HFS_SCHEDULE_UNDECLARED'), []);
  });
});

test(`HFS_SCHEDULE_UNDECLARED@tracked missing job declaration fails the finder`, () => {
  withFixture((value: Fixture) => {
    jobFixture(value);
    delete value.doc.jobs;
    saveDeclaration(value);
    assert.ok(stacksReleaseFindings(value).some(finding => finding.code === 'HFS_SCHEDULE_UNDECLARED'));
  });
});

test('STACKS_RELEASE_UNDECLARED: tracked immutable records and health assertions pass', () => {
  withFixture((value: Fixture) => assert.deepEqual(releaseCode(value, 'STACKS_RELEASE_UNDECLARED'), []));
});

test('STACKS_RELEASE_UNDECLARED: missing records, untracked pointers and empty health assertions fail', () => {
  const mutations = [
    (value: Fixture) => { delete value.spec.release; },
    ...['imagesLock', 'pointer', 'previous'].map(key => (value: Fixture) => { delete value.spec.release[key]; }),
    (value: Fixture) => { value.files = value.files.filter(file => file !== value.spec.release.pointer); },
    (value: Fixture) => { value.spec.release.healthAssertions = []; },
    (value: Fixture) => { value.spec.release.healthAssertions = ['']; },
    (value: Fixture) => { value.spec.release.previous = '../previous.json'; },
  ];
  for (const mutate of mutations) withFixture((value: Fixture) => {
    mutate(value);
    assert.equal(releaseCode(value, 'STACKS_RELEASE_UNDECLARED').length, 1);
  });
});

test('BACKUP_UNDECLARED: SQLite volume and external managed database have separate backup owners', () => {
  withFixture((value: Fixture) => assert.deepEqual(releaseBackupIssues(value), []));
});

test('BACKUP_UNDECLARED: absent, incomplete and duplicate backup declarations fail', () => {
  const mutations = [
    (value: Fixture) => { delete value.spec.backup; },
    (value: Fixture) => { value.spec.backup = value.spec.backup.filter((entry: { component: string }) => entry.component !== 'db'); },
    (value: Fixture) => { value.spec.backup = value.spec.backup.filter((entry: { component: string }) => entry.component !== 'automation'); },
    ...['target', 'retention', 'owner'].map(key => (value: Fixture) => { value.spec.backup[0][key] = ' '; }),
    (value: Fixture) => { value.spec.backup.push({ ...value.spec.backup[0] }); },
  ];
  for (const mutate of mutations) withFixture((value: Fixture) => {
    mutate(value);
    assert.ok(releaseCode(value, 'BACKUP_UNDECLARED').length > 0);
  });
});

test('BACKUP_UNDECLARED: selected state and rendered named volumes require backup, stateless binds do not', () => {
  const state = [
    { component: { role: 'stateful' }, service: {} },
    { component: { stateful: true }, service: {} },
    { component: { database: { provider: 'postgres' } }, service: {} },
    { component: { volumes: ['data'] }, service: {} },
    { component: {}, service: { volumes: [{ type: 'volume', source: 'data', target: '/data' }] } },
  ];
  for (const entry of state) withFixture((value: Fixture) => {
    value.doc.components.extra = entry.component;
    value.model.services.extra = entry.service;
    assert.ok(releaseCode(value, 'BACKUP_UNDECLARED').some(issue => issue.at.endsWith('.extra')));
  });
  withFixture((value: Fixture) => {
    value.model.services.extra = { volumes: ['./cache:/cache', '/anonymous'] };
    assert.deepEqual(releaseCode(value, 'BACKUP_UNDECLARED'), []);
  });
});

test('BACKUP_PROOF_MISSING: tracked public evidence for local and external state passes', () => {
  withFixture((value: Fixture) => assert.deepEqual(releaseCode(value, 'BACKUP_PROOF_MISSING'), []));
});

test('BACKUP_PROOF_MISSING: absent, untracked and unsafe proof references fail', () => {
  const windowsRestore = path.win32.resolve('C:', os.tmpdir(), 'restore.md').replaceAll(path.win32.sep, '/');
  const references = [undefined, '', 'missing.md', '../restore.md', '/restore.md', windowsRestore,
    'evidence/../restore.md', 'evidence//restore.md', 'evidence/./restore.md',
    '.starcistacks/prod/app/secrets/proof.enc.yaml', '.claude/proof.md', '.env', 'evidence/private.key',
    ['evidence', 'restore.md'].join(String.fromCodePoint(92))];
  for (const reference of references) withFixture((value: Fixture) => {
    value.spec.backup[0].restoreProof = reference;
    assert.equal(releaseCode(value, 'BACKUP_PROOF_MISSING').length, 1);
  });
  withFixture((value: Fixture) => {
    value.files = value.files.filter(file => file !== value.spec.backup[1].restoreProof);
    assert.equal(releaseCode(value, 'BACKUP_PROOF_MISSING').length, 1);
  });
});

test('BACKUP_PROOF_MISSING: empty, oversized, directory and symlink evidence is refused', () => {
  for (const content of ['', Buffer.alloc(1024 * 1024 + 1)]) withFixture((value: Fixture) => {
    writeTracked(value, value.spec.backup[0].restoreProof, content);
    assert.equal(releaseCode(value, 'BACKUP_PROOF_MISSING').length, 1);
  });
  withFixture((value: Fixture) => {
    const directory = 'evidence/folder';
    fs.mkdirSync(path.join(value.repoRoot, directory));
    value.files.push(directory);
    value.spec.backup[0].restoreProof = directory;
    assert.equal(releaseCode(value, 'BACKUP_PROOF_MISSING').length, 1);
  });
  withFixture((value: Fixture) => {
    fs.symlinkSync(path.join(value.repoRoot, 'evidence'), path.join(value.repoRoot, 'linked'), 'junction');
    value.spec.backup[0].restoreProof = 'linked/automation-restore.md';
    value.files.push(value.spec.backup[0].restoreProof);
    assert.equal(releaseCode(value, 'BACKUP_PROOF_MISSING').length, 1);
  });
});

test('STACKS_MODEL_UNAVAILABLE: synchronous finder accepts a tracked rendered model', () => {
  withFixture((value: Fixture) => {
    const findings = stacksReleaseFindings({ ...value, files: [], all: value.files });
    assert.ok(Array.isArray(findings));
    assert.deepEqual(findings, []);
  });
});

test('STACKS_MODEL_UNAVAILABLE: missing, malformed, incomplete or unsafe rendered evidence is a finding', () => {
  const mutations = [
    (value: Fixture) => { value.files = value.files.filter(file => file !== STACK); },
    (value: Fixture) => { fs.unlinkSync(path.join(value.repoRoot, STACK)); },
    (value: Fixture) => { writeTracked(value, STACK, '{ malformed'); },
    (value: Fixture) => { writeTracked(value, STACK, JSON.stringify({ services: {} })); },
    (value: Fixture) => { writeTracked(value, STACK, JSON.stringify({ ...value.model, include: ['other.yaml'] })); },
    (value: Fixture) => { value.spec.composeFiles.push('infra/swarm/other.yaml'); saveDeclaration(value); },
    (value: Fixture) => { value.spec.renderedModel = '../stack.yaml'; saveDeclaration(value); },
  ];
  for (const mutate of mutations) withFixture((value: Fixture) => {
    mutate(value);
    const findings = findCode(value, 'STACKS_MODEL_UNAVAILABLE');
    assert.equal(findings.length, 1);
    assert.equal(findings[0]!.level, 'error');
    assert.ok(findings[0]!.path.startsWith('.starcistacks/prod/app/'));
  });
});

test('STACKS_MODEL_UNAVAILABLE: explicit rendered model binds multiple source files', () => {
  withFixture((value: Fixture) => {
    value.spec.composeFiles.push('infra/swarm/override.yaml');
    value.spec.renderedModel = 'infra/swarm/rendered.json';
    writeTracked(value, '.starcistacks/prod/app/infra/swarm/rendered.json', JSON.stringify(value.model));
    saveDeclaration(value);
    assert.deepEqual(findCode(value, 'STACKS_MODEL_UNAVAILABLE'), []);
  });
});

test('HFS_SCHEDULE_UNDECLARED: a finite static-assets job provisions the bucket without a scheduler', () => {
  const id = 'storage-init';
  const image = PINNED.replace('/api@', '/static-assets:v1@');
  const component = { role: 'job', image };
  const deploy = { mode: 'replicated-job', restart_policy: { condition: 'on-failure', max_attempts: 3 } };
  const service = { image, deploy };
  const check = (changes: Partial<Record<'component' | 'service' | 'deploy', object>> = {}, app = 'static-assets') => {
    const components = { [id]: { ...component, ...changes.component } };
    const services = { [id]: { ...service, deploy: { ...deploy, ...changes.deploy }, ...changes.service } };
    const images = { [id]: { app } };
    const input = { components, bindings: {}, model: { services }, images };
    const schedules = scheduleIssues({ doc: { components }, model: input.model, spec: { deploy: { images } }, repoRoot: '.', scanSources: false });
    return { schedules, shape: swarmModelIssues(input) };
  };
  assert.deepEqual(check(), { schedules: [], shape: [] });
  for (const changed of [
    check({}, 'api'), check({ component: { role: 'service' } }), check({ component: { schedule: CRON } }),
    check({ component: { scheduler: 'cron' } }), check({ deploy: { labels: ['swarm.cronjob.enable=true'] } }),
    check({ service: { image: PINNED } }), check({ service: { image: 'app/static-assets:latest' } }),
    check({ deploy: { replicas: 0 } }), check({ deploy: { restart_policy: { condition: 'none' } } }),
    check({ deploy: { restart_policy: { condition: 'on-failure', max_attempts: 0 } } }),
  ]) {
    assert.ok(changed.schedules.some(issue => issue.code === 'HFS_SCHEDULE_UNDECLARED'));
    assert.ok(changed.shape.length > 0);
  }
  for (const field of ['build', 'ports', 'secrets']) {
    const unsafe = check({ service: { [field]: field === 'build' ? '.' : ['value'] } });
    assert.ok(unsafe.shape.length > 0, field);
  }
});

test('HFS_SCHEDULE_UNDECLARED: replicated job binds its schedule and normalized app CLI command', () => {
  withFixture((value: Fixture) => {
    jobFixture(value);
    assert.deepEqual(scheduleIssues(value), []);
    value.model.services.report.command = 'node dist/apps/cli/main.js report';
    assert.deepEqual(scheduleIssues(value), []);
  });
});

test('HFS_SCHEDULE_UNDECLARED: undeclared jobs, cadence drift, wrong component and command drift fail', () => {
  const mutations = [
    (value: Fixture) => { delete value.doc.jobs; },
    (value: Fixture) => { value.doc.jobs['daily-report'].schedule = '0 4 * * *'; },
    (value: Fixture) => { value.doc.jobs['daily-report'].component = 'api'; },
    (value: Fixture) => { value.model.services.report.command = ['node', 'dist/apps/cli/main.js', 'backup']; },
    (value: Fixture) => { delete value.model.services.report.command; },
    (value: Fixture) => { value.doc.jobs['daily-report'].command = 'node -e inlineBusinessLogic'; },
  ];
  for (const mutate of mutations) withFixture((value: Fixture) => {
    jobFixture(value);
    mutate(value);
    assert.ok(scheduleIssues(value).some(issue => issue.code === 'HFS_SCHEDULE_UNDECLARED'));
  });
});

test('HFS_SCHEDULE_UNDECLARED: app-owned scheduled component also requires a matching manifest job', () => {
  withFixture((value: Fixture) => {
    value.doc.components.api.schedule = CRON;
    assert.equal(scheduleIssues(value).length, 1);
    value.doc.jobs = { cleanup: { component: 'api', schedule: CRON, command: COMMAND } };
    assert.deepEqual(scheduleIssues(value), []);
    value.doc.jobs.cleanup.schedule = '0 4 * * *';
    assert.equal(scheduleIssues(value).length, 1);
  });
});

test('HFS_SCHEDULE_UNDECLARED: a client-cli app own timers are its process schedule, a server app timer still fails', () => {
  withFixture((value: Fixture) => {
    const timer = 'export const start = () => setInterval(() => undefined, 5000);\n';
    writeTracked(value, 'be/apps/relay/src/relay.service.ts', timer);
    writeTracked(value, 'be/apps/api/src/api.service.ts', timer);
    const apps = (kind: string) => JSON.stringify({ sides: { be: { apps: [{ name: 'api', kind: 'api' }, { name: 'relay', kind }] } } });
    const at = () => scheduleIssues(value).map(issue => issue.at.split(':')[0]);
    writeTracked(value, 'hfs.json', apps('client-cli'));
    assert.deepEqual(at(), ['be/apps/api/src/api.service.ts']);
    writeTracked(value, 'hfs.json', apps('worker'));
    assert.deepEqual(at().sort(), ['be/apps/api/src/api.service.ts', 'be/apps/relay/src/relay.service.ts']);
  });
});

test('HFS_SCHEDULE_UNDECLARED: declaration requires nonempty schedule and a named CLI action', () => {
  const bad = ['', 'node dist/apps/cli/main.js', 'node dist/apps/cli/main.js --eval work',
    'node dist/apps/cli/main.js --help', 'node dist/apps/cli/../worker/main.js report',
    'node dist/apps/worker/main.js report', 'node dist/apps/cli/main.js report && curl example.test',
    'node dist/apps/cli/main.js report; exit', 'node -e inlineLogic'];
  for (const command of bad) withFixture((value: Fixture) => {
    value.doc.jobs = { report: { schedule: CRON, command } };
    assert.equal(scheduleIssues(value).length, 1);
  });
  withFixture((value: Fixture) => {
    for (const entry of ['main.js', 'main.mjs', 'main.cjs']) {
      value.doc.jobs = { report: { schedule: CRON, command: 'node dist/apps/cli/' + entry + ' report' } };
      assert.deepEqual(scheduleIssues(value), []);
    }
    value.doc.jobs.report.schedule = ' ';
    assert.equal(scheduleIssues(value).length, 1);
  });
});

test('HFS_SCHEDULE_UNDECLARED: app scheduler and Nest decorator observations match id and cadence', () => {
  const file = 'be/src/modules/jobs/report.scheduler.ts';
  const sources = [
    { cadence: CRON, text: "import { Cron as Daily } from '@nestjs/schedule'; const CADENCE = '0 3 * * *'; class Jobs { @Daily(CADENCE, {name: 'report'}) run() {} }" },
    { cadence: '60000ms', text: "import { Interval } from '@nestjs/schedule'; class Jobs { @Interval(60000) report() {} }" },
    { cadence: 'every:60000', text: "queue.upsertJobScheduler('report', {every: 60000}, {name: 'report'});" },
    { cadence: CRON, text: "queue.upsertJobScheduler('report', {pattern: '0 3 * * *'}, {name: 'report'});" },
    { cadence: '60000', text: "export const schedulers = [{id: 'report', everyMs: 60000}];" },
    { cadence: '60000', text: 'setInterval(report, 60000);' },
  ];
  for (const source of sources) withFixture((value: Fixture) => {
    writeTracked(value, file, source.text);
    assert.ok(scheduleIssues(value).length > 0);
    value.doc.jobs = { report: { schedule: source.cadence, command: COMMAND } };
    assert.deepEqual(scheduleIssues(value), []);
    value.doc.jobs.report.schedule = 'different';
    assert.ok(scheduleIssues(value).length > 0);
  });
});

const QUEUE_FILE = 'be/src/modules/queues/door-event-scan/door-event-scan.contracts.ts';
const QUEUE_IMPORT = "import type { QueueSchedulerDefinition } from '../../platform/queue/queue.contracts';\n";

test('HFS_SCHEDULE_UNDECLARED: a keyed scheduler of the queue pattern with a static key and interval or 5-field cron is declared by its source', () => {
  const sources = [
    "export const DOOR_EVENT_SCAN_SCHEDULER: QueueSchedulerDefinition = { queue: 'door-event-scan', job: 'scan', id: 'door-event-scan', everyMs: 5000, payload: {} } as const;",
    "const EVERY = 15_000; export const POLL: QueueSchedulerDefinition = { queue: 'provider-poll', job: 'poll', id: 'provider-poll:every', everyMs: EVERY };",
    "export const SWEEP = { queue: 'workflows', job: 'sweep', id: 'workflows:delivery-sweep', everyMs: 30_000 } satisfies QueueSchedulerDefinition;",
    "export const compose = (workers: { addScheduler(value: object): void }) => workers.addScheduler({ queue: 'q', job: 'j', id: 'q:j', everyMs: 30_000 });",
    "export const options = { schedulers: [{ queue: 'q', job: 'j', id: 'q:j', everyMs: 30_000 }] };",
    "export const CRON_SCHEDULER: QueueSchedulerDefinition = { queue: 'parked-jobs', job: 'sweep', id: 'parked-jobs:sweep', cron: '*/5 * * * *', payload: {} } as const;",
    "const CADENCE = '0 3 * * 1-5'; export const NIGHTLY: QueueSchedulerDefinition = { queue: 'reports', job: 'nightly', id: 'reports:nightly', cron: CADENCE };",
    "export const CRON_SWEEP = { queue: 'workflows', job: 'sweep', id: 'workflows:cron-sweep', cron: '15,45 9-17 * * *' } satisfies QueueSchedulerDefinition;",
    "export const composeCron = (workers: { addScheduler(value: object): void }) => workers.addScheduler({ queue: 'q', job: 'j', id: 'q:j', cron: '*/15 * * * *' });",
    "export const cronOptions = { schedulers: [{ queue: 'q', job: 'j', id: 'q:j', cron: '0 0 1 * *' }] };",
  ];
  for (const text of sources) withFixture((value: Fixture) => {
    writeTracked(value, QUEUE_FILE, QUEUE_IMPORT + text);
    assert.deepEqual(scheduleIssues(value), [], text);
  });
});

test('HFS_SCHEDULE_UNDECLARED: a queue scheduler whose key, interval or cron is not statically valid is still a finding', () => {
  const sources = [
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: makeId(), everyMs: 5000 };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', everyMs: readInterval() };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: `q:${name}`, everyMs: 5000 };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', everyMs: 0 };",
    "export const compose = (workers: { addScheduler(value: object): void }, id: string) => workers.addScheduler({ queue: 'q', job: 'j', id, everyMs: 5000 });",
    "export const options = { schedulers: [{ queue: 'q', job: 'j', id: 'q:j', everyMs: Number(process.env.EVERY) }] };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', cron: readCron() };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', cron: '' };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', cron: '*/5 * * *' };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', cron: '0 */5 * * * *' };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', cron: 'one two three four five' };",
    "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', everyMs: 5000, cron: '*/5 * * * *' };",
  ];
  for (const text of sources) withFixture((value: Fixture) => {
    writeTracked(value, QUEUE_FILE, QUEUE_IMPORT + text);
    assert.ok(scheduleIssues(value).length > 0, text);
  });
});

test('HFS_SCHEDULE_UNDECLARED: a raw timer or an id and interval or cron object outside the queue pattern is still a finding, beside a pattern scheduler', () => {
  const pattern = "export const S: QueueSchedulerDefinition = { queue: 'q', job: 'j', id: 'q:j', everyMs: 5000 };\n";
  const outside = [
    'export const start = () => setInterval(() => undefined, 5000);',
    "export const loose = { id: 'q:j', everyMs: 5000 };",
    "export const looseCron = { id: 'q:j', cron: '*/5 * * * *' };",
    "export const queueLess: Other = { queue: 'q', job: 'j', id: 'q:j', everyMs: 5000 };",
    "export const queueLessCron: Other = { queue: 'q', job: 'j', id: 'q:j', cron: '*/5 * * * *' };",
    "import { Interval } from '@nestjs/schedule'; class Jobs { @Interval(5000) tick() {} }",
  ];
  for (const text of outside) withFixture((value: Fixture) => {
    writeTracked(value, QUEUE_FILE, QUEUE_IMPORT + pattern + text);
    assert.deepEqual(scheduleIssues(value).map(issue => issue.at.split(':')[0]), [QUEUE_FILE], text);
  });
});

test('HFS_SCHEDULE_UNDECLARED: pg_cron migrations and app SQL match declared jobs', () => {
  const schedules = [
    { file: 'db/migrations/202610150001_report.sql', text: "SELECT cron.schedule('report', '0 3 * * *', 'select 1');" },
    { file: 'db/migrations/202610150001_report.sql', text: "SELECT cron.schedule(job_name := 'report', schedule := '0 3 * * *', command := 'select 1');" },
    { file: 'db/migrations/202610150001_report.sql', text: "SELECT cron.schedule_in_database('report', '0 3 * * *', 'select 1', 'postgres');" },
    { file: 'db/migrations/202610150001_report.sql', text: "DO $$ BEGIN PERFORM cron.schedule('report', '0 3 * * *', 'select 1'); END $$;" },
    { file: 'db/migrations/202610150001_report.sql', text: "DO $$ DECLARE jobid integer; BEGIN jobid := cron.schedule('report', '0 3 * * *', 'select 1'); END $$;" },
    { file: 'be/src/modules/jobs/register.ts', text: "await db.query(\"SELECT cron.schedule('report', '0 3 * * *', 'select 1')\");" },
  ];
  for (const source of schedules) withFixture((value: Fixture) => {
    writeTracked(value, source.file, source.text);
    assert.equal(scheduleIssues(value).length, 1);
    value.doc.jobs = { report: { schedule: CRON, command: COMMAND } };
    assert.deepEqual(scheduleIssues(value), []);
    value.doc.jobs.report.schedule = '0 4 * * *';
    assert.equal(scheduleIssues(value).length, 1);
  });
});

test('HFS_SCHEDULE_UNDECLARED: the SQL of a source is read however its string spells the name', () => {
  const sources = [
    "await db.query(\"SELECT cr\\u006fn.schedule('report', '0 3 * * *', 'select 1')\");",
    "await db.query(\"SELECT cr\\\non.schedule('report', '0 3 * * *', 'select 1')\");",
  ];
  for (const text of sources) withFixture((value: Fixture) => {
    writeTracked(value, 'be/src/modules/jobs/register.ts', text);
    assert.equal(scheduleIssues(value).length, 1, text);
  });
});

test('HFS_SCHEDULE_UNDECLARED: later migrations replace and remove named pg_cron jobs', () => {
  withFixture((value: Fixture) => {
    writeTracked(value, 'db/migrations/202610150001_report.sql', "SELECT cron.schedule('report', '0 4 * * *', 'select 1');");
    writeTracked(value, 'db/migrations/202610150002_report.sql', "SELECT cron.schedule('report', '0 3 * * *', 'select 1');");
    value.doc.jobs = { report: { schedule: CRON, command: COMMAND } };
    assert.deepEqual(scheduleIssues(value), []);
    delete value.doc.jobs;
    writeTracked(value, 'db/migrations/202610150003_report.sql', "SELECT cron.unschedule(job_name := 'report');");
    assert.deepEqual(scheduleIssues(value), []);
  });
});

test('HFS_SCHEDULE_UNDECLARED: an unschedule whose job name is not a literal removes nothing known and is not a finding of its own', () => {
  withFixture((value: Fixture) => {
    writeTracked(value, 'db/migrations/202610150003_drop.sql', "DO $$ DECLARE legacy record; BEGIN FOR legacy IN SELECT jobname FROM cron.job LOOP PERFORM cron.unschedule(legacy.jobname); END LOOP; END $$;");
    assert.deepEqual(scheduleIssues(value), []);
    for (const issue of scheduleIssues(value)) assert.equal(typeof issue.path, 'string');
  });
});

test('HFS_SCHEDULE_UNDECLARED: dynamic pg_cron ids and anonymous recurring callbacks cannot silently pass', () => {
  withFixture((value: Fixture) => {
    writeTracked(value, 'be/src/modules/jobs/register.ts', 'db.query("SELECT cron.schedule($1, $2, $3)", args); setInterval(() => run(), 60000);');
    assert.equal(scheduleIssues(value).length, 2);
  });
  withFixture((value: Fixture) => {
    const quote = String.fromCodePoint(96);
    const template = 'SELECT cron.schedule(' + '${job}' + ', ' + '${cadence}' + ", 'select 1')";
    writeTracked(value, 'be/src/modules/jobs/register.ts', 'db.query(' + quote + template + quote + ');');
    assert.equal(scheduleIssues(value).length, 1);
    writeTracked(value, 'be/src/modules/jobs/register.ts', 'sql' + quote + template + quote + ';');
    assert.equal(scheduleIssues(value).length, 1);
    // SQL named in a const before the call is judged as if inline
    writeTracked(value, 'be/src/modules/jobs/register.ts', 'const statement = ' + quote + template + quote + '; db.query(statement);');
    assert.equal(scheduleIssues(value).length, 1);
  });
  withFixture((value: Fixture) => {
    const quote = String.fromCodePoint(96);
    // a bare interpolated function name may be pg_cron, named in a const or not
    writeTracked(value, 'be/src/modules/platform/database/database.client.ts', 'const named = ' + quote + 'SELECT * FROM ${fn}(${params})' + quote + '; db.query(named);');
    assert.equal(scheduleIssues(value).length, 1);
  });
});

test('HFS_SCHEDULE_UNDECLARED: interpolated identifiers that are not a function name declare no schedule', () => {
  withFixture((value: Fixture) => {
    const quote = String.fromCodePoint(96);
    const query = (text: string) => 'db.query(' + quote + text + quote + ');';
    writeTracked(value, 'be/src/modules/platform/database/database.client.ts', query('SELECT * FROM "${schema}"."${name}"(${params})'));
    writeTracked(value, 'be/src/modules/domain/session/customer-sessions.client.ts', query('LISTEN ${channel}') + '\nconst timeout = ' + quote + 'SET SESSION statement_timeout = ${ms}' + quote + '; db.query(timeout);');
    assert.deepEqual(scheduleIssues(value), []);
  });
});

test('HFS_SCHEDULE_UNDECLARED: SQL of another dialect schedules nothing, unparsable SQL that calls cron.schedule stays undeclared', () => {
  withFixture((value: Fixture) => {
    const quote = String.fromCodePoint(96);
    const query = (text: string) => 'db.query(' + quote + text + quote + ');';
    writeTracked(value, 'be/src/modules/domain/session/customer-sessions.client.ts', query("SET @@session.sql_mode = CONCAT(@@sql_mode, ',ANSI_QUOTES')") + '\n' + query('CREATE TABLE IF NOT EXISTS sessions (id INT AUTO_INCREMENT PRIMARY KEY) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4'));
    assert.deepEqual(scheduleIssues(value), []);
  });
  withFixture((value: Fixture) => {
    writeTracked(value, 'be/src/modules/jobs/register.ts', "db.query(\"SELECT cron.schedule('report', '0 3 * * *', 'select 1') ENGINE=InnoDB AUTO_INCREMENT\");");
    assert.equal(scheduleIssues(value).length, 1);
  });
});

test('HFS_SCHEDULE_UNDECLARED: comments, inert literals, tests, archive and ordinary data do not declare schedules', () => {
  withFixture((value: Fixture) => {
    writeTracked(value, 'be/src/modules/jobs/ordinary.ts', "// queue.upsertJobScheduler('report', {every: 1});\nconst text = \"cron.schedule('report', '* * * * *', 'select 1')\"; const record = {id: 'report', schedule: 'event-date'};");
    writeTracked(value, 'be/src/modules/jobs/report.spec.ts', "queue.upsertJobScheduler('report', {every: 1});");
    writeTracked(value, 'db/migrations/archive/202001010001_report.sql', "SELECT cron.schedule('report', '* * * * *', 'select 1');");
    writeTracked(value, 'db/migrations/202610150001_noop.sql', "-- SELECT cron.schedule('report', '* * * * *', 'select 1');\nSELECT 'cron.schedule';");
    writeTracked(value, 'db/migrations/202610150002_function.sql', "CREATE FUNCTION register_later() RETURNS void LANGUAGE plpgsql AS $$ BEGIN PERFORM cron.schedule('report', '* * * * *', 'select 1'); END $$; DO $$ BEGIN PERFORM 1; END $$;");
    assert.deepEqual(scheduleIssues(value), []);
  });
});

test('`stacks-release-undeclared`/`schedule-undeclared`: violating release, backup and schedule evidence fails with standard code, level and declaration/source paths', () => {
  withFixture((value: Fixture) => {
    delete value.spec.release;
    delete value.spec.backup[0].restoreProof;
    value.spec.backup = value.spec.backup.filter((entry: { component: string }) => entry.component !== 'db');
    const source = 'be/src/modules/jobs/report.ts';
    writeTracked(value, source, "queue.upsertJobScheduler('report', {every: 60000});");
    saveDeclaration(value);
    const findings = stacksReleaseFindings(value);
    assert.deepEqual(new Set(findings.map(finding => finding.code)), new Set([
      'STACKS_RELEASE_UNDECLARED', 'BACKUP_UNDECLARED', 'BACKUP_PROOF_MISSING', 'HFS_SCHEDULE_UNDECLARED',
    ]));
    for (const finding of findings) {
      assert.equal(finding.level, 'error');
      const expected = finding.code === 'HFS_SCHEDULE_UNDECLARED' ? source : DECLARATION;
      assert.equal(finding.path, expected);
      assert.ok(finding.message.startsWith(expected + ': '));
    }
  });
});

test('`stacks-release-undeclared`/`schedule-undeclared`: finder respects root and profile boundaries; non-Swarm development keeps its contract', () => {
  withFixture((value: Fixture) => {
    assert.deepEqual(stacksReleaseFindings({ ...value, isRoot: false }), []);
    assert.deepEqual(stacksReleaseFindings({ ...value, repo: { profile: 'runtime' } }), []);
    value.spec.runtime = 'docker-compose';
    delete value.spec.release;
    delete value.spec.backup;
    assert.deepEqual(releaseBackupIssues(value), []);
  });
});
