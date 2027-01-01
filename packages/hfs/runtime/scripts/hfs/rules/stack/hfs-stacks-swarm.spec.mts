// proves: STACKS_SECRET_NOT_EXTERNAL
// proves: STACKS_SECRET_UNVERSIONED
// proves: STACKS_SECRET_ENV_LITERAL
// proves: STACKS_PORT_PUBLISHED
// proves: STACKS_INGRESS_INVALID
// proves: STACKS_SERVICE_POLICY_MISSING
import test from 'node:test';
import type { TestContext } from 'node:test';
import { randomBytes } from 'node:crypto';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { swarmFixture, swarmService } from '../../../../../test/helpers/swarm-stack-fixture.mjs';
import type { SwarmFixture } from '../../../../../test/helpers/swarm-stack-fixture.mjs';
import { swarmHardeningIssues, stacksSwarmFindings } from './stacks-swarm.mjs';
import { ingressIssues } from './stacks-ingress.mjs';

import { OR_TRUE, SEMI_TRUE } from '../../../../../test/fixtures/loosening/swallows.mjs';

const DECLARATION = '.starcistacks/application-stacks.yaml';
const ROUTE = 'traefik.http.routers.api.rule';
const pinned = (image: string) => `${image}@sha256:${'a'.repeat(64)}`;

function fixture(t: TestContext) {
  const value = swarmFixture(t);
  const spec = value.manifest.environments['prod/app'];
  value.manifest.components.ingress.image = pinned('traefik:v3.6');
  value.model.services.ingress.image = value.manifest.components.ingress.image;
  value.model.services.ingress.ports = [{ published: 443, target: 443, mode: 'ingress' }];
  spec.ingress = { component: 'ingress', hosts: ['app.example.test'] };
  spec.dns = [{ host: 'app.example.test', owner: 'application operator', receipt: 'docs/dns.md' }];
  spec.tls = { owner: 'application operator', receipt: 'docs/tls.md' };
  spec.secrets = [{ name: 'database-url', runtimeName: 'swarm-app-database-url-v1', version: 1 }];
  value.model.services.api.environment = { DATABASE_URL_FILE: '/run/secrets/database-url' };
  value.model.services.api.deploy.labels = { [ROUTE]: 'Host(`app.example.test`)' };
  value.write();
  return value;
}

const inputFor = (value: SwarmFixture) => ({ doc: value.manifest, spec: value.manifest.environments['prod/app'],
  model: value.model, environment: 'prod/app', repo: value.declaration, repoRoot: value.root, files: [...value.files] });
/** One finding code carries several detections; a detection is named CODE/part and told apart by its message. */
const PARTS: Record<string, (message: string) => boolean> = {
  placement: message => message.includes('placement constraints'),
  healthcheck: message => message.includes('healthcheck'),
  update: message => message.includes('update order'),
  second: message => message.includes('second ingress') || message.includes('exactly one ingress') || message.includes('must not render an ingress of its own'),
  unknown: message => message.includes('Traefik or Caddy pinned'),
  dns: message => message.includes('DNS owner'),
  tls: message => message.includes('TLS owner'),
  host: message => message.includes('the stack file names the host') || message.includes('bound by an actual ingress route'),
  undeclared: message => !['second', 'unknown', 'dns', 'tls', 'host'].some(other => PARTS[other]!(message)),
};
const detects = (name: string, item: { code: string; message: string }) => {
  const [code, part] = name.split('/');
  return item.code === code && (part === undefined || PARTS[part]!(item.message));
};
const issuesFor = (value: SwarmFixture, name: string) => swarmHardeningIssues(inputFor(value)).filter(issue => detects(name, issue));
const finderContext = (value: SwarmFixture) => ({ repoRoot: value.root, files: [...value.files], repo: value.declaration, isRoot: true });

const cases = [
  { code: 'STACKS_SECRET_NOT_EXTERNAL', violate(value: SwarmFixture) { value.model.secrets['database-url'].external = false; } },
  { code: 'STACKS_SECRET_UNVERSIONED', violate(value: SwarmFixture) { value.model.secrets['database-url'].name = 'swarm-app-database-url'; } },
  { code: 'STACKS_SECRET_ENV_LITERAL', violate(value: SwarmFixture) { value.model.services.api.environment = { API_TOKEN: 'synthetic-fixture-value' }; } },
  { code: 'STACKS_PORT_PUBLISHED', violate(value: SwarmFixture) { value.model.services.api.ports = ['3000:3000']; } },
  { code: 'STACKS_INGRESS_INVALID/dns', violate(value: SwarmFixture) { delete value.manifest.environments['prod/app'].dns; } },
  { code: 'STACKS_INGRESS_INVALID/host', violate(value: SwarmFixture) { delete value.model.services.api.deploy.labels; } },
  { code: 'STACKS_INGRESS_INVALID/tls', violate(value: SwarmFixture) { delete value.manifest.environments['prod/app'].tls; } },
  { code: 'STACKS_SERVICE_POLICY_MISSING/placement', violate(value: SwarmFixture) { value.model.services.api.volumes = ['data:/data']; } },
  { code: 'STACKS_SERVICE_POLICY_MISSING/healthcheck', violate(value: SwarmFixture) { delete value.model.services.api.healthcheck; } },
  { code: 'STACKS_SERVICE_POLICY_MISSING/update', violate(value: SwarmFixture) { delete value.model.services.api.deploy.update_config; } },
];

for (const { code, violate } of cases) {
  test(`${code}@declared safe Swarm service passes`, t => {
    const value = fixture(t);
    assert.deepEqual(swarmHardeningIssues(inputFor(value)), []);
    assert.deepEqual(issuesFor(value, code), []);
  });

  test(`${code}@violating rendered evidence fails`, t => {
    const value = fixture(t);
    violate(value);
    assert.ok(issuesFor(value, code).length > 0);
    value.write();
    assert.ok(stacksSwarmFindings(finderContext(value)).some(finding => detects(code, finding)));
  });
}

test(`STACKS_INGRESS_INVALID/second@single ingress passes and a second rendered ingress fails`, t => {
  const value = fixture(t);
  assert.deepEqual(ingressIssues(inputFor(value)), []);
  value.model.services.preview = swarmService(pinned('caddy:2.10.2'));
  assert.ok(ingressIssues(inputFor(value)).some(issue => detects('STACKS_INGRESS_INVALID/second', issue)));
});

test(`STACKS_SECRET_NOT_EXTERNAL@embedded sources, undeclared grants and absent secrets fail`, t => {
  const value = fixture(t);
  for (const key of ['file', 'environment', 'content', 'value']) {
    value.model.secrets['database-url'][key] = 'synthetic-source';
    assert.ok(issuesFor(value, 'STACKS_SECRET_NOT_EXTERNAL').length > 0);
    delete value.model.secrets['database-url'][key];
  }
  value.model.services.api.secrets = ['undeclared'];
  assert.ok(issuesFor(value, 'STACKS_SECRET_NOT_EXTERNAL').length > 0);
  delete value.model.secrets['database-url'];
  assert.ok(issuesFor(value, 'STACKS_SECRET_NOT_EXTERNAL').length > 0);
});

test(`STACKS_SECRET_UNVERSIONED@declared version must match the immutable runtime name`, t => {
  const value = fixture(t), declaration = value.manifest.environments['prod/app'].secrets[0];
  for (const version of [undefined, 0, -1, '1.5', 2]) {
    declaration.version = version;
    assert.ok(issuesFor(value, 'STACKS_SECRET_UNVERSIONED').length > 0);
  }
  declaration.version = 1;
  declaration.runtimeName = 'different-v1';
  assert.ok(issuesFor(value, 'STACKS_SECRET_UNVERSIONED').length > 0);
  declaration.runtimeName = 'swarm-app-database-url-v1';
  assert.deepEqual(issuesFor(value, 'STACKS_SECRET_UNVERSIONED'), []);
  value.manifest.environments['prod/app'].secrets = [];
  assert.ok(issuesFor(value, 'STACKS_SECRET_UNVERSIONED').length > 0);
});

test(`STACKS_SECRET_ENV_LITERAL@granted target works and another service's file fails`, t => {
  const value = fixture(t);
  value.model.services.api.secrets = [{ source: 'database-url', target: 'db-uri' }];
  value.model.services.api.environment = ['DATABASE_URL_FILE=/run/secrets/db-uri', 'LOG_LEVEL=info'];
  assert.deepEqual(issuesFor(value, 'STACKS_SECRET_ENV_LITERAL'), []);
  value.model.services.ingress.environment = { DATABASE_URL_FILE: '/run/secrets/db-uri' };
  assert.ok(issuesFor(value, 'STACKS_SECRET_ENV_LITERAL').length > 0);
  delete value.model.services.ingress.environment;
  value.model.services.api.environment = { DATABASE_URL_FILE: '/run/secrets/database-url' };
  assert.ok(issuesFor(value, 'STACKS_SECRET_ENV_LITERAL').length > 0);
});

test(`STACKS_SECRET_ENV_LITERAL@sensitive names, inline credentials and inherited bindings fail`, t => {
  const value = fixture(t);
  const credential = randomBytes(12).toString('hex');
  const violations = [
    { OPENAI_API_KEY: 'synthetic-fixture-value' }, { SUPABASE_SERVICE_ROLE: 'synthetic-fixture-value' },
    // The inline credentials are generated for this run, never committed.
    { DATABASE_URL: `postgres://fixture:${credential}@db.example.test/app` },
    { CONNECTION: `redis://:${credential}@cache.example.test` },
    { DATABASE_URL_FILE: `postgres://fixture:${credential}@db.example.test/app` },
    ['API_TOKEN'], { API_TOKEN_FILE: '/tmp/token' },
  ];
  for (const environment of violations) {
    value.model.services.api.environment = environment;
    assert.ok(issuesFor(value, 'STACKS_SECRET_ENV_LITERAL').length > 0);
  }
});

test(`STACKS_PORT_PUBLISHED@ingress exposes only 80/443 and never host mode`, t => {
  const value = fixture(t);
  value.model.services.ingress.ports = ['80:8080/tcp', '443:443/tcp'];
  assert.deepEqual(issuesFor(value, 'STACKS_PORT_PUBLISHED'), []);
  for (const ports of [['8080:80'], ['443'], [{ published: 8080, target: 80, mode: 'host' }]]) {
    value.model.services.ingress.ports = ports;
    assert.ok(issuesFor(value, 'STACKS_PORT_PUBLISHED').length > 0);
  }
});

test(`STACKS_PORT_PUBLISHED@the ingress may publish 80/443 in host mode, once pinned or global, and no other service may`, t => {
  const value = fixture(t), ingress = value.model.services.ingress;
  ingress.ports = [{ published: 80, target: 80, mode: 'host' }, { published: 443, target: 443, mode: 'host' }];
  ingress.deploy = { ...ingress.deploy, placement: { constraints: ['node.labels.ingress == true'] } };
  assert.deepEqual(issuesFor(value, 'STACKS_PORT_PUBLISHED'), []);
  ingress.deploy = { ...ingress.deploy, mode: 'global', placement: undefined };
  assert.deepEqual(issuesFor(value, 'STACKS_PORT_PUBLISHED'), []);
  ingress.deploy = { ...ingress.deploy, mode: 'replicated', placement: undefined };
  assert.ok(issuesFor(value, 'STACKS_PORT_PUBLISHED').length > 0, 'host mode without global mode or a placement constraint');
  ingress.ports = [{ published: 443, target: 443, mode: 'ingress' }];
  assert.deepEqual(issuesFor(value, 'STACKS_PORT_PUBLISHED'), []);
  value.model.services.api.ports = [{ published: 443, target: 3000, mode: 'host' }];
  assert.ok(issuesFor(value, 'STACKS_PORT_PUBLISHED').length > 0, 'a non-ingress service in host mode');
});

test(`STACKS_INGRESS_INVALID/dns@each rendered route needs its own owner and receipt`, t => {
  const value = fixture(t), spec = value.manifest.environments['prod/app'];
  value.model.services.api.deploy.labels[ROUTE] = 'Host(`app.example.test`, `admin.example.test`)';
  spec.ingress.hosts.push('admin.example.test');
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/dns').length > 0);
  spec.dns.push({ host: 'admin.example.test', owner: 'operator', receipt: 'docs/admin-dns.md' });
  assert.deepEqual(issuesFor(value, 'STACKS_INGRESS_INVALID/dns'), []);
  delete spec.dns[1].receipt;
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/dns').length > 0);
  spec.dns[1].receipt = 'docs/admin-dns.md';
  delete spec.dns[1].owner;
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/dns').length > 0);
});

test(`STACKS_INGRESS_INVALID/host@labels must bind declared hosts using the selected ingress`, t => {
  const value = fixture(t);
  value.model.services.api.deploy.labels[ROUTE] = 'Host(`other.example.test`)';
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0);
  for (const rule of ['!Host(`app.example.test`)', '!(Host(`app.example.test`))', 'Host(`https://app.example.test/path`)']) {
    value.model.services.api.deploy.labels = { [ROUTE]: rule };
    assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0);
  }
  value.model.services.api.deploy.labels = { [ROUTE]: 'Host(`app.example.test`) && !Path(`/private`)' };
  assert.deepEqual(issuesFor(value, 'STACKS_INGRESS_INVALID/host'), []);
  value.model.services.api.deploy.labels = { caddy: 'app.example.test' };
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0);
  value.model.services.api.deploy.labels = { [ROUTE]: 'Host(`app.example.test`)', 'traefik.enable': 'false' };
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0);
});

test(`STACKS_INGRESS_INVALID/tls@issuance receipt and owner are both required`, t => {
  const value = fixture(t), spec = value.manifest.environments['prod/app'];
  for (const tls of [{ owner: 'operator' }, { receipt: 'docs/tls.md' }, { owner: '', receipt: 'docs/tls.md' }]) {
    spec.tls = tls;
    assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/tls').length > 0);
  }
});

test(`STACKS_SERVICE_POLICY_MISSING/placement@stateful components and persistent volumes pin a node`, t => {
  const value = fixture(t), service = value.model.services.api;
  value.manifest.components.api.stateful = true;
  assert.ok(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/placement').length > 0);
  service.deploy.placement = { constraints: ['node.labels.storage == app'] };
  assert.deepEqual(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/placement'), []);
  delete value.manifest.components.api.stateful;
  service.volumes = [{ type: 'volume', source: 'app-data', target: '/data' }];
  assert.deepEqual(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/placement'), []);
  service.deploy.placement.constraints = [''];
  assert.ok(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/placement').length > 0);
});

test(`STACKS_SERVICE_POLICY_MISSING/healthcheck@disabled, empty and always successful probes fail`, t => {
  const value = fixture(t), service = value.model.services.api;
  const healthchecks = [{ disable: true, test: ['CMD', 'curl', '-f', '/live'] }, { test: ['NONE'] },
    { test: [] }, { test: ['CMD-SHELL', 'true'] }, { test: ['CMD-SHELL', 'exit 0'] },
    { test: ['CMD-SHELL', `curl -f http://localhost/live ${OR_TRUE}`] }, { test: ['CMD', 'echo', 'ok'] },
    { test: ['CMD-SHELL', 'false; exit 0'] }, { test: ['CMD-SHELL', `curl -f http://localhost/live${SEMI_TRUE}`] }];
  for (const healthcheck of healthchecks) {
    service.healthcheck = healthcheck;
    assert.ok(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/healthcheck').length > 0);
  }
  service.healthcheck = { test: ['CMD', 'curl', '-f', 'http://localhost/health/live'] };
  assert.deepEqual(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/healthcheck'), []);
});

test(`STACKS_SERVICE_POLICY_MISSING/update@update, rollback and restart contracts are mandatory`, t => {
  const value = fixture(t), deploy = value.model.services.api.deploy;
  const valid = structuredClone(deploy);
  for (const key of ['update_config', 'rollback_config', 'restart_policy']) {
    delete deploy[key];
    assert.ok(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/update').length > 0);
    Object.assign(deploy, structuredClone(valid));
  }
  for (const monitor of ['0s', '30', '-1s', '30s garbage', 0, Number.POSITIVE_INFINITY]) {
    deploy.update_config.monitor = monitor;
    assert.ok(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/update').length > 0);
  }
  deploy.update_config.monitor = '1m30s';
  assert.deepEqual(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/update'), []);
  deploy.update_config.failure_action = 'pause';
  assert.ok(issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING/update').length > 0);
});

test('`stacks-secret-not-external` tracked finder uses renderedModel and returns standard findings', t => {
  const value = fixture(t), renderedFile = '.starcistacks/prod/app/infra/swarm/rendered.json';
  value.manifest.environments['prod/app'].renderedModel = 'infra/swarm/rendered.json';
  value.write();
  value.put(renderedFile, JSON.stringify(value.model));
  assert.deepEqual(stacksSwarmFindings(finderContext(value)), []);
  const rendered = structuredClone(value.model);
  delete rendered.services.api.healthcheck;
  value.put(renderedFile, JSON.stringify(rendered));
  const findings = stacksSwarmFindings(finderContext(value));
  assert.ok(findings.some(finding => detects('STACKS_SERVICE_POLICY_MISSING/healthcheck', finding)));
  for (const finding of findings) {
    assert.equal(finding.level, 'error');
    assert.equal(finding.path, renderedFile);
    assert.ok(finding.message.startsWith(`${renderedFile}: services.api.`));
  }
  value.files.delete(renderedFile);
  assert.deepEqual(stacksSwarmFindings(finderContext(value)), []);
});

test('`stacks-secret-not-external` tracked finder uses all files and runs at the app root only', t => {
  const value = fixture(t);
  delete value.model.services.api.healthcheck;
  value.write();
  const context = finderContext(value);
  assert.ok(stacksSwarmFindings({ ...context, files: [], all: [...value.files] }).length > 0);
  assert.deepEqual(stacksSwarmFindings({ ...context, isRoot: false }), []);
  assert.deepEqual(stacksSwarmFindings({ ...context, repo: { profile: 'runtime' } }), []);
  assert.deepEqual(stacksSwarmFindings({ ...context, files: [value.stackFile] }), []);
  assert.deepEqual(stacksSwarmFindings({ ...context, files: [DECLARATION] }), []);
});

test('`stacks-secret-not-external` Caddy routes require a tracked config or matching docker-proxy labels', t => {
  const value = fixture(t), ingress = value.model.services.ingress;
  ingress.image = pinned('caddy:2.10.2');
  value.manifest.components.ingress.image = ingress.image;
  delete value.model.services.api.deploy.labels;
  ingress.configs = [{ source: 'routes', target: '/etc/caddy/Caddyfile' }];
  value.model.configs = { routes: { file: './Caddyfile' } };
  const config = '.starcistacks/prod/app/infra/swarm/Caddyfile';
  value.put(config, 'app.example.test {\n  reverse_proxy api:3000\n}\n');
  assert.deepEqual(swarmHardeningIssues(inputFor(value)), []);
  value.files.delete(config);
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0);
  ingress.image = pinned('lucaslorentz/caddy-docker-proxy:2.10.0');
  value.model.services.api.deploy.labels = { caddy: 'app.example.test', 'caddy.reverse_proxy': '{{upstreams 3000}}' };
  assert.deepEqual(issuesFor(value, 'STACKS_INGRESS_INVALID/host'), []);
});

test('`stacks-secret-not-external` config reads reject secret paths, parent traversal and symlinks', t => {
  const value = fixture(t), ingress = value.model.services.ingress;
  ingress.image = pinned('caddy:2.10.2');
  delete value.model.services.api.deploy.labels;
  ingress.configs = ['routes'];
  const config = '.starcistacks/prod/app/infra/swarm/Caddyfile';
  value.put(config, 'app.example.test {\n  reverse_proxy api:3000\n}\n');
  for (const file of ['../../secrets/routes.enc.yaml', '../../../../routes', path.join(value.root, config)]) {
    value.model.configs = { routes: { file } };
    assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0);
  }
  const alias = '.starcistacks/prod/app/infra/swarm/Caddy-alias';
  try {
    fs.symlinkSync(path.join(value.root, config), path.join(value.root, alias));
  } catch (error) {
    if (['EPERM', 'EACCES', 'ENOSYS'].includes((error as NodeJS.ErrnoException).code ?? '')) return;
    throw error;
  }
  value.files.add(alias);
  value.model.configs = { routes: { file: './Caddy-alias' } };
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0);
});

test(`STACKS_INGRESS_INVALID/host@an external shared ingress routes the declared hosts itself, but DNS, TLS and ports stay judged`, t => {
  const value = fixture(t);
  const spec = value.manifest.environments['prod/app'];
  delete value.manifest.components.ingress;
  delete value.model.services.ingress;
  delete spec.components?.ingress;
  spec.ingress = { external: { stack: 'ingress' }, hosts: ['app.example.test'] };
  value.model.services.api.deploy.labels = {};
  assert.deepEqual(issuesFor(value, 'STACKS_INGRESS_INVALID/host'), []);
  assert.deepEqual(issuesFor(value, 'STACKS_INGRESS_INVALID/dns'), []);
  value.model.services.api.ports = [{ published: 443, target: 3000, mode: 'ingress' }];
  assert.ok(issuesFor(value, 'STACKS_PORT_PUBLISHED').length > 0, 'only the shared ingress may publish ports');
  delete spec.tls;
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/tls').length > 0);
  spec.tls = { owner: 'application operator', receipt: 'docs/tls.md' };
  spec.dns = [];
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/dns').length > 0);
  delete spec.ingress.external;
  spec.ingress.component = 'ingress';
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0, 'a declared component still needs a route');
});

// A shared edge-traefik (ingress.kind: shared-edge): hosts are declared once, in ingress.routes; the stack file names none, its deploy renders the labels.
test(`STACKS_INGRESS_INVALID/host@a shared edge declares its hosts once in routes, and a hostname written in the stack file is a finding`, t => {
  const value = fixture(t), spec = value.manifest.environments['prod/app'];
  delete value.manifest.components.ingress;
  delete value.model.services.ingress;
  delete spec.components?.ingress;
  spec.ingress = { kind: 'shared-edge', network: 'edge', certResolver: 'letsencrypt', routes: [{ host: 'app.example.test', service: 'api', port: 3000 }] };
  value.model.services.api.deploy.labels = {};
  assert.deepEqual(ingressIssues(inputFor(value)), []);
  assert.deepEqual(swarmHardeningIssues(inputFor(value)), [], 'no label in the stack file, the host is declared once');
  value.model.services.api.deploy.labels = { [ROUTE]: 'Host(`app.example.test`)' };
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').some(issue => /names the host app\.example\.test/.test(issue.message)), 'even a declared host must not be hardcoded');
  value.model.services.api.deploy.labels = { [ROUTE]: 'Host(`other.example.test`)' };
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/host').length > 0);
  value.model.services.api.deploy.labels = {};
  spec.dns = [];
  assert.ok(issuesFor(value, 'STACKS_INGRESS_INVALID/dns').length > 0, 'the DNS of each route host stays declared');
  spec.dns = [{ host: 'app.example.test', owner: 'application operator', receipt: 'docs/dns.md' }];
  for (const broken of [{ network: undefined }, { certResolver: undefined }, { routes: [] }, { routes: [{ host: 'a.example.test', service: 'api' }] }, { component: 'ingress' }, { hosts: ['x.example.test'] }]) {
    spec.ingress = { kind: 'shared-edge', network: 'edge', certResolver: 'letsencrypt', routes: [{ host: 'app.example.test', service: 'api', port: 3000 }], ...broken };
    assert.ok(ingressIssues(inputFor(value)).some(issue => detects('STACKS_INGRESS_INVALID/undeclared', issue)), JSON.stringify(broken));
  }
  spec.ingress = { component: 'ingress' };
  assert.ok(ingressIssues(inputFor(value)).some(issue => detects('STACKS_INGRESS_INVALID/undeclared', issue)), 'an own ingress still declares its hosts');
});

test('STACKS_SERVICE_POLICY_MISSING: a replicated-job needs no healthcheck or rolling update, only a bounded restart', t => {
  const value = fixture(t);
  value.model.services.provision = { image: pinned('app/static-assets:1.0.0'), networks: ['app'], deploy: { mode: 'replicated-job', restart_policy: { condition: 'on-failure', max_attempts: 3 } } };
  const policy = () => issuesFor(value, 'STACKS_SERVICE_POLICY_MISSING').filter(issue => issue.at.startsWith('services.provision'));
  assert.deepEqual(policy(), []);
  value.model.services.provision.deploy.restart_policy = { condition: 'on-failure' };
  assert.equal(policy().length, 1, 'an unbounded retry never ends');
  value.model.services.provision.deploy.restart_policy = { condition: 'none' };
  value.model.services.provision.deploy.update_config = { order: 'start-first', failure_action: 'rollback', monitor: '30s' };
  assert.equal(policy().length, 1, 'a job has no rolling update');
});
