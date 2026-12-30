// The dev object store of the starters and the compose ports of the base port (`stacks-base-port-undeclared`, contexts/project/dev-stack/port-table.yaml): the starter's dev compose runs `db`, `storage` and the one-shot
// `storage-init` on the StarCi PostgreSQL, MinIO and mc pinned once in contexts/package/stack/pins.yaml and held equal to the harness images/sources.json (contexts/media/statics/storage-service.yaml); every host
// port of the rendered starters follows the role table.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { basePortProblems, literalPublishes } from '../runtime/scripts/hfs/stack-base-port.mjs';
import { normalizeLocal } from '../runtime/scripts/hfs/stack-local-config.mjs';
import { scaffoldPorts } from '../scaffold/app.mjs';
import { STATICS_CAPTIONS, STATICS_MEDIA } from '../runtime/scripts/hfs/rules/statics-shape.mjs';
import { DB_BASE_IMAGE, MC_IMAGE, STORAGE_IMAGE } from '../db/image.mjs';

const REPOSITORY = path.resolve(import.meta.dirname, '..', '..', '..');
const TEMPLATES = path.join(import.meta.dirname, '..', 'templates', 'app');
const pins = parseYaml(fs.readFileSync(path.join(REPOSITORY, 'contexts', 'package', 'stack', 'pins.yaml'), 'utf8')).images;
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
    const loaded = [...init.command.join('\n').matchAll(/-name '\*\.([a-z0-9]+)'/gu)].map((match) => match[1]);
    assert.deepEqual(loaded, [...STATICS_MEDIA, STATICS_CAPTIONS], 'storage-init loads each kind `statics-file-kind` admits, and no prompt');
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
