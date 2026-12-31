// be-core-injector.spec.mts - the shape of an injector and of what a token provides: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_INJECTOR_RULES } from './be-core-injector.mjs';

const DIR = 'src/modules/platform/clock';
const composition = {
  'src/modules/platform/composition/injector.ts': 'export type TypedParameterDecorator<T> = ParameterDecorator & { readonly of?: T };\nexport const injector = <T>(token: symbol): TypedParameterDecorator<T> => null as never;\n',
  'src/modules/platform/composition/index.ts': "export { injector, type TypedParameterDecorator } from './injector';\n",
};
const head = "import { injector, type TypedParameterDecorator } from '@modules/platform/composition';\n";

test('a provide is a class or a token', (t) => {
  const found = judged(t, BE_CORE_INJECTOR_RULES, { files: {
    [`${DIR}/right.ts`]: "export class A {}\nexport const T: unique symbol = Symbol('a.b');\nexport const providers = [{ provide: A }, { provide: T }, { provide: 'a' }, { provide: APP_GUARD }];\n",
    [`${DIR}/wrong.ts`]: "const N = 1;\nexport const providers = [{ provide: 42 },\n  { provide: { a: 1 } },\n  { provide: N },\n  { provide() { return 1; } }];\n",
  } });
  assert.deepEqual(said(found), [2, 3, 4, 5].map(line => `BE_RAW_INJECT ${DIR}/wrong.ts:${line}`));
});

test('a decorators file writes its injectors and tokens one way', (t) => {
  const right = `${head}export const CLOCK: unique symbol = Symbol('platform.clock');\nexport const InjectClock = (): TypedParameterDecorator<Date> => injector<Date>(CLOCK);\nexport function InjectOther(): TypedParameterDecorator<Date> { return injector<Date>(CLOCK); }\n`;
  const wrong = [
    head.trimEnd(),
    "export const A = Symbol('platform.clock');",
    "export const B: unique symbol = Symbol('clock');",
    'export const injectClock = (): TypedParameterDecorator<Date> => injector<Date>(B);',
    'export const InjectKeyed = (key: string): TypedParameterDecorator<Date> => injector<Date>(B);',
    'export const InjectBare = () => injector<Date>(B);',
    'export const InjectOtherType = (): TypedParameterDecorator<Date> => injector<string>(B);',
    'export function InjectNone(): void {}',
    '',
  ].join('\n');
  const found = judged(t, BE_CORE_INJECTOR_RULES, { files: { ...composition, [`${DIR}/right/clock.decorators.ts`]: right, [`${DIR}/clock.decorators.ts`]: wrong } });
  assert.deepEqual(said(found), [2, 3, 4, 5, 6, 7, 8].map(line => `BE_RAW_INJECT ${DIR}/clock.decorators.ts:${line}`));
});
