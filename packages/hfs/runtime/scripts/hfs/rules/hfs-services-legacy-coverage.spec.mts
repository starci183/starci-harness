// proves: HFS_SERVICE_PLACEMENT
// proves: HFS_SERVICE_PLACEMENT
// proves: HFS_IMAGE_UNPINNED
// proves: HFS_IMAGE_UNPINNED
// proves: HFS_SERVICE_STACK_DECLARATION
// proves: HFS_SERVICE_STACK_DECLARATION
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serviceFindings } from './services.mjs';

const STACK_FILE = '.starcistacks/application-stacks.yaml';
const TEMP_PREFIX = path.join(os.tmpdir(), 'hfs-services-coverage-');
const APPS = [{ name: 'core', kind: 'api' }, { name: 'billing', kind: 'worker' }];

function stack({ image = 'demo/core:1.2.3', billingRole = 'service' } = {}) {
  return [
    'components:',
    '  core:',
    `    image: ${image}`,
    '    role: service',
    '  billing:',
    '    image: demo/billing:2.3.4',
    `    role: ${billingRole}`,
    '',
  ].join('\n');
}

function findings(t: TestContext, contents: Record<string, string>, code: string) {
  const repoRoot = fs.mkdtempSync(TEMP_PREFIX);
  assert.ok(path.resolve(repoRoot).startsWith(TEMP_PREFIX));
  t.after(() => fs.rmSync(repoRoot, { recursive: true, force: true }));
  for (const [file, text] of Object.entries(contents)) {
    const target = path.join(repoRoot, file);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.writeFileSync(target, text);
  }
  const repo = { sides: { be: { apps: APPS } } };
  return serviceFindings({ repoRoot, files: Object.keys(contents), repo })
    .filter((finding) => finding.code === code).map((finding) => finding.code);
}

test(`HFS_SERVICE_PLACEMENT rejects a second service root`, (t) => {
  assert.deepEqual(findings(t, {
    'services/billing/Dockerfile': 'FROM node:24.0.0\n',
  }, 'HFS_SERVICE_PLACEMENT'), ['HFS_SERVICE_PLACEMENT']);
});

test(`HFS_SERVICE_PLACEMENT accepts app images and shared package ownership`, (t) => {
  assert.deepEqual(findings(t, {
    'be/apps/core/Dockerfile': 'FROM node:24.0.0\n',
    'fe/apps/web/Dockerfile': 'FROM node:24.0.0\n',
    'package.json': '{}\n',
    'fe/packages/ui/package.json': '{}\n',
  }, 'HFS_SERVICE_PLACEMENT'), []);
});

test(`HFS_SERVICE_PLACEMENT accepts the package.json of a declared client cli (\`be-cli-client\`) and of no other be app`, () => {
  const files = ['package.json', 'be/apps/relay-cli/package.json', 'be/apps/core/package.json', 'be/apps/ghost/package.json', 'be/apps/relay-cli/nested/package.json'];
  const repo = { sides: { be: { apps: [{ name: 'core', kind: 'api' }, { name: 'relay-cli', kind: 'client-cli', package: '@acme/relay', bin: 'relay' }] } } };
  const placed = serviceFindings({ repoRoot: os.tmpdir(), files, repo }).filter((finding) => finding.code === 'HFS_SERVICE_PLACEMENT').map((finding) => finding.path);
  assert.deepEqual(placed, ['be/apps/core/package.json', 'be/apps/ghost/package.json', 'be/apps/relay-cli/nested/package.json'], 'an api app, an undeclared folder and a nested manifest stay service roots');
  const undeclared = { sides: { be: { apps: [{ name: 'core', kind: 'api' }] } } };
  assert.ok(serviceFindings({ repoRoot: os.tmpdir(), files, repo: undeclared }).some((finding) => finding.code === 'HFS_SERVICE_PLACEMENT' && finding.path === 'be/apps/relay-cli/package.json'), 'without the declaration the same file is a service root');
});

test(`HFS_SERVICE_PLACEMENT accepts the package.json of an agent workbench (packages/<pkg>/workbench/<app>) and refuses a drifted one`, (t) => {
  const workbench = (extra: Record<string, unknown> = {}) => `${JSON.stringify({ name: 'shop-workbench', private: true, dependencies: { react: '19.1.0' }, devDependencies: { vite: '7.1.0' }, ...extra })}\n`;
  const root = (workspaces: string[]) => `${JSON.stringify({ private: true, workspaces })}\n`;
  const place = (contents: Record<string, string>) => findings(t, contents, 'HFS_SERVICE_PLACEMENT');
  assert.deepEqual(place({ 'package.json': root(['packages/*']), 'packages/shop/workbench/orders/package.json': workbench() }), [], 'a pinned workbench outside the workspaces passes');
  assert.deepEqual(place({ 'package.json': root(['packages/*']), 'packages/shop/workbench/orders/package.json': workbench({ dependencies: { react: '^19.1.0' } }) }), ['HFS_SERVICE_PLACEMENT'], 'a range is refused');
  assert.deepEqual(place({ 'package.json': root(['packages/**']), 'packages/shop/workbench/orders/package.json': workbench() }), ['HFS_SERVICE_PLACEMENT'], 'a workspace member is refused');
  assert.deepEqual(place({ 'package.json': root([]), 'packages/shop/workbench/orders/package.json': workbench(), 'packages/shop/workbench/orders/be/main.ts': 'export {};\n' }), ['HFS_SERVICE_PLACEMENT'], 'a be/ folder makes it a service');
  assert.deepEqual(place({ 'package.json': root([]), 'packages/shop/workbench/orders/Dockerfile': 'FROM node:24.0.0\n' }), ['HFS_SERVICE_PLACEMENT'], 'a Dockerfile stays refused');
  assert.deepEqual(place({ 'package.json': root([]), 'packages/shop/workbench/orders/web/package.json': workbench() }), ['HFS_SERVICE_PLACEMENT'], 'a deeper manifest stays refused');
  assert.deepEqual(place({ 'package.json': root([]), 'packages/shop/other/orders/package.json': workbench() }), ['HFS_SERVICE_PLACEMENT'], 'only the workbench folder is allowed');
  assert.deepEqual(place({ 'package.json': root([]), 'packages/shop/workbench/package.json': workbench() }), ['HFS_SERVICE_PLACEMENT'], 'the workbench folder itself is no app');
});

test(`HFS_SERVICE_PLACEMENT leaves a manifest that is data, of a test fixture or of a folder its package ships, and refuses one that starts something`, (t) => {
  const place = (contents: Record<string, string>) => findings(t, contents, 'HFS_SERVICE_PLACEMENT');
  const json = (value: unknown) => `${JSON.stringify(value)}\n`;
  const fixture = 'be/src/tests/fixtures/e2e/packages/parcel/package.json';
  const starter = 'packages/shop/starter/package.json';
  const shop = json({ name: '@demo/shop', files: ['dist', 'starter'] });
  const site = { name: 'starter', private: true, scripts: { dev: 'next dev', build: 'next build' }, dependencies: { next: '16.0.0' } };
  assert.deepEqual(place({ [fixture]: json({ name: 'parcel', private: true }) }), []);
  assert.deepEqual(place({ 'packages/shop/package.json': shop, [starter]: json(site) }), []);
  const refused = ['HFS_SERVICE_PLACEMENT'];
  assert.deepEqual(place({ [fixture]: json({ name: 'parcel', scripts: { start: 'node server.js' } }) }), refused, 'a fixture with a start');
  assert.deepEqual(place({ 'packages/shop/package.json': shop, [starter]: json({ ...site, scripts: { dev: 'nest start --watch' } }) }), refused, 'a script that starts a server');
  assert.deepEqual(place({ 'packages/shop/package.json': shop, [starter]: json(site), 'packages/shop/starter/src/main.ts': 'export {};\n' }), refused, 'a main entry');
  assert.deepEqual(place({ 'packages/shop/package.json': shop, [starter]: json(site), 'packages/shop/starter/Dockerfile': 'FROM node:24.0.0\n' }), [...refused, ...refused], 'a Dockerfile');
  assert.deepEqual(place({ 'packages/shop/package.json': json({ name: '@demo/shop', files: ['dist'] }), [starter]: json(site) }), refused, 'a folder the package does not ship');
  assert.deepEqual(place({ 'be/parcel/package.json': json({ name: 'parcel', private: true }) }), refused, 'a manifest beside the back end');
});

test(`HFS_IMAGE_UNPINNED rejects a moving service image`, (t) => {
  assert.deepEqual(findings(t, {
    [STACK_FILE]: stack({ image: 'demo/core:latest' }),
  }, 'HFS_IMAGE_UNPINNED'), ['HFS_IMAGE_UNPINNED']);
});

test(`HFS_IMAGE_UNPINNED accepts exact versions for every component`, (t) => {
  assert.deepEqual(findings(t, {
    [STACK_FILE]: stack(),
  }, 'HFS_IMAGE_UNPINNED'), []);
});

test(`HFS_SERVICE_STACK_DECLARATION rejects a service with a stateful role`, (t) => {
  assert.deepEqual(findings(t, {
    [STACK_FILE]: stack({ billingRole: 'stateful' }),
  }, 'HFS_SERVICE_STACK_DECLARATION'), ['HFS_SERVICE_STACK_DECLARATION']);
});

test(`HFS_SERVICE_STACK_DECLARATION accepts every declared app as a service component`, (t) => {
  assert.deepEqual(findings(t, {
    [STACK_FILE]: stack(),
  }, 'HFS_SERVICE_STACK_DECLARATION'), []);
});
