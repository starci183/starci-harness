// cache-verify-workflow.heavy.spec.mts - the managed cache-verify.yml is sharded like ci.yml: one job per family (the lint family once per side), each
// `app check --env prod --fresh --gate <family>`, and a verdict job. It runs nightly on the default branch and on dispatch on any branch, so a green run for a release
// candidate's sha can clear the verify lock (contexts/lane/cache/verify.yaml). The managed file is what `renderTargets` renders.
import { test } from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import type { LockResult } from './app.mjs';
import { scaffoldApp } from './app.mjs';
import { appSource, bundledPresets, renderTargets } from '../managed/index.mjs';
import { ciWorkflowCommands, verifyShards } from '../managed/ci-commands.mjs';
import { parseWorkflow } from '../runtime/scripts/hfs/runtime-rules/workflow-source.mjs';
import { init } from '../runtime/scripts/api/git/init.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { specPins } from '../test/helpers/spec-pins.mjs';
import { sampleApp } from '../test/helpers/sample-app.mjs';

const lockedOk = (root: string): LockResult => {
  fs.writeFileSync(path.join(root, 'package-lock.json'), '{}\n');
  return { ok: true };
};

const GATES = ['hfs', 'secrets', 'format', 'types', 'test'];
const listed = (block: string | undefined): string[] => (block ?? '').split(String.fromCharCode(10)).map((line) => JSON.parse(line.replace(/^ +- /u, '')) as string);
const shardsOf = (sides: readonly string[]): string[] => [...GATES.map((gate) => `--gate ${gate}`), ...sides.map((side) => `--gate lint --side ${side}`)];

/** The starter as scaffoldApp has just written it, for the test that holds its workflow to what sync renders. */
function scaffolded(t: TestContext): string {
  const { root } = scaffoldApp({ name: 'demo', into: mkdtemp(t, 'starci-cache-verify-'), harness: { version: '1.1.0-alpha.3' }, pins: specPins({ version: '1.1.0-alpha.3' }), presets: bundledPresets(), lock: lockedOk, initGit: init });
  return root;
}

const renderOf = (root: string): { text: string; ci: string } => {
  const targets = renderTargets(JSON.parse(fs.readFileSync(path.join(root, 'hfs.json'), 'utf8')), bundledPresets(), { pins: specPins(), source: appSource(root) });
  const body = (file: string): string => targets.find((target) => target.path === file)?.content ?? '';
  return { text: body('.github/workflows/cache-verify.yml'), ci: body('.github/workflows/ci.yml') };
};

type Job = { 'timeout-minutes'?: number; needs?: string[] | string; strategy?: { 'fail-fast'?: boolean; matrix?: { args?: string[] } }; steps?: { name?: string; run?: string; if?: string }[]; if?: string };

test('only the hfs shard installs the tools for distribution files present in the checkout before verification', (t) => {
  const { text } = renderOf(sampleApp(t));
  type Step = { name?: string; uses?: string; if?: string; with?: Record<string, unknown>; run?: string };
  const { jobs } = parseWorkflow(text) as unknown as { jobs: { verify: { steps: Step[] } } };
  const steps = jobs.verify.steps;
  const verify = steps.findIndex(step => step.name === 'verify the committed cache');
  const checkout = steps.findIndex(step => step.uses?.startsWith('actions/checkout@'));
  assert.ok(checkout >= 0 && checkout < verify);
  const setup = steps.slice(checkout + 1, verify);
  const helm = setup.find(step => /^azure\/setup-helm@[a-f0-9]{40}$/u.test(step.uses ?? ''));
  const terraform = setup.find(step => /^hashicorp\/setup-terraform@[a-f0-9]{40}$/u.test(step.uses ?? ''));
  const condition = (pattern: string) => "${{ matrix.args == '--gate hfs' && hashFiles('" + pattern + "') != '' }}";
  assert.equal(helm?.if, condition('charts/*/Chart.yaml'));
  assert.equal(helm?.with?.['checksum-policy'], 'required');
  assert.match(String(helm?.with?.version), /^v\d+\.\d+\.\d+$/u);
  assert.equal(terraform?.if, condition('terraform/**/*.tf'));
  assert.deepEqual(terraform?.with, { terraform_version: '1.14.2', terraform_wrapper: false });
  for (const [tool, pattern] of [['kubeconform', 'charts/*/Chart.yaml'], ['shellcheck', 'deploy/k3s/*.sh']] as const) {
    const install = setup.find(step => step.name === `install ${tool}`);
    assert.equal(install?.if, condition(pattern));
    assert.match(install?.run ?? '', /sha256sum --check -[\s\S]*tar -xf archive[\s\S]*GITHUB_PATH/u);
  }
});

test('the shards are the cached families once each and the lint family once per side of the lint matrix', () => {
  assert.deepEqual(listed(verifyShards(['be', 'fe'])), shardsOf(['be', 'fe']));
  assert.deepEqual(listed(verifyShards(['be', 'fe', 'packages'])), shardsOf(['be', 'fe', 'packages']));
  assert.deepEqual(listed(ciWorkflowCommands({ files: [] }, 'be/coverage/lcov.info', undefined, { packages: true, rootPackages: true }).ciVerifyShards), shardsOf(['be', 'fe', 'packages']));
  assert.deepEqual(listed(ciWorkflowCommands({ files: [] }, 'be/coverage/lcov.info').ciVerifyShards), shardsOf(['be', 'fe']));
  assert.equal(ciWorkflowCommands({ files: [] }, 'be/coverage/lcov.info', undefined, { app: { declaredSides: ['be'], sides: { fe: { apps: [] } } } as never }).ciVerifyCodegen, '', 'an app without a front end generates no wire types');
  assert.ok(!JSON.stringify(shardsOf([])).includes('audit') && !JSON.stringify(shardsOf([])).includes('sonar'), 'the audit and the Sonar scan keep no record');
});

test(`the templates hold a sharded cache-verify.yml for a app: one fresh job per family, a verdict, any-branch dispatch`, (t) => {
  const root = scaffolded(t);
  const { text, ci } = renderOf(root);
  const doc = parseWorkflow(text) as unknown as { jobs: Record<string, Job> };
  assert.deepEqual(Object.keys(doc.jobs), ['verify', 'image-verify', 'image-pins', 'verdict', 'night-dev'], 'an app that builds images also proves its image keys, and every app that its pins still pull');
  const verify = doc.jobs.verify as Job;
  assert.deepEqual(verify.strategy?.matrix?.args, shardsOf(['be', 'fe']));
  assert.equal(verify.strategy?.['fail-fast'], false, 'one red family never hides the others');
  const steps = verify.steps ?? [];
  const fresh = steps.find((step) => step.name === 'verify the committed cache');
  assert.equal(fresh?.run, 'npx --no-install starci app check --env prod --fresh ${{ matrix.args }} --verdict "${{ runner.temp }}/verify-verdict.json"');
  // Each shard uploads its verdict, red or green: the release check reads them after a red run (release/cache-verify-verdict.mts).
  const upload = (verify.steps ?? []).find((step) => (step as { uses?: string }).uses?.startsWith('actions/upload-artifact@'));
  assert.match((upload as { uses?: string }).uses ?? '', /^actions\/upload-artifact@[0-9a-f]{40}$/u, 'the action is pinned by sha');
  assert.match(upload?.if ?? '', /^always\(\) && hashFiles\(/u, 'it runs after a red check too');
  assert.deepEqual((upload as { with?: Record<string, string> }).with, { name: 'verify-verdict-${{ strategy.job-index }}', path: '${{ runner.temp }}/verify-verdict.json', 'retention-days': 30 });
  assert.ok((verify.steps ?? []).indexOf(upload as never) > (verify.steps ?? []).findIndex((step) => step.name === 'verify the committed cache'), 'the upload follows the check');
  assert.match(steps.find((step) => step.name === 'build the lint inputs')?.if ?? '', /startsWith\(matrix\.args, '--gate lint'\)/u);
  // The generated wire types are gitignored: every other shard runs the codegen before it verifies, or the hfs family refuses FE_WIRE_GENERATED every night.
  const codegen = steps.find((step) => step.name === 'generate the wire types');
  assert.equal(codegen?.run, 'npm run codegen --silent');
  assert.match(codegen?.if ?? '', /!startsWith\(matrix\.args, '--gate lint'\)/u);
  assert.ok(steps.findIndex((step) => step.name === 'generate the wire types') < steps.findIndex((step) => step.name === 'verify the committed cache'), 'the codegen runs before the verify');
  assert.ok(steps.some((step) => (step.run ?? '').includes('git status --porcelain --untracked-files=all -- .starcistacks/cache')), 'the job asserts the cache folder is unchanged');
  const verdict = doc.jobs.verdict as Job;
  assert.equal(verdict.needs?.toString(), 'verify', 'a red image proof never locks the check cache');
  assert.equal((doc.jobs['image-pins'] as unknown as Job).steps?.at(-1)?.run, 'npx --no-install starci app images verify', 'the daily question to the registries');
  // The image-verify job: one deployed image at random, the registry's build of its source key against a fresh build with no reuse, compared by paths and layer count.
  const proof = (doc.jobs['image-verify'] as unknown as Job).steps ?? [];
  const named = (name: string) => proof.find((step) => step.name?.startsWith(name))?.run ?? '';
  assert.match(named('pick one image at random'), /RANDOM % \$\{#images\[@\]\}/u);
  assert.match(named('source key and the build'), /starci app artifact key --kind image --name "\$IMAGE_NAME" --file "\$DOCKERFILE"/u);
  assert.match(named('source key and the build'), /imagetools inspect "\$REPO:in-\$key"/u);
  assert.match(named('build the same source again'), /docker buildx build --no-cache --pull --load --platform linux\/amd64 --provenance=false --sbom=false/u, 'a fresh build reuses no layer and no key');
  assert.match(named('compare it'), /diff -u "\$RUNNER_TEMP\/held\.paths" "\$RUNNER_TEMP\/fresh\.paths"/u);
  assert.match(named('compare it'), /exit 1/u, 'a difference fails the job');
  assert.match(String(verdict.if), /always\(\)/u);
  assert.match(text, /^ {2}schedule:\n {4}- cron: "17 2 \* \* \*"\n {2}workflow_dispatch:$/mu);
  for (const [name, job] of Object.entries(doc.jobs).filter(([name]) => name !== 'night-dev')) {
    if (name === 'image-verify') assert.equal(job.if, "${{ github.ref != 'refs/heads/dev' }}", 'only dev builds its images locally');
    else assert.doesNotMatch(String(job.if ?? ''), /default_branch|refs\/heads/u, `${name} runs on dev and on a candidate`);
  }
  assert.match(text, /group: cache-verify-\$\{\{ github\.ref \}\}/u, 'the concurrency is per ref');
  const lintTimeout = /^ {4}timeout-minutes: (\d+)\n {4}runs-on: ubuntu-latest\n {4}strategy:\n {6}fail-fast: false\n {6}matrix:\n {8}side:/mu.exec(ci)?.[1];
  assert.ok(Number(verify['timeout-minutes']) >= Number(lintTimeout) && Number(verify['timeout-minutes']) < 180, 'a shard takes the time of a CI job, far under the 180 minutes of one whole fresh run');
  const written = fs.readFileSync(path.join(root, '.github', 'workflows', 'cache-verify.yml'), 'utf8');
  assert.equal(written, text, 'the scaffold wrote what sync renders');
});

test('an app whose lint gate is declared off still generates its wire types before the hfs shard verifies (FE_WIRE_GENERATED locked StarCi Next)', (t) => {
  const root = sampleApp(t);
  const stacks = path.join(root, '.starcistacks', 'application-stacks.yaml');
  const yaml = fs.readFileSync(stacks, 'utf8');
  assert.doesNotMatch(yaml, /^gates:/mu, 'the scaffold declares no gate off');
  fs.writeFileSync(stacks, `${yaml.replace(/\n*$/u, '\n')}gates:\n  lint: { run: off, reason: "lint is deferred" }\n  sonar: { run: off, reason: "Sonar imports the lint report" }\n`);
  const doc = parseWorkflow(renderOf(root).text) as unknown as { jobs: Record<string, Job> };
  const verify = doc.jobs.verify as Job;
  const args = verify.strategy?.matrix?.args ?? [];
  assert.ok(args.includes('--gate hfs') && !args.some((arg) => arg.startsWith('--gate lint')), args.join(', '));
  const steps = verify.steps ?? [];
  const codegen = steps.find((step) => step.name === 'generate the wire types');
  assert.equal(codegen?.run, 'npm run codegen --silent', 'the lint inputs step never runs for a shard of this app, so the codegen is its own step');
  // the hfs shard runs it: the only condition is not being a lint shard
  assert.equal(codegen?.if, "${{ !startsWith(matrix.args, '--gate lint') }}");
  const install = steps.findIndex((step) => (step.run ?? '').startsWith('npm ci'));
  const verifyAt = steps.findIndex((step) => step.name === 'verify the committed cache');
  const codegenAt = steps.findIndex((step) => step.name === 'generate the wire types');
  assert.ok(install >= 0 && install < codegenAt && codegenAt < verifyAt, 'install, then codegen, then the verify');
});

test('an app with root packages verifies the packages side as a shard of its own, after building them', (t) => {
  const root = sampleApp(t);
  fs.mkdirSync(path.join(root, 'packages', 'ui-kit', 'src'), { recursive: true });
  fs.writeFileSync(path.join(root, 'packages', 'ui-kit', 'package.json'), '{"name":"@demo/ui-kit","version":"0.0.0","private":true}\n');
  fs.writeFileSync(path.join(root, 'packages', 'ui-kit', 'src', 'index.ts'), 'export {}\n');
  const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')) as { workspaces: string[] };
  fs.writeFileSync(path.join(root, 'package.json'), `${JSON.stringify({ ...manifest, workspaces: [...manifest.workspaces, 'packages/*'] }, null, 2)}\n`);
  const doc = parseWorkflow(renderOf(root).text) as unknown as { jobs: Record<string, Job> };
  const verify = doc.jobs.verify as Job;
  assert.deepEqual(verify.strategy?.matrix?.args, shardsOf(['be', 'fe', 'packages']));
  const names = (verify.steps ?? []).map((step) => step.name ?? '');
  assert.ok(names.indexOf('build the workspace packages') >= 0 && names.indexOf('build the workspace packages') < names.indexOf('verify the committed cache'));
});

test('the night run asks for the run of dev after its own jobs, by dispatch, so that run stands under the head of dev', (t) => {
  const { text } = renderOf(sampleApp(t));
  const { jobs } = parseWorkflow(text) as unknown as { jobs: Record<string, Job> };
  const night = jobs['night-dev'];
  assert.deepEqual(night?.needs, ['verify', 'verdict']);
  assert.match(String(night?.if), /github\.event_name == 'schedule'/u);
  // Without contents: read a private repository answers 404 for the branch, and the run of dev would never start.
  assert.deepEqual((night as { permissions?: unknown } | undefined)?.permissions, { actions: 'write', contents: 'read' });
  assert.match(night?.steps?.[0]?.run ?? '', /actions\/workflows\/cache-verify\.yml\/dispatches" -d '\{"ref":"dev"\}'/u);
});

test('an app that lands before its full check has no night run of dev; the night run of the default branch stays', (t) => {
  const root = sampleApp(t);
  const file = path.join(root, '.starcistacks', 'application-stacks.yaml');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.appendFileSync(file, '\nland:\n  unchecked: true\n');
  const { text } = renderOf(root);
  const { jobs } = parseWorkflow(text) as unknown as { jobs: Record<string, Job> };
  assert.equal(jobs['night-dev'], undefined);
  assert.ok(jobs.verify && jobs.verdict);
  assert.match(text, /every night on the default branch, and on dispatch/u);
  assert.match(text, /cron: "17 2 \* \* \*"/u);
});
