import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { devProxyFiles } from '../scaffold/dev-proxy.mjs';

test('render the opted-in development ingress next to its Compose file and leave existing files alone', t => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'dev-ingress-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const base = '.starcistacks/dev/app/infra/compose';
  const dir = path.join(root, base);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(root, '.starcistacks/application-stacks.yaml'), 'environments:\n  dev/app: {composeFiles: [infra/compose/compose.yaml]}\n');
  const spec = { apiPort: 'CORE_PORT', appPort: 'APP_PORT', listen: 3080, paths: ['/api/*', '/graphql'] };
  const write = (value?: unknown) => fs.writeFileSync(path.join(dir, 'compose.yaml'), JSON.stringify({
    services: { ingress: { environment: { CORE_PORT: '3201', APP_PORT: '3200' },
      configs: [{ source: 'routes', target: '/etc/caddy/Caddyfile' }], 'x-starci-dev-proxy': value } },
    configs: { routes: { file: './Caddyfile' } },
  }));
  write();
  assert.deepEqual(devProxyFiles(root), []);
  for (const bad of [null, { ...spec, listen: 70000 }, { ...spec, apiPort: 'OTHER_PORT' }, { ...spec, paths: ['/'] },
    { ...spec, paths: ['/api/*\nrespond 200'] }, { ...spec, appPort: 'CORE_PORT' }]) {
    write(bad);
    assert.throws(() => devProxyFiles(root), /x-starci-dev-proxy/);
  }
  write(spec);
  const [entry] = devProxyFiles(root);
  assert.equal(entry?.path, base + '/Caddyfile');
  assert.ok(entry.content.includes('host.docker.internal:{$CORE_PORT}'));
  assert.ok(entry.content.includes('host.docker.internal:{$APP_PORT}'));
  assert.ok(entry.content.includes('@api path /api/* /graphql'));
  fs.writeFileSync(path.join(dir, 'Caddyfile'), 'owned');
  assert.deepEqual(devProxyFiles(root), []);
});
