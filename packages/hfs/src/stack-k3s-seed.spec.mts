// proves: STACK_K3S_SEED_UNDECLARED
// proves: STACK_K3S_SEED_UNDECLARED
// proves: STACK_K3S_SEED_POD
// proves: STACK_K3S_SEED_POD
// proves: STACK_SEED_NOT_APPLIED
// proves: STACK_SEED_NOT_APPLIED
// The seed step of a k3s environment (stack/k3s-seed.mts; contexts/project/data/seed-levels.yaml) against a fake cluster behind the SSH runner: a real git repository holds the
// pinned standard, the fake database pod answers psql and the fake seed pod serves the app's store. The deploy loads the standard after the upgrade, the
// content crosses on stdin only, the receipt is written by the loader once the stores hold what the standard says, and an exit code alone proves nothing.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { ANSWER_MARK, decodeEntry, recordEntry } from '@starci/seed';
import type { ImportOptions } from '@starci/seed';
import { renderStandard } from '@starci/seed/git';
import { loadDeployConfig } from '../stack/config.mjs';
import { stackContext } from '../stack/context.mjs';
import { stackMain } from '../stack/cli.mjs';
import { deployK3s } from '../stack/k3s.mjs';
import { preflightK3s } from '../stack/preflight.mjs';
import { seedK3s, seedPod } from '../stack/k3s-seed.mjs';
import { pinnedStandardVerifier } from '../stack/standard-gate.mjs';
import { pinnedStandardReader } from '../stack/standard-load.mjs';
import type { RemoteResult, Runner } from '../stack/remote.mjs';
import type { K3sDeploy } from '../stack/k3s.mjs';
import { mkdtemp } from './helpers/tmpdir.mjs';

const gitEnv = { ...Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))), GIT_AUTHOR_NAME: 'spec', GIT_AUTHOR_EMAIL: 'spec@example.test', GIT_COMMITTER_NAME: 'spec', GIT_COMMITTER_EMAIL: 'spec@example.test' };
const git = (cwd: string, ...args: string[]): string => {
  const run = spawnSync('git', args, { cwd, env: gitEnv, windowsHide: true, encoding: 'utf8' });
  assert.equal(run.status, 0, `git ${args.join(' ')}: ${run.stderr}`);
  return run.stdout.trim();
};

const SEED = '        seed: {cronJob: shop-queues-prune, database: shop-db, memory: 1Gi}\n';
const TITLE = "It's a lesson: \"quoted\" $HOME `x`";

const declaration = (repository: string, commit: string, seed: string): string => `schema: starci/application-stacks
images:
  registry:
    host: registry.example.test
    namespace: shop
    pushSecret: {username: REGISTRY_USERNAME, password: REGISTRY_PASSWORD}
stacks:
  app: {summary: the shop}
environments:
  staging/app:
    status: supported
    runtime: k3s
    components: {}
    runbook: README.md
    secrets: []
    deploy:
      kind: k3s
      remote: {host: shop-vps, sealed: vps}
      k3s:
        namespace: shop
        chart: charts/shop
        values: [infra/k3s/values.yaml]
${seed}      images:
        api: {app: api}
data:
  stores:
    - {id: database, kind: database, level: logical, component: db, adapter: {module: be/database.adapter.ts, command: [node, cli.js, data, database]}}
  sets:
    - {id: lessons, purpose: seed-standard, stores: [database], environments: [staging/app], to: [{driver: git, repository: ${JSON.stringify(repository)}}], commit: ${commit}, force: true}
`;

/** The CronJob of the release as kubectl prints it. */
const CRONJOB = {
  spec: { jobTemplate: { spec: { template: {
    metadata: { labels: { 'app.kubernetes.io/name': 'queues-prune' } },
    spec: {
      restartPolicy: 'OnFailure', imagePullSecrets: [{ name: 'registry' }], securityContext: { runAsNonRoot: true }, volumes: [{ name: 'tmp', emptyDir: {} }],
      containers: [{ name: 'queues-prune', image: 'registry.example.test/shop/cli:v2', args: ['queues', 'prune'], env: [{ name: 'DB_URL_FILE', value: '/run/app/DB_URL' }], livenessProbe: { exec: { command: ['true'] } }, resources: { limits: { cpu: '1', memory: '512Mi' } }, volumeMounts: [{ name: 'tmp', mountPath: '/tmp' }] }],
    },
  } } } },
};

/** The words of one POSIX command line whose arguments are single-quoted (shellQuote). */
const words = (line: string): string[] => [...line.matchAll(/(?:'[^']*'|\\.|[^\s'\\])+/gu)].map(([word]) => word.replaceAll(/'([^']*)'|\\(.)/gu, (_all, quoted: string | undefined, escaped: string | undefined) => quoted ?? escaped ?? ''));

interface Cluster {
  calls: Array<{ command: string; input: string | undefined }>;
  rows: Array<{ scope: string; id: string; hash: string; outcome: string }>;
  held: Map<string, string>;
  pods: Set<string>;
  /** What the app's command does: serve the store, lie (exit 0 and no answer), drop writes (a report without an effect) or keep only half of its input. */
  door: 'serves' | 'lies' | 'forgets' | 'half';
  cronJob: unknown;
  run: Runner;
}

/** The app's store command over the fake pod, as serveStore answers it. */
function serve(cluster: Cluster, options: ImportOptions, input: string): string {
  if (cluster.door === 'lies') return 'Error: relation does not exist\n';
  const lines = input.split('\n').filter((line) => line.trim() !== '');
  const tally = { set: 'lessons', created: 0, updated: 0, unchanged: 0, removed: 0, refused: [] };
  for (const line of cluster.door === 'half' ? lines.slice(0, 1) : lines) {
    const entry = decodeEntry(line);
    const before = cluster.held.get(entry.key);
    if (before === entry.sha256) tally.unchanged += 1; else if (before === undefined) tally.created += 1; else tally.updated += 1;
    if (!options.dryRun && cluster.door !== 'forgets') cluster.held.set(entry.key, entry.sha256);
  }
  return `booting\n${ANSWER_MARK}${JSON.stringify({ sets: [tally], outcome: tally.created + tally.updated > 0 ? 'applied' : 'unchanged' })}\n`;
}

/** psql inside the database pod over the receipts table. */
function psql(cluster: Cluster, argv: readonly string[], state: { present: boolean }): string {
  const args = argv.slice(argv.indexOf('psql'));
  const sql = args.filter((_, index) => args[index - 1] === '-c');
  if (!argv.includes('-1')) return JSON.stringify(sql[0]?.includes('to_regclass') ? [{ present: state.present }] : cluster.rows.map((row) => ({ ...row, secrets: '' })));
  for (const statement of sql) {
    if (statement.startsWith('create table')) state.present = true;
    const values = /values \('([^']*)', '([^']*)', '([^']*)', '[^']*', '[^']*', '([^']*)'\)/u.exec(statement);
    if (!values) continue;
    const row = { scope: String(values[1]), id: String(values[2]), hash: String(values[3]), outcome: String(values[4]) };
    cluster.rows.splice(0, cluster.rows.length, ...cluster.rows.filter((item) => item.scope !== row.scope || item.id !== row.id), row);
  }
  return '';
}

function fakeCluster(): Cluster {
  const state = { present: false };
  const ok = (stdout = ''): RemoteResult => ({ status: 0, stdout, stderr: '' });
  const cluster: Cluster = { calls: [], rows: [], held: new Map(), pods: new Set(), door: 'serves', cronJob: CRONJOB, run: undefined as unknown as Runner };
  const run = ((command: string, options: { input?: string | undefined } = {}): RemoteResult => {
    cluster.calls.push({ command, input: options.input });
    if (command.includes('helm status')) return ok(JSON.stringify({ version: 3, info: { status: 'deployed' } }));
    if (command.includes('helm history')) return ok(JSON.stringify([2, 3].map((revision) => ({ revision, status: 'deployed', chart: 'shop-0.1.0' }))));
    if (command.includes('kubectl get cronjob')) return cluster.cronJob === null ? { status: 1, stdout: '', stderr: 'Error from server (NotFound): cronjobs.batch "shop-queues-prune" not found' } : ok(JSON.stringify(cluster.cronJob));
    if (command.includes('kubectl create -f -')) { cluster.pods.add(JSON.parse(String(options.input)).metadata.name); return ok('pod created'); }
    if (command.includes('kubectl delete pod') && !command.includes('--field-selector')) { cluster.pods.clear(); return ok(); }
    if (command.includes('kubectl exec')) {
      const all = words(command);
      const at = all.indexOf('--');
      const [target, argv] = [String(all[at - 1]), all.slice(at + 1)];
      if (target === 'statefulset/shop-db') {
        if (argv[2]?.startsWith('printf')) return ok('postgres\nshop\n');
        return ok(argv.includes('psql') ? psql(cluster, argv, state) : '');
      }
      assert.ok(cluster.pods.has(target.replace('pod/', '')), 'an app command runs in the seed pod');
      assert.deepEqual(argv.slice(0, 5), ['node', 'cli.js', 'data', 'database', 'import']);
      assert.match(command, /kubectl exec -i /u);
      return ok(serve(cluster, JSON.parse(String(argv[5])) as ImportOptions, String(options.input)));
    }
    if (command.includes('kubectl get')) return ok(JSON.stringify({ items: [] }));
    return ok();
  }) as Runner;
  run.cleanup = () => {};
  run.notes = [];
  run.argv = () => ({ command: 'ssh', args: [], env: {} });
  cluster.run = run;
  return cluster;
}

async function world(t: TestContext, seed = SEED) {
  const repo = mkdtemp(t, 'hfs-k3s-seed-repo-');
  git(repo, 'init', '-q', '-b', 'main');
  await renderStandard({ format: 'shop-seed-standard', project: 'shop', entries: [['01', TITLE], ['02', 'Basics']].map(([key, title]) => ({ store: 'database', entry: recordEntry('lessons', String(key), { title: String(title) }) })) }, repo);
  git(repo, 'add', '-A');
  git(repo, 'commit', '-q', '-m', 'standard');
  const commit = git(repo, 'rev-parse', 'HEAD');
  const root = mkdtemp(t, 'hfs-k3s-seed-app-');
  const write = (file: string, text: string): void => { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); };
  write('hfs.json', JSON.stringify({ project: 'shop' }));
  write('.starcistacks/application-stacks.yaml', declaration(repo, commit, seed));
  write('.starcistacks/staging/app/README.md', '# app\n');
  write('.starcistacks/staging/app/infra/k3s/values.yaml', 'replicas: 1\n');
  write('.starcistacks/staging/app/secrets/vps.enc.yaml', 'sops: {}\n');
  write('charts/shop/Chart.yaml', 'apiVersion: v2\nname: shop\nversion: 0.1.0\n');
  const out: string[] = [];
  const cache = mkdtemp(t, 'hfs-k3s-seed-cache-');
  const ctx = stackContext({ cwd: root, env: {}, sops: { decrypt: () => ({}), updateKeys: () => {} }, stdout: (text: string) => out.push(text), stderr: (text: string) => out.push(text), sleep: async () => {}, now: () => 1_000_000, spawn: (command: string) => assert.fail(`nothing runs on this machine but git, not ${command}`) });
  const cluster = fakeCluster();
  const deps = { ssh: cluster.run, seams: { standards: pinnedStandardVerifier({ cache }), standardReader: pinnedStandardReader({ cache }) } };
  return { root, commit, ctx, cluster, deps, config: () => loadDeployConfig({ repoRoot: root, env: 'staging/app' }), out };
}

const upgrades = (cluster: Cluster): number => cluster.calls.findIndex(({ command }) => command.includes('helm upgrade'));

test('a k3s deploy loads the pinned standard after the upgrade: content on stdin only, receipt by the loader, the pod gone; a second deploy loads nothing', async (t) => {
  const { ctx, config, cluster, deps, commit } = await world(t);
  const result = await deployK3s(ctx, config(), { sourceSha: 'abcdef1', execute: true }, deps);
  const text = result.lines.join('\n');
  assert.equal(result.ok, true, text);
  assert.match(text, /seed standard\/lessons: applied .* \(lessons: 2 created, 0 updated, 0 unchanged\)/u);
  assert.match(text, /PASS {2}seed/u);
  assert.equal(cluster.held.size, 2, 'the content is in the store');
  assert.deepEqual(cluster.rows.map((row) => `${row.scope}/${row.id}`), ['standard/lessons', `standard/lessons@${commit}`]);
  assert.ok(upgrades(cluster) < cluster.calls.findIndex(({ command }) => command.includes('statefulset/shop-db')), 'the seed follows the upgrade');
  assert.equal(cluster.pods.size, 0, 'the seed pod is deleted');
  assert.equal(cluster.calls.some(({ command }) => command.includes('quoted')), false, 'no content is in a command line');
  assert.equal(cluster.calls.some(({ command, input }) => /github|token/iu.test(`${command}${input ?? ''}`)), false);

  const before = cluster.calls.length;
  const again = await deployK3s(ctx, config(), { sourceSha: 'abcdef1', execute: true }, deps);
  assert.match(again.lines.join('\n'), /seed standard\/lessons: kept/u);
  assert.equal(cluster.calls.slice(before).some(({ command }) => command.includes('kubectl create')), false, 'nothing to load makes no pod');
});

test('an exit code proves nothing: a command that fails with exit 0, one that writes nothing and one that reads half are each a failed deploy without a receipt, and a later run repairs it', async (t) => {
  for (const [door, reason] of [['lies', /STACK_SEED_DOOR_REFUSED/u], ['forgets', /STACK_SEED_NOT_APPLIED.*lessons: 0 of 2 held/u], ['half', /STACK_SEED_NOT_APPLIED.*lessons: 1 of 2 held/u]] as const) {
    const { ctx, config, cluster, deps, commit } = await world(t);
    cluster.door = door;
    const failed = await deployK3s(ctx, config(), { sourceSha: 'abcdef1', execute: true, rollbackOnFail: true }, deps);
    assert.equal(failed.ok, false, door);
    assert.match(failed.lines.join('\n'), new RegExp(`FAIL {2}seed.*${reason.source}`, 'u'));
    assert.match(failed.lines.join('\n'), /rolled back shop to revision 2/u);
    assert.equal(cluster.rows.some((row) => row.id.includes('@')), false, `${door}: no receipt says the content is there`);
    assert.equal(cluster.pods.size, 0);
    cluster.door = 'serves';
    assert.equal((await seedK3s(ctx, config(), { execute: true }, deps)).ok, true);
    assert.deepEqual([cluster.held.size, cluster.rows.some((row) => row.id === `lessons@${commit}`)], [2, true]);
  }
});

test('a pinned standard with no deploy.k3s.seed refuses the deploy before any server is reached, in the dry run too', async (t) => {
  const { ctx, config, cluster, deps } = await world(t, '');
  for (const execute of [false, true]) await assert.rejects(deployK3s(ctx, config(), { sourceSha: 'abcdef1', execute }, deps), /STACK_K3S_SEED_UNDECLARED.*lessons/u);
  assert.equal(cluster.calls.length, 0);
});

test('seed entries alone, undeclared, are said to be not applied; the deploy stays as it was', async (t) => {
  const { root, ctx, config, cluster, deps } = await world(t, '');
  const file = path.join(root, '.starcistacks/application-stacks.yaml');
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace(/^data:[\s\S]*$/mu, ''));
  fs.mkdirSync(path.join(root, '.starcistacks/seeds/sql'), { recursive: true });
  fs.writeFileSync(path.join(root, '.starcistacks/seeds/sql/plans.sql'), 'select 1;\n');
  fs.writeFileSync(path.join(root, '.starcistacks/seeds/seeds.yaml'), 'schema: starci/seeds\nentries:\n  - {id: plans, kind: sql, path: sql/plans.sql, target: core, mode: upsert}\n');
  const result = await deployK3s(ctx, config(), { sourceSha: 'abcdef1', execute: true }, deps);
  assert.equal(result.ok, true, result.lines.join('\n'));
  assert.match(result.lines.join('\n'), /seed: NOT applied: .*deploy\.k3s\.seed/u);
  assert.equal(cluster.calls.some(({ command }) => command.includes('statefulset/')), false);
  // Declared, the same sql entry is copied into the database pod and applied with its receipt.
  fs.writeFileSync(file, fs.readFileSync(file, 'utf8').replace('      images:\n        api', `${SEED}      images:\n        api`));
  const declared = await seedK3s(ctx, config(), { execute: true }, deps);
  assert.match(declared.lines.join('\n'), /seed shared\/plans: applied \(sql, upsert, 1 file\)/u);
  assert.equal(cluster.calls.some(({ command, input }) => command.includes('statefulset/shop-db') && command.includes('cat >') && input === 'select 1;\n'), true);
});

test('stack seed: the dry run reads the receipts, makes no pod and writes nothing; it is a k3s verb', async (t) => {
  const { root, ctx, config, cluster, deps } = await world(t);
  const plan = await seedK3s(ctx, config(), {}, deps);
  assert.match(plan.lines.join('\n'), /plan seed standard\/lessons: apply .* through the seed doors of database/u);
  assert.deepEqual([cluster.rows.length, cluster.calls.some(({ command }) => command.includes('kubectl create'))], [0, false]);
  const seen: unknown[] = [];
  const importer = async (file: string) => ({ seedK3s: async (_ctx: unknown, _config: unknown, options: unknown) => { seen.push(file, options); return { ok: true, lines: [] }; } });
  assert.equal(await stackMain(['seed', '--env', 'staging/app', '--execute'], { cwd: root, env: {}, importer, stdout: () => {}, stderr: () => {} }), 0);
  assert.equal(seen[0], './k3s-seed.mjs');
  assert.equal((seen[1] as { execute: boolean }).execute, true);
});

test('the seed pod is the CronJob\'s pod asleep, with the declared memory and its own deadline; a CronJob that is missing fails the seed and leaves no pod', async (t) => {
  const { ctx, config, cluster, deps } = await world(t);
  const k3s = config() as K3sDeploy;
  const pod = seedPod(k3s, k3s.k3s.seed!, CRONJOB, 'starci-seed-x') as { metadata: { labels: Record<string, string> }; spec: Record<string, unknown> & { containers: Array<Record<string, unknown>> } };
  const [container] = pod.spec.containers;
  assert.deepEqual([pod.spec.restartPolicy, pod.spec.activeDeadlineSeconds, pod.spec.securityContext, pod.spec.imagePullSecrets], ['Never', 3600, { runAsNonRoot: true }, [{ name: 'registry' }]]);
  assert.deepEqual([container?.image, container?.command, container?.args, container?.livenessProbe, container?.resources], ['registry.example.test/shop/cli:v2', ['sleep', '3600'], undefined, undefined, { limits: { cpu: '1', memory: '1Gi' } }]);
  assert.deepEqual(pod.metadata.labels, { 'app.kubernetes.io/name': 'queues-prune', 'app.kubernetes.io/managed-by': 'starci', 'starci.org/seed': 'shop' });
  cluster.cronJob = null;
  await assert.rejects(seedK3s(ctx, config(), { execute: true }, deps), /STACK_K3S_SEED_POD.*shop-queues-prune.*not found/u);
  assert.equal(cluster.rows.some((row) => row.id.includes('@')), false);
});

test('the preflight finds a workload of deploy.k3s.seed that is neither rendered nor there, and a standard without the declaration, before images are built', async (t) => {
  const { ctx, config, cluster, deps } = await world(t);
  const green = await preflightK3s(ctx, config(), { execute: true }, deps);
  assert.match(green.lines.join('\n'), /PASS {2}seed: CronJob shop-queues-prune .* on the cluster/u);
  const inner = cluster.run;
  const missing = Object.assign(((command: string, options?: { input?: string }) => (command.includes('get statefulset') ? { status: 1, stdout: '', stderr: 'NotFound' } : inner(command, options))) as Runner, { cleanup: () => {}, notes: [], argv: inner.argv });
  const red = await preflightK3s(ctx, config(), { execute: true }, { ssh: missing });
  assert.equal(red.ok, false);
  assert.match(red.lines.join('\n'), /FAIL {2}seed: StatefulSet shop-db .*STACK_K3S_SEED_POD/u);
  const undeclared = await world(t, '');
  await assert.rejects(preflightK3s(undeclared.ctx, undeclared.config(), {}, undeclared.deps), /STACK_K3S_SEED_UNDECLARED/u);
});

test('deploy.k3s.seed is a closed block, judged with the rest of the deploy', async (t) => {
  const { config } = await world(t, '        seed: {cronJob: Shop_Prune, memory: lots, pod: x}\n');
  assert.throws(config, /deploy\.k3s\.seed/u);
});
