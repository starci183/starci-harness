import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { parse as parseYaml } from 'yaml';
import { validateAgainstSchema } from './json-schema.mjs';

const schema = parseYaml(fs.readFileSync(new URL('../../modules/schemas/application-stacks.schema.yaml', import.meta.url), 'utf8'), { maxAliasCount: 0 });

test('a root key the document does not have is refused by its name', () => {
  const document = { schema: 'starci/application-stacks', components: {}, stacks: {}, environments: {}, k8s: {} };
  const unknown = (more: object): string[] => validateAgainstSchema({ ...document, ...more }, schema).filter((issue) => issue.endsWith('unknown key'));
  assert.deepEqual(unknown({}), []);
  for (const key of ['heavyMemoryMiB', 'environment']) assert.deepEqual(unknown({ [key]: {} }), [`$.${key}: unknown key`]);
});
