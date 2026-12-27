/** The kept verdicts of the distribution step: one per chart, per terraform root and for the install scripts, reused only while nothing they were made from moved. */
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { DIST_CHECK_FAILED, DIST_DRIFT, runDistributionChecks } from '../cache/distribution-checks.mjs';
import { machineStore } from '../cache/machine-store.mjs';
import type { CommandRun } from '../cache/steps.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const RENDERED = 'kind: Deployment\nspec:\n  template:\n    spec:\n      containers:\n        - name: api\n          image: demo/api:1\n          env:\n            - name: PORT\n';
const STACKS = 'components:\n  api:\n    image: "demo/api:1"\nenvironments: {}\n# PORT\n';
const FILES: Record<string, string> = {
  '.starcistacks/application-stacks.yaml': STACKS,
  'charts/demo/Chart.yaml': 'name: demo\nversion: 1.0.0\n',
  'charts/demo/templates/api.yaml': 'kind: Deployment\n',
  'terraform/demo/main.tf': 'resource "null_resource" "a" {}\n',
  'terraform/demo/.terraform.lock.hcl': '# pinned\n',
  'deploy/k3s/install.sh': '#!/bin/sh\n. deploy/k3s/lib.sh\n',
  'deploy/k3s/lib.sh': 'x=1\n',
};

const write = (root: string, file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };

interface App { readonly root: string; readonly home: string; readonly tracked: string[]; readonly asked: string[] }

function app(t: TestContext, files: Record<string, string> = FILES, home = mkdtemp(t, 'starci-store-')): App {
  const root = mkdtemp(t, 'starci-distk-');
  for (const [file, text] of Object.entries(files)) write(root, file, text);
  return { root, home, tracked: Object.keys(files), asked: [] };
}

interface Options { readonly versions?: string; readonly template?: string; readonly red?: string; readonly env?: NodeJS.ProcessEnv; readonly fresh?: boolean }

async function check(it: App, options: Options = {}) {
  it.asked.length = 0;
  const run: CommandRun = async ({ argv }) => {
    const line = argv.join(' ');
    it.asked.push(line);
    if (/ version( --short)?$| --version$|^kubeconform -v$/u.test(line)) return { status: 0, stderr: '', stdout: `${argv[0] === 'shellcheck' ? 'ShellCheck\nversion: ' : ''}${options.versions ?? 'v1'}\n` };
    const status = options.red !== undefined && line.startsWith(options.red) ? 1 : 0;
    return { status, stderr: '', stdout: argv[0] === 'helm' && argv[1] === 'template' ? options.template ?? RENDERED : '' };
  };
  const env = { STARCI_CACHE_HOME: it.home, ...options.env };
  return runDistributionChecks({ repoRoot: it.root, tracked: it.tracked, run, env, which: () => '/bin/tool', store: machineStore(it.root, env), fresh: options.fresh });
}

/** The tools that judged in the last run, one word per command, the version questions left out. */
const judged = (it: App): string[] => it.asked.filter((line) => !/ version( --short)?$| --version$|^kubeconform -v$/u.test(line)).map((line) => `${line.split(' ')[0] ?? ''} ${line.split(' ')[1] ?? ''}`.replace('kubeconform -strict', 'kubeconform')).sort();
const HELM = ['helm lint', 'helm template'];
const TERRAFORM = ['terraform fmt', 'terraform init', 'terraform validate'];
const SHELL = ['shellcheck -x'];
const ALL = [...HELM, 'kubeconform', ...TERRAFORM, ...SHELL].sort();

test('a second run reuses every green verdict', async (t) => {
  const it = app(t);
  assert.deepEqual((await check(it)).findings, []);
  assert.deepEqual(judged(it), ALL);
  const second = await check(it);
  assert.deepEqual(second.findings, []);
  assert.deepEqual(judged(it), []);
  assert.ok(second.lines.some((line) => line.includes('helm lint charts/demo: green (reused)')));
});

test('another worktree of the same content takes the verdicts over', async (t) => {
  const first = app(t);
  await check(first);
  const other = app(t, FILES, first.home);
  await check(other);
  assert.deepEqual(judged(other), []);
});

test('each part is judged again when a file it reads moved, and only that part', async (t) => {
  const it = app(t);
  await check(it);
  write(it.root, 'charts/demo/templates/api.yaml', 'kind: StatefulSet\n');
  await check(it);
  assert.deepEqual(judged(it), HELM);
  write(it.root, 'terraform/demo/main.tf', 'resource "null_resource" "b" {}\n');
  await check(it);
  assert.deepEqual(judged(it), TERRAFORM);
  write(it.root, 'deploy/k3s/lib.sh', 'x=2\n');
  await check(it);
  assert.deepEqual(judged(it), SHELL);
  write(it.root, 'charts/demo/templates/untracked.yaml', 'kind: Service\n');
  await check(it);
  assert.deepEqual(judged(it), HELM, 'helm reads the folder, not the index');
});

test('another version of a tool judges again; --fresh and CI read nothing', async (t) => {
  const it = app(t);
  await check(it);
  await check(it, { versions: 'v2' });
  assert.deepEqual(judged(it), ALL);
  await check(it, { fresh: true });
  assert.deepEqual(judged(it), ALL);
  await check(it, { env: { CI: 'true' } });
  assert.deepEqual(judged(it), ALL);
});

test('a red verdict is not kept', async (t) => {
  const it = app(t);
  const red = await check(it, { red: 'helm lint' });
  assert.deepEqual(red.findings.map((finding) => finding.code), [DIST_CHECK_FAILED]);
  await check(it);
  assert.deepEqual(judged(it), HELM);
});

test('the drift is judged on every run over the kept render, against the declarations of now', async (t) => {
  const it = app(t);
  const template = RENDERED.replace('PORT', 'LISTEN_PORT');
  write(it.root, '.starcistacks/application-stacks.yaml', `${STACKS}# LISTEN_PORT\n`);
  assert.deepEqual((await check(it, { template })).findings, []);
  write(it.root, '.starcistacks/application-stacks.yaml', STACKS);
  const second = await check(it, { template });
  assert.deepEqual(judged(it), []);
  assert.deepEqual(second.findings.map((finding) => finding.code), [DIST_DRIFT]);
});

test('what no lock or digest pins runs every time and says why', async (t) => {
  const it = app(t, {
    ...FILES,
    'charts/demo/Chart.yaml': 'name: demo\nversion: 1.0.0\ndependencies:\n  - {name: db, version: 1.x, repository: "https://charts.example.test"}\n',
    'terraform/demo/main.tf': 'module "net" {\n  source  = "acme/net/aws"\n  version = "1.0.0"\n}\n',
    'deploy/k3s/install.sh': '#!/bin/sh\n. "$LIB"\n',
  });
  await check(it);
  const second = await check(it);
  assert.deepEqual(judged(it), [...HELM, 'helm dependency', ...TERRAFORM].sort());
  assert.ok(second.lines.some((line) => /charts\/demo: runs every time, no Chart\.lock/u.test(line)));
  assert.ok(second.lines.some((line) => /terraform\/demo: runs every time, .*no digest pins/u.test(line)));
  // a source only the shell knows puts every tracked file in the key
  write(it.root, 'charts/demo/templates/api.yaml', 'kind: Pod\n');
  await check(it);
  assert.ok(judged(it).includes('shellcheck -x'));
});

test('a file a terraform module reads is in its key; one outside terraform/ cannot be followed', async (t) => {
  const it = app(t, { ...FILES, 'terraform/demo/main.tf': 'locals { a = file("${path.module}/a.txt") }\n', 'terraform/demo/a.txt': '1' });
  await check(it);
  await check(it);
  assert.deepEqual(judged(it), []);
  write(it.root, 'terraform/demo/a.txt', '2');
  await check(it);
  assert.deepEqual(judged(it), TERRAFORM);
  write(it.root, 'terraform/demo/main.tf', 'locals { a = file("${path.module}/../../deploy/k3s/lib.sh") }\n');
  await check(it);
  await check(it);
  assert.deepEqual(judged(it), TERRAFORM);
});

test('a file of the machine a script sources is in the key as what it holds here', async (t) => {
  const it = app(t, { ...FILES, 'deploy/k3s/install.sh': '#!/bin/sh\n. /etc/os-release-of-no-machine\n' });
  await check(it);
  await check(it);
  assert.deepEqual(judged(it), []);
});

test('a lock that init resolved itself keeps nothing', async (t) => {
  const it = app(t);
  it.tracked.splice(it.tracked.indexOf('terraform/demo/.terraform.lock.hcl'), 1);
  await check(it);
  await check(it);
  assert.deepEqual(judged(it), TERRAFORM);
});

test('the schemas are those of one commit, and another render is judged against them again', async (t) => {
  const it = app(t);
  await check(it);
  const asked = it.asked.find((line) => line.startsWith('kubeconform -strict')) ?? '';
  assert.match(asked, /-schema-location https:\/\/raw\.githubusercontent\.com\/yannh\/kubernetes-json-schema\/[0-9a-f]{40}\//u);
  write(it.root, 'charts/demo/templates/api.yaml', 'kind: StatefulSet\n');
  await check(it, { template: `${RENDERED}# more\n` });
  assert.deepEqual(judged(it), [...HELM, 'kubeconform']);
});
