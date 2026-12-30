// `stacks-local-config-invalid` (rules/stacks-local.mts): an app declares a runnable dev environment and the local block is coherent. Also the least grants a compose service mounts (STACK_GRANT_<NAME>).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { stacksLocalFindings } from '../runtime/scripts/hfs/rules/stacks-local.mjs';
import { normalizeLocal } from '../runtime/scripts/hfs/stack-local-config.mjs';

const LOCAL = `    local:
      ports: {db: 54322}
      services: [{name: db, wait: healthy}]
`;
const GOOD_RUNBOOK = '# dev\n\nRun `starci app stack up --env dev --execute`.\n';

function app(t: { after: (fn: () => void) => void }, { environment = `  dev/app:\n    status: supported\n    runtime: docker-compose\n    composeFiles: [infra/compose/compose.yaml]\n    components: {}\n    runbook: README.md\n    secrets: []\n${LOCAL}`, runbook = GOOD_RUNBOOK }: { environment?: string; runbook?: string } = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-stacks-local-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'demo' }));
  const dev = path.join(root, '.starcistacks', 'dev', 'app');
  fs.mkdirSync(path.join(dev, 'infra', 'compose'), { recursive: true });
  fs.writeFileSync(path.join(dev, 'infra', 'compose', 'compose.yaml'), 'services:\n  db:\n    image: postgres\n');
  fs.writeFileSync(path.join(dev, 'README.md'), runbook);
  fs.writeFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), `schema: starci/application-stacks\nstacks:\n  app: {summary: the app}\nenvironments:\n${environment}`);
  return root;
}

const run = (root: string) => stacksLocalFindings({ repoRoot: root, repo: { kind: 'app' } as never, isRoot: true });
const codes = (root: string): string[] => run(root).map((finding) => finding.code);

test('`stacks-local-config-invalid` a coherent dev environment raises nothing', (t) => {
  assert.deepEqual(codes(app(t)), []);
});

test('`stacks-local-config-invalid` an app without a docker-compose environment is STACKS_LOCAL_CONFIG_INVALID, and a swarm dev is not one', (t) => {
  const swarm = app(t, { environment: '  dev/app:\n    status: supported\n    runtime: docker-swarm\n    composeFiles: [infra/swarm/stack.yaml]\n    components: {}\n    runbook: README.md\n    secrets: []\n' });
  assert.deepEqual(codes(swarm), ['STACKS_LOCAL_CONFIG_INVALID']);
});

test('`stacks-local-config-invalid` a docker-compose environment without a local block, or with a service the compose files lack, is STACKS_LOCAL_CONFIG_INVALID', (t) => {
  const bare = app(t, { environment: '  dev/app:\n    status: supported\n    runtime: docker-compose\n    composeFiles: [infra/compose/compose.yaml]\n    components: {}\n    runbook: README.md\n    secrets: []\n' });
  assert.deepEqual(codes(bare), ['STACKS_LOCAL_CONFIG_INVALID']);
  const ghost = app(t, { environment: `  dev/app:\n    status: supported\n    runtime: docker-compose\n    composeFiles: [infra/compose/compose.yaml]\n    components: {}\n    runbook: README.md\n    secrets: []\n    local:\n      ports: {cache: 6380}\n      services: [{name: cache, wait: tcp, port: cache}]\n` });
  const findings = run(ghost);
  assert.equal(findings.length, 1);
  assert.match(findings[0]?.message ?? '', /cache is not a service of the compose files of dev\/app/u);
});

test('`stacks-local-config-invalid` a unit holds, and a process binds, only databases hfs.json declares; a process binds only a database its unit holds', (t) => {
  const unit = (holds: string, bindings: string): string => `  dev/control:\n    status: supported\n    runtime: docker-compose\n    composeFiles: [infra/compose/compose.yaml]\n    components: {}\n    runbook: README.md\n    secrets: []\n    local:\n      ports: {db: 54322}\n      services: [{name: db, wait: healthy}]\n      database: {service: db, port: db, urlEnv: LICENSING_DB_URL, holds: [${holds}], password: {member: db, key: OWNER_PASSWORD}, adminPassword: {member: db, key: ADMIN_PASSWORD}}\n      processes:\n${bindings}`;
  const bind = (name: string, database: string, key: string): string => `        - {name: ${name}, argv: [node, ${name}.js], database: {name: ${database}, urlEnv: ${key}}}\n`;
  const judged = (environment: string): string[] => {
    const root = app(t, { environment });
    fs.mkdirSync(path.join(root, '.starcistacks', 'dev', 'control', 'infra', 'compose'), { recursive: true });
    fs.writeFileSync(path.join(root, '.starcistacks', 'dev', 'control', 'infra', 'compose', 'compose.yaml'), 'services:\n  db:\n    image: postgres:17-alpine\n');
    fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', databases: { core: { schema: 'public', apps: ['api'] }, licensing: { schema: 'licensing', apps: ['license'] }, launch: { schema: 'launch', apps: ['license'] } } }));
    return run(root).map((finding) => finding.message);
  };
  const license = bind('license', 'licensing', 'LICENSING_DB_URL');
  assert.deepEqual(judged(unit('licensing, launch', license + bind('launch-api', 'launch', 'LAUNCH_DB_URL') + bind('control-worker', 'launch', 'LAUNCH_DB_URL'))), []);
  assert.match(judged(unit('licensing, billing', license)).join('\n'), /database\.holds\[1\]: billing is no database hfs\.json `databases` declares \(core, licensing, launch\)/u);
  assert.match(judged(unit('licensing, launch', license + bind('worker', 'core', 'CORE_DB_URL'))).join('\n'), /processes\[1\]\.database\.name: core is not held by this unit: database\.holds lists licensing, launch/u);
  assert.match(judged(unit('licensing', license + bind('worker', 'ledger', 'LEDGER_DB_URL')).replace(', holds: [licensing]', '')).join('\n'), /processes\[1\]\.database\.name: ledger is no database hfs\.json `databases` declares/u, 'a unit holding every declared database still binds only declared ones');
  const outside = normalizeLocal({ ports: { db: 54322 }, services: [{ name: 'db', wait: 'healthy' }], processes: [{ name: 'api', argv: ['node'], database: { name: 'core', urlEnv: 'CORE_DB_URL' } }] }, { project: 'demo', env: 'dev' });
  assert.match(outside.problems.map((item) => `${item.at}: ${item.message}`).join('\n'), /processes\[0\]\.database: needs the `database` block/u);
  const shapes = normalizeLocal({ ports: { db: 54322 }, services: [{ name: 'db', wait: 'healthy' }], database: { service: 'db', port: 'db', urlEnv: 'CORE_DB_URL', holds: ['core', 'core'], password: { member: 'db', key: 'A' }, adminPassword: { member: 'db', key: 'B' } }, processes: [{ name: 'api', argv: ['node'], database: { name: 'core', urlEnv: 'core_url', extra: 1 } }] }, { project: 'demo', env: 'dev' });
  const problems = shapes.problems.map((item) => `${item.at}: ${item.message}`).join('\n');
  assert.match(problems, /database\.holds: names a database twice/u);
  assert.match(problems, /processes\[0\]\.database\.extra: is not a field/u);
  const empty = normalizeLocal({ ports: { db: 54322 }, services: [{ name: 'db', wait: 'healthy' }], database: { service: 'db', port: 'db', urlEnv: 'CORE_DB_URL', holds: [], password: { member: 'db', key: 'A' }, adminPassword: { member: 'db', key: 'B' } } }, { project: 'demo', env: 'dev' });
  assert.match(empty.problems.map((item) => `${item.at}: ${item.message}`).join('\n'), /database\.holds: must list the hfs\.json databases this database component holds/u);
});

test('a grant names the keys one service reads, and an empty one is refused', () => {
  const ok = normalizeLocal({ ports: { db: 54322 }, services: [{ name: 'db', wait: 'started' }], grants: [{ name: 'agent', keys: ['WORKER_BRIDGE_SECRET'] }] }, { project: 'demo', env: 'dev' });
  assert.deepEqual(ok.config?.grants, [{ name: 'agent', keys: ['WORKER_BRIDGE_SECRET'] }]);
  const empty = normalizeLocal({ ports: { db: 54322 }, services: [{ name: 'db', wait: 'started' }], grants: [{ name: 'agent', keys: [] }] }, { project: 'demo', env: 'dev' });
  assert.match(empty.problems.map((item) => item.message).join('|'), /must list the keys the service reads/u);
});

test('an app may run its dev environment on docker-compose and a backing image in it, and a Swarm environment may bind one too', async () => {
  const { stacksRuntimeFindings } = await import('../runtime/scripts/hfs/rules/stacks-runtime.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-stacks-runtime-'));
  try {
    const doc = (swarmBinds: boolean) => ({
      backing: { db: { provider: 'postgres', component: 'db' } },
      components: { db: { role: 'stateful', image: 'demo/db:1' }, 'demo-minio': { role: 'stateful', image: 'ghcr.io/starci183/minio:RELEASE.2025-10-15T17-29-55Z-starci.2' } },
      environments: {
        dev: { runtime: 'docker-compose', composeFiles: ['infra/compose/compose.yaml'], components: { db: {}, 'demo-minio': {} }, local: { ports: { db: 54322 } } },
        production: { runtime: 'docker-swarm', composeFiles: ['infra/swarm/stack.yaml'], components: swarmBinds ? { db: {}, 'demo-minio': {} } : { db: {} } },
      },
    });
    const messages = (swarmBinds: boolean): string[] => stacksRuntimeFindings({ repoRoot: root, files: [], doc: doc(swarmBinds) }).map((finding: { message: string }) => finding.message);
    assert.ok(!messages(false).some((text) => /runs no backing image/u.test(text)), 'a backing image only the dev environment binds is allowed');
    assert.ok(!messages(false).some((text) => /environments\.dev delivery uses runtime: docker-swarm/u.test(text)), 'a docker-compose dev environment with a local block is not judged as a Swarm delivery');
    assert.ok(!messages(true).some((text) => /runs no backing image/u.test(text)), 'a backing image a Swarm environment binds is no longer refused');
  } finally { fs.rmSync(root, { recursive: true, force: true }); }
});
