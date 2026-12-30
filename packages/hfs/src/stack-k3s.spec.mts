// proves: STACKS_K3S_KIND_MISMATCH
// proves: STACKS_IMAGES_REGISTRY_INVALID
// A k3s environment (runtime k3s, deploy.kind k3s) and the registry `images.registry` of an app (contexts/release/target/k3s-declare.yaml):
// the deploy block is judged by normalizeDeploy, the verbs render, deploy, verify, status and rollback run against a fake SSH runner, the chart packs
// to a real ustar archive, and the CI workflows log in to and push to the declared registry (ghcr.io when none).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { gunzipSync } from 'node:zlib';
import { normalizeDeploy } from '../runtime/scripts/hfs/stack-deploy-config.mjs';
import { imagePrefix, imageRepository, normalizeImagesRegistry } from '../runtime/scripts/hfs/stack-images-registry.mjs';
import { stacksDeployFindings } from '../runtime/scripts/hfs/rules/stacks-deploy.mjs';
import { loadDeployConfig } from '../stack/config.mjs';
import { stackContext } from '../stack/context.mjs';
import { deployK3s, generatedValues, imageReferences, installScript, manifests, renderK3s, rollbackK3s, statusK3s, verifyK3s } from '../stack/k3s.mjs';
import { filesBelow, packBase64 } from '../stack/k3s-pack.mjs';
import { stackMain } from '../stack/cli.mjs';
import { readDeclaredStack, stackWorkflowVariables } from '../managed/stack-images.mjs';
import type { Runner } from '../stack/remote.mjs';

const REGISTRY = { host: 'registry.nivo.vn', namespace: 'nivo', pushSecret: { username: 'REGISTRY_USERNAME', password: 'REGISTRY_PASSWORD' }, pullSecret: { name: 'nivo-registry', member: 'registry', usernameKey: 'REGISTRY_PULL_USER', passwordKey: 'REGISTRY_PULL_TOKEN' } };
const DEPLOY = {
  kind: 'k3s',
  remote: { host: 'nivo-vps', sealed: 'vps' },
  k3s: { namespace: 'nivo-control', chart: 'charts/nivo-control', values: ['infra/k3s/values.yaml'], secrets: [{ name: 'license-env', member: 'license', keys: ['LICENSE_SIGNING_KEY'] }] },
  images: { landing: { app: 'landing' }, license: { app: 'license' } },
  verify: { http: [{ name: 'landing', url: 'https://nivo.vn/', status: 200 }] },
};
const DECLARATION = `schema: starci/application-stacks
images:
  registry:
    host: registry.nivo.vn
    namespace: nivo
    pushSecret: {username: REGISTRY_USERNAME, password: REGISTRY_PASSWORD}
    pullSecret: {name: nivo-registry, member: registry, usernameKey: REGISTRY_PULL_USER, passwordKey: REGISTRY_PULL_TOKEN}
stacks:
  control: {summary: the control plane}
environments:
  prod/control:
    status: supported
    runtime: k3s
    components: {}
    runbook: README.md
    secrets: []
    deploy:
      kind: k3s
      remote: {host: nivo-vps, sealed: vps}
      k3s:
        namespace: nivo-control
        chart: charts/nivo-control
        values: [infra/k3s/values.yaml]
        secrets:
          - {name: license-env, member: license, keys: [LICENSE_SIGNING_KEY]}
      images:
        landing: {app: landing}
        license: {app: license}
      verify:
        http:
          - {name: landing, url: "https://nivo.vn/", status: 200}
`;

const roots: string[] = [];
test.after(() => { for (const root of roots) fs.rmSync(root, { recursive: true, force: true }); });

/** An app with a k3s environment `control`: the declaration, the chart, the values file and two sealed members. */
function tree(change: (declaration: string) => string = (text) => text): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-k3s-'));
  roots.push(root);
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  write('hfs.json', JSON.stringify({ project: 'nivo' }));
  write('.starcistacks/application-stacks.yaml', change(DECLARATION));
  write('.starcistacks/prod/control/README.md', '# control\n');
  write('.starcistacks/prod/control/infra/k3s/values.yaml', 'replicas: 1\n');
  for (const member of ['vps', 'license', 'registry']) write(`.starcistacks/prod/control/secrets/${member}.enc.yaml`, 'sops: {}\n');
  write('charts/nivo-control/Chart.yaml', 'apiVersion: v2\nname: nivo-control\nversion: 0.1.0\n');
  write('charts/nivo-control/templates/deploy.yaml', 'kind: Deployment\n');
  return root;
}

const probeOf = (root: string) => ({ exists: (rel: string) => fs.existsSync(path.join(root, '.starcistacks/prod/control', rel)), repoExists: (rel: string) => fs.existsSync(path.join(root, rel)), members: new Set(['vps', 'license', 'registry']) });
const messages = (problems: Array<{ at: string; message: string }>): string => problems.map((problem) => `${problem.at}: ${problem.message}`).join('\n');

test('a k3s deploy block normalises: release defaults to the namespace, the registry comes from images.registry', () => {
  const root = tree();
  const { registry } = normalizeImagesRegistry(REGISTRY);
  const { config, problems } = normalizeDeploy(structuredClone(DEPLOY), { project: 'nivo', probe: probeOf(root), imagesRegistry: registry });
  assert.deepEqual(problems, []);
  assert.equal(config?.kind, 'k3s');
  assert.equal(config?.k3s?.release, 'nivo-control');
  assert.equal(config?.k3s?.kubeconfig, '/etc/rancher/k3s/k3s.yaml');
  assert.equal(config?.k3s?.timeoutSeconds, 600);
  assert.equal(config?.registry.host, 'registry.nivo.vn');
  assert.equal(config?.registry.namespace, 'nivo');
  assert.equal(config?.registry.pullSecret?.name, 'nivo-registry');
});

test('a k3s deploy block refuses what a chart owns, a missing chart, a value file outside infra/k3s and an unknown member', () => {
  const root = tree();
  const bad = { ...structuredClone(DEPLOY), volumes: ['data'], k3s: { namespace: 'Nivo', chart: 'charts/missing', values: ['runtime/env.yaml'], secrets: [{ name: 'a', member: 'nobody', keys: ['K'] }] } };
  const text = messages(normalizeDeploy(bad, { project: 'nivo', probe: probeOf(root) }).problems);
  assert.match(text, /deploy\.volumes: belongs to a docker-swarm environment/);
  assert.match(text, /deploy\.k3s\.namespace/);
  assert.match(text, /charts\/missing\/Chart\.yaml does not exist/);
  assert.match(text, /deploy\.k3s\.values\[0\].*must be below infra\/k3s\//);
  assert.match(text, /sealed member nobody/);
  assert.match(messages(normalizeDeploy({ kind: 'k3s' }, { project: 'nivo', probe: probeOf(root) }).problems), /deploy\.k3s: a k3s environment declares/);
  assert.match(messages(normalizeDeploy({ k3s: DEPLOY.k3s }, { project: 'nivo', probe: probeOf(root) }).problems), /declare deploy\.kind: k3s/);
});

test('images.registry: ghcr.io stays the default, another host needs a namespace and a push secret, names only', () => {
  assert.equal(normalizeImagesRegistry(undefined).registry, null);
  assert.deepEqual(normalizeImagesRegistry({ host: 'ghcr.io' }).problems, []);
  const text = messages(normalizeImagesRegistry({ host: 'registry.nivo.vn' }).problems);
  assert.match(text, /images\.registry\.namespace: is required/);
  assert.match(text, /images\.registry\.pushSecret: is required/);
  assert.match(messages(normalizeImagesRegistry({ host: 'ghcr.io', namespace: 'x' }).problems), /namespace belongs to another registry/);
  assert.match(messages(normalizeImagesRegistry({ ...REGISTRY, pushSecret: { username: 'lower', password: 'P' } }).problems), /pushSecret\.username/);
  assert.equal(normalizeImagesRegistry(REGISTRY).problems.every((problem) => problem.code === 'STACKS_IMAGES_REGISTRY_INVALID'), true);
});

test('an image repository is <host>/<namespace>/<app>, and ghcr.io keeps <owner>/<project>-<app>', () => {
  const nivo = { host: 'registry.nivo.vn', namespace: 'nivo' };
  assert.equal(imageRepository({ registry: nivo, owner: 'o', project: 'p', app: 'api' }), 'registry.nivo.vn/nivo/api');
  assert.equal(imageRepository({ registry: null, owner: 'o', project: 'p', app: 'api' }), 'ghcr.io/o/p-api');
  assert.equal(imagePrefix(nivo, 'p'), 'registry.nivo.vn/nivo/');
  assert.equal(imagePrefix(null, 'p'), 'ghcr.io/${owner}/p-');
});

test('`stacks-deploy-config-invalid` judges a k3s environment and images.registry, and a runtime/kind mismatch is its own finding', () => {
  const root = tree();
  const input = { repoRoot: root, repo: { kind: 'app' }, isRoot: true } as Parameters<typeof stacksDeployFindings>[0];
  assert.deepEqual(stacksDeployFindings(input).map((finding) => finding.message), []);
  const mismatched = tree((text) => text.replace('    runtime: k3s\n', '    runtime: docker-swarm\n'));
  const codes = stacksDeployFindings({ ...input, repoRoot: mismatched }).map((finding) => finding.code);
  assert.ok(codes.includes('STACKS_K3S_KIND_MISMATCH'), codes.join(','));
  const broken = tree((text) => text.replace('    namespace: nivo\n', ''));
  assert.ok(stacksDeployFindings({ ...input, repoRoot: broken }).some((finding) => finding.code === 'STACKS_IMAGES_REGISTRY_INVALID'));
});

test('the chart packs to a ustar archive that unpacks to the same files', () => {
  const root = tree();
  const files = [...filesBelow(path.join(root, 'charts/nivo-control'), 'chart'), { name: 'values.generated.json', data: Buffer.from('{}\n') }];
  const tar = gunzipSync(Buffer.from(packBase64(files), 'base64'));
  assert.equal(tar.length % 512, 0);
  const found: Record<string, string> = {};
  for (let at = 0; tar[at] !== 0; ) {
    const name = tar.subarray(at, at + 100).toString('utf8').replace(/\0.*$/su, '');
    const size = Number.parseInt(tar.subarray(at + 124, at + 135).toString('ascii'), 8);
    const sum = Number.parseInt(tar.subarray(at + 148, at + 154).toString('ascii'), 8);
    const header = Buffer.from(tar.subarray(at, at + 512));
    header.write('        ', 148, 'ascii');
    assert.equal(header.reduce((total, byte) => total + byte, 0), sum, `checksum of ${name}`);
    found[name] = tar.subarray(at + 512, at + 512 + size).toString('utf8');
    at += 512 + Math.ceil(size / 512) * 512;
  }
  assert.deepEqual(Object.keys(found).sort(), ['chart/Chart.yaml', 'chart/templates/deploy.yaml', 'values.generated.json']);
  assert.equal(found['chart/templates/deploy.yaml'], 'kind: Deployment\n');
});

function setup(change?: (declaration: string) => string) {
  const root = tree(change);
  const out: string[] = [];
  const members: Record<string, Record<string, string>> = {
    license: { LICENSE_SIGNING_KEY: 'sign-secret' },
    registry: { REGISTRY_PULL_USER: 'puller', REGISTRY_PULL_TOKEN: 'pull-secret' },
  };
  const sops = { decrypt: (file: string) => members[path.basename(file).replace('.enc.yaml', '')] ?? {}, updateKeys: () => {} };
  const ctx = stackContext({ cwd: root, env: {}, sops, stdout: (text) => out.push(text), stderr: (text) => out.push(text), sleep: async () => {}, fetch: (async () => new Response('ok', { status: 200 })) as typeof fetch });
  const config = loadDeployConfig({ repoRoot: root, env: 'prod/control' });
  return { root, ctx, config, out };
}

/** A runner that records every command and its stdin, and answers the helm and kubectl queries of a healthy release. */
function fakeRunner(overrides: (command: string) => { status: number; stdout?: string; stderr?: string } | undefined = () => undefined) {
  const calls: Array<{ command: string; input: string | undefined }> = [];
  const run = ((command: string, options: { input?: string | undefined } = {}) => {
    calls.push({ command, input: options.input });
    const custom = overrides(command);
    if (custom) return { status: custom.status, stdout: custom.stdout ?? '', stderr: custom.stderr ?? '' };
    if (command.includes('helm status')) return { status: 0, stdout: JSON.stringify({ version: 3, info: { status: 'deployed' } }), stderr: '' };
    if (command.includes('helm history')) return { status: 0, stdout: JSON.stringify([{ revision: 1, status: 'superseded', chart: 'nivo-control-0.1.0' }, { revision: 2, status: 'superseded', chart: 'nivo-control-0.1.0' }, { revision: 3, status: 'deployed', chart: 'nivo-control-0.1.0' }]), stderr: '' };
    if (command.includes('kubectl get')) return { status: 0, stdout: JSON.stringify({ items: [{ metadata: { name: 'landing' }, spec: { replicas: 1 }, status: { readyReplicas: 1 } }] }), stderr: '' };
    return { status: 0, stdout: '', stderr: '' };
  }) as Runner;
  run.cleanup = () => {};
  run.notes = [];
  run.argv = () => ({ command: 'ssh', args: [], env: {} });
  return { run, calls, deps: { ssh: run } };
}

test('loadDeployConfig reads a k3s environment without a stack file', () => {
  const { config } = setup();
  assert.equal(config.kind, 'k3s');
  assert.equal(config.stackFile, '');
  assert.equal(config.registry.pullSecret?.member, 'registry');
});

test('render lists the values, the images and the objects by name, and writes the generated values', async () => {
  const { ctx, config, root } = setup();
  const sha = 'a'.repeat(40);
  const result = await renderK3s(ctx, config, { sourceSha: sha, out: path.join(root, 'out') });
  assert.equal(result.ok, true);
  assert.match(result.lines.join('\n'), /image: landing registry\.nivo\.vn\/nivo\/landing:sha-a{40}/);
  assert.match(result.lines.join('\n'), /apply: Secret license-env/);
  assert.match(result.lines.join('\n'), /apply: Secret nivo-registry/);
  const values = JSON.parse(fs.readFileSync(path.join(root, 'out/values.generated.json'), 'utf8'));
  assert.deepEqual(values.image, { repositoryPrefix: 'registry.nivo.vn/nivo', tag: `sha-${sha}` });
  assert.deepEqual(values.registry, { host: 'registry.nivo.vn', pullSecretName: 'nivo-registry' });
  assert.equal(JSON.stringify(result).includes('sign-secret'), false);
});

test('an explicit --image must be pinned by digest, a service without one needs --sha, and an unknown service is refused', () => {
  const { config } = setup();
  assert.throws(() => imageReferences(config, { images: { landing: 'registry.nivo.vn/nivo/landing:latest' } }), /pinned by @sha256/);
  assert.throws(() => imageReferences(config, {}), /no image given for landing/);
  assert.throws(() => imageReferences(config, { sourceSha: 'abcdef1', images: { nope: 'x' } }), /not an image of the deploy block/);
  const pinned = `registry.nivo.vn/nivo/landing@sha256:${'b'.repeat(64)}`;
  assert.equal(imageReferences(config, { sourceSha: 'abcdef1', images: { landing: pinned } }).landing, pinned);
  assert.deepEqual(generatedValues(config, { landing: pinned, license: pinned }, {}).images, { landing: pinned, license: pinned });
});

test('deploy is a dry run until --execute and reaches no server', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  const result = await deployK3s(ctx, config, { sourceSha: 'abcdef1' }, deps);
  assert.equal(result.ok, true);
  assert.match(result.lines.join('\n'), /dry run: would deploy: helm upgrade --install --atomic nivo-control/);
  assert.equal(calls.length, 0);
});

test('deploy --execute applies the Secrets on stdin, ships the chart and runs helm upgrade --install --atomic, then verifies', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  const result = await deployK3s(ctx, config, { sourceSha: 'abcdef1', execute: true, retrySeconds: 0 }, deps);
  assert.equal(result.ok, true, result.lines.join('\n'));
  const apply = calls[0]!;
  assert.match(apply.command, /^env KUBECONFIG='\/etc\/rancher\/k3s\/k3s.yaml' kubectl apply -f -$/);
  const list = JSON.parse(apply.input as string);
  assert.deepEqual(list.items.map((item: { kind: string }) => item.kind), ['Namespace', 'Secret', 'Secret']);
  assert.equal(list.items[1].stringData.LICENSE_SIGNING_KEY, 'sign-secret');
  assert.equal(list.items[2].type, 'kubernetes.io/dockerconfigjson');
  const install = calls[1]!;
  assert.match(install.command, /helm upgrade --install 'nivo-control' "\$dir\/chart" --namespace 'nivo-control' --atomic --wait --timeout 600s -f "\$dir\/values\/0-values\.yaml" -f "\$dir\/values\.generated\.json"/);
  assert.equal(install.command.includes('sign-secret'), false);
  assert.equal(gunzipSync(Buffer.from(install.input as string, 'base64')).includes('Chart.yaml'), true);
  assert.equal(JSON.stringify(result).includes('pull-secret'), false);
  assert.match(result.lines.join('\n'), /PASS {2}landing/);
  assert.match(result.lines.join('\n'), /PASS {2}release nivo-control is deployed/);
});

test('a helm failure is a failed deploy that names the atomic rollback and runs no check', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner((command) => (command.includes('helm upgrade') ? { status: 1, stderr: 'Error: timed out waiting for the condition' } : undefined));
  const result = await deployK3s(ctx, config, { sourceSha: 'abcdef1', execute: true }, deps);
  assert.equal(result.ok, false);
  assert.match(result.lines.join('\n'), /timed out waiting/);
  assert.match(result.lines.join('\n'), /rolled back by --atomic/);
  assert.equal(calls.filter(({ command }) => !command.includes('kubectl get jobs') && !command.includes('kubectl get events')).length, 2);
});

test('a helm failure prints the failed Jobs\' last log lines and the warning events, credentials in URLs masked, and no log of a Job that did not fail', async () => {
  const { ctx, config } = setup();
  const jobs = { items: [{ metadata: { name: 'nivo-control-migrate' }, status: { failed: 6 } }, { metadata: { name: 'backup' }, status: { succeeded: 1 } }] };
  const { calls, deps } = fakeRunner((command) => {
    if (command.includes('helm upgrade')) return { status: 1, stderr: 'Error: UPGRADE FAILED: pre-upgrade hooks failed: job nivo-control-migrate failed: BackoffLimitExceeded' };
    if (command.includes('kubectl get jobs')) return { status: 0, stdout: JSON.stringify(jobs) };
    if (command.includes('kubectl logs')) return { status: 0, stdout: 'connecting to postgres://app:s3cret@control-db:5432/postgres\nerror: connect ECONNREFUSED\n' };
    if (command.includes('kubectl get events')) return { status: 0, stdout: 'nivo-control-migrate-x  BackOff  Back-off restarting failed container\n' };
    return undefined;
  });
  const result = await deployK3s(ctx, config, { sourceSha: 'abcdef1', execute: true }, deps);
  const text = result.lines.join('\n');
  assert.equal(result.ok, false);
  assert.match(text, /diagnose: job nivo-control-migrate failed 6 time\(s\)/);
  assert.match(text, /ECONNREFUSED/);
  assert.match(text, /postgres:\/\/\*\*\*:\*\*\*@control-db/);
  assert.doesNotMatch(text, /s3cret/);
  assert.match(text, /BackOff {2}Back-off restarting failed container/);
  assert.equal(calls.filter(({ command }) => command.includes('kubectl logs')).length, 1);
  assert.match(calls.find(({ command }) => command.includes('kubectl logs'))?.command ?? '', /job\/nivo-control-migrate/);
});

test('deploy --tag names every image by the release tag and sets the chart\'s image.tag; a bad tag, or a tag with --sha, is refused', async () => {
  const { ctx, config } = setup();
  assert.equal(imageReferences(config, { tag: 'v0.2.0' }).landing, 'registry.nivo.vn/nivo/landing:v0.2.0');
  assert.deepEqual(generatedValues(config, {}, { tag: 'v0.2.0' }).image, { repositoryPrefix: 'registry.nivo.vn/nivo', tag: 'v0.2.0' });
  const { calls, deps } = fakeRunner();
  const result = await deployK3s(ctx, config, { tag: 'v0.2.0', execute: true, retrySeconds: 0 }, deps);
  assert.equal(result.ok, true, result.lines.join('\n'));
  const values = gunzipSync(Buffer.from(calls[1]!.input as string, 'base64')).toString('latin1');
  assert.match(values, /"tag": "v0\.2\.0"/);
  await assert.rejects(deployK3s(ctx, config, { tag: 'latest' }, deps), /STACK_RELEASE_TAG_INVALID|release tag/);
  await assert.rejects(deployK3s(ctx, config, { tag: 'v0.2.0', sourceSha: 'abcdef1' }, deps), /give one/);
});

test('deploy --rollback-on-fail rolls back to the revision before the upgrade when a check fails after it, and leaves a first install alone', async () => {
  const { ctx, config } = setup();
  const down = (command: string) => (command.includes('kubectl get') ? { status: 0, stdout: JSON.stringify({ items: [{ metadata: { name: 'landing' }, spec: { replicas: 1 }, status: { readyReplicas: 0 } }] }) } : undefined);
  const plain = fakeRunner(down);
  const told = await deployK3s(ctx, config, { tag: 'v0.2.0', execute: true, retrySeconds: 0 }, plain.deps);
  assert.equal(told.ok, false);
  assert.match(told.lines.join('\n'), /roll back with starci app stack rollback/);
  assert.equal(plain.calls.some((call) => call.command.includes('helm rollback')), false);
  const rolled = fakeRunner(down);
  const result = await deployK3s(ctx, config, { tag: 'v0.2.0', execute: true, retrySeconds: 0, rollbackOnFail: true }, rolled.deps);
  assert.equal(result.ok, false);
  assert.match(rolled.calls.at(-1)!.command, /helm rollback 'nivo-control' '2' --namespace 'nivo-control' --wait --timeout 600s$/);
  assert.match(result.lines.join('\n'), /rolled back nivo-control to revision 2 \(from 3\)/);
  assert.equal((result.data as { rolledBack?: boolean }).rolledBack, true);
  const first = fakeRunner((command) => down(command) ?? (command.includes('helm history') ? { status: 0, stdout: JSON.stringify([{ revision: 1, status: 'deployed', chart: 'nivo-control-0.1.0' }]) } : command.includes('helm status') ? { status: 0, stdout: JSON.stringify({ version: 1, info: { status: 'deployed' } }) } : undefined));
  const lone = await deployK3s(ctx, config, { tag: 'v0.2.0', execute: true, retrySeconds: 0, rollbackOnFail: true }, first.deps);
  assert.equal(lone.ok, false);
  assert.equal(first.calls.some((call) => call.command.includes('helm rollback')), false);
  assert.match(lone.lines.join('\n'), /nothing to roll back to/);
});

test('installScript removes its private directory whatever helm did, and builds chart dependencies only when a lock exists', () => {
  const { config } = setup();
  const script = installScript(config.k3s!, 120);
  assert.match(script, /trap 'rm -rf "\$dir"' EXIT/);
  assert.match(script, /Chart\.lock/);
  assert.match(installScript({ ...config.k3s!, sudo: true }, 120), /sudo env KUBECONFIG=/);
});

test('verify checks the public hosts and the release; status reports the release and drift; skipInternal needs no server', async () => {
  const { ctx, config } = setup();
  const { deps } = fakeRunner();
  const ok = await verifyK3s(ctx, config, { retrySeconds: 0 }, deps);
  assert.equal(ok.ok, true, ok.lines.join('\n'));
  const down = fakeRunner((command) => (command.includes('kubectl get') ? { status: 0, stdout: JSON.stringify({ items: [{ metadata: { name: 'license' }, spec: { replicas: 2 }, status: { readyReplicas: 1 } }] }) } : undefined));
  const bad = await verifyK3s(ctx, config, { retrySeconds: 0, skipPublic: true }, down.deps);
  assert.equal(bad.ok, false);
  assert.match(bad.lines.join('\n'), /FAIL {2}every workload is ready {2}license 1\/2/);
  const publicOnly = await verifyK3s(ctx, config, { retrySeconds: 0, skipInternal: true });
  assert.equal(publicOnly.ok, true);
  const status = await statusK3s(ctx, config, {}, deps);
  assert.equal(status.ok, true);
  assert.match(status.lines.join('\n'), /status: nivo-control deployed, revision 3/);
  const none = await statusK3s(ctx, config, {}, fakeRunner((command) => (command.includes('helm') ? { status: 1, stderr: 'release: not found' } : undefined)).deps);
  assert.match(none.lines.join('\n'), /has no helm release/);
});

test('rollback goes to the revision before the current one, or --release; a dry run changes nothing', async () => {
  const { ctx, config } = setup();
  const dry = fakeRunner();
  const planned = await rollbackK3s(ctx, config, {}, dry.deps);
  assert.match(planned.lines.join('\n'), /dry run: would helm rollback nivo-control 2 \(from revision 3\)/);
  assert.equal(dry.calls.some((call) => call.command.includes('helm rollback')), false);
  const done = fakeRunner();
  const result = await rollbackK3s(ctx, config, { execute: true, release: '1' }, done.deps);
  assert.equal(result.ok, true);
  assert.match(done.calls.at(-1)!.command, /helm rollback 'nivo-control' '1' --namespace 'nivo-control' --wait --timeout 600s$/);
  await assert.rejects(rollbackK3s(ctx, config, { release: 'latest' }, done.deps), /helm revision number/);
});

test('the manifests carry the Secrets by name only until they are opened', () => {
  const { ctx, config } = setup();
  const named = manifests(ctx, config as Parameters<typeof manifests>[1], { open: false });
  assert.deepEqual(named.map((item) => `${item.kind}/${item.name}`), ['Namespace/nivo-control', 'Secret/license-env', 'Secret/nivo-registry']);
  assert.equal(JSON.stringify(named).includes('sign-secret'), false);
});

test('stack verbs of a k3s environment: a Swarm verb is refused naming what it takes, and a Swarm-only flag too', async () => {
  const { root } = setup();
  let err = '';
  const io = { cwd: root, env: {}, stdout: () => {}, stderr: (text: string) => { err += text; } };
  assert.equal(await stackMain(['prepare', '--env', 'prod/control'], io), 2);
  assert.match(err, /STACK_K3S_UNSUPPORTED: stack prepare is a Swarm verb: a k3s environment takes render, deploy, verify, status, rollback, rotate-login, run-command, preflight, seed, connect, disconnect/);
  err = '';
  assert.equal(await stackMain(['deploy', '--env', 'prod/control', '--urgent', '--reason', 'x'], io), 2);
  assert.match(err, /STACK_K3S_UNSUPPORTED: a k3s deploy takes --image, --sha, --tag, --rollback-on-fail and --execute/);
  let printed = '';
  const code = await stackMain(['render', '--env', 'prod/control', '--sha', 'abcdef1', '--json'], { ...io, stdout: (text) => { printed += text; } });
  assert.equal(code, 0);
  assert.equal(JSON.parse(printed).release, 'nivo-control');
});

test('CI logs in to and pushes to images.registry when it is declared, and to ghcr.io with the workflow token when it is not', () => {
  const root = tree();
  const declared = stackWorkflowVariables(readDeclaredStack(root), 'nivo', [{ name: 'landing', file: 'fe/apps/landing/Dockerfile' }], '22');
  assert.equal(declared.imageRegistryHost, 'registry.nivo.vn');
  assert.equal(declared.imageRegistryUsername, '${{ secrets.REGISTRY_USERNAME }}');
  assert.equal(declared.imageRegistryPassword, '${{ secrets.REGISTRY_PASSWORD }}');
  assert.equal(declared.imageRepoPrefix, 'registry.nivo.vn/nivo/');
  assert.equal(declared.imageRefPattern, String.raw`registry\.nivo\.vn`);
  const plain = stackWorkflowVariables({ images: [], passEnv: [] }, 'nivo', [], '22');
  assert.equal(plain.imageRegistryHost, 'ghcr.io');
  assert.equal(plain.imageRegistryUsername, '${{ github.actor }}');
  assert.equal(plain.imageRegistryPassword, '${{ github.token }}');
  assert.equal(plain.imageRepoPrefix, 'ghcr.io/${owner}/nivo-');
  assert.equal(plain.imageRefPattern, String.raw`ghcr\.io`);
});
