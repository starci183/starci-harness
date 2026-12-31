// proves: HFS_STACKS_SHAPE
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import { stacksRuntimeFindings } from './stacks-runtime.mjs';
import { checkApplicationStacks, trackedStacksGateFindings } from '../../stack/stacks-gate.mjs';
import { applicationStackFindings } from '../../check/starcistacks-runtime.mjs';
import { DECLARATION_SCHEMA } from '../../../lib/stack-declaration.mjs';
import type { SwarmFixture } from '../../../../../test/helpers/swarm-stack-fixture.mjs';
import { swarmFixture, swarmService } from '../../../../../test/helpers/swarm-stack-fixture.mjs';

const code = 'HFS_STACKS_SHAPE';
function runtimeContext(fixture: SwarmFixture) {
  return { repoRoot: fixture.root, files: [...fixture.files], all: [...fixture.files],
    repo: { profile: 'app' }, isRoot: true };
}

function runtimeInput(fixture: SwarmFixture) {
  return { repoRoot: fixture.root, files: [...fixture.files], doc: fixture.manifest };
}

test('the application stack gates require the exact unversioned declaration id', t => {
  const fixture = swarmFixture(t);
  assert.equal(DECLARATION_SCHEMA, 'starci/application-stacks');
  for (const schema of [DECLARATION_SCHEMA, `${DECLARATION_SCHEMA}@1`, `${DECLARATION_SCHEMA}@2`, 'other', undefined]) {
    if (schema === undefined) delete fixture.manifest.schema;
    else fixture.manifest.schema = schema;
    fixture.write();
    const rejected = schema !== DECLARATION_SCHEMA;
    const result = checkApplicationStacks({ repoRoot: fixture.root, environment: 'prod/app', deploymentModelFile: fixture.modelFile });
    assert.equal(result.errors.some(item => item.code === 'schema-invalid'), rejected, String(schema));
  }
});

test(`${code}: accepts pinned Swarm runtime through the app and stack gates`, t => {
  const fixture = swarmFixture(t);
  assert.deepEqual(stacksRuntimeFindings(runtimeInput(fixture)), []);
  assert.deepEqual(applicationStackFindings(fixture.root), []);
  assert.deepEqual(checkApplicationStacks({ repoRoot: fixture.root, environment: 'prod/app',
    deploymentModelFile: fixture.modelFile, repo: {} }).errors.filter(item => item.code === code), []);
  assert.deepEqual(trackedStacksGateFindings(runtimeContext(fixture)).filter(item => item.code === code), []);
});

test(`${code}: rejects an unpinned Swarm image through the app and stack gates`, t => {
  const fixture = swarmFixture(t);
  fixture.model.services.api.image = 'registry.example.org/app:latest';
  fixture.write();
  assert.ok(stacksRuntimeFindings(runtimeInput(fixture)).some(item => item.code === code));
  assert.ok(applicationStackFindings(fixture.root).some(item => item.code === code));
  assert.ok(checkApplicationStacks({ repoRoot: fixture.root, environment: 'prod/app',
    deploymentModelFile: fixture.modelFile, repo: {} }).errors.some(item => item.code === code));
  assert.ok(trackedStacksGateFindings(runtimeContext(fixture)).some(item => item.code === code));
});

function developmentFixture(t: TestContext, runtime: string) {
  const fixture = swarmFixture(t);
  const productionModel = structuredClone(fixture.model), write = fixture.write;
  const stackFile = runtime === 'docker-swarm' ? 'infra/swarm/stack.yaml' : 'infra/compose/stack.yaml';
  const image = `registry.example.org/dependency@sha256:${'c'.repeat(64)}`;
  fixture.manifest.components.dependency = { role: 'stateful', image };
  fixture.model.services.dependency = swarmService(image);
  const spec = structuredClone(fixture.manifest.environments['prod/app']);
  spec.runtime = runtime;
  spec.composeFiles = [stackFile];
  spec.secrets = [];
  if (runtime === 'docker-compose') spec.local = {};
  spec.components = { api: {}, ingress: {}, dependency: {} };
  fixture.manifest.environments['dev/app'] = spec;
  fixture.put('.starcistacks/dev/app/README.md', ['| command | purpose |', '|---|---|',
    ...['prepare', 'doctor', 'up', 'status', 'logs', 'down', 'verification'].map(command => `| ${command} | Development lifecycle |`)].join('\n'));
  fixture.write = () => {
    write();
    fixture.put(fixture.stackFile, JSON.stringify(productionModel));
    fixture.put(`.starcistacks/dev/app/${stackFile}`, JSON.stringify(fixture.model));
  };
  fixture.write();
  return fixture;
}

function dependencyFindings(fixture: SwarmFixture) {
  return checkApplicationStacks({ repoRoot: fixture.root, environment: 'dev/app',
    deploymentModelFile: fixture.modelFile, repo: {} }).errors
    .filter(item => item.code === code && item.path.startsWith('services.dependency'));
}

for (const runtime of ['docker-compose', 'docker-swarm']) {
  test(`STACK-DEV ${runtime}: the selected dependency runs in a Linux Docker service`, t => {
    const fixture = developmentFixture(t, runtime);
    fixture.model.services.dependency.platform = 'linux/amd64';
    fixture.write();
    assert.deepEqual(dependencyFindings(fixture), []);
  });

  test(`STACK-DEV ${runtime}: an omitted or host-only dependency is refused`, t => {
    const fixture = developmentFixture(t, runtime);
    for (const service of [undefined, {}, { command: 'redis-server' }, { external_links: ['host.docker.internal:cache'] }]) {
      if (service === undefined) delete fixture.model.services.dependency;
      else fixture.model.services.dependency = service;
      fixture.write();
      assert.ok(dependencyFindings(fixture).some(item => item.path === 'services.dependency'));
    }
  });

  test(`STACK-DEV ${runtime}: a Windows dependency container is refused`, t => {
    const fixture = developmentFixture(t, runtime);
    fixture.model.services.dependency.platform = 'windows/amd64';
    fixture.write();
    assert.ok(dependencyFindings(fixture).some(item => item.path === 'services.dependency.platform'));
  });

  test(`STACK-DEV ${runtime}: free-text dependency roles still require Docker`, t => {
    const fixture = developmentFixture(t, runtime);
    delete fixture.model.services.dependency;
    for (const role of ['cache', 'database', 'message-broker', 'custom-store']) {
      fixture.manifest.components.dependency = { role };
      fixture.write();
      assert.ok(dependencyFindings(fixture).some(item => item.path === 'services.dependency'), role);
    }
  });
}

test('STACK-DEV: a native application can be outside the dependency Docker model', t => {
  const fixture = developmentFixture(t, 'docker-compose');
  delete fixture.model.services.api;
  fixture.write();
  const errors = checkApplicationStacks({ repoRoot: fixture.root, environment: 'dev/app',
    deploymentModelFile: fixture.modelFile, repo: {} }).errors;
  assert.deepEqual(errors.filter(item => item.code === code), []);
});

test('STACK-DEV: explicit app identities keep custom application roles outside the dependency Docker model', t => {
  const fixture = developmentFixture(t, 'docker-compose');
  delete fixture.model.services.api;
  for (const { component, repo } of [
    { component: { role: 'custom-application', app: 'api' }, repo: {} },
    { component: { role: 'custom-application' }, repo: fixture.declaration },
    { component: { role: 'custom-application' } },
  ]) {
    fixture.manifest.components.api = component;
    fixture.write();
    const errors = checkApplicationStacks({ repoRoot: fixture.root, environment: 'dev/app',
      deploymentModelFile: fixture.modelFile, repo }).errors;
    assert.deepEqual(errors.filter(item => item.code === code), []);
  }
});

test('STACK-DEV: an unknown app reference cannot hide a selected dependency', t => {
  const fixture = developmentFixture(t, 'docker-compose');
  fixture.manifest.components.dependency = { role: 'service', app: 'undeclared-app' };
  delete fixture.model.services.dependency;
  fixture.write();
  const errors = checkApplicationStacks({ repoRoot: fixture.root, environment: 'dev/app',
    deploymentModelFile: fixture.modelFile }).errors;
  assert.ok(errors.some(item => item.code === code && item.path === 'components.dependency.app'));
});

test('STACK-DEV: malformed HFS declaration cannot silently remove application identity checks', t => {
  const fixture = developmentFixture(t, 'docker-compose');
  for (const declaration of ['{ invalid JSON', 'null', '[]']) {
    fixture.put('hfs.json', declaration);
    const errors = checkApplicationStacks({ repoRoot: fixture.root, environment: 'dev/app',
      deploymentModelFile: fixture.modelFile }).errors;
    assert.ok(errors.some(item => item.code === code && item.path === 'hfs.json'));
  }
});

test('STACK-DEV Compose: a dependency may declare a Docker build instead of an image', t => {
  const fixture = developmentFixture(t, 'docker-compose');
  for (const build of ['.', { context: '.', dockerfile: 'Dockerfile' }]) {
    fixture.model.services.dependency = { build };
    fixture.write();
    assert.deepEqual(dependencyFindings(fixture), []);
  }
});

test(`STACK-DEV: a host runtime cannot replace the Docker dependency runtime`, t => {
  const fixture = developmentFixture(t, 'native');
  const errors = checkApplicationStacks({ repoRoot: fixture.root, environment: 'dev/app',
    deploymentModelFile: fixture.modelFile, repo: {} }).errors;
  assert.ok(errors.some(item => item.code === 'runtime-invalid' && item.path === 'environments.dev/app.runtime'));
});

test(`STACK-DEV: a hosted non-Supabase backing cannot replace Docker in dev or production`, t => {
  const fixture = developmentFixture(t, 'docker-swarm');
  fixture.manifest.backing.primary = { provider: 'external-postgres', managed: true };
  fixture.write();
  for (const environment of ['dev/app', 'prod/app']) {
    const errors = checkApplicationStacks({ repoRoot: fixture.root, environment,
      deploymentModelFile: fixture.modelFile, repo: {} }).errors;
    assert.ok(errors.some(item => item.code === 'schema-shape-invalid' && item.path === '$/backing/primary/provider'));
  }
});

test(`${code}: the shared seed level and the service image folders are reserved folders, never units; another folder is one, a check cache an older release left there too`, t => {
  const fixture = swarmFixture(t);
  fixture.put('.starcistacks/seeds/seeds.yaml', 'schema: starci/seeds\nentries: []\n');
  fixture.put('.starcistacks/images/worker/Dockerfile', 'FROM scratch\n');
  const undeclared = () => checkApplicationStacks({ repoRoot: fixture.root, environment: 'prod/app', deploymentModelFile: fixture.modelFile, repo: {} }).errors
    .filter(item => item.code === 'STACKS_UNDECLARED_ENVIRONMENT');
  assert.deepEqual(undeclared(), []);
  fixture.put('.starcistacks/staging/other/README.md', '# staging other\n');
  fixture.put('.starcistacks/cache/check/records.jsonl', '');
  assert.deepEqual(undeclared().map(item => item.path), ['.starcistacks/cache', '.starcistacks/staging/other']);
});
