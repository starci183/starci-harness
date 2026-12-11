/** The self-hosted distribution an app carries at its root (R453): the slots of charts/, terraform/ and deploy/k3s/, and the checks of cache/distribution-checks.mts. */
// proves: HFS_DIST_TOOL_MISSING
// proves: HFS_DIST_CHECK_FAILED
// proves: HFS_DIST_DRIFT
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DIST_CHECK_FAILED, DIST_DRIFT, DIST_TOOL_MISSING, distributionOf, driftOf, imageName, inCi, installCommand, renderedUse, runDistributionChecks } from '../cache/distribution-checks.mjs';
import type { ParityRun } from '../cache/parity-family.mjs';
import { createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const manifest = loadSlotManifest();
const declaration = { hfs: manifest.major, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api', contract: 'rest' }], kinds: ['api'] } } };

const TRACKED = ['charts/nivo-os/Chart.yaml', 'charts/nivo-os/values.yaml', 'charts/nivo-os/templates/api.yaml', 'deploy/k3s/nivo-install.sh', 'terraform/nivo/main.tf', 'terraform/customer/vm-k3s/main.tf', 'terraform/customer/vm-k3s/variables.tf'];
const STACKS = 'components:\n  api:\n    image: "nivo/api:v1@sha256:abc"\n  db:\n    image: nivo/db:v1\nstacks:\n  app: {summary: the app}\nenvironments:\n  prod/app:\n    deploy:\n      environment:\n        PORT: 3000\n';
const KEYS = '| Key | Consumer |\n| `CORE_DB_URL` | API; reads `CORE_DB_URL_FILE` |\n';
const RENDERED = 'apiVersion: apps/v1\nkind: Deployment\nspec:\n  template:\n    spec:\n      containers:\n        - name: api\n          image: registry.nivo.vn/nivo/api:1.0.0\n          env:\n            - name: PORT\n              value: "3000"\n            - name: CORE_DB_URL_FILE\n              value: /run/x\n---\napiVersion: v1\nkind: Service\n';

/** An app root holding the stack declarations the drift reads. */
function appRoot(t: TestContext): string {
  const root = mkdtemp(t, 'starci-dist-');
  for (const [file, text] of [['.starcistacks/application-stacks.yaml', STACKS], ['.starcistacks/prod/app/runtime/env/KEYS.md', KEYS]] as const) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  return root;
}

/** A governed port that answers every command with `answer`, recording the argv it was asked for. */
function fakeRun(answer: (argv: readonly string[]) => { status: number; stdout?: string; stderr?: string }): { run: ParityRun; asked: string[][] } {
  const asked: string[][] = [];
  const run: ParityRun = async ({ argv }) => {
    asked.push([...argv]);
    const { status, stdout = '', stderr = '' } = answer(argv);
    return { status, stdout, stderr };
  };
  return { run, asked };
}

test('the slots: charts, terraform and the install script are admitted at the root; terraform state and variable files are never tracked', () => {
  const resolver = createSlotResolver(manifest, resolveRepoDeclaration(manifest, declaration));
  assert.equal(resolver.classifyPath('charts/nivo-os/Chart.yaml').slot, 'app.dist-chart');
  assert.equal(resolver.classifyPath('charts/nivo-os/templates/api.yaml').slot, 'app.dist-chart');
  assert.equal(resolver.classifyPath('terraform/nivo/main.tf').slot, 'app.dist-terraform');
  assert.equal(resolver.classifyPath('terraform/customer/vm-k3s/main.tf').slot, 'app.dist-terraform');
  assert.equal(resolver.classifyPath('deploy/k3s/nivo-install.sh').slot, 'app.deploy');
  for (const state of ['terraform/nivo/.terraform/providers/x', 'terraform/nivo/terraform.tfstate', 'terraform/customer/vm-k3s/prod.tfvars']) {
    assert.equal(resolver.classifyPath(state).slot, 'app.dist-terraform-state', state);
    assert.equal(resolver.trackingOf(state), 'ignored', state);
  }
  assert.notEqual(resolver.classifyPath('k8s/deploy.yaml').slot, 'app.dist-chart', 'only charts/ is admitted, not a root k8s tree');
});

test('the distribution is found in the tracked tree: a chart by its Chart.yaml, a module by its .tf files, the scripts of deploy/k3s', () => {
  assert.deepEqual(distributionOf(TRACKED), { charts: ['charts/nivo-os'], modules: ['terraform/customer/vm-k3s', 'terraform/nivo'], scripts: ['deploy/k3s/nivo-install.sh'] });
  assert.deepEqual(distributionOf(['be/src/main.ts', 'deploy/Caddyfile']), { charts: [], modules: [], scripts: [] });
});

test('an app that tracks no distribution runs nothing and says nothing', async (t) => {
  const { run, asked } = fakeRun(() => ({ status: 0 }));
  const result = await runDistributionChecks({ repoRoot: appRoot(t), tracked: ['be/src/main.ts'], run, env: {}, which: () => null });
  assert.deepEqual(result, { findings: [], lines: [] });
  assert.deepEqual(asked, []);
});

test('a missing tool is HFS_DIST_TOOL_MISSING naming its install command: a warning on a dev machine, an error in CI, once per tool', async (t) => {
  const { run, asked } = fakeRun(() => ({ status: 0 }));
  const dev = await runDistributionChecks({ repoRoot: appRoot(t), tracked: TRACKED, run, env: {}, which: () => null, platform: 'win32' });
  assert.deepEqual(dev.findings.map((finding) => [finding.code, finding.level]), [[DIST_TOOL_MISSING, 'warning'], [DIST_TOOL_MISSING, 'warning'], [DIST_TOOL_MISSING, 'warning']], 'helm, terraform and shellcheck once each; kubeconform is only asked after a render');
  assert.match(dev.findings[0]?.message ?? '', /winget install Helm\.Helm/u);
  assert.deepEqual(asked, [], 'nothing runs without its tool');
  const ci = await runDistributionChecks({ repoRoot: appRoot(t), tracked: TRACKED, run, env: { GITHUB_ACTIONS: 'true' }, which: () => null, platform: 'linux' });
  assert.ok(ci.findings.every((finding) => finding.level === 'error'));
  assert.match(ci.findings.at(-1)?.message ?? '', /apt-get install -y shellcheck/u);
  assert.equal(inCi({ CI: 'true' }), true);
  assert.equal(inCi({ CI: 'false' }), false);
  assert.equal(installCommand('kubeconform', 'darwin'), 'brew install kubeconform');
});

test('with every tool present each check runs: helm lint and template, kubeconform over the render, terraform fmt, init and validate per module, shellcheck over the scripts', async (t) => {
  const { run, asked } = fakeRun((argv) => ({ status: 0, stdout: argv[0] === 'helm' && argv[1] === 'template' ? RENDERED : '' }));
  const result = await runDistributionChecks({ repoRoot: appRoot(t), tracked: TRACKED, run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(result.findings, []);
  const commands = asked.map((argv) => argv.slice(0, 3).join(' '));
  assert.deepEqual(commands.filter((line) => line.startsWith('helm')), ['helm lint charts/nivo-os', 'helm template release']);
  assert.ok(commands.some((line) => line.startsWith('kubeconform -strict')));
  assert.equal(commands.filter((line) => line === 'terraform fmt -check').length, 2);
  assert.equal(commands.filter((line) => line === 'terraform init -backend=false').length, 2);
  assert.equal(commands.filter((line) => line === 'terraform validate -no-color').length, 2);
  assert.ok(asked.some((argv) => argv[0] === 'shellcheck' && argv.includes('deploy/k3s/nivo-install.sh')));
});

test('a chart with ci values is linted and rendered once per values file', async (t) => {
  const { run, asked } = fakeRun((argv) => ({ status: 0, stdout: argv[1] === 'template' ? RENDERED : '' }));
  await runDistributionChecks({ repoRoot: appRoot(t), tracked: ['charts/x/Chart.yaml', 'charts/x/ci/a-values.yaml', 'charts/x/ci/b-values.yaml'], run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(asked.filter((argv) => argv[1] === 'lint').map((argv) => argv.slice(2).join(' ')), ['charts/x -f charts/x/ci/a-values.yaml', 'charts/x -f charts/x/ci/b-values.yaml']);
});

test('a tool that exits non-zero is HFS_DIST_CHECK_FAILED with its exit and last lines; a failed terraform init skips the validate', async (t) => {
  const { run, asked } = fakeRun((argv) => (argv[0] === 'shellcheck' ? { status: 1, stdout: 'SC2086: quote this' } : argv[1] === 'init' ? { status: 1, stderr: 'no network' } : { status: 0, stdout: argv[1] === 'template' ? RENDERED : '' }));
  const result = await runDistributionChecks({ repoRoot: appRoot(t), tracked: TRACKED, run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(result.findings.map((finding) => [finding.code, finding.level]), [[DIST_CHECK_FAILED, 'error'], [DIST_CHECK_FAILED, 'error'], [DIST_CHECK_FAILED, 'error']]);
  assert.match(result.findings.at(-1)?.message ?? '', /SC2086: quote this/u);
  assert.ok(!asked.some((argv) => argv[1] === 'validate'));
});

test('the drift: env var names and images of a rendered chart must be declared by application-stacks.yaml and KEYS.md', () => {
  assert.deepEqual(imageName('registry.nivo.vn/nivo/api:1.0.0@sha256:abc'), 'api');
  assert.deepEqual([...renderedUse(RENDERED).env].sort(), ['CORE_DB_URL_FILE', 'PORT']);
  assert.deepEqual(driftOf({ chart: 'charts/nivo-os', rendered: RENDERED, stacks: STACKS, keys: KEYS }), [], 'a declared name, the _FILE form of a declared name and a declared image');
  const drifted = RENDERED.replace('PORT', 'LISTEN_PORT').replace('nivo/api', 'nivo/proxy');
  const findings = driftOf({ chart: 'charts/nivo-os', rendered: drifted, stacks: STACKS, keys: KEYS });
  assert.deepEqual(findings.map((finding) => finding.code), [DIST_DRIFT, DIST_DRIFT]);
  assert.match(findings[0]?.message ?? '', /LISTEN_PORT/u);
  assert.match(findings[1]?.message ?? '', /proxy/u);
});

test('the drift reaches the step: a rendered chart with an undeclared name is a red finding beside a green lint', async (t) => {
  const { run } = fakeRun((argv) => ({ status: 0, stdout: argv[1] === 'template' ? RENDERED.replace('PORT', 'LISTEN_PORT') : '' }));
  const result = await runDistributionChecks({ repoRoot: appRoot(t), tracked: ['charts/nivo-os/Chart.yaml'], run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(result.findings.map((finding) => finding.code), [DIST_DRIFT]);
});
