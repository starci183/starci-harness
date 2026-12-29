// secret-dev-ai-key.spec.mts - the dev custody generator `ai-client-key` writes the key an app reaches its AI gateway with, in the one form that gateway takes, named after the app.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateValues } from '../runtime/scripts/hfs/secret-dev-init.mjs';
import { normalizeLocal } from '../runtime/scripts/hfs/stack-local-config.mjs';

const custodyWith = (extra: Record<string, unknown>) => normalizeLocal(
  { ports: { api: 3999 }, services: [{ name: 'db', wait: 'healthy' }], custody: [{ member: 'ai', key: 'STARCI_AI_KEY', kind: 'ai-client-key', ...extra }] },
  { project: 'demo-app', env: 'dev/app' },
);

test('ai-client-key is sk-starci-<app>-<48 hex>, new at each making', () => {
  const [entry] = custodyWith({}).config?.custody ?? [];
  assert.ok(entry);
  const values = [generateValues(entry), generateValues(entry)].map((made) => made['STARCI_AI_KEY'] ?? '');
  for (const value of values) assert.match(value, /^sk-starci-demo-app-[0-9a-f]{48}$/u);
  assert.notEqual(values[0], values[1]);
});

test('its length is fixed: a byte count is refused', () => {
  const problems = custodyWith({ bytes: 32 }).problems.map((problem) => JSON.stringify(problem));
  assert.ok(problems.some((problem) => problem.includes('is not for kind ai-client-key')), problems.join(' | '));
});
