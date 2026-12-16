// The dev object store of the starters and the compose ports of the base port (R389, PROJECT-STACKS-10): the starter's dev compose runs `db`, `storage` and the one-shot
// `storage-init` on the StarCi PostgreSQL, MinIO and mc pinned once in contexts/stack/pins.yaml and held equal to the harness images/sources.json (PROJECT-STATICS-2); every host
// port of the rendered starters follows the role table; and `starci app sync` brings an existing app to that shape (sync/dev-services.mts), touching nothing else.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { basePortProblems, literalPublishes } from '../runtime/scripts/hfs/stack-base-port.mjs';
import { normalizeLocal } from '../runtime/scripts/hfs/stack-local-config.mjs';
import { scaffoldPorts } from '../scaffold/app.mjs';
import { composeWithStorageInit, devServicesUpgrade, STORAGE_IMAGE } from '../sync/dev-services.mjs';
import { DB_BASE_IMAGE, MC_IMAGE } from '../db/image.mjs';
import { upgradeEdits } from '../sync/index.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const TEMPLATES = path.join(import.meta.dirname, '..', 'templates', 'app');
const pins = parseYaml(fs.readFileSync(path.join(REPOSITORY, 'contexts', 'stack', 'pins.yaml'), 'utf8')).images;
const sources = JSON.parse(fs.readFileSync(path.join(REPOSITORY, 'images', 'sources.json'), 'utf8'));
const render = (text: string, base: number): string => Object.entries(scaffoldPorts(base)).reduce((out, [name, port]) => out.replaceAll(`{{${name}}}`, port), text)
  .replaceAll('{{project}}', 'demo').replaceAll('{{stackSidesNote}}', 'This project has a back end (be) and a front end (fe).').replaceAll('{{stackSides}}', '{be: true, fe: true, packages: false}')
  .replaceAll('{{sonarGate}}', 'gate').replaceAll('{{registryVisibility}}', 'public');
const starter = (skeleton: string, compose: string, base = 3000) => {
  const read = (...parts: string[]): string => render(fs.readFileSync(path.join(TEMPLATES, skeleton, '.starcistacks', ...parts), 'utf8'), base);
  return { stacks: parseYaml(read('application-stacks.yaml')), compose: parseYaml(read('dev', 'app', 'infra', 'compose', compose)) };
};
const STARTERS = [['skeleton', 'compose.yaml']] as const;

test('one reference each: the pins are the published StarCi builds of images/sources.json, and the starter runs them directly', () => {
  for (const [name, constant] of [['minio', STORAGE_IMAGE], ['mc', MC_IMAGE], ['postgresql', DB_BASE_IMAGE]] as const) {
    const reference = `ghcr.io/starci183/${name}:${String(pins[name].version)}`;
    assert.match(reference, /@sha256:[0-9a-f]{64}$/u);
    assert.equal(constant, reference, name);
  }
  assert.equal(STORAGE_IMAGE, sources.minio.published.reference);
  for (const [skeleton, compose] of STARTERS) {
    const services = starter(skeleton, compose).compose.services;
    assert.equal(services.db.image, DB_BASE_IMAGE);
    assert.equal(services.storage.image, STORAGE_IMAGE);
    assert.equal(services['storage-init'].image, MC_IMAGE);
    for (const name of ['db', 'storage', 'storage-init']) assert.equal(services[name].build, undefined, `${name} builds nothing`);
  }
});

for (const [skeleton, compose] of STARTERS) {
  test(`the starter runs the storage service from the storage member's keys, on loopback, waited on its health`, () => {
    const { stacks, compose: file } = starter(skeleton, compose);
    const storage = file.services.storage;
    assert.deepEqual(storage.ports, ['127.0.0.1:${STACK_PORT_STORAGE}:9000', '127.0.0.1:${STACK_PORT_STORAGE_CONSOLE}:9001']);
    assert.deepEqual(storage.environment, { MINIO_ROOT_USER_FILE: '/run/secrets/STORAGE_ACCESS_KEY_ID', MINIO_ROOT_PASSWORD_FILE: '/run/secrets/STORAGE_SECRET_ACCESS_KEY' });
    assert.ok(storage.volumes.includes('${STACK_GRANT_STORAGE}:/run/secrets:ro'));
    assert.match(JSON.stringify(storage.healthcheck.test), /minio\/health\/ready/u);
    const init = file.services['storage-init'];
    assert.deepEqual(init.depends_on, { storage: { condition: 'service_healthy' } });
    assert.equal(init.restart, 'no');
    assert.ok(init.volumes.includes('../../../../../statics:/statics:ro'));
    assert.deepEqual({ bucket: init.environment.STATICS_BUCKET, prefix: init.environment.STATICS_PREFIX, public: init.environment.STATICS_PUBLIC }, { bucket: 'demo-dev-app', prefix: 'statics', public: 'download' });
    assert.doesNotMatch(init.command.join('\n'), /--remove/u, 'storage-init never deletes');
    assert.ok(Object.hasOwn(file.volumes, 'storage-data'));
    const { config, problems } = normalizeLocal(stacks.environments['dev/app'].local, { project: 'demo', env: 'dev/app' });
    assert.deepEqual(problems, []);
    assert.deepEqual(config?.services.find((service) => service.name === 'storage'), { name: 'storage', wait: 'healthy', port: null });
    assert.deepEqual(config?.grants.find((grant) => grant.name === 'storage'), { name: 'storage', keys: ['STORAGE_ACCESS_KEY_ID', 'STORAGE_SECRET_ACCESS_KEY'] });
    assert.deepEqual(config?.custody.filter((entry) => entry.member === 'storage').map((entry) => entry.key), ['STORAGE_ACCESS_KEY_ID', 'STORAGE_SECRET_ACCESS_KEY']);
    assert.ok(config?.ready.some((probe) => probe.name === 'storage-live' && probe.url.endsWith(':${port.storage}/minio/health/live')));
  });

  test(`every host port of the starter follows the role table and no compose port is a literal`, () => {
    const { stacks, compose: file } = starter(skeleton, compose, 4300);
    const { config } = normalizeLocal(stacks.environments['dev/app'].local, { project: 'demo', env: 'dev/app' });
    assert.ok(config);
    assert.deepEqual(basePortProblems(config), []);
    assert.deepEqual(literalPublishes(file.services), []);
    assert.equal(config.ports.storage, config.basePort! + 93);
    assert.equal(config.ports['storage-console'], config.basePort! + 94);
  });
}

test('the api reaches the storage service on its derived port: no 9000, which the host Sonar holds', () => {
  const { stacks } = starter('skeleton', 'compose.yaml', 4300);
  const api = stacks.environments['dev/app'].local.processes.find((process: { name: string }) => process.name === 'api');
  assert.equal(api.env.STORAGE_ENDPOINT, 'http://127.0.0.1:${port.storage}');
  assert.deepEqual([stacks.environments['dev/app'].local.ports.db, stacks.environments['dev/app'].local.ports.mail, stacks.environments['dev/app'].local.ports.storage], [4390, 4391, 4393]);
  assert.ok(!JSON.stringify(stacks.environments['dev/app'].local).includes(':9000'));
});

// An app the starter wrote before the compose roles: db 54322, Mailpit on 1025 and 8025, no object store, the api pointed at 9000.
const OLD_STACKS = `schema: starci/application-stacks
stacks:
  app: {summary: the app}
environments:
  dev/app:
    runtime: docker-compose
    composeFiles: [infra/compose/compose.yaml]
    local:
      # The project base port.
      basePort: 3400
      ports:
        db: 54322
        api: 3401
        web: 3400
        mail: 1025
        mailui: 8025
      services:
        - {name: db, wait: healthy}
        - {name: mail, wait: healthy}
      database:
        service: db
        port: db
        urlEnv: CORE_DB_URL
        password: {member: db, key: DB_OWNER_PASSWORD}
        adminPassword: {member: db, key: POSTGRES_PASSWORD}
      grants:
        - {name: db, keys: [POSTGRES_PASSWORD]}
      custody:
        - {member: db, key: POSTGRES_PASSWORD, kind: password}
        - {member: storage, key: STORAGE_ACCESS_KEY_ID, kind: hex, bytes: 12}
        - {member: storage, key: STORAGE_SECRET_ACCESS_KEY, kind: hex}
      processes:
        - name: api
          argv: [node, main.js]
          port: api
          env:
            MAIL_PORT: "\${port.mail}"
            STORAGE_ENDPOINT: "http://127.0.0.1:9000"
        - {name: web, argv: [npm, run, dev], port: web}
      ready:
        - {name: api-live, url: "http://localhost:\${port.api}/health/live"}
      origins:
        - {name: mail, url: "http://localhost:\${port.mailui}"}
  prod/app:
    runtime: docker-swarm
`;
const OLD_COMPOSE = `# The dev dependencies.
name: demo-dev-app
services:
  db:
    image: postgres
    ports:
      - "127.0.0.1:\${STACK_PORT_DB}:5432"
  mail:
    image: mailpit
    ports:
      - "127.0.0.1:\${STACK_PORT_MAIL}:1025"
volumes:
  db-data: {}
`;

function oldApp(t: { after: (fn: () => void) => void }, stacks = OLD_STACKS, compose = OLD_COMPOSE): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-dev-services-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.starcistacks', 'dev', 'app', 'infra', 'compose'), { recursive: true });
  fs.writeFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), stacks);
  fs.writeFileSync(path.join(root, '.starcistacks', 'dev', 'app', 'infra', 'compose', 'compose.yaml'), compose);
  fs.writeFileSync(path.join(root, 'hfs.json'), JSON.stringify({ hfs: 3, kind: 'app', project: 'demo', sides: { be: {}, fe: {} } }));
  return root;
}

test('sync upgrades an old app: db, mail and mailui move to their slots and the storage service is declared and composed; a second run finds nothing', (t) => {
  const root = oldApp(t);
  const { edits, notices } = devServicesUpgrade(root);
  assert.deepEqual(notices, []);
  assert.deepEqual(edits.map((edit) => edit.path), ['.starcistacks/application-stacks.yaml', '.starcistacks/dev/app/infra/compose/compose.yaml']);
  for (const edit of edits) fs.writeFileSync(path.join(root, edit.path), edit.content);
  const stacks = parseYaml(fs.readFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), 'utf8'));
  const local = stacks.environments['dev/app'].local;
  assert.deepEqual(local.ports, { db: 3490, api: 3401, web: 3400, mail: 3491, mailui: 3492, storage: 3493, 'storage-console': 3494 });
  assert.deepEqual(local.services.at(-1), { name: 'storage', wait: 'healthy' });
  assert.deepEqual(local.grants.at(-1), { name: 'storage', keys: ['STORAGE_ACCESS_KEY_ID', 'STORAGE_SECRET_ACCESS_KEY'] });
  assert.equal(local.processes[0].env.STORAGE_ENDPOINT, 'http://127.0.0.1:${port.storage}');
  assert.equal(local.processes[0].env.MAIL_PORT, '${port.mail}', 'the api reads the moved mail port through its name');
  assert.deepEqual(local.ready.at(-1), { name: 'storage-live', url: 'http://localhost:${port.storage}/minio/health/live' });
  assert.deepEqual(local.origins.at(-1), { name: 'storage', url: 'http://localhost:${port.storage-console}' });
  const { config, problems } = normalizeLocal(local, { project: 'demo', env: 'dev/app' });
  assert.deepEqual(problems, []);
  assert.deepEqual(basePortProblems(config!), []);
  const text = fs.readFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), 'utf8');
  assert.ok(text.includes('      # The project base port.\n') && text.endsWith('  prod/app:\n    runtime: docker-swarm\n'), 'comments and the other environments stay');
  const compose = parseYaml(fs.readFileSync(path.join(root, '.starcistacks', 'dev', 'app', 'infra', 'compose', 'compose.yaml'), 'utf8'));
  assert.deepEqual(Object.keys(compose.services), ['db', 'mail', 'storage', 'storage-init']);
  assert.equal(compose.services.storage.image, STORAGE_IMAGE);
  assert.equal(compose.services.storage.build, undefined);
  assert.equal(compose.services['storage-init'].environment.STATICS_BUCKET, 'demo-dev-app');
  assert.deepEqual(compose.services.mail, { image: 'mailpit', ports: ['127.0.0.1:${STACK_PORT_MAIL}:1025'] }, 'the mail service already publishes from its port name');
  assert.deepEqual(compose.volumes, { 'db-data': {}, 'storage-data': {} });
  assert.deepEqual(devServicesUpgrade(root), { edits: [], notices: [] });
});

test('sync leaves an app it cannot upgrade as it is and says why: no base port, an object store already running, a taken slot, no storage member', (t) => {
  const unbased = oldApp(t, OLD_STACKS.replace('      basePort: 3400\n', ''));
  assert.deepEqual(devServicesUpgrade(unbased).edits, []);
  assert.match(devServicesUpgrade(unbased).notices.join('\n'), /environments\.dev\/app\.local declares no basePort: its compose ports are not derived/u);
  const minio = oldApp(t, OLD_STACKS, OLD_COMPOSE.replace('volumes:', '  app-minio:\n    image: ghcr.io/starci183/minio:RELEASE.x@sha256:00\nvolumes:'));
  const upgrade = devServicesUpgrade(minio);
  assert.deepEqual(upgrade.edits.map((edit) => edit.path), ['.starcistacks/application-stacks.yaml'], 'the ports still move');
  assert.match(upgrade.notices.join('\n'), /already runs an object store \(the compose service app-minio \(ghcr\.io\/starci183\/minio:RELEASE\.x\)\): no storage service is added/u);
  const taken = oldApp(t, OLD_STACKS.replace('        web: 3400\n', '        web: 3400\n        relay: 3491\n'));
  assert.match(devServicesUpgrade(taken).notices.join('\n'), /ports\.mail stays 1025: its slot 3491 \(basePort \+ 91\) is the port of relay/u);
  const keyless = oldApp(t, OLD_STACKS.replaceAll(/ {8}- \{member: storage.*\n/gu, ''));
  assert.match(devServicesUpgrade(keyless).notices.join('\n'), /declares no `storage` member/u);
});

test('the sync dry run chains the sides edit and the dev services edit of one declaration into one write', (t) => {
  const root = oldApp(t);
  const { edits } = upgradeEdits(root);
  const stack = edits.filter((edit) => edit.path === '.starcistacks/application-stacks.yaml');
  assert.equal(stack.length, 1);
  assert.match(stack[0]?.content ?? '', /^sides: \{be: true, fe: true, packages: false\}$/mu);
  assert.match(stack[0]?.content ?? '', /^ {8}storage: 3493$/mu);
  assert.match(stack[0]?.reason ?? '', /sides field.*; the dev ports follow the role table/u);
});

// An app whose dev compose still builds the retired storage image: the sync converges it to the direct MinIO and a one-shot storage-init (PROJECT-STATICS-2).
const KEYS = { id: 'STORAGE_ACCESS_KEY_ID', secret: 'STORAGE_SECRET_ACCESS_KEY' };
const BUILT_STORAGE = `name: demo-dev-app
services:
  storage:
    build:
      context: ../../../../..
      dockerfile: .starcistacks/images/storage/Dockerfile
    image: demo-storage:local
    environment:
      MINIO_ROOT_USER_FILE: /run/secrets/STORAGE_ACCESS_KEY_ID
      MINIO_ROOT_PASSWORD_FILE: /run/secrets/STORAGE_SECRET_ACCESS_KEY
      STATICS_BUCKET: demo-dev-app
      STATICS_PREFIX: statics
      STATICS_PUBLIC: download
    ports:
      - "127.0.0.1:\${STACK_PORT_STORAGE}:9000"
    healthcheck:
      test: ["CMD-SHELL", "test -f /tmp/statics-ready && wget -q -O /dev/null http://127.0.0.1:9000/minio/health/live"]
      interval: 5s
    restart: unless-stopped
volumes:
  storage-data: {}
`;

test('composeWithStorageInit turns a built storage service into the direct MinIO with storage-init, keeps every other line and is idempotent', () => {
  const converged = composeWithStorageInit(BUILT_STORAGE, KEYS, 'demo-dev-app') as string;
  const services = parseYaml(converged).services;
  assert.equal(services.storage.build, undefined);
  assert.equal(services.storage.image, STORAGE_IMAGE);
  assert.deepEqual(services.storage.environment, { MINIO_ROOT_USER_FILE: '/run/secrets/STORAGE_ACCESS_KEY_ID', MINIO_ROOT_PASSWORD_FILE: '/run/secrets/STORAGE_SECRET_ACCESS_KEY' });
  assert.match(JSON.stringify(services.storage.healthcheck.test), /minio\/health\/ready/u);
  assert.equal(services.storage.restart, 'unless-stopped');
  assert.equal(services['storage-init'].image, MC_IMAGE);
  assert.equal(services['storage-init'].environment.STATICS_BUCKET, 'demo-dev-app');
  assert.equal(composeWithStorageInit(converged, KEYS, 'demo-dev-app'), null, 'a converged compose is left alone');
  assert.equal(composeWithStorageInit('services:\n  db:\n    image: postgres\n', KEYS, 'demo-dev-app'), null, 'no storage service, nothing to converge');
  const stock = BUILT_STORAGE.replace(/ {4}build:\n(?: {6}.*\n)+ {4}image: demo-storage:local\n/u, '    image: ghcr.io/other/store:1\n');
  assert.equal(composeWithStorageInit(stock, KEYS, 'demo-dev-app'), null, 'only a MinIO image is converged');
});

test('the sync upgrade converges the compose storage service of an app that has statics/, and leaves one that needs no storage', (t) => {
  const withStatics = oldApp(t, OLD_STACKS.replace('        storage: 3493\n', ''), BUILT_STORAGE);
  fs.mkdirSync(path.join(withStatics, 'statics', 'art'), { recursive: true });
  fs.writeFileSync(path.join(withStatics, 'statics', 'art', 'a.png'), 'x');
  const edits = devServicesUpgrade(withStatics).edits.filter((edit) => edit.path.endsWith('compose.yaml'));
  assert.equal(edits.length, 1);
  assert.equal(parseYaml(edits[0]?.content ?? '').services.storage.image, STORAGE_IMAGE);
  const nothing = oldApp(t, OLD_STACKS.replaceAll(/ {8}- \{member: storage.*\n/gu, ''), BUILT_STORAGE);
  assert.deepEqual(devServicesUpgrade(nothing).edits.filter((edit) => edit.path.endsWith('compose.yaml')), []);
});
