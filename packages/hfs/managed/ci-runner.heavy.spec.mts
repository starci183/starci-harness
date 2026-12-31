// ci-runner.heavy.spec.mts - where the managed workflows run (contexts/machine/server.md): `ci.runner` of application-stacks.yaml renders every
// runs-on of ci.yml, images.yml, stack-deploy.yml and image-verify.yml. Absent (or `use: github`) the render is the text the templates always held; `self-hosted`
// asks the app's own runner by labels; `variable` lets the repository variable STARCI_CI_RUNNER decide at each run; a pull_request run stays on the hosted image.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { renderTargets } from './index.mjs';
import type { DeclaredStack } from './stack-images.mjs';
import { declaredStack } from './stack-images.mjs';
import { declaredRunner, GITHUB_RUNNER, RUNNER_VARIABLE, runsOn, type CiRunner } from './ci-runner.mjs';
import { parseWorkflow } from '../runtime/scripts/hfs/runtime-rules/workflow-source.mjs';
import { workflowContextsFindings } from '../runtime/scripts/hfs/rules/workflow-contexts.mjs';
import { ciCustodyFindings } from '../runtime/scripts/hfs/rules/ci-custody.mjs';
import { checkApplicationStacks } from '../runtime/scripts/hfs/stacks-gate.mjs';
import { swarmFixture } from '../test/helpers/swarm-stack-fixture.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { APP, PRESETS } from '../test/helpers/hfs-cli-fixture.mjs';

// reason: a workflow document is parsed-YAML-shaped data the cases read freely.
type Doc = any;
// reason: the stub carries only the facts the workflow templates read.
type AppSource = NonNullable<NonNullable<Parameters<typeof renderTargets>[2]>['source']>;

const WORKFLOWS = ['ci', 'images', 'stack-deploy', 'image-verify'] as const;
const LABELS = '["self-hosted","linux","x64","starci"]';
const STACK: DeclaredStack = {
  images: [{ service: 'api', app: 'core', buildArgs: false, sealed: false }, { service: 'web', app: 'web', buildArgs: true, sealed: true }],
  passEnv: [],
  imageEnvironments: { 'prod/app': ['core', 'web'] },
  environments: [{ name: 'prod/app', auto: true, approval: 'none', platforms: ['linux/amd64'] }],
  imageCache: 'gha',
};

function rendered(runner?: CiRunner, files: string[] = []): Record<string, string> {
  const stack = runner ? { ...STACK, runner } : STACK;
  const source = { files, read: () => '', stack, hasImage: () => true } as unknown as AppSource;
  const targets = renderTargets({ ...structuredClone(APP) }, PRESETS, { source });
  return Object.fromEntries(targets.filter((target) => target.path.startsWith('.github/workflows/')).map((target) => [path.basename(target.path, '.yml'), target.content]));
}

const RUNS_ON = /^\s*runs-on:/u;
test('coverage isolation keeps the runner, OIDC boundary and proof, independent of the frontend', () => {
  const runner = { use: 'self-hosted', labels: ['builder'], containerizedCoverage: true } as const;
  assert.deepEqual(declaredRunner({ ci: { runner } }), runner);
  const jobs = (parseWorkflow(rendered(runner).ci!) as Doc).jobs;
  const native = (parseWorkflow(rendered({ ...runner, containerizedCoverage: false }).ci!) as Doc).jobs;
  assert.match(jobs.coverage.container, /^node:22-bookworm@sha256:[a-f0-9]{64}$/u);
  assert.equal(jobs.coverage.permissions['id-token'], 'write');
  delete jobs.coverage.container;
  assert.deepEqual(jobs.coverage.env, { TAR_OPTIONS: '--no-same-owner' });
  delete jobs.coverage.env;
  const tool = jobs.coverage.steps.shift();
  assert.match(tool.run, /tar --version .*GNU tar/u);
  assert.match(tool.run, /sha256sum --check/u);
  assert.match(tool.run, /GITHUB_PATH/u);
  assert.doesNotMatch(tool.run, /sudo|apt-get|docker\.sock/u);
  assert.deepEqual(jobs, native);
  assert.equal((parseWorkflow(rendered().ci!) as Doc).jobs.coverage.container, undefined);
});

test('unpacked archives inherit caller ownership only inside the isolated coverage job', () => {
  for (const use of ['self-hosted', 'variable', 'github'] as const) {
    const workflows = rendered({ use, labels: ['builder'], containerizedCoverage: true });
    const jobs = (parseWorkflow(workflows.ci!) as Doc).jobs;
    const count = Object.values(workflows).join('\n').match(/TAR_OPTIONS/gu)?.length ?? 0;
    assert.equal(count, use === 'github' ? 0 : 1);
    assert.equal(jobs.coverage.env?.TAR_OPTIONS, use === 'github' ? undefined : '--no-same-owner');
  }
  assert.doesNotMatch(rendered({ use: 'self-hosted', labels: ['builder'], containerizedFrontend: true }).ci!, /TAR_OPTIONS/u);
});

test('the opt-in compiler image is pinned, restricted to a self-hosted build and leaves the database check on the host', () => {
  const runner = { use: 'self-hosted', labels: ['builder'], containerizedFrontend: true } as const;
  const { ci } = rendered(runner, ['src/modules/platform/database/entities.ts']);
  const steps = (parseWorkflow(ci!) as Doc).jobs.build.steps;
  const run = steps.find((step: Doc) => step.name === 'build fe').run;
  assert.match(run, /runner\.environment.*self-hosted/u);
  assert.match(run, /docker run .*node:22-bookworm@sha256:[a-f0-9]{64} .*npm run build:fe/u);
  assert.doesNotMatch(run, /docker\.sock|--privileged|--env-file|SOPS_AGE_KEY/u);
  const drift = steps.find((step: Doc) => step.name === 'database migration checks').run;
  assert.match(drift, /starci app db drift/u);
  assert.doesNotMatch(drift, /docker run/u);
  assert.doesNotMatch(rendered(runner).ci!, /database migration checks/u);
  assert.deepEqual(declaredRunner({ ci: { runner } }), runner);
  assert.deepEqual(declaredRunner({ ci: { runner, github: { visibility: 'public' } } }), GITHUB_RUNNER);
  assert.doesNotMatch(rendered({ ...runner, containerizedFrontend: false }).ci!, /node:22-bookworm/u);
});
/** The `runs-on` lines of a workflow text, each without its indent. */
const runsOnLines = (text: string): string[] => text.split('\n').filter((line) => RUNS_ON.test(line)).map((line) => line.trim());
/** The distinct `runs-on` lines of a workflow text. */
const distinct = (text: string): string[] => [...new Set(runsOnLines(text))];
/** The jobs of a workflow that run steps (a job that calls a reusable workflow has no runner of its own). */
const stepJobs = (text: string): [string, Doc][] => Object.entries<Doc>((parseWorkflow(text) as Doc).jobs).filter(([, job]) => job.uses === undefined);

test('a job restores npm downloads, on hosted runners only, and the transforms of its own unit tests; it always installs and always builds', () => {
  for (const use of ['github', 'self-hosted', 'variable'] as const) {
    const workflows = rendered({ use, labels: ['builder'] });
    for (const name of WORKFLOWS) {
      const steps = stepJobs(workflows[name]!).flatMap(([, job]) => job.steps as Doc[]);
      const setup = steps.filter(step => step.uses?.startsWith('actions/setup-node@'));
      assert.ok(setup.length > 0, name);
      for (const step of setup) assert.equal(step.with.cache, "${{ runner.environment == 'github-hosted' && 'npm' || '' }}", name);
    }
    for (const name of WORKFLOWS) for (const [id, job] of stepJobs(workflows[name]!)) {
      const steps = job.steps as Doc[];
      const cached = steps.filter((step) => step.uses?.startsWith('actions/cache')).map((step) => step.with.path);
      assert.deepEqual(cached, name === 'ci' && id === 'test' ? ['.jest-cache', '.jest-cache'] : [], `${name} ${id}`);
      // The plan job installs on a release alone, to ask which units wait; no install anywhere depends on what a cache gave back.
      for (const step of steps) if (step.run === 'npm ci --ignore-scripts') assert.doesNotMatch(step.if ?? '', /cache/u, `${name} ${id}`);
    }
  }
});

test('without ci.runner every job of the four workflows runs on ubuntu-latest, and use github renders the same bytes', () => {
  const plain = rendered();
  assert.deepEqual(rendered({ use: 'github', labels: ['starci'] }), plain);
  for (const name of WORKFLOWS) {
    const lines = runsOnLines(plain[name]!);
    assert.ok(lines.length >= 2, name);
    assert.deepEqual(distinct(plain[name]!), ['runs-on: ubuntu-latest'], name);
    assert.equal(lines.length, stepJobs(plain[name]!).length, `${name}: one runs-on per job that runs steps`);
    assert.doesNotMatch(plain[name]!, /self-hosted|STARCI_CI_RUNNER|\{\{ciRunsOn/u, name);
  }
});

test('the runner changes the runs-on lines and nothing else: the default render is the own-runner render with ubuntu-latest put back', () => {
  const plain = rendered();
  const runners: CiRunner[] = [{ use: 'self-hosted', labels: ['starci'] }, { use: 'variable', labels: ['starci', 'big'] }];
  for (const runner of runners) {
    const own = rendered(runner);
    assert.deepEqual(Object.keys(own).sort(), Object.keys(plain).sort());
    for (const name of WORKFLOWS) {
      const back = own[name]!.split('\n').map((line) => (RUNS_ON.test(line) ? line.replace(/runs-on:.*$/u, 'runs-on: ubuntu-latest') : line)).join('\n');
      assert.equal(back, plain[name], name);
    }
    // A workflow outside the four (the desktop release, built on each system's hosted image) is not the runner's.
    for (const name of Object.keys(own).filter((each) => !(WORKFLOWS as readonly string[]).includes(each))) assert.equal(own[name], plain[name], name);
  }
});

test('use self-hosted asks the own runner by labels, and a workflow a pull request can start keeps that event on the hosted image', () => {
  const own = rendered({ use: 'self-hosted', labels: ['starci'] });
  const guarded = `runs-on: \${{ github.event_name != 'pull_request' && fromJSON('${LABELS}') || 'ubuntu-latest' }}`;
  for (const name of ['ci', 'images'] as const) assert.deepEqual(distinct(own[name]!), [guarded], name);
  for (const name of ['stack-deploy', 'image-verify'] as const) {
    assert.deepEqual(distinct(own[name]!), ['runs-on: [self-hosted, linux, x64, starci]'], name);
    for (const [id, job] of stepJobs(own[name]!)) assert.deepEqual(job['runs-on'], ['self-hosted', 'linux', 'x64', 'starci'], `${name}.${id}`);
    // Neither workflow has a pull_request trigger, so the plain labels never meet a pull request's code.
    assert.equal((parseWorkflow(own[name]!) as Doc).on.pull_request, undefined, name);
  }
});

test('use variable reads the repository variable at each run and falls back to the hosted image', () => {
  const own = rendered({ use: 'variable', labels: ['starci'] });
  const guarded = `runs-on: \${{ vars.${RUNNER_VARIABLE} == 'self-hosted' && github.event_name != 'pull_request' && fromJSON('${LABELS}') || 'ubuntu-latest' }}`;
  const trusted = `runs-on: \${{ vars.${RUNNER_VARIABLE} == 'self-hosted' && fromJSON('${LABELS}') || 'ubuntu-latest' }}`;
  for (const name of ['ci', 'images'] as const) assert.deepEqual(distinct(own[name]!), [guarded], name);
  for (const name of ['stack-deploy', 'image-verify'] as const) assert.deepEqual(distinct(own[name]!), [trusted], name);
});

test('the rendered expressions use only contexts runs-on admits (`workflow-context`) and the managed variable needs no declaration (`ci-declaration-drift`)', (t) => {
  const runners: CiRunner[] = [{ use: 'self-hosted', labels: ['starci'] }, { use: 'variable', labels: ['starci'] }];
  for (const runner of runners) {
    const own = rendered(runner);
    const files = WORKFLOWS.map((name) => `.github/workflows/${name}.yml`);
    const ctx = { repoRoot: '/repo', files, repo: { kind: 'app' }, isRoot: true, read: (file: string) => own[path.basename(file, '.yml')] ?? null };
    assert.deepEqual(workflowContextsFindings(ctx), []);
  }
  const root = mkdtemp(t, 'hfs-ci-runner-');
  const put = (file: string, content: string) => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), content); };
  const line = runsOnLines(rendered({ use: 'variable', labels: ['starci'] })['image-verify']!)[0]!;
  put('.starcistacks/application-stacks.yaml', JSON.stringify({ ci: { runner: { use: 'variable' }, secrets: [], vars: [] } }) + '\n');
  put('.github/workflows/image-verify.yml', ['name: image-verify', 'on: workflow_dispatch', 'jobs:', '  verify:', `    ${line}`, '    steps:', '      - run: echo', ''].join('\n'));
  assert.deepEqual(ciCustodyFindings({ repoRoot: root, repo: { kind: 'app' }, isRoot: true }), []);
});

test('the declaration projects ci.runner: github unless it says self-hosted or variable, labels cleaned, a public repository always hosted', () => {
  assert.deepEqual(declaredRunner({}), GITHUB_RUNNER);
  assert.deepEqual(declaredRunner({ ci: { runner: { use: 'github' } } }), GITHUB_RUNNER);
  assert.deepEqual(declaredRunner({ ci: { runner: { use: 'elsewhere' } } }), GITHUB_RUNNER);
  assert.deepEqual(declaredRunner({ ci: { runner: 'self-hosted' } }), GITHUB_RUNNER);
  assert.deepEqual(declaredRunner({ ci: { runner: { use: 'self-hosted' } } }), { use: 'self-hosted', labels: ['starci'] });
  assert.deepEqual(declaredRunner({ ci: { runner: { use: 'variable', labels: ['box-1', 'box-1', 'self-hosted', 'Linux', 'a b', "x'y", 7] } } }), { use: 'variable', labels: ['box-1'] });
  assert.deepEqual(declaredRunner({ ci: { github: { repository: 'o/r', visibility: 'public' }, runner: { use: 'self-hosted' } } }), GITHUB_RUNNER);
  assert.equal(declaredRunner({ ci: { github: { repository: 'o/r', visibility: 'private' }, runner: { use: 'self-hosted' } } }).use, 'self-hosted');
  assert.deepEqual(declaredStack({ ci: { runner: { use: 'variable', labels: ['big'] } } }).runner, { use: 'variable', labels: ['big'] });
  assert.equal(runsOn(GITHUB_RUNNER, { pullRequests: true }), 'ubuntu-latest');
  assert.equal(runsOn({ use: 'self-hosted', labels: ['big'] }), '[self-hosted, linux, x64, big]');
});

test('the stacks schema accepts a sound ci.runner and refuses a wrong one', (t) => {
  const errors = (runner: unknown) => {
    const fixture = swarmFixture(t);
    fixture.manifest.ci = { ...(fixture.manifest.ci ?? {}), runner };
    fixture.write();
    return checkApplicationStacks({ repoRoot: fixture.root, environment: 'production', deploymentModelFile: fixture.modelFile, repo: {} }).errors
      .filter((item: { path: string }) => item.path.includes('runner'));
  };
  for (const sound of [{ use: 'github' }, { use: 'self-hosted' }, { use: 'variable', labels: ['starci', 'box-1'] }]) assert.deepEqual(errors(sound), [], JSON.stringify(sound));
  for (const wrong of ['self-hosted', {}, { use: 'hosted' }, { use: 'self-hosted', labels: [] }, { use: 'self-hosted', labels: ['a b'] }, { use: 'self-hosted', labels: 'starci' }, { use: 'variable', variable: 'OTHER' }]) {
    assert.ok(errors(wrong).some((item: { code: string }) => item.code === 'schema-shape-invalid'), JSON.stringify(wrong));
  }
});
