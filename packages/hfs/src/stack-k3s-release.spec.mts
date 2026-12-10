// proves: STACKS_IMAGE_CHART_INVALID
// The release of an app whose deploy target is k3s (contexts/project/edition.md "Deploy targets"): `stack build-args` reads a k3s environment, one app
// publishes several images with their own build values (`deploy.images.<service>.image`), a release tag publishes the Helm charts of `images.charts`,
// stack-deploy.yml is rendered only while a Swarm environment exists, a k3s environment names no server unless it wants the SSH verbs, R453 reads the
// rosters of every declared environment, and the registry login names of `images.registry.pushSecret` are no drift and no plaintext secret.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { normalizeImageCharts } from '../runtime/scripts/hfs/stack-images-registry.mjs';
import { stacksDeployFindings } from '../runtime/scripts/hfs/rules/stacks-deploy.mjs';
import { ciCustodyFindings } from '../runtime/scripts/hfs/rules/ci-custody.mjs';
import { secretHits } from '../runtime/scripts/lib/secret-patterns.mjs';
import { declaredImages, rosterFiles } from '../cache/distribution-checks.mjs';
import { loadDeployConfig } from '../stack/config.mjs';
import { stackContext } from '../stack/context.mjs';
import { deployK3s, renderK3s, imageReferences } from '../stack/k3s.mjs';
import { stackMain } from '../stack/cli.mjs';
import { declaredStack, readDeclaredStack, stackWorkflowVariables } from '../sync/stack-images.mjs';
import { deployableApps, retiredFiles } from '../sync/index.mjs';
import { loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const CHARTS = '    - {path: charts/nivo-os, repository: oci://registry.nivo.vn/nivo/charts}\n';
const DECLARATION = `schema: starci/application-stacks@1
images:
  registry:
    host: registry.nivo.vn
    namespace: nivo
    pushSecret: {username: NIVO_REGISTRY_PUSH_USER, password: NIVO_REGISTRY_PUSH_TOKEN}
  charts:
${CHARTS}environments:
  control:
    status: supported
    runtime: k3s
    components: {}
    runbook: README.md
    secrets: []
    deploy:
      kind: k3s
      auto: false
      k3s:
        namespace: nivo-control
        chart: charts/nivo-control
        values: [infra/k3s/values.yaml]
      images:
        admin:
          app: admin
          buildArgs:
            values: {NEXT_PUBLIC_ADMIN_MODE: saas}
        admin-control:
          app: admin
          image: admin-control
          buildArgs:
            values: {NEXT_PUBLIC_ADMIN_MODE: control, NEXT_PUBLIC_LICENSE_URL: "https://license.nivo.vn"}
`;
const SHA = 'a'.repeat(40);

/** An app with the k3s environment `control` and no server: the declaration, both charts and the values file. */
function tree(t: TestContext, change: (declaration: string) => string = (text) => text): string {
  const root = mkdtemp(t, 'hfs-k3s-release-');
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  write('hfs.json', JSON.stringify({ project: 'nivo' }));
  write('.starcistacks/application-stacks.yaml', change(DECLARATION));
  write('.starcistacks/control/README.md', '# control\n');
  write('.starcistacks/control/infra/k3s/values.yaml', 'replicas: 1\n');
  write('charts/nivo-control/Chart.yaml', 'apiVersion: v2\nname: nivo-control\nversion: 0.1.0\n');
  write('charts/nivo-control/templates/a.yaml', 'kind: ConfigMap\n');
  write('charts/nivo-os/Chart.yaml', 'apiVersion: v2\nname: nivo-os\nversion: 0.1.0\n');
  return root;
}
const findings = (root: string) => stacksDeployFindings({ repoRoot: root, repo: { kind: 'app' }, isRoot: true } as Parameters<typeof stacksDeployFindings>[0]);
const io = (root: string) => {
  const out = { stdout: '', stderr: '' };
  return { out, io: { cwd: root, env: {}, stdout: (text: string) => { out.stdout += text; }, stderr: (text: string) => { out.stderr += text; } } };
};

test('R294 passes a k3s environment with no server, two images of one app and a chart to publish', (t) => {
  assert.deepEqual(findings(tree(t)).map((finding) => finding.message), []);
});

test('stack build-args reads a k3s environment and takes the published image name: the variant prints its own values', async (t) => {
  const root = tree(t);
  const saas = io(root);
  assert.equal(await stackMain(['build-args', '--env', 'control', '--image', 'admin'], saas.io), 0, saas.out.stderr);
  assert.equal(saas.out.stdout, 'NEXT_PUBLIC_ADMIN_MODE=saas\n');
  const control = io(root);
  assert.equal(await stackMain(['build-args', '--env', 'control', '--image', 'admin-control'], control.io), 0, control.out.stderr);
  assert.match(control.out.stdout, /NEXT_PUBLIC_ADMIN_MODE=control\n/);
  assert.match(control.out.stdout, /NEXT_PUBLIC_LICENSE_URL=https:\/\/license\.nivo\.vn\n/);
  const unknown = io(root);
  assert.equal(await stackMain(['build-args', '--env', 'control', '--image', 'web'], unknown.io), 2);
  assert.match(unknown.out.stderr, /STACK_IMAGE_UNKNOWN/);
  const usage = io(root);
  assert.equal(await stackMain(['build-args', '--env', 'control'], usage.io), 2);
  assert.match(usage.out.stderr, /STACK_USAGE: stack build-args takes one --image/);
});

test('an image variant is published under its own name, and two services that publish one name must build it alike', (t) => {
  const root = tree(t);
  const config = loadDeployConfig({ repoRoot: root, env: 'control' });
  const refs = imageReferences(config, { sourceSha: SHA });
  assert.equal(refs['admin'], `registry.nivo.vn/nivo/admin:sha-${SHA}`);
  assert.equal(refs['admin-control'], `registry.nivo.vn/nivo/admin-control:sha-${SHA}`);
  const clash = tree(t, (text) => text.replace('image: admin-control', 'image: admin'));
  assert.ok(findings(clash).some((finding) => /names the app itself/.test(finding.message)));
  const other = tree(t, (text) => text.replace('image: admin-control\n', 'image: shared\n').replace('        admin:\n          app: admin\n', '        admin:\n          app: admin\n          image: shared\n'));
  assert.ok(findings(other).some((finding) => /publishes the image shared as admin does, built differently/.test(finding.message)), findings(other).map((finding) => finding.message).join('\n'));
});

test('images.yml builds one matrix entry per published name from the app\'s Dockerfile, each with its own build values', () => {
  const manifest = loadSlotManifest();
  // reason: hfs.json declarations are JSON trees; sync reads the resolved app.
  const app = resolveRepoDeclaration(manifest, { hfs: manifest.major, kind: 'app', project: 'nivo', edition: 'lite', sides: { fe: { apps: [{ name: 'admin', kind: 'next' }] } } }) as Parameters<typeof deployableApps>[0];
  const stack = declaredStack({ environments: { control: { runtime: 'k3s', deploy: { kind: 'k3s', images: { admin: { app: 'admin', buildArgs: { values: { A: '1' } } }, 'admin-control': { app: 'admin', image: 'admin-control', buildArgs: { values: { A: '2' } } } } } } } });
  const apps = deployableApps(app, { hasImage: () => true }, stack);
  const admins = apps.filter((entry) => entry.name.startsWith('admin'));
  assert.deepEqual(admins.map((entry) => entry.name), ['admin', 'admin-control']);
  assert.equal(admins[0]!.file, admins[1]!.file, 'both build from the admin Dockerfile');
  const workflow = stackWorkflowVariables(stack, 'nivo', apps, '22').imageJobs ?? '';
  assert.match(workflow, /- name: admin-control\n\s+file: fe\/apps\/admin\/Dockerfile\n\s+deployed: true\n\s+args: true/);
  assert.match(workflow, /starci app stack build-args --env control --image "\$IMAGE_NAME"/);
});

test('a k3s environment without a server renders, and refuses the verbs that would reach a server', async (t) => {
  const root = tree(t);
  const ctx = stackContext({ cwd: root, env: {}, stdout: () => {}, stderr: () => {} });
  const config = loadDeployConfig({ repoRoot: root, env: 'control' });
  assert.equal(config.k3s?.remote, false);
  assert.equal((await renderK3s(ctx, config, { sourceSha: SHA })).ok, true);
  await assert.rejects(deployK3s(ctx, config, { sourceSha: SHA }), /STACK_K3S_NO_REMOTE|names no server/);
});

test('R294 refuses deploy.auto on a k3s environment: CI deploys Swarm environments only', (t) => {
  const root = tree(t, (text) => text.replace('      auto: false\n', '      auto: true\n'));
  assert.ok(findings(root).some((finding) => /never deployed by CI/.test(finding.message)));
});

test('STACKS_IMAGE_CHART_INVALID: images.charts names a chart folder with a Chart.yaml and a repository under the registry', () => {
  const registry = { host: 'registry.nivo.vn', namespace: 'nivo' } as Parameters<typeof normalizeImageCharts>[1]['registry'];
  const has = (chart: string) => chart === 'charts/nivo-os';
  const ok = normalizeImageCharts([{ path: 'charts/nivo-os', repository: 'oci://registry.nivo.vn/nivo/charts' }], { registry, hasChart: has });
  assert.deepEqual(ok.problems, []);
  assert.deepEqual(ok.charts, [{ path: 'charts/nivo-os', repository: 'oci://registry.nivo.vn/nivo/charts' }]);
  const bad = (block: unknown) => normalizeImageCharts(block, { registry, hasChart: has }).problems;
  assert.ok(bad([{ path: 'charts/missing', repository: 'oci://registry.nivo.vn/nivo/charts' }]).length > 0, 'no Chart.yaml');
  assert.ok(bad([{ path: 'charts/nivo-os', repository: 'oci://ghcr.io/nivo/charts' }]).length > 0, 'another registry host');
  assert.ok(bad([{ path: 'charts/nivo-os', repository: 'oci://registry.nivo.vn/other/charts' }]).length > 0, 'outside the namespace');
  assert.ok(bad([{ path: 'charts/nivo-os', repository: 'oci://registry.nivo.vn/nivo/charts' }, { path: 'charts/nivo-os', repository: 'oci://registry.nivo.vn/nivo/charts' }]).length > 0, 'listed twice');
  assert.ok(bad([{ path: 'charts/nivo-os', repository: 'oci://registry.nivo.vn/nivo/charts', extra: 1 }]).length > 0, 'closed fields');
  assert.ok(bad([{ path: 'charts/missing', repository: 'x' }]).every((problem) => problem.code === 'STACKS_IMAGE_CHART_INVALID'));
});

test('a release tag run packages each chart at the tag version and pushes it with the registry login; ci.yml says what the tag does', (t) => {
  const stack = readDeclaredStack(tree(t));
  assert.deepEqual(stack.charts, [{ path: 'charts/nivo-os', repository: 'oci://registry.nivo.vn/nivo/charts' }]);
  const variables = stackWorkflowVariables(stack, 'nivo', [{ name: 'admin', file: 'fe/apps/admin/Dockerfile' }, { name: 'admin-control', file: 'fe/apps/admin/Dockerfile' }], '22');
  const jobs = variables.imageJobs ?? '';
  assert.match(jobs, /chart:\n\s+needs: \[image/);
  assert.match(jobs, /inputs\.release && inputs\.push/);
  assert.match(jobs, /azure\/setup-helm@[0-9a-f]{40} # v5\.1\.0/);
  assert.match(jobs, /checksum-policy: required/);
  assert.match(jobs, /helm package "\$CHART" --version "\$version" --app-version "\$version"/);
  assert.match(jobs, /REGISTRY_USER: \$\{\{ secrets\.NIVO_REGISTRY_PUSH_USER \}\}/);
  assert.match(jobs, /helm registry login registry\.nivo\.vn --username "\$REGISTRY_USER" --password-stdin/);
  assert.match(jobs, /helm push "\$FILE" "\$REPOSITORY"/);
  assert.match(variables.ciImageSecrets ?? '', /secrets: inherit/, 'the reusable images.yml reads the push login only when ci.yml hands it on');
  assert.match(variables.ciReleaseSummary ?? '', /Helm charts of images\.charts are published.*nothing deploys from CI/);
  assert.doesNotMatch(variables.verdictDeploy ?? '', /deploy: runs/);
  assert.equal(variables.ciDeployJobs ?? '', '');
});

test('stack-deploy.yml is rendered only while a Swarm environment exists; without one sync retires it', (t) => {
  assert.equal(declaredStack({ environments: { control: { runtime: 'k3s' } } }).swarm, false);
  assert.equal(declaredStack({ environments: { production: { runtime: 'docker-swarm' }, control: { runtime: 'k3s' } } }).swarm, true);
  const root = tree(t);
  fs.mkdirSync(path.join(root, '.github/workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github/workflows/stack-deploy.yml'), 'name: stack deploy\n');
  assert.ok(retiredFiles(root, { swarm: false }).includes('.github/workflows/stack-deploy.yml'));
  assert.ok(!retiredFiles(root, { swarm: true }).includes('.github/workflows/stack-deploy.yml'));
  assert.equal(readDeclaredStack(root).swarm, false);
});

test('R453 reads the key roster of every declared environment, and the images of deploy blocks and images.jobs', () => {
  const stacks = DECLARATION.replace('environments:\n', 'environments:\n  dev:\n    runtime: compose\n') + 'images_note: x\n';
  assert.deepEqual(rosterFiles(stacks), ['.starcistacks/control/runtime/env/KEYS.md', '.starcistacks/dev/runtime/env/KEYS.md']);
  const withJobs = DECLARATION.replace('  charts:\n', '  jobs: [migrate]\n  charts:\n');
  assert.deepEqual([...declaredImages(withJobs)].sort(), ['admin', 'admin-control', 'migrate']);
});

test('the push login names of images.registry are declared to CI custody and are no plaintext secret in the stack declaration', (t) => {
  const root = tree(t);
  const reads = 'name: images\non: workflow_call\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n        env:\n          A: ${{ secrets.NIVO_REGISTRY_PUSH_TOKEN }}\n          B: ${{ secrets.NIVO_REGISTRY_PUSH_USER }}\n';
  fs.mkdirSync(path.join(root, '.github/workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github/workflows/images.yml'), reads);
  const drift = ciCustodyFindings({ repoRoot: root, repo: { kind: 'app', edition: 'lite' }, isRoot: true } as Parameters<typeof ciCustodyFindings>[0])
    .filter((finding: { code: string; message: string }) => finding.code === 'CI_DECLARATION_DRIFT' && /NIVO_REGISTRY_PUSH/.test(finding.message));
  assert.deepEqual(drift, []);
  const line = '    pushSecret: {username: NIVO_REGISTRY_PUSH_USER, password: NIVO_REGISTRY_PUSH_TOKEN}\n';
  assert.deepEqual(secretHits('.starcistacks/application-stacks.yaml', line), []);
  assert.deepEqual(secretHits('infra/other.yaml', line), ['assigned-secret'], 'only the stack declaration names its secrets');
  assert.ok(secretHits('.starcistacks/application-stacks.yaml', '    password: "s3cr3t-Value-9x7q2"\n').includes('assigned-secret'), 'a value that is no key name is still a secret');
});
