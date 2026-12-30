// proves: STACKS_IMAGE_CHART_INVALID
// The release of an app whose deploy target is k3s (contexts/release/target/k3s-verbs.yaml): `stack build-args` reads a k3s environment, one app
// publishes several images with their own build values (`deploy.images.<service>.image`), a release tag publishes the Helm charts of `images.charts`,
// stack-deploy.yml is rendered only while a Swarm environment exists, a k3s environment names no server unless it wants the SSH verbs, `dist-check-failed` reads the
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
import { declaredStack, readDeclaredStack, stackWorkflowVariables } from '../managed/stack-images.mjs';
import { deployableApps, retiredFiles } from '../managed/index.mjs';
import { loadSlotManifest, resolveRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const CHARTS = '    - {path: charts/nivo-os, repository: oci://registry.nivo.vn/nivo/charts}\n';
const DECLARATION = `schema: starci/application-stacks
images:
  registry:
    host: registry.nivo.vn
    namespace: nivo
    pushSecret: {username: NIVO_REGISTRY_PUSH_USER, password: NIVO_REGISTRY_PUSH_TOKEN}
  charts:
${CHARTS}stacks:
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
  write('.starcistacks/prod/control/README.md', '# control\n');
  write('.starcistacks/prod/control/infra/k3s/values.yaml', 'replicas: 1\n');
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

test('`stacks-deploy-config-invalid` passes a k3s environment with no server, two images of one app and a chart to publish', (t) => {
  assert.deepEqual(findings(tree(t)).map((finding) => finding.message), []);
});

test('stack build-args reads a k3s environment and takes the published image name: the variant prints its own values', async (t) => {
  const root = tree(t);
  const saas = io(root);
  assert.equal(await stackMain(['build-args', '--env', 'prod/control', '--image', 'admin'], saas.io), 0, saas.out.stderr);
  assert.equal(saas.out.stdout, 'NEXT_PUBLIC_ADMIN_MODE=saas\n');
  const control = io(root);
  assert.equal(await stackMain(['build-args', '--env', 'prod/control', '--image', 'admin-control'], control.io), 0, control.out.stderr);
  assert.match(control.out.stdout, /NEXT_PUBLIC_ADMIN_MODE=control\n/);
  assert.match(control.out.stdout, /NEXT_PUBLIC_LICENSE_URL=https:\/\/license\.nivo\.vn\n/);
  const unknown = io(root);
  assert.equal(await stackMain(['build-args', '--env', 'prod/control', '--image', 'web'], unknown.io), 2);
  assert.match(unknown.out.stderr, /STACK_IMAGE_UNKNOWN/);
  const usage = io(root);
  assert.equal(await stackMain(['build-args', '--env', 'prod/control'], usage.io), 2);
  assert.match(usage.out.stderr, /STACK_USAGE: stack build-args takes one --image/);
});

test('an image variant is published under its own name, and two services that publish one name must build it alike', (t) => {
  const root = tree(t);
  const config = loadDeployConfig({ repoRoot: root, env: 'prod/control' });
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
  const app = resolveRepoDeclaration(manifest, { hfs: manifest.major, kind: 'app', project: 'nivo', sides: { fe: { apps: [{ name: 'admin', kind: 'next' }] } } }) as Parameters<typeof deployableApps>[0];
  const stack = declaredStack({ environments: { 'prod/control': { runtime: 'k3s', deploy: { kind: 'k3s', images: { admin: { app: 'admin', buildArgs: { values: { A: '1' } } }, 'admin-control': { app: 'admin', image: 'admin-control', buildArgs: { values: { A: '2' } } } } } } } });
  const apps = deployableApps(app, { hasImage: () => true }, stack);
  const admins = apps.filter((entry) => entry.name.startsWith('admin'));
  assert.deepEqual(admins.map((entry) => entry.name), ['admin', 'admin-control']);
  assert.equal(admins[0]!.file, admins[1]!.file, 'both build from the admin Dockerfile');
  const workflow = stackWorkflowVariables(stack, 'nivo', apps, '22').imageJobs ?? '';
  assert.match(workflow, /- name: admin-control\n\s+file: fe\/apps\/admin\/Dockerfile\n\s+deployed: true\n\s+args: true/);
  assert.match(workflow, /starci app stack build-args --env prod\/control --image "\$IMAGE_NAME"/);
});

test('names that share one Dockerfile and one set of build values build once and are tagged under every name; different values stay two builds', () => {
  const manifest = loadSlotManifest();
  // reason: hfs.json declarations are JSON trees; sync reads the resolved app.
  const app = resolveRepoDeclaration(manifest, { hfs: manifest.major, kind: 'app', project: 'nivo', sides: { fe: { apps: [{ name: 'admin', kind: 'next' }] } } }) as Parameters<typeof deployableApps>[0];
  const declared = (second: string) => declaredStack({ environments: { 'prod/control': { runtime: 'k3s', deploy: { kind: 'k3s', images: { admin: { app: 'admin', buildArgs: { values: { A: '1' } } }, 'admin-control': { app: 'admin', image: 'admin-control', buildArgs: { values: { A: second } } } } } } } });
  const jobs = (stack: ReturnType<typeof declaredStack>) => stackWorkflowVariables(stack, 'nivo', deployableApps(app, { hasImage: () => true }, stack), '22').imageJobs ?? '';
  const same = jobs(declared('1'));
  assert.equal((same.match(/- name: admin/gu) ?? []).length, 1, 'one matrix entry builds the one image');
  assert.match(same, /- name: admin\n\s+file: fe\/apps\/admin\/Dockerfile\n\s+deployed: true\n\s+args: true\n\s+aliases: 'admin-control'/u);
  assert.match(same, /name: the other names of this build/u);
  assert.match(same, /tags\+=\(--tag "\$other:in-\$KEY"\)/u, 'the other name gets the source tag too, so its next lookup hits');
  const collected = stackWorkflowVariables(declared('1'), 'nivo', deployableApps(app, { hasImage: () => true }, declared('1')), '22').imageJobs ?? '';
  assert.match(collected, /\n\s+admin admin false\n\s+admin-control admin-control false\n/u, 'the collect job still lists every published name');
  const apart = jobs(declared('2'));
  assert.equal((apart.match(/- name: admin/gu) ?? []).length, 2, 'different build values are two images');
  assert.doesNotMatch(apart, /aliases/u);
  assert.doesNotMatch(apart, /the other names of this build/u);
});

test('a k3s environment without a server renders, and refuses the verbs that would reach a server', async (t) => {
  const root = tree(t);
  const ctx = stackContext({ cwd: root, env: {}, stdout: () => {}, stderr: () => {} });
  const config = loadDeployConfig({ repoRoot: root, env: 'prod/control' });
  assert.equal(config.k3s?.remote, false);
  assert.equal((await renderK3s(ctx, config, { sourceSha: SHA })).ok, true);
  await assert.rejects(deployK3s(ctx, config, { sourceSha: SHA }), /STACK_K3S_NO_REMOTE|names no server/);
});

/** The control environment CI deploys: auto, approval reviewers and a server (approval none is admitted too: the tag rule of the Environment gates it). */
const ciDeployed = (text: string): string => text.replace('      auto: false\n', '      auto: true\n      approval: reviewers\n      remote: {host: nivo-control, sealed: vps}\n');

test('`stacks-deploy-config-invalid` admits deploy.auto on a k3s environment inside its GitHub Environment, with or without required reviewers, and with a server to reach', (t) => {
  const NL = String.fromCharCode(10);
  const bare = findings(tree(t, (text) => text.replace(`      auto: false${NL}`, `      auto: true${NL}`))).map((finding) => finding.message).join(NL);
  assert.doesNotMatch(bare, /approval/);
  assert.match(bare, /declare deploy\.remote/);
  const noReviewers = (text: string): string => ciDeployed(text).replace(`      approval: reviewers${NL}`, '');
  assert.deepEqual(findings(tree(t, noReviewers)).map((finding) => finding.message), []);
  const ciKey = findings(tree(t, (text) => noReviewers(text).replace(`      auto: true${NL}`, `      auto: true${NL}      custody: ci-key${NL}`))).map((finding) => finding.message).join(NL);
  assert.match(ciKey, /deploy\.custody ci-key binds none; use custody environment/);
  const ciKeyReviewers = findings(tree(t, (text) => ciDeployed(text).replace(`      approval: reviewers${NL}`, `      approval: reviewers${NL}      custody: ci-key${NL}`))).map((finding) => finding.message).join(NL);
  assert.match(ciKeyReviewers, /ci-key binds no GitHub Environment/);
  assert.deepEqual(findings(tree(t, ciDeployed)).map((finding) => finding.message), []);
  const summary = stackWorkflowVariables(readDeclaredStack(tree(t, noReviewers)), 'nivo', [], '22').ciReleaseSummary ?? '';
  assert.match(summary, /a green verdict deploys prod\/control\./);
  assert.doesNotMatch(summary, /reviewer/);
});

test('a k3s environment with deploy.auto: ci.yml calls k3s-deploy.yml after the verdict and the images, and sync renders k3s-deploy.yml only then', (t) => {
  const stack = readDeclaredStack(tree(t, ciDeployed));
  assert.equal(stack.k3sCi, true);
  assert.equal(stack.swarm, false);
  const variables = stackWorkflowVariables(stack, 'nivo', [{ name: 'admin', file: 'fe/apps/admin/Dockerfile' }, { name: 'admin-control', file: 'fe/apps/admin/Dockerfile' }], '22');
  const job = variables.ciDeployJobs ?? '';
  assert.match(job, /deploy-prod-control:\n\s+needs: \[plan, verdict, images\]/);
  assert.match(job, /needs\.plan\.outputs\.release == 'true' && !contains\(needs\.plan\.outputs\.cutover, '"prod\/control":'\) && needs\.verdict\.result == 'success' && needs\.images\.result == 'success'/);
  assert.match(job, /uses: \.\/\.github\/workflows\/k3s-deploy\.yml\n\s+secrets: inherit\n\s+with:\n\s+environment: prod\n\s+stack: control\n\s+operation: deploy\n/);
  assert.doesNotMatch(job, /stack-deploy\.yml|ci_run|images: \$/);
  assert.match(variables.ciReleaseSummary ?? '', /a green verdict deploys prod\/control \(a k3s environment with approval reviewers once a reviewer of its GitHub Environment approves\)/);
  assert.match(variables.verdictDeploy ?? '', /for unit in prod\/control; do[\s\S]*deploy: runs \(release tag run, verdict green\):\$runs/);
  assert.match(variables.k3sInstallAge ?? '', /- name: install age/);
  assert.equal(readDeclaredStack(tree(t)).k3sCi, false);
  const root = tree(t);
  fs.mkdirSync(path.join(root, '.github/workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github/workflows/k3s-deploy.yml'), 'name: deploy k3s\n');
  assert.ok(retiredFiles(root, { swarm: false, k3sCi: false }).includes('.github/workflows/k3s-deploy.yml'));
  assert.ok(!retiredFiles(root, { swarm: false, k3sCi: true }).includes('.github/workflows/k3s-deploy.yml'));
});

test('k3s-deploy.yml binds the Environment in every job, guards the release tag before any secret, and deploys by --tag with --rollback-on-fail', () => {
  const template = fs.readFileSync(new URL('../templates/app/ci-workflows/github/workflows/k3s-deploy.yml', import.meta.url), 'utf8');
  assert.equal((template.match(/environment: \$\{\{ format\('\{0\}-\{1\}', inputs\.environment, inputs\.stack\) \}\}/g) ?? []).length, 5, 'every job binds the GitHub Environment <env>-<stack>');
  assert.match(template, /starci app stack deploy --env "\$STACK_UNIT" --tag "\$GITHUB_REF_NAME" --rollback-on-fail --execute/);
  assert.match(template, /starci app stack rollback --env "\$STACK_UNIT" "\$\{revision\[@\]\}" --execute/);
  assert.match(template, /starci app stack rotate-login --env "\$STACK_UNIT" --role "\$LOGIN_ROLE" --secret "\$LOGIN_SECRET" --keys "\$LOGIN_KEYS" --db-service "\$DB_SERVICE" "\$\{rename\[@\]\}" --execute/);
  assert.match(template, /if: \$\{\{ inputs\.operation == 'deploy' \}\}/, 'a rotate-login run never deploys');
  assert.match(template, /starci app stack run-command --env "\$STACK_UNIT" --command "\$COMMAND_NAME" "\$\{args\[@\]\}" --execute/);
  for (const job of template.split(/\n {2}(?=deploy:|rollback:|rotate-login:|run-command:)/).slice(1)) {
    assert.ok(job.indexOf('refs/tags/v*') < job.indexOf('secrets.SOPS_AGE_KEY'), 'the release-tag guard runs before the key is read');
    assert.ok(job.indexOf("process.env.GITHUB_REF_NAME!=='v'+version") < job.indexOf('secrets.SOPS_AGE_KEY'));
  }
  const code = template.split(String.fromCharCode(10)).filter((line) => !line.startsWith('#')).join(String.fromCharCode(10));
  assert.doesNotMatch(code, /docker |helm (?:upgrade|rollback|install)|kubectl /, 'the logic lives in the verbs');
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
  assert.match(jobs, /if \[\[ -f "\$CHART\/Chart\.lock" \]\]; then helm dependency build "\$CHART"; fi\n\s+helm package/, 'an umbrella chart gets its locked dependencies before it is packaged');
  assert.match(jobs, /REGISTRY_USER: \$\{\{ secrets\.NIVO_REGISTRY_PUSH_USER \}\}/);
  assert.match(jobs, /helm registry login registry\.nivo\.vn --username "\$REGISTRY_USER" --password-stdin/);
  assert.match(jobs, /helm push "\$FILE" "\$REPOSITORY"/);
  assert.match(variables.ciImageSecrets ?? '', /secrets: inherit/, 'the reusable images.yml reads the push login only when ci.yml hands it on');
  assert.match(variables.ciReleaseSummary ?? '', /Helm charts of images\.charts are published.*nothing deploys from CI/);
  assert.doesNotMatch(variables.verdictDeploy ?? '', /deploy: runs/);
  assert.equal(variables.ciDeployJobs ?? '', '');
});

test('stack-deploy.yml is rendered only while a Swarm environment exists; without one sync retires it', (t) => {
  assert.equal(declaredStack({ environments: { 'prod/control': { runtime: 'k3s' } } }).swarm, false);
  assert.equal(declaredStack({ environments: { 'prod/app': { runtime: 'docker-swarm' }, 'prod/control': { runtime: 'k3s' } } }).swarm, true);
  const root = tree(t);
  fs.mkdirSync(path.join(root, '.github/workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github/workflows/stack-deploy.yml'), 'name: stack deploy\n');
  assert.ok(retiredFiles(root, { swarm: false }).includes('.github/workflows/stack-deploy.yml'));
  assert.ok(!retiredFiles(root, { swarm: true }).includes('.github/workflows/stack-deploy.yml'));
  assert.equal(readDeclaredStack(root).swarm, false);
});

test('`dist-check-failed` reads the key roster of every declared environment, and the images of deploy blocks and images.jobs', () => {
  const stacks = DECLARATION.replace('environments:\n', 'environments:\n  dev/app:\n    runtime: compose\n') + 'images_note: x\n';
  assert.deepEqual(rosterFiles(stacks), ['.starcistacks/dev/app/runtime/env/KEYS.md', '.starcistacks/prod/control/runtime/env/KEYS.md']);
  const withJobs = DECLARATION.replace('  charts:\n', '  jobs: [migrate]\n  charts:\n');
  assert.deepEqual([...declaredImages(withJobs)].sort(), ['admin', 'admin-control', 'migrate']);
});

test('the push login names of images.registry are declared to CI custody and are no plaintext secret in the stack declaration', (t) => {
  const root = tree(t);
  const reads = 'name: images\non: workflow_call\njobs:\n  build:\n    runs-on: ubuntu-latest\n    steps:\n      - run: echo\n        env:\n          A: ${{ secrets.NIVO_REGISTRY_PUSH_TOKEN }}\n          B: ${{ secrets.NIVO_REGISTRY_PUSH_USER }}\n';
  fs.mkdirSync(path.join(root, '.github/workflows'), { recursive: true });
  fs.writeFileSync(path.join(root, '.github/workflows/images.yml'), reads);
  const drift = ciCustodyFindings({ repoRoot: root, repo: { kind: 'app' }, isRoot: true } as Parameters<typeof ciCustodyFindings>[0])
    .filter((finding: { code: string; message: string }) => finding.code === 'CI_DECLARATION_DRIFT' && /NIVO_REGISTRY_PUSH/.test(finding.message));
  assert.deepEqual(drift, []);
  const line = '    pushSecret: {username: NIVO_REGISTRY_PUSH_USER, password: NIVO_REGISTRY_PUSH_TOKEN}\n';
  assert.deepEqual(secretHits('.starcistacks/application-stacks.yaml', line), []);
  assert.deepEqual(secretHits('infra/other.yaml', line), ['assigned-secret'], 'only the stack declaration names its secrets');
  assert.ok(secretHits('.starcistacks/application-stacks.yaml', '    password: "s3cr3t-Value-9x7q2"\n').includes('assigned-secret'), 'a value that is no key name is still a secret');
});

test('deploy.dispatch: a k3s environment only a manual run of its listed actors deploys; `stacks-deploy-config-invalid` judges it, ci.yml calls nothing, k3s-deploy.yml guards actor and tag first', (t) => {
  const NL = String.fromCharCode(10);
  const dispatched = (text: string): string => text.replace(`      auto: false${NL}`, `      dispatch: {actors: [starci183]}${NL}      remote: {host: nivo-control, sealed: vps}${NL}`);
  assert.deepEqual(findings(tree(t, dispatched)).map((finding) => finding.message), []);
  const problems = (edit: (text: string) => string): string => findings(tree(t, edit)).map((finding) => finding.message).join(NL);
  assert.match(problems((text) => dispatched(text).replace('[starci183]', '[]')), /must list one or more GitHub logins/);
  assert.match(problems((text) => dispatched(text).replace('[starci183]', '["-bad login"]')), /must list one or more GitHub logins/);
  assert.match(problems((text) => dispatched(text).replace(`      remote: {host: nivo-control, sealed: vps}${NL}`, '')), /deploy\.dispatch: CI reaches a k3s server over SSH/);
  assert.match(problems((text) => dispatched(text).replace(`      dispatch:`, `      custody: ci-key${NL}      dispatch:`)), /deploy\.dispatch: a manual CI deploy runs inside the GitHub Environment/);
  const stack = readDeclaredStack(tree(t, dispatched));
  assert.equal(stack.k3sCi, true, 'k3s-deploy.yml is rendered');
  const variables = stackWorkflowVariables(stack, 'nivo', [], '22');
  assert.doesNotMatch(variables.ciDeployJobs ?? '', /deploy-prod-control/, 'a tag push never deploys it');
  const guard = variables.k3sDispatchGuard ?? '';
  assert.match(guard, /^ {6}- name: started by an allowed actor, on the tag it deploys/);
  assert.match(guard, /prod\/control\) allowed=" starci183 " ;;/);
  assert.match(guard, /TRIGGERING_ACTOR: \$\{\{ github\.triggering_actor \}\}/);
  assert.match(guard, /\[\[ "\$EVENT" == workflow_dispatch \]\] \|\| \{ echo "::error::/);
  assert.match(guard, /"\$TAG" == "\$GITHUB_REF_NAME" && "\$GITHUB_REF" == refs\/tags\/\*/);
  const template = fs.readFileSync(new URL('../templates/app/ci-workflows/github/workflows/k3s-deploy.yml', import.meta.url), 'utf8');
  for (const job of template.split(/\n {2}(?=preflight:|deploy:|rollback:|rotate-login:|run-command:)/).slice(1)) assert.match(job, /steps:\n\{\{k3sDispatchGuard\}\}\n/, 'the guard is the first step of every job');
  assert.match(template, / {6}tag:\n {8}description: The release tag v<version> to deploy/);
  assert.equal(declaredStack({ environments: { 'prod/control': { deploy: { kind: 'k3s', dispatch: { actors: ['starci183'] } } } } }).environments?.[0]?.actors?.[0], 'starci183');
});

test('deploy.auto beside deploy.dispatch: ci.yml deploys a green release tag one of the actors pushed, after its preflight and the images; the guard admits that deploy and nothing else', (t) => {
  const NL = String.fromCharCode(10);
  const automatic = (text: string): string => text.replace(`      auto: false${NL}`, `      auto: true${NL}      dispatch: {actors: [release-bot]}${NL}      remote: {host: control-vm, sealed: vps}${NL}`);
  assert.deepEqual(findings(tree(t, automatic)).map((finding) => finding.message), [], '`stacks-deploy-config-invalid` admits auto and dispatch together');
  const stack = readDeclaredStack(tree(t, automatic));
  assert.equal(stack.k3sCi, true);
  const variables = stackWorkflowVariables(stack, 'demo', [], '22');
  const deployJobs = variables.ciDeployJobs ?? '';
  assert.match(deployJobs, /deploy-prod-control:\n\s+needs: \[plan, verdict\]/, 'the deploy job waits for the verdict');
  assert.match(deployJobs, /uses: \.\/\.github\/workflows\/k3s-deploy\.yml/);
  assert.match(deployJobs, /operation: deploy/);
  assert.match(variables.ciPreflightJobs ?? '', /preflight-prod-control:/, 'the preflight runs before the images');
  assert.match(variables.ciImagesNeeds ?? '', /preflight-prod-control/);
  assert.match(variables.verdictDeploy ?? '', /for unit in prod\/control; do[\s\S]*deploy: runs \(release tag run, verdict green\):\$runs/);
  const guard = variables.k3sDispatchGuard ?? '';
  assert.match(guard, /prod\/control\) allowed=" release-bot "; on_tag=" preflight deploy " ;;/);
  assert.match(guard, /if \[\[ -n "\$allowed" && "\$EVENT" == push && "\$on_tag" == \*" \$OPERATION "\* \]\]; then/);
  assert.match(guard, /"\$allowed" == \*" \$ACTOR "\* && "\$allowed" == \*" \$TRIGGERING_ACTOR "\*/, 'the tag must be pushed, and the run started, by a listed actor');
  const manual = stackWorkflowVariables(readDeclaredStack(tree(t, (text) => automatic(text).replace(`      auto: true${NL}`, ''))), 'demo', [], '22');
  assert.match(manual.k3sDispatchGuard ?? '', /prod\/control\) allowed=" release-bot " ;;/, 'without auto a tag push runs only the preflight');
  assert.equal(manual.ciDeployJobs ?? '', '');
});

test('no runtime builds a backing image: the matrix holds the app and job images, and a deploy that names db or storage is refused', () => {
  const manifest = loadSlotManifest();
  const app = resolveRepoDeclaration(manifest, { hfs: manifest.major, kind: 'app', project: 'demo', sides: { be: { apps: [{ name: 'api', kind: 'api' }] } } }) as Parameters<typeof deployableApps>[0];
  for (const runtime of ['k3s', 'docker-swarm']) {
    const unit = { runtime, deploy: { kind: runtime === 'k3s' ? 'k3s' : 'swarm', images: { api: { app: 'api' } } } };
    const stack = declaredStack({ images: { jobs: ['migrate', 'static-assets'] }, environments: { 'prod/app': unit } });
    const apps = deployableApps(app, undefined, stack);
    assert.deepEqual(apps.map(x => x.name), ['api', 'migrate', 'static-assets'], runtime);
    const rendered = stackWorkflowVariables(stack, 'demo', apps, '22');
    assert.doesNotMatch(JSON.stringify(rendered), /images\/(db|storage)\/Dockerfile/);
    assert.match(rendered.imageJobs ?? '', /static-assets/);
  }
  const named = declaredStack({ environments: { 'prod/app': { runtime: 'k3s', deploy: { kind: 'k3s', images: { storage: { app: 'storage' } } } } } });
  assert.throws(() => deployableApps(app, undefined, named), /HFS_MANAGED_STACK_IMAGE/);
});
