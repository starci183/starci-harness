import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { COPY_RULES } from './copies.mjs';

const block = (name: string): string => `export function ${name}(input: number): number {\n${['first = input + 1', 'second = first * 2', 'third = second - 3', 'fourth = third + first', 'fifth = fourth * second', 'sixth = fifth - third', 'seventh = sixth + fourth', 'eighth = seventh * first']
  .map(line => `  const ${line};\n`).join('')}  return eighth + second + third;\n}\n`;
const TAKEN = Array.from({ length: 8 }, (_, index) => `    private readonly part${String(index)}: Part${String(index)},\n`).join('');

test('a block of code stands once, whatever its names; an equal list of injections is no block', (t) => {
  const findings = judged(t, COPY_RULES, { files: {
    'src/modules/domain/a/a.ts': block('alpha'), 'src/modules/domain/b/b.ts': block('beta').replaceAll('first', 'other'),
    'src/modules/domain/a/a.service.ts': `export class A {\n  constructor(\n${TAKEN}  ) {}\n}\n`, 'src/modules/domain/b/b.service.ts': `export class B {\n  constructor(\n${TAKEN}  ) {}\n}\n`,
  } });
  assert.deepEqual(said(findings), ['HFS_DUPLICATE_CODE src/modules/domain/a/a.ts:1']);
  assert.match(findings[0]?.message ?? '', /b\/b\.ts.*threshold \d+ lines \/ \d+ tokens/u);
});

test('a file lies in one app of the front end, but the config of the framework', (t) => {
  const apps = [{ name: 'web', kind: 'next' }, { name: 'admin', kind: 'next' }];
  const both = (file: string, text: string) => ({ [`apps/web/${file}`]: text, [`apps/admin/${file}`]: text });
  assert.deepEqual(said(judged(t, COPY_RULES, { profile: 'fe', apps, files: {
    ...both('src/modules/format/index.ts', block('total')), ...both('next.config.ts', block('config')),
    'apps/web/src/modules/one/index.ts': "export const one = 'web';\n", 'apps/admin/src/modules/one/index.ts': "export const one = 'admin';\n",
  } })).filter(item => item.startsWith('FE_CROSS')), ['FE_CROSS_APP_DUPLICATE apps/admin/src/modules/format/index.ts:1', 'FE_CROSS_APP_DUPLICATE apps/web/src/modules/format/index.ts:1']);
});
