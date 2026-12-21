import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { validateAgainstSchema } from '../runtime/scripts/lib/json-schema.mjs';

const schema = parseYaml(fs.readFileSync(new URL('../runtime/modules/schemas/application-stacks.schema.yaml', import.meta.url), 'utf8'));
const check = (value: unknown) => validateAgainstSchema(value, schema.properties.heavyMemoryMiB);

test('the stack accepts optional learned MiB budgets keyed by command, side and worker pool', () => {
  assert.ok(schema.properties.heavyMemoryMiB);
  assert.ok(!schema.required.includes('heavyMemoryMiB'));
  assert.deepEqual(check({ 'eslint.be': 4881, 'test.be.w3.0f1234567890': 6254, 'tsc.packages/shared': 4096 }), []);
  assert.deepEqual(check({}), []);
});

test('learned MiB values must be positive integers and the container must be a mapping', () => {
  assert.ok(schema.properties.heavyMemoryMiB);
  for (const invalid of [null, [], 4096, '4g', false]) assert.notDeepEqual(check(invalid), []);
  for (const invalid of [null, 0, -1, 1.5, '4g', {}, [], false]) assert.notDeepEqual(check({ 'eslint.fe': invalid }), []);
});
