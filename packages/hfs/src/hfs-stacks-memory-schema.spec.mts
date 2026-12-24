import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { validateAgainstSchema } from '../runtime/scripts/lib/json-schema.mjs';

const schema = parseYaml(fs.readFileSync(new URL('../runtime/modules/schemas/application-stacks.schema.yaml', import.meta.url), 'utf8'), { maxAliasCount: 0 });
const check = (value: unknown) => validateAgainstSchema(value, schema.properties.heavyMemoryMiB);

test('the stack accepts optional learned MiB budgets by command, folder and cache mode, and the client of a daemon by its program alone', () => {
  assert.ok(schema.properties.heavyMemoryMiB);
  assert.ok(!schema.required.includes('heavyMemoryMiB'));
  assert.deepEqual(check({ 'docker-build': 4096, 'docker-compose-up': 900 }), []);
  assert.notDeepEqual(check({ 'eslint.be': 4881 }), [], 'a name with its folder in it is no command');
  assert.deepEqual(check({}), []);
  assert.deepEqual(check({ eslint: { fe: { cache: 4096, 'no-cache': 8192 } }, test: { be: { cache: { w3: 3250 } } } }), []);
  for (const invalid of [{}, { cache: 0 }, { warm: 512 }, { 'no-cache': { w2: -1 } }, { cache: [] }]) {
    assert.notDeepEqual(check({ eslint: { fe: invalid } }), []);
  }
});

test('learned MiB values must be positive integers and the container must be a mapping', () => {
  assert.ok(schema.properties.heavyMemoryMiB);
  for (const invalid of [null, [], 4096, '4g', false]) assert.notDeepEqual(check(invalid), []);
  for (const invalid of [null, 0, -1, 1.5, '4g', {}, [], false]) assert.notDeepEqual(check({ 'docker-build': invalid }), []);
});
