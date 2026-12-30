// `starci app stack preflight` (stack/preflight.mts) proves a k3s cluster can take a release before anything is built: the chart renders, every Secret and key
// the rendered manifests reference (a helm hook Job's optional ones too) exists, the declared probes answer from inside the cluster and the server tools work
// as the deploy user. Proved here: the declaration (`deploy.k3s.preflight`, judged by `stacks-deploy-config-invalid`), the reading of a rendered stream, the verb against a fake SSH
// runner (what is asked of the server, that only key NAMES are read, the named failure codes), and the generated workflows (ci.yml preflights a release tag
// before its images, k3s-deploy.yml runs the preflight before a deploy and admits it on a tag push of a dispatch unit's actor).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadDeployConfig } from '../stack/config.mjs';
import { stackContext } from '../stack/context.mjs';
import { PLACEHOLDER_TAG, SECRET_KEYS_TEMPLATE, parseSecretKeys, preflightK3s, probeCommand, renderedObjects, secretChecks, secretUses } from '../stack/preflight.mjs';
import type { Runner } from '../stack/remote.mjs';
import { stacksDeployFindings } from '../runtime/scripts/hfs/rules/stacks-deploy.mjs';
import { stackWorkflowVariables, type DeclaredStack } from '../managed/stack-images.mjs';

const IMAGE = `busybox:1.37@sha256:${'ab'.repeat(32)}`;
const PREFLIGHT = `        preflight:
          image: ${IMAGE}
          probes:
            - {name: keycloak, url: "http://keycloak.auth.svc:8080/realms/nivo"}
            - {name: postgres, tcp: "db.data.svc:5432"}
`;
const DECLARATION = `schema: starci/application-stacks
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
      remote: {host: control-vps, sealed: vps}
      k3s:
        namespace: control
        chart: charts/control
        values: [infra/k3s/values.yaml]
        secrets:
          - {name: license-env, member: license, keys: [LICENSE_SIGNING_KEY]}
${PREFLIGHT}      images:
        license: {app: license}
`;

const roots: string[] = [];
test.after(() => { for (const root of roots) fs.rmSync(root, { recursive: true, force: true }); });

function setup(change: (text: string) => string = (text) => text, sealed: Record<string, Record<string, string>> = { license: { LICENSE_SIGNING_KEY: 'k' } }) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-preflight-'));
  roots.push(root);
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  write('hfs.json', JSON.stringify({ project: 'app' }));
  write('.starcistacks/application-stacks.yaml', change(DECLARATION));
  write('.starcistacks/prod/control/README.md', '# control\n');
  write('.starcistacks/prod/control/infra/k3s/values.yaml', 'replicas: 1\n');
  for (const member of ['vps', 'license']) write(`.starcistacks/prod/control/secrets/${member}.enc.yaml`, 'sops: {}\n');
  write('charts/control/Chart.yaml', 'apiVersion: v2\nname: control\nversion: 0.1.0\n');
  const decrypt = (file: string): Record<string, string> => sealed[path.basename(file).replace(/\.enc\.yaml$/u, '')] ?? {};
  const ctx = stackContext({ cwd: root, env: { SOPS_AGE_KEY: 'AGE-SECRET-KEY-1TEST' }, sops: { decrypt, updateKeys: () => {} } as never, stdout: () => {}, stderr: () => {}, sleep: async () => {} });
  return { root, ctx, config: () => loadDeployConfig({ repoRoot: root, env: 'prod/control' }) };
}
const problems = (change: (text: string) => string): string => {
  const { root } = setup(change);
  return stacksDeployFindings({ repoRoot: root, repo: { kind: 'app' }, isRoot: true } as Parameters<typeof stacksDeployFindings>[0]).map((finding) => finding.message).join('\n');
};

/** A rendered release: a Deployment reading two Secrets, a helm hook Job reading an optional key, a pull secret, a chart-rendered Secret. */
const RENDERED = `---
# Source: control/templates/secret.yaml
apiVersion: v1
kind: Secret
metadata: {name: control-config}
stringData: {APP_MODE: prod}
---
apiVersion: apps/v1
kind: Deployment
metadata: {name: control-license}
spec:
  template:
    spec:
      imagePullSecrets: [{name: app-registry}]
      containers:
        - name: license
          envFrom: [{secretRef: {name: license-env}}, {secretRef: {name: control-config}}]
          env:
            - name: DATABASE_URL
              valueFrom: {secretKeyRef: {name: control-db, key: DATABASE_URL}}
      volumes:
        - name: tls
          secret: {secretName: control-tls, items: [{key: tls.crt, path: tls.crt}]}
---
apiVersion: batch/v1
kind: Job
metadata:
  name: staff-seed
  annotations: {helm.sh/hook: post-install}
spec:
  template:
    spec:
      initContainers:
        - name: wait
          env:
            - name: KEYCLOAK_BE_CLIENT_SECRET
              valueFrom: {secretKeyRef: {name: control-keycloak, key: KEYCLOAK_BE_CLIENT_SECRET, optional: true}}
            - name: KEYCLOAK_ADMIN_CLIENT_SECRET
              valueFrom: {secretKeyRef: {name: control-keycloak, key: KEYCLOAK_ADMIN_CLIENT_SECRET, optional: true}}
      containers: [{name: seed}]
---
`;

/** The cluster's Secrets as the go-template prints them: names and key names only. */
const CLUSTER = 'app-registry .dockerconfigjson\ncontrol-db DATABASE_URL\ncontrol-tls tls.crt tls.key\ncontrol-keycloak KEYCLOAK_BE_CLIENT_SECRET\n';

/** A runner answering by command: the tool checks, helm template, the key listing, the namespace and the probe pods. */
function fakeRunner(answers: { tools?: number; render?: { status: number; stdout?: string; stderr?: string }; cluster?: string; probe?: number } = {}) {
  const calls: Array<{ command: string; input: string | undefined }> = [];
  const run = ((command: string, options: { input?: string | undefined } = {}) => {
    calls.push({ command, input: options.input });
    if (command.includes('helm template')) return { status: answers.render?.status ?? 0, stdout: answers.render?.stdout ?? RENDERED, stderr: answers.render?.stderr ?? '' };
    if (command.includes('kubectl get secrets')) return { status: 0, stdout: answers.cluster ?? CLUSTER, stderr: '' };
    if (command.includes('kubectl run')) return { status: answers.probe ?? 0, stdout: '', stderr: answers.probe ? 'wget: server returned error: HTTP/1.1 503' : '' };
    if (command.includes('helm version')) return { status: answers.tools ?? 0, stdout: 'v3.16.0', stderr: answers.tools ? 'helm: command not found' : '' };
    return { status: 0, stdout: '', stderr: '' };
  }) as Runner;
  run.cleanup = () => {};
  run.notes = [];
  run.argv = () => ({ command: 'ssh', args: [], env: {} });
  return { calls, deps: { ssh: run } };
}

// --- the declaration ------------------------------------------------------------------------------------------------------------------------------

test('`stacks-deploy-config-invalid` admits deploy.k3s.preflight and normalises it; a broken probe or image is a finding at its field', () => {
  assert.equal(problems((text) => text), '');
  const { config } = setup();
  assert.deepEqual(config().k3s?.preflight, { image: IMAGE, probes: [{ name: 'keycloak', url: 'http://keycloak.auth.svc:8080/realms/nivo', tcp: null }, { name: 'postgres', url: null, tcp: 'db.data.svc:5432' }] });
  assert.deepEqual(setup((text) => text.replace(PREFLIGHT, '')).config().k3s?.preflight, { image: null, probes: [] }, 'none declared: no probe, no image');
  assert.match(problems((text) => text.replace(`          image: ${IMAGE}\n`, '')), /preflight\.image: a probe runs in a pod of this image/);
  assert.match(problems((text) => text.replace(IMAGE, 'busybox:latest')), /preflight\.image: must be a digest-pinned image/);
  assert.match(problems((text) => text.replace('{name: postgres, tcp:', '{name: postgres, url: "http://x", tcp:')), /probes\[1\]: names exactly one of url/);
  assert.match(problems((text) => text.replace('db.data.svc:5432', 'db.data.svc')), /probes\[1\]\.tcp: must match/);
  assert.match(problems((text) => text.replace('"http://keycloak.auth.svc:8080/realms/nivo"', '"http://x/$(id)"')), /probes\[0\]\.url: must match/);
  assert.match(problems((text) => text.replace('name: postgres', 'name: keycloak')), /keycloak is named twice/);
  assert.match(problems((text) => text.replace('{name: postgres, tcp:', '{name: postgres, shell: true, tcp:')), /probes\[1\]/);
});

// --- the rendered manifests --------------------------------------------------------------------------------------------------------------------

test('every Secret a pod spec references is read: env keys, envFrom, volumes, imagePullSecrets, init containers and helm hooks, optional ones too', () => {
  const uses = secretUses(renderedObjects(RENDERED), 'control');
  const summary = Object.fromEntries(uses.map((entry) => [entry.name, { keys: [...entry.keys].sort(), whole: entry.whole, optional: entry.optional }]));
  assert.deepEqual(summary, {
    'app-registry': { keys: [], whole: true, optional: false },
    'license-env': { keys: [], whole: true, optional: false },
    'control-config': { keys: [], whole: true, optional: false },
    'control-db': { keys: ['DATABASE_URL'], whole: false, optional: false },
    'control-tls': { keys: ['tls.crt'], whole: false, optional: false },
    'control-keycloak': { keys: ['KEYCLOAK_ADMIN_CLIENT_SECRET', 'KEYCLOAK_BE_CLIENT_SECRET'], whole: false, optional: true },
  });
  assert.match([...uses.find((entry) => entry.name === 'control-keycloak')!.users].join(), /Job\/staff-seed \(helm hook post-install\)/);
});

test('a referenced Secret is judged against the chart, the deploy and the cluster; a missing one and a missing key are named', () => {
  const uses = secretUses(renderedObjects(RENDERED), 'control');
  const checks = secretChecks(uses, {
    rendered: new Map([['control/control-config', new Set(['APP_MODE'])]]),
    deployed: new Map([['control/license-env', new Set(['LICENSE_SIGNING_KEY'])], ['control/app-registry', new Set(['.dockerconfigjson'])]]),
    cluster: new Map([['control', parseSecretKeys(CLUSTER)]]),
  });
  const failed = checks.filter((entry) => !entry.ok).map((entry) => `${entry.code} ${entry.detail}`);
  assert.deepEqual(failed, ['STACK_PREFLIGHT_SECRET_KEY_MISSING Secret control-keycloak (on the cluster) has no key KEYCLOAK_ADMIN_CLIENT_SECRET']);
  const missing = secretChecks(uses, { rendered: new Map(), deployed: new Map(), cluster: new Map([['control', new Map()]]) });
  assert.ok(missing.every((entry) => entry.code === 'STACK_PREFLIGHT_SECRET_MISSING'), 'nothing anywhere: every one is missing');
});

test('the key listing prints names only, and a probe is wget for a url and nc -z for a tcp target', () => {
  assert.doesNotMatch(SECRET_KEYS_TEMPLATE, /\{\{\s*\$v\s*\}\}|base64|index \.data|\.data\.[A-Za-z]/u, 'the value variable is never printed');
  assert.deepEqual([...parseSecretKeys('a K1 K2\r\nb\n\n').entries()].map(([name, keys]) => [name, [...keys]]), [['a', ['K1', 'K2']], ['b', []]]);
  assert.equal(probeCommand({ name: 'kc', url: 'http://kc:8080/', tcp: null }), "wget -q -T 10 -O /dev/null 'http://kc:8080/'");
  assert.equal(probeCommand({ name: 'db', url: null, tcp: 'db.data.svc:5432' }), "nc -z -w 10 'db.data.svc' '5432'");
});

// --- the verb ----------------------------------------------------------------------------------------------------------------------------------

test('a dry run names what it would check and reaches no server', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  const result = await preflightK3s(ctx, config(), {}, deps);
  assert.equal(result.ok, true);
  assert.equal(calls.length, 0);
  const text = (result.lines ?? []).join('\n');
  assert.match(text, new RegExp(`image tag ${PLACEHOLDER_TAG}`, 'u'));
  assert.match(text, /probe keycloak from inside the cluster/);
  assert.match(text, /add --execute/);
});

test('--execute: tools, render, Secrets by key name and probes; a missing hook key fails with its code and nothing is deployed', async () => {
  const { ctx, config } = setup();
  const { calls, deps } = fakeRunner();
  const result = await preflightK3s(ctx, config(), { tag: 'v1.2.3', execute: true }, deps);
  const text = (result.lines ?? []).join('\n');
  assert.equal(result.ok, false, text);
  assert.match(text, /FAIL {2}secrets: Secret control-keycloak keys KEYCLOAK_ADMIN_CLIENT_SECRET, KEYCLOAK_BE_CLIENT_SECRET \(read by Job\/staff-seed \(helm hook post-install\); every reference is optional, and the deploy still needs it\) {2}STACK_PREFLIGHT_SECRET_KEY_MISSING/);
  assert.match(text, /PASS {2}sealed: the sealed member license holds LICENSE_SIGNING_KEY/);
  assert.match(text, /PASS {2}render: helm template control {2}3 object\(s\)/);
  assert.match(text, /PASS {2}probes: keycloak/);
  assert.match(text, /preflight red: 1 check\(s\) failed \(STACK_PREFLIGHT_SECRET_KEY_MISSING\)/);
  const commands = calls.map((call) => call.command);
  assert.ok(commands.some((command) => command.includes('helm template') && call0(calls, command)), 'helm template ships the archive on stdin');
  assert.ok(!commands.some((command) => /helm (?:upgrade|install|rollback)|kubectl (?:apply|delete|create|patch)/u.test(command)), 'nothing on the cluster changes');
  assert.ok(!commands.some((command) => /get secrets?\b[^|]*-o (?:yaml|json)|jsonpath/u.test(command)), 'no Secret is read as YAML, JSON or by jsonpath');
  assert.equal(commands.filter((command) => command.includes('kubectl run')).length, 2, 'one pod per probe');
  assert.ok(commands.filter((command) => command.includes('kubectl run')).every((command) => command.includes(IMAGE) && command.includes('--rm')));
});

test('a green cluster passes; a missing tool stops before the render; a chart that does not render is named', async () => {
  const { ctx, config } = setup();
  const green = await preflightK3s(ctx, config(), { execute: true }, fakeRunner({ cluster: `${CLUSTER.replace('control-keycloak KEYCLOAK_BE_CLIENT_SECRET', 'control-keycloak KEYCLOAK_BE_CLIENT_SECRET KEYCLOAK_ADMIN_CLIENT_SECRET')}` }).deps);
  assert.equal(green.ok, true, (green.lines ?? []).join('\n'));
  assert.match((green.lines ?? []).at(-1) ?? '', /preflight green/);

  const noHelm = fakeRunner({ tools: 127 });
  const tools = await preflightK3s(ctx, config(), { execute: true }, noHelm.deps);
  assert.equal(tools.ok, false);
  assert.match((tools.lines ?? []).join('\n'), /FAIL {2}tools: helm answers {2}STACK_PREFLIGHT_TOOL: helm: command not found/);
  assert.ok(!noHelm.calls.some((call) => call.command.includes('helm template')), 'no render without the tools');

  const broken = await preflightK3s(ctx, config(), { execute: true }, fakeRunner({ render: { status: 1, stderr: 'Error: template: control/templates/job.yaml:12: nil pointer' } }).deps);
  assert.equal(broken.ok, false);
  assert.match((broken.lines ?? []).join('\n'), /FAIL {2}render: helm template control {2}STACK_PREFLIGHT_RENDER: Error: template/);

  const probe = await preflightK3s(ctx, config(), { execute: true }, fakeRunner({ probe: 1, cluster: 'app-registry .dockerconfigjson\ncontrol-db DATABASE_URL\ncontrol-tls tls.crt\ncontrol-keycloak KEYCLOAK_BE_CLIENT_SECRET KEYCLOAK_ADMIN_CLIENT_SECRET\n' }).deps);
  assert.equal(probe.ok, false);
  assert.match((probe.lines ?? []).join('\n'), /FAIL {2}probes: keycloak: http:\/\/keycloak\.auth\.svc:8080\/realms\/nivo \(from namespace control\) {2}STACK_PREFLIGHT_PROBE/);
});

test('a sealed member without a key the deploy makes a Secret from fails, naming only the key', async () => {
  const { ctx, config } = setup((text) => text, { license: {} });
  const result = await preflightK3s(ctx, config(), { execute: true }, fakeRunner({ cluster: 'app-registry .dockerconfigjson\ncontrol-db DATABASE_URL\ncontrol-tls tls.crt\ncontrol-keycloak KEYCLOAK_BE_CLIENT_SECRET KEYCLOAK_ADMIN_CLIENT_SECRET\n' }).deps);
  assert.equal(result.ok, false);
  assert.match((result.lines ?? []).join('\n'), /FAIL {2}sealed: the sealed member license holds LICENSE_SIGNING_KEY {2}STACK_PREFLIGHT_SEALED: no value for LICENSE_SIGNING_KEY/);
});

// --- the generated workflows ----------------------------------------------------------------------------------------------------------------------

const environment = (name: string, extra: Record<string, unknown>) => ({ name, kind: 'k3s', approval: 'none', platforms: ['linux/amd64'], ...extra });
const STACK = (environments: unknown[]): DeclaredStack => ({ images: [{ service: 'api', app: 'core', buildArgs: false, sealed: false }], passEnv: [], imageEnvironments: { 'prod/control': ['core'] }, environments, imageCache: 'gha' } as unknown as DeclaredStack);

test('ci.yml preflights every k3s unit a release deploys before its images, and the verdict judges the preflight', () => {
  const manual = stackWorkflowVariables(STACK([environment('prod/control', { auto: false, actors: ['starci183'] })]), 'app');
  assert.match(manual.ciPreflightJobs ?? '', /preflight-prod-control:\n {4}needs: plan\n {4}if: \$\{\{ needs\.plan\.outputs\.release == 'true' && !contains\(needs\.plan\.outputs\.cutover, '"prod\/control":'\) \}\}/);
  assert.match(manual.ciPreflightJobs ?? '', /uses: \.\/\.github\/workflows\/k3s-deploy\.yml\n {4}secrets: inherit\n {4}with:\n {6}environment: prod\n {6}stack: control\n {6}operation: preflight/);
  assert.equal(manual.ciImagesNeeds, '[plan, preflight-prod-control]');
  assert.match(manual.ciImagesIf ?? '', /!cancelled\(\) && needs\.plan\.result == 'success' && needs\.plan\.outputs\.images == 'true' && \(needs\.preflight-prod-control\.result == 'success' \|\| needs\.preflight-prod-control\.result == 'skipped'\)/);
  assert.equal(manual.verdictPreflightNeed, ', preflight-prod-control');
  assert.match(manual.verdictPreflightCheck ?? '', /for unit in prod\/control; do if \[\[ "\$RELEASE" == true \]\] && ! waits "\$unit"; then expect "preflight-\$\{unit\/\\\/\/-\}" success; else expect .* idle; fi; done/);
  assert.doesNotMatch(manual.ciDeployJobs ?? '', /deploy-prod-control/, 'a manual unit is still deployed only by hand');
  assert.match(manual.k3sDispatchGuard ?? '', /on_tag=" preflight "\n[\s\S]*"\$EVENT" == push && "\$on_tag" == \*" \$OPERATION "\*/, 'the guard admits the preflight of a tag its actor pushed');
  assert.doesNotMatch(manual.k3sDispatchGuard ?? '', /on_tag=" preflight deploy "/, 'and no deploy of it without deploy.auto');

  const swarm = stackWorkflowVariables(STACK([{ ...environment('prod/control', { auto: true }), kind: 'swarm' }]), 'app');
  assert.equal(swarm.ciPreflightJobs, '');
  assert.equal(swarm.ciImagesNeeds, 'plan', 'without a k3s unit the images job is as before');
  assert.equal(swarm.ciImagesIf, "${{ needs.plan.outputs.images == 'true' }}");
});

test('k3s-deploy.yml runs the preflight before every deploy and offers it alone as an operation', () => {
  const template = fs.readFileSync(new URL('../templates/app/ci-workflows/github/workflows/k3s-deploy.yml', import.meta.url), 'utf8');
  const deploy = template.slice(template.indexOf('\n  deploy:\n'), template.indexOf('\n  rollback:\n'));
  assert.ok(deploy.indexOf('stack preflight --env "$STACK_UNIT" --tag "$GITHUB_REF_NAME" --execute') > 0, 'the deploy job preflights');
  assert.ok(deploy.indexOf('stack preflight') < deploy.indexOf('stack deploy'), 'before it deploys');
  assert.match(template, /\n {2}preflight:\n {4}if: \$\{\{ inputs\.operation == 'preflight' \}\}/);
  assert.match(template, /options:\n {10}- deploy\n {10}- preflight\n/);
});

/** True when the call of `command` carried an archive on stdin. */
function call0(calls: Array<{ command: string; input: string | undefined }>, command: string): boolean {
  return (calls.find((call) => call.command === command)?.input ?? '').length > 0;
}
