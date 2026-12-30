// proves: STACK_STORAGE_MISSING
// proves: STACK_STORAGE_IMAGE_SHAPE
// `stack-storage-missing` and the storage condition (rules/stack-storage.mts, scripts/lib/storage-need.mts): a project ships its own MinIO when it has statics/ or its back end
// needs storage; `storage` runs the pinned StarCi MinIO directly and `storage-init` mirrors statics/ with the pinned StarCi mc.
import test from 'node:test';
import assert from 'node:assert/strict';
import { stackStorageFindings } from '../runtime/scripts/hfs/rules/stack-storage.mjs';
import { storageNeed } from '../runtime/scripts/lib/storage-need.mjs';
import { MC_IMAGE, STORAGE_IMAGE } from '../db/image.mjs';

// reason: stack declarations and compose services are YAML-shaped trees the assertions build and judge.
type Json = any;
const DIR = '.starcistacks/dev/app/infra/compose';

const storage = (): Json => ({ image: STORAGE_IMAGE, healthcheck: { test: ['CMD', 'wget', '-q', '-O', '/dev/null', 'http://127.0.0.1:9000/minio/health/ready'] } });
const init = (): Json => ({
  image: MC_IMAGE,
  restart: 'no',
  depends_on: { storage: { condition: 'service_healthy' } },
  volumes: ['${STACK_GRANT_STORAGE}:/run/secrets:ro', '../../../../../statics:/statics:ro'],
  environment: { STATICS_BUCKET: 'demo-dev', STATICS_PREFIX: 'statics', STATICS_PUBLIC: 'download' },
});
const stack = (custody: Json[] = [{ member: 'storage', key: 'STORAGE_ACCESS_KEY_ID' }], production: Json = undefined): Json => ({
  environments: {
    'dev/app': { runtime: 'docker-compose', composeFiles: ['infra/compose/compose.yaml'], local: { services: [{ name: 'db' }, { name: 'storage' }], custody } },
    ...(production === undefined ? {} : { 'prod/app': production }),
  },
});
const judge = (options: { stack?: Json; packageJson?: Json; staticsFiles?: string[]; services?: Record<string, Json> | null; swarm?: Record<string, Json> }): string[] => stackStorageFindings({
  stack: options.stack ?? stack(), packageJson: options.packageJson ?? {}, staticsFiles: options.staticsFiles ?? [],
  compose: (environment) => {
    if (environment === 'prod/app') return Object.entries(options.swarm ?? {}).map(([name, service]) => ({ name, service, dir: '.starcistacks/prod/app/infra/swarm' }));
    const services = options.services === null ? { db: {} } : options.services ?? { storage: storage(), 'storage-init': init() };
    return Object.entries(services).map(([name, service]) => ({ name, service, dir: DIR }));
  },
}).map((finding) => `${finding.code}:${finding.level}`);

test('the condition: statics/ besides the starter, the storage package, a storage member or a sealed storage secret', () => {
  assert.equal(storageNeed({}).needed, false);
  assert.equal(storageNeed({ staticsFiles: ['statics/.gitkeep'] }).needed, false);
  assert.deepEqual(storageNeed({ staticsFiles: ['statics/art/a.png'] }), { statics: true, backend: false, needed: true });
  assert.equal(storageNeed({ packageJson: { dependencies: { '@starci/object-storage': '1.0.0' } } }).backend, true);
  assert.equal(storageNeed({ stack: stack() }).backend, true);
  assert.equal(storageNeed({ stack: { environments: { 'prod/app': { secrets: [{ name: 'storage-secret-access-key' }] } } } }).backend, true);
  assert.equal(storageNeed({ stack: { environments: { 'prod/app': { secrets: [], deploy: { secrets: { grants: [{ service: 'api', from: [{ member: 'storage-secret-access-key' }] }] } } } } } }).backend, true, 'a swarm environment names its members in its deploy grants');
  assert.equal(storageNeed({ stack: { environments: { 'dev/app': { local: { custody: [{ member: 'db' }] } } } } }).needed, false);
});

test('the direct MinIO with a valid storage-init is clean', () => {
  assert.deepEqual(judge({ staticsFiles: ['statics/.gitkeep', 'statics/art/a.png'] }), []);
});

test('STACK_STORAGE_MISSING is a project that needs storage and declares no storage service', () => {
  const bare: Json = { environments: { 'dev/app': { runtime: 'docker-compose', composeFiles: ['infra/compose/compose.yaml'], local: { services: [{ name: 'db' }] } } } };
  assert.deepEqual(judge({ stack: bare, staticsFiles: ['statics/art/a.png'], services: null }), ['STACK_STORAGE_MISSING:error']);
  assert.deepEqual(judge({ stack: bare, packageJson: { dependencies: { '@starci/object-storage': '1' } }, services: null }), ['STACK_STORAGE_MISSING:error']);
  assert.deepEqual(judge({ stack: bare, services: null }), []);
});

test('STACK_STORAGE_IMAGE_SHAPE is a storage service that builds, runs another image or waits for the retired statics marker', () => {
  const shaped = (mutate: (service: Json) => void): string[] => { const service = storage(); mutate(service); return judge({ staticsFiles: ['statics/art/a.png'], services: { storage: service, 'storage-init': init() } }); };
  const refused = ['STACK_STORAGE_IMAGE_SHAPE:error'];
  assert.deepEqual(shaped((service) => { service.build = { context: '../../../../..', dockerfile: '.starcistacks/images/storage/Dockerfile' }; }), refused);
  assert.deepEqual(shaped((service) => { service.image = 'demo-storage:local'; }), refused);
  assert.deepEqual(shaped((service) => { service.healthcheck = { test: ['CMD-SHELL', 'test -f /tmp/statics-ready'] }; }), refused);
});

test('STACK_STORAGE_IMAGE_SHAPE is statics media without storage-init, or a storage-init that breaks its shape', () => {
  assert.deepEqual(judge({ staticsFiles: ['statics/art/a.png'], services: { storage: storage() } }), ['STACK_STORAGE_IMAGE_SHAPE:error']);
  assert.deepEqual(judge({ staticsFiles: ['statics/.gitkeep'], services: { storage: storage() } }), []);
  const shaped = (mutate: (service: Json) => void): string[] => { const service = init(); mutate(service); return judge({ staticsFiles: ['statics/art/a.png'], services: { storage: storage(), 'storage-init': service } }); };
  const refused = ['STACK_STORAGE_IMAGE_SHAPE:error'];
  assert.deepEqual(shaped((service) => { service.image = 'minio/mc:latest'; }), refused);
  assert.deepEqual(shaped((service) => { service.restart = 'unless-stopped'; }), refused);
  assert.deepEqual(shaped((service) => { service.depends_on = ['storage']; }), refused);
  assert.deepEqual(shaped((service) => { service.volumes = ['../../../../../statics:/statics']; }), refused);
  assert.deepEqual(shaped((service) => { delete service.environment.STATICS_BUCKET; }), refused);
  assert.deepEqual(shaped((service) => { service.environment.STATICS_PREFIX = 'Static Files'; }), refused);
  assert.deepEqual(shaped((service) => { service.environment.STATICS_PUBLIC = 'upload'; }), refused);
  assert.deepEqual(shaped((service) => { service.environment = ['STATICS_BUCKET=demo-dev', 'STATICS_PREFIX=statics/art', 'STATICS_PUBLIC=none']; }), []);
  assert.deepEqual(judge({ staticsFiles: [], services: { storage: storage(), 'storage-init': init() } }), ['STACK_STORAGE_IMAGE_SHAPE:error'], 'statics/ must exist for the bind');
});

test('deployment: deploy.images never names storage, and a Swarm stack of a project that needs storage runs the direct MinIO', () => {
  const k3s = (images: Json): Json => stack(undefined, { runtime: 'k3s', deploy: { kind: 'k3s', images } });
  assert.deepEqual(judge({ stack: k3s({ api: { app: 'api' } }), staticsFiles: ['statics/art/a.png'] }), []);
  assert.deepEqual(judge({ stack: k3s({ storage: { app: 'storage' } }), staticsFiles: ['statics/art/a.png'] }), ['STACK_STORAGE_IMAGE_SHAPE:error']);
  const swarm: Json = stack(undefined, { runtime: 'docker-swarm', composeFiles: ['infra/swarm/stack.yaml'], deploy: { images: { api: { app: 'api' } } } });
  assert.deepEqual(judge({ stack: swarm, staticsFiles: ['statics/art/a.png'], swarm: { storage: storage() } }), []);
  assert.deepEqual(judge({ stack: swarm, staticsFiles: ['statics/art/a.png'], swarm: { api: {} } }), ['STACK_STORAGE_MISSING:error']);
  assert.deepEqual(judge({ stack: swarm, staticsFiles: ['statics/art/a.png'], swarm: { storage: { image: 'demo/storage:1' } } }), ['STACK_STORAGE_IMAGE_SHAPE:error']);
});
