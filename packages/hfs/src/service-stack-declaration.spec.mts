// `service-stack-declaration` HFS_SERVICE_STACK_DECLARATION: each api or worker app of a multi-service product is a `role: service` component, named after
// the app or mapped to it by `environments.<env>.deploy.images.<component>.app` in any environment.
import test from 'node:test';
import type { TestContext } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { serviceFindings } from '../runtime/scripts/hfs/rules/services.mjs';

const repo = { sides: { be: { apps: [{ name: 'api', kind: 'api' }, { name: 'mcp', kind: 'api' }] } } };

/** The `service-stack-declaration` findings of a two-service app whose stack declaration is `yaml`. */
function stackFindings(t: TestContext, yaml: string) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-service-stack-declaration-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, '.starcistacks'));
  fs.writeFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), yaml);
  return serviceFindings({ repoRoot: root, files: [], repo }).filter((finding) => finding.ruleId === 'HFS_SERVICE_STACK_DECLARATION' || finding.code === 'HFS_SERVICE_STACK_DECLARATION');
}

test('`service-stack-declaration`: a role service component named exactly like the app passes', (t) => {
  assert.deepEqual(stackFindings(t, 'components:\n  api: {role: service}\n  mcp: {role: service}\n'), []);
});

test('`service-stack-declaration`: a role service component mapped to the app by deploy.images.<component>.app passes', (t) => {
  const yaml = [
    'components:',
    '  shop-api: {role: service}',
    '  shop-mcp: {role: service}',
    'environments:',
    '  dev/app: {}',
    '  prod/app:',
    '    deploy:',
    '      images:',
    '        shop-api: {app: api}',
    '        shop-mcp: {app: mcp}',
    '',
  ].join('\n');
  assert.deepEqual(stackFindings(t, yaml), []);
});

test('`service-stack-declaration`: an app with no component of its name and none mapped to it is a finding naming the app', (t) => {
  const findings = stackFindings(t, 'components:\n  api: {role: service}\n  shop-mcp: {role: service}\n');
  assert.equal(findings.length, 1);
  assert.match(findings[0]!.message, /be\/apps\/mcp/);
  assert.match(findings[0]!.message, /deploy\.images\.<component>\.app: mcp/);
});

test('`service-stack-declaration`: a mapped component whose role is not service is a finding naming the component', (t) => {
  const yaml = 'components:\n  api: {role: service}\n  shop-mcp: {role: dependency}\nenvironments:\n  prod/app:\n    deploy:\n      images:\n        shop-mcp: {app: mcp}\n';
  const findings = stackFindings(t, yaml);
  assert.equal(findings.length, 1);
  assert.match(findings[0]!.message, /components\.shop-mcp .*must be `role: service`, not `dependency`/);
});
