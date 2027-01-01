/** The self-hosted distribution an app carries at its root (`dist-check-failed`): the slots of charts/, terraform/ and deploy/k3s/, and the checks of check/distribution-checks.mts. */
// proves: HFS_DIST_TOOL_MISSING
// proves: HFS_DIST_CHECK_FAILED
// proves: HFS_DIST_DRIFT
// proves: HFS_DIST_DEPS_FAILED
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { declaresDependencies, dependencyFailureOf, DIST_CHECK_FAILED, DIST_DEPS_FAILED, DIST_DRIFT, DIST_TOOL_MISSING, distributionOf, driftOf, imageName, inCi, installCommand, renderedUse, runDistributionChecks } from './distribution-checks.mjs';
import type { CommandRun } from './steps.mjs';
import { createSlotResolver, loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slot/slots.mjs';
import { mkdtemp } from '../test/helpers/tmpdir.mjs';
import { LOCAL_ROOT_ENV } from '../runtime/engine/runtime-root.mjs';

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
function fakeRun(answer: (argv: readonly string[]) => { status: number; stdout?: string; stderr?: string }): { run: CommandRun; asked: string[][] } {
  const asked: string[][] = [];
  const run: CommandRun = async ({ argv }) => {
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

/** A k3s declaration of two units of one chart, each with values files of its own (paths relative to the unit folder). */
const K3S_STACKS = `${STACKS}  staging/app:\n    deploy:\n      k3s: {namespace: demo, chart: charts/x, values: [infra/k3s/values.yaml]}\n  prod/shop:\n    deploy:\n      k3s: {namespace: demo, chart: charts/x, values: [infra/k3s/values.yaml, infra/k3s/size.yaml]}\n`;

test('a chart is linted and rendered once per k3s unit with the values the unit declares, beside its ci values', async (t) => {
  const root = appRoot(t);
  fs.writeFileSync(path.join(root, '.starcistacks/application-stacks.yaml'), K3S_STACKS);
  const { run, asked } = fakeRun((argv) => ({ status: 0, stdout: argv[1] === 'template' ? (argv.includes('.starcistacks/prod/shop/infra/k3s/size.yaml') ? RENDERED.replace('PORT', 'SHOP_ONLY') : RENDERED) : '' }));
  const result = await runDistributionChecks({ repoRoot: root, tracked: ['charts/x/Chart.yaml', 'charts/x/ci/a-values.yaml'], run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(asked.filter((argv) => argv[1] === 'lint').map((argv) => argv.slice(2).join(' ')), [
    'charts/x -f charts/x/ci/a-values.yaml',
    'charts/x -f .starcistacks/prod/shop/infra/k3s/values.yaml -f .starcistacks/prod/shop/infra/k3s/size.yaml',
    'charts/x -f .starcistacks/staging/app/infra/k3s/values.yaml',
  ]);
  assert.deepEqual(result.findings.map((finding) => finding.code), [DIST_DRIFT], 'a name that only one unit renders is judged');
  assert.match(result.findings[0]?.message ?? '', /^charts\/x \(prod\/shop\) renders the env var SHOP_ONLY/u);
});

test('a yaml file in a folder below ci/ is no values file', async (t) => {
  const { run, asked } = fakeRun((argv) => ({ status: 0, stdout: argv[1] === 'template' ? RENDERED : '' }));
  await runDistributionChecks({ repoRoot: appRoot(t), tracked: ['charts/x/Chart.yaml', 'charts/x/ci/deploy-access/deployer.yaml'], run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(asked.filter((argv) => argv[1] === 'lint').map((argv) => argv.slice(2).join(' ')), ['charts/x']);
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

test("the harness's own variables in a job that runs its image are no drift; any other undeclared name is", () => {
  const own = (name: string) => driftOf({ chart: 'charts/x', rendered: RENDERED.replace('PORT', name), stacks: STACKS, keys: KEYS });
  assert.deepEqual(own(LOCAL_ROOT_ENV), []);
  assert.deepEqual(own(`APP_${LOCAL_ROOT_ENV}`).map((finding) => finding.code), [DIST_DRIFT]);
});

test('the drift reaches the step: a rendered chart with an undeclared name is a red finding beside a green lint', async (t) => {
  const { run } = fakeRun((argv) => ({ status: 0, stdout: argv[1] === 'template' ? RENDERED.replace('PORT', 'LISTEN_PORT') : '' }));
  const result = await runDistributionChecks({ repoRoot: appRoot(t), tracked: ['charts/nivo-os/Chart.yaml'], run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(result.findings.map((finding) => finding.code), [DIST_DRIFT]);
});

// ---- a chart with dependencies (NIVO's charts/nivo-os: an umbrella over OCI and https charts, a tracked Chart.lock, the fetched charts/*.tgz untracked)

const UMBRELLA = 'apiVersion: v2\nname: nivo-os\nversion: 0.0.21\ndependencies:\n  - {name: postgresql, version: 0.1.0, repository: "oci://ghcr.io/starci183/charts"}\n  - {name: service, alias: api, version: 0.2.0, repository: "oci://ghcr.io/starci183/charts"}\n  - {name: alloy, version: 1.16.1, repository: "https://grafana.github.io/helm-charts"}\n';
const LOCK = 'dependencies:\n- name: postgresql\n  repository: oci://ghcr.io/starci183/charts\n  version: 0.1.0\ndigest: sha256:abc\n';
const UMBRELLA_TRACKED = ['charts/nivo-os/Chart.yaml', 'charts/nivo-os/Chart.lock', 'charts/nivo-os/values.yaml', 'charts/nivo-os/ci/cdc-values.yaml', 'charts/nivo-os/ci/test-values.yaml', 'charts/nivo-os/templates/api.yaml'];

/** An app root holding the umbrella chart's tracked files (and no charts/nivo-os/charts/ folder, as a fresh checkout has none). */
function umbrellaRoot(t: TestContext): string {
  const root = appRoot(t);
  for (const file of UMBRELLA_TRACKED) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), file.endsWith('Chart.yaml') ? UMBRELLA : file.endsWith('Chart.lock') ? LOCK : 'x: 1\n');
  }
  return root;
}

/** A governed port like fakeRun that also records the folder each command ran in and whether the chart copy existed there at that moment. */
function recordingRun(answer: (argv: readonly string[]) => { status: number; stdout?: string; stderr?: string }) {
  const asked: { argv: string[]; cwd: string; lock: boolean }[] = [];
  const run: CommandRun = async ({ argv, cwd }) => {
    asked.push({ argv: [...argv], cwd, lock: fs.existsSync(path.join(cwd, 'Chart.lock')) });
    const { status, stdout = '', stderr = '' } = answer(argv);
    return { status, stdout, stderr };
  };
  return { run, asked };
}

test('a chart is known to need its dependencies by the dependencies its Chart.yaml declares', () => {
  assert.equal(declaresDependencies(UMBRELLA), true);
  assert.equal(declaresDependencies('apiVersion: v2\nname: x\nversion: 1.0.0\n'), false);
  assert.equal(declaresDependencies('apiVersion: v2\nname: x\ndependencies: []\n'), false);
  assert.equal(declaresDependencies(': not yaml : ['), false);
});

test('a failed dependency build is told apart: a network that did not answer is offline, anything else a broken lock', () => {
  assert.equal(dependencyFailureOf('Error: could not download oci://ghcr.io/starci183/charts/postgresql: Get "https://ghcr.io/v2/...": dial tcp: lookup ghcr.io: no such host'), 'offline');
  assert.equal(dependencyFailureOf('proxyconnect tcp: dial tcp 127.0.0.1:9: connectex: No connection could be made because the target machine actively refused it.'), 'offline');
  assert.equal(dependencyFailureOf('Error: the lock file (Chart.lock) is out of sync with the dependencies file (Chart.yaml). Please update the dependencies'), 'lock');
  assert.equal(dependencyFailureOf('Error: chart "minio" version "0.2.9" not found in oci://ghcr.io/starci183/charts repository'), 'lock');
});

test('a chart with a Chart.lock and no charts/ folder: helm dependency build runs in a temporary copy first, then lint and template judge the copy; the working tree is never written', async (t) => {
  const root = umbrellaRoot(t);
  const { run, asked } = recordingRun((argv) => ({ status: 0, stdout: argv[1] === 'template' ? RENDERED : '' }));
  const result = await runDistributionChecks({ repoRoot: root, tracked: UMBRELLA_TRACKED, run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(result.findings, []);
  const build = asked[0];
  assert.deepEqual(build?.argv, ['helm', 'dependency', 'build', '.'], 'the dependencies are built before anything else');
  assert.ok(build !== undefined && !path.resolve(build.cwd).startsWith(path.resolve(root)), 'in a copy outside the app root');
  assert.equal(build?.lock, true, 'the copy carries the tracked Chart.lock, so the pinned versions are fetched');
  assert.equal(path.basename(build?.cwd ?? ''), 'nivo-os');
  const helm = asked.slice(1).filter((entry) => entry.argv[0] === 'helm');
  assert.deepEqual(helm.map((entry) => entry.argv[1]), ['lint', 'template', 'lint', 'template'], 'once per ci values file');
  for (const entry of helm) {
    const chartArg = entry.argv[1] === 'lint' ? entry.argv[2] : entry.argv[3];
    assert.equal(chartArg, build?.cwd, 'lint and template read the copy whose charts/ the build filled');
    const values = entry.argv[entry.argv.indexOf('-f') + 1] ?? '';
    assert.ok(path.isAbsolute(values) && values.startsWith(path.join(root, 'charts', 'nivo-os', 'ci')), `the values file is the tracked one: ${values}`);
  }
  assert.ok(result.lines.includes('  distribution helm dependency build charts/nivo-os: green'));
  assert.equal(fs.existsSync(path.join(root, 'charts/nivo-os/charts')), false, 'the app tree gains no charts/ folder');
  assert.equal(fs.existsSync(build?.cwd ?? ''), false, 'the copy is removed afterwards');
});

test('a chart without dependencies is judged in place, with no dependency build', async (t) => {
  const { run, asked } = fakeRun((argv) => ({ status: 0, stdout: argv[1] === 'template' ? RENDERED : '' }));
  await runDistributionChecks({ repoRoot: appRoot(t), tracked: ['charts/x/Chart.yaml'], run, env: {}, which: () => '/bin/tool' });
  assert.ok(!asked.some((argv) => argv[1] === 'dependency'));
  assert.deepEqual(asked.filter((argv) => argv[0] === 'helm').map((argv) => argv.slice(0, 3).join(' ')), ['helm lint charts/x', 'helm template release']);
});

test('an offline dependency build is HFS_DIST_DEPS_FAILED, a warning on a dev machine and an error in CI, and the chart is not linted', async (t) => {
  const offline = { status: 1, stderr: 'Error: could not download oci://ghcr.io/starci183/charts/postgresql: dial tcp: lookup ghcr.io: no such host' };
  const dev = recordingRun((argv) => (argv[1] === 'dependency' ? offline : { status: 0 }));
  const local = await runDistributionChecks({ repoRoot: umbrellaRoot(t), tracked: UMBRELLA_TRACKED, run: dev.run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(local.findings.map((finding) => [finding.code, finding.level]), [[DIST_DEPS_FAILED, 'warning']]);
  assert.match(local.findings[0]?.message ?? '', /could not reach a chart repository/u);
  assert.match(local.findings[0]?.message ?? '', /no such host/u);
  assert.deepEqual(dev.asked.map((entry) => entry.argv[1]), ['dependency'], 'no lint or template of a chart whose dependencies are missing');
  const inCiRun = recordingRun((argv) => (argv[1] === 'dependency' ? offline : { status: 0 }));
  const ci = await runDistributionChecks({ repoRoot: umbrellaRoot(t), tracked: UMBRELLA_TRACKED, run: inCiRun.run, env: { CI: 'true' }, which: () => '/bin/tool' });
  assert.deepEqual(ci.findings.map((finding) => [finding.code, finding.level]), [[DIST_DEPS_FAILED, 'error']]);
});

test('a broken lock is HFS_DIST_DEPS_FAILED, an error on every machine, naming the lock and the fix', async (t) => {
  const { run } = recordingRun((argv) => (argv[1] === 'dependency' ? { status: 1, stderr: 'Error: the lock file (Chart.lock) is out of sync with the dependencies file (Chart.yaml). Please update the dependencies' } : { status: 0 }));
  const result = await runDistributionChecks({ repoRoot: umbrellaRoot(t), tracked: UMBRELLA_TRACKED, run, env: {}, which: () => '/bin/tool' });
  assert.deepEqual(result.findings.map((finding) => [finding.code, finding.level]), [[DIST_DEPS_FAILED, 'error']]);
  assert.match(result.findings[0]?.message ?? '', /charts\/nivo-os\/Chart\.lock cannot be built/u);
  assert.match(result.findings[0]?.message ?? '', /helm dependency update charts\/nivo-os/u);
  assert.ok(result.lines.some((line) => line.includes('helm dependency build charts/nivo-os: red')));
});

test('a local file:// dependency resolves in the copy: the sibling chart of the tracked charts/ tree is copied beside it', async (t) => {
  const root = umbrellaRoot(t);
  const tracked = [...UMBRELLA_TRACKED, 'charts/common/Chart.yaml', 'charts/common/templates/_helpers.tpl'];
  for (const file of tracked.slice(UMBRELLA_TRACKED.length)) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), 'apiVersion: v2\nname: common\nversion: 0.1.0\n');
  }
  let sibling = false;
  const { run } = recordingRun(() => ({ status: 0 }));
  const seeing: CommandRun = async (request) => {
    if (request.argv[1] === 'dependency') sibling = fs.existsSync(path.join(request.cwd, '..', 'common', 'Chart.yaml'));
    return run(request);
  };
  await runDistributionChecks({ repoRoot: root, tracked, run: seeing, env: {}, which: () => '/bin/tool' });
  assert.equal(sibling, true);
});
