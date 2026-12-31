import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged } from '../../../../../test/helpers/tree-fixture.mjs';
import { SYMBOL_RULES } from './symbols.mjs';

const DIR = 'src/modules/domain/orders';
const words = (findings: ReturnType<typeof judged>): string[] => findings.map(item => `${item.ruleId} ${(item.path ?? '').split('/').at(-1) ?? ''}:${String(item.line)}`).sort();

test('a name an owner hands out is declared once in the app', (t) => {
  const findings = judged(t, SYMBOL_RULES, { files: {
    [`${DIR}/index.ts`]: "export { Order, total } from './order';\n",
    [`${DIR}/order.ts`]: '\nexport class Order {}\nexport const total = 1;\nexport const inner = 2;\n',
    'src/modules/domain/other/order.ts': 'export interface Order { readonly id: string }\nconst total = 2;\nexport const inner = total + 1;\n',
  } });
  assert.deepEqual(words(findings), ['HFS_DUPLICATE_SYMBOL order.ts:2']);
  assert.match(findings[0]?.message ?? '', /also declared and exported in src\/modules\/domain\/other\/order\.ts:1; one name/u);
});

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
