import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { validateAgainstSchema } from '../runtime/scripts/lib/json-schema.mjs';

const schema = parseYaml(fs.readFileSync(new URL('../runtime/modules/schemas/application-stacks.schema.yaml', import.meta.url), 'utf8'), { maxAliasCount: 0 });

test('an app may say that its lanes land on dev before their full check: one boolean, and nothing else', () => {
  const check = (value: unknown) => validateAgainstSchema(value, schema.properties.land);
  assert.ok(!schema.required.includes('land'));
  assert.deepEqual(check({ unchecked: true }), []);
  assert.deepEqual(check({ unchecked: false }), []);
  for (const invalid of [null, true, {}, { unchecked: 'yes' }, { unchecked: true, into: 'main' }]) assert.notDeepEqual(check(invalid), []);
});
