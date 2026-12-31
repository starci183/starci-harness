import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged } from '../../../../../test/helpers/tree-fixture.mjs';
import { SYMBOL_RULES } from './symbols.mjs';

const DIR = 'src/modules/domain/orders';
const words = (findings: ReturnType<typeof judged>): string[] => findings.map(item => `${item.ruleId} ${(item.path ?? '').split('/').at(-1) ?? ''}:${String(item.line)}`).sort();

test('no export gives a declaration a second name', (t) => {
  assert.deepEqual(words(judged(t, SYMBOL_RULES, { files: {
    [`${DIR}/a.ts`]: 'export class Order {}\nexport interface Shape { readonly id: string }\nexport const run = () => 1;\n',
    [`${DIR}/b.ts`]: [
      "import { Order, run, type Shape } from './a';",
      'export const Same = Order;', 'export type Form = Shape;', 'export interface Named extends Shape {}', 'export { run as start };', "export { run as go } from './a';", "export * as all from './a';", '',
    ].join('\n'),
  } })), Array.from({ length: 6 }, (_, index) => `HFS_ALIAS_REEXPORT b.ts:${String(index + 2)}`));
});

test('a value made of another, a wider type and the default export are no second name', (t) => {
  assert.deepEqual(words(judged(t, SYMBOL_RULES, { files: {
    [`${DIR}/a.ts`]: 'export class Order {}\nexport interface Shape { readonly id: string }\nexport const run = () => 1;\n',
    [`${DIR}/b.ts`]: "import { Order, run, type Shape } from './a';\nexport const made = new Order();\nexport const cast = run as () => unknown;\nexport interface More extends Shape { readonly more: string }\nexport type List = readonly Shape[];\nexport { run } from './a';\nexport default Order;\n",
  } })), []);
});
