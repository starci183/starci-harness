// proves: HFS_STACKS_SHAPE
// The two axes of .starcistacks (contexts/project/stacks.md PROJECT-STACKS-1): environment dev|staging|prod, stack what runs, unit <env>/<stack>.
// The schema of a unit id and its slug, the strict refusal of the one-level layout (one test per refusal, each saying where the folder belongs), the
// placeholder and the stack that runs in some environments only, the --env resolution of the unit verbs, and the deploy workflows rendered with
// environment and stack inputs.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { checkRepo } from '../runtime/scripts/hfs/check.mjs';
import { isUnitId, levelOf, parseUnit, resolveUnit, STACK_NAME, unitOfSlug, unitSlug } from '../runtime/scripts/lib/stack-units.mjs';
import { declaredStack, stackWorkflowVariables } from '../managed/stack-images.mjs';
import { unitArgv } from './main.mjs';

const SHAPE = 'HFS_STACKS_SHAPE';
const SONAR = `services:
  sonar:
    provider: sonarqube
    mode: local
    stack:
      owner: host
      root: .claude/ext/sonar
`;
const DECLARATION = `schema: starci/application-stacks
stacks:
  control: {summary: the control plane}
  self-hosted: {summary: the edition a customer installs}
environments:
  dev/self-hosted:
    status: supported
  dev/control:
    status: supported
  staging/control:
    status: supported
  prod/control:
    status: supported
${SONAR}`;
const APP = { hfs: 3, kind: 'app', project: 'fixture', sides: { be: { apps: [{ name: 'core', kind: 'api' }] }, fe: { apps: [{ name: 'web', kind: 'next' }] } } };

const temp = (t: TestContext, prefix: string): string => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
};
const write = (root: string, files: Record<string, string>): void => {
  for (const [file, content] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), content);
  }
};

/** The HFS_STACKS_SHAPE findings of a tree holding `files` (the declaration defaults to the two-stack one above). */
function shape(t: TestContext, files: Record<string, string>) {
  const root = temp(t, 'hfs-stack-units-');
  const all = { '.starcistacks/application-stacks.yaml': DECLARATION, ...files };
  write(root, all);
  const report = checkRepo({ repoRoot: root, declaration: APP, files: Object.keys(all), tree: false });
  return report.findings.filter((item) => item.code === SHAPE);
}
const UNITS = {
  '.starcistacks/dev/self-hosted/README.md': '# dev self-hosted\n',
  '.starcistacks/dev/self-hosted/secrets/db.enc.yaml': 'sops: {}\n',
  '.starcistacks/dev/control/README.md': '# dev control\n',
  '.starcistacks/staging/control/README.md': '# staging control\n',
  '.starcistacks/prod/control/README.md': '# prod control\n',
  '.starcistacks/prod/control/infra/k3s/values.yaml': 'replicas: 1\n',
};

test('a unit id is <env>/<stack> with env one of dev, staging, prod; a stack is lower kebab and never a unit entry', () => {
  for (const id of ['dev/self-hosted', 'staging/control', 'prod/app']) assert.ok(isUnitId(id), id);
  for (const id of ['production/app', 'control', 'dev', 'dev/infra', 'dev/secrets', 'prod/App', 'prod/app/x', 'qa/app']) assert.ok(!isUnitId(id), id);
  assert.deepEqual(parseUnit('dev/self-hosted'), { id: 'dev/self-hosted', env: 'dev', stack: 'self-hosted' });
  assert.equal(levelOf('prod/control'), 'prod');
  assert.ok(STACK_NAME.test('self-hosted') && !STACK_NAME.test('runtime') && !STACK_NAME.test('1app'));
});

test('the slug <env>-<stack> of a hyphenated stack parses back by its fixed environment prefix, never ambiguously', () => {
  assert.equal(unitSlug('dev/self-hosted'), 'dev-self-hosted');
  assert.equal(unitOfSlug('dev-self-hosted'), 'dev/self-hosted');
  assert.equal(unitOfSlug('prod-control'), 'prod/control');
  assert.equal(unitOfSlug('staging-self-hosted-eu'), 'staging/self-hosted-eu');
  assert.equal(unitOfSlug('production-app'), null, 'production is no environment');
  assert.equal(unitOfSlug('dev-'), null);
  for (const id of ['dev/self-hosted', 'staging/a-b-c', 'prod/x']) assert.equal(unitOfSlug(unitSlug(id)), id, id);
});

test('--env resolves a bare environment holding one stack, refuses one holding several, and takes a unit id as it is', () => {
  const units = ['dev/self-hosted', 'dev/control', 'staging/control', 'prod/control'];
  assert.equal(resolveUnit(units, 'prod'), 'prod/control');
  assert.equal(resolveUnit(units, 'dev/control'), 'dev/control');
  assert.throws(() => resolveUnit(units, 'dev'), /STACKS_UNIT_AMBIGUOUS: dev holds the stacks dev\/self-hosted, dev\/control/);
  assert.throws(() => resolveUnit(units, 'control'), /STACKS_UNIT_UNKNOWN/);
});

test('the two-level tree with a dev-only stack, a stack in every environment and .gitkeep placeholders has no finding', (t) => {
  assert.deepEqual(shape(t, {
    ...UNITS,
    '.starcistacks/dev/saas/.gitkeep': '', '.starcistacks/staging/saas/.gitkeep': '', '.starcistacks/prod/saas/.gitkeep': '',
  }), []);
});

// One refusal per entry of the one-level layout: each names the folder or file, and the section that says how the app is edited.
for (const [entry, file] of [
  ['infra directly under an environment', '.starcistacks/dev/infra/compose/compose.yaml'],
  ['runtime directly under an environment', '.starcistacks/prod/runtime/env/KEYS.md'],
  ['secrets directly under an environment', '.starcistacks/staging/secrets/db.enc.yaml'],
  ['seeds directly under an environment', '.starcistacks/dev/seeds/seeds.yaml'],
  ['README.md directly under an environment', '.starcistacks/prod/README.md'],
  ['environment.json directly under an environment', '.starcistacks/dev/environment.json'],
  ['a folder named after an old environment', '.starcistacks/production/infra/swarm/stack.yaml'],
  ['the old control folder', '.starcistacks/control/infra/k3s/values.yaml'],
] as const) {
  test(`${SHAPE}: ${entry} is the one-level layout, refused with the edit it needs`, (t) => {
    const findings = shape(t, { ...UNITS, [file]: 'x: 1\n' });
    assert.equal(findings.length, 1, JSON.stringify(findings));
    const expected = file.split('/').slice(0, file.startsWith('.starcistacks/production') || file.startsWith('.starcistacks/control') ? 2 : 3).join('/');
    assert.equal(findings[0]!.path, expected);
    assert.match(findings[0]!.message ?? '', /one-level layout .*by hand \(contexts\/project\/stacks\.md PROJECT-STACKS-1\)/);
  });
}

test(`${SHAPE}: a declaration whose environment carries its config directly (a one-level key) is refused with the edit it needs`, (t) => {
  const old = DECLARATION.replace('  dev/self-hosted:\n    status: supported\n', '  dev:\n    status: supported\n    runtime: docker-compose\n');
  const findings = shape(t, { ...UNITS, '.starcistacks/application-stacks.yaml': old });
  assert.equal(findings.length, 1, JSON.stringify(findings));
  assert.match(findings[0]!.message ?? '', /environments\.dev is the one-level layout .*by hand \(contexts\/project\/stacks\.md PROJECT-STACKS-1\)/);
});

test(`${SHAPE}: a unit whose stack stacks: does not declare is refused`, (t) => {
  const findings = shape(t, { ...UNITS, '.starcistacks/application-stacks.yaml': DECLARATION.replace('  self-hosted: {summary: the edition a customer installs}\n', '') });
  assert.equal(findings.length, 1, JSON.stringify(findings));
  assert.match(findings[0]!.message ?? '', /dev\/self-hosted runs the stack self-hosted, which stacks: does not declare/);
});

test('the unit verbs refuse an app on the one-level layout before reading it, and resolve --env to a unit', (t) => {
  const root = temp(t, 'hfs-unit-argv-');
  write(root, { 'hfs.json': '{}', '.starcistacks/application-stacks.yaml': DECLARATION });
  assert.deepEqual(unitArgv('stack', ['deploy', '--env', 'prod', '--execute'], root), ['deploy', '--env', 'prod/control', '--execute']);
  assert.deepEqual(unitArgv('secret', ['set', '--env=staging'], root), ['set', '--env=staging/control']);
  assert.deepEqual(unitArgv('check', ['--env', 'prod'], root), ['--env', 'prod'], 'the check verb keeps its own --env local|prod');
  assert.throws(() => unitArgv('db', ['migrate', '--env', 'dev'], root), /STACKS_UNIT_AMBIGUOUS/);
  write(root, { '.starcistacks/application-stacks.yaml': 'environments:\n  production:\n    runtime: docker-swarm\n' });
  assert.throws(() => unitArgv('stack', ['status'], root), /STACKS_LEGACY_LAYOUT: environments\.production .*by hand \(contexts\/project\/stacks\.md PROJECT-STACKS-1\)/);
});

test('the deploy workflows take environment and stack: GitHub Environment <env>-<stack>, a hyphenated stack, the control dispatch gate, and promotion only where a stack has staging and prod', () => {
  const stack = declaredStack({
    environments: {
      'dev/self-hosted': { runtime: 'docker-compose' },
      'staging/self-hosted': { runtime: 'docker-swarm', deploy: { auto: true, images: { api: { app: 'core' } } } },
      'staging/control': { runtime: 'k3s', deploy: { kind: 'k3s', auto: true, remote: { host: 'h', sealed: 'vps' }, images: { api: { app: 'core' } } } },
      'prod/control': { runtime: 'k3s', deploy: { kind: 'k3s', dispatch: { actors: ['starci183'] }, remote: { host: 'h', sealed: 'vps' }, images: { api: { app: 'core' } } } },
    },
  });
  assert.deepEqual(stack.environments?.map((entry) => entry.name), ['staging/self-hosted', 'staging/control', 'prod/control']);
  const variables = stackWorkflowVariables(stack, 'demo', [], '22');
  const jobs = variables.ciDeployJobs ?? '';
  assert.match(jobs, /deploy-staging-self-hosted:\n(?: {4}.*\n)*? {4}uses: \.\/\.github\/workflows\/stack-deploy\.yml\n {4}secrets: inherit\n {4}with:\n {6}environment: staging\n {6}stack: self-hosted\n/);
  assert.match(jobs, /deploy-staging-control:\n(?: {4}.*\n)*? {4}uses: \.\/\.github\/workflows\/k3s-deploy\.yml\n(?: {4}.*\n)*? {6}environment: staging\n {6}stack: control\n/);
  assert.doesNotMatch(jobs, /deploy-prod-control/, 'prod/control deploys only by a manual run of its actors');
  assert.match(variables.k3sDispatchEnvironment ?? '', /choice\n\s+options:\n\s+- staging\n\s+- prod$/);
  assert.match(variables.k3sDispatchStack ?? '', /choice\n\s+options:\n\s+- control$/);
  assert.equal(variables.k3sUnits, 'staging/control prod/control');
  assert.equal(variables.stackUnits, 'staging/self-hosted');
  assert.match(variables.k3sDispatchGuard ?? '', /prod\/control\) allowed=" starci183 " ;;/);
  assert.match(variables.stackJobEnvironment ?? '', /environment: \$\{\{ format\('\{0\}-\{1\}', inputs\.environment, inputs\.stack\) \}\}/);
  const template = fs.readFileSync(new URL('../templates/app/ci-workflows/github/workflows/k3s-deploy.yml', import.meta.url), 'utf8');
  assert.match(template, /STACK_UNIT: \$\{\{ inputs\.environment \}\}\/\$\{\{ inputs\.stack \}\}/);
  assert.match(template, /group: k3s-\$\{\{ inputs\.environment \}\}-\$\{\{ inputs\.stack \}\}/);
  for (const job of template.split(/\n {2}(?=preflight:|deploy:|rollback:)/).slice(1)) assert.match(job, /steps:\n\{\{k3sDispatchGuard\}\}\n {6}- name: a declared k3s unit\n/, 'the actor and tag guard first, then the unit check');
});
