import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { FileMap } from '../../../../../test/helpers/hfs-arch-fixture.mjs';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_ERROR_RULES } from './be-compose-errors.mjs';

const ORDERS = 'src/modules/domain/orders';
const CLOCK = 'src/modules/platform/clock';
const codes = (body: string) => `export enum OrdersErrorCode {\n${body}\n}\n`;
const SERVICE = "import { InjectClock } from '@modules/platform/clock/clock.decorators';\nexport class OrdersService { constructor(@InjectClock() private readonly clock: unknown) {} }\n";
const clock = (token: string) => `import { injector } from './injector';\n${token}export const InjectClock = () => injector(CLOCK);\n`;
const files = (errors: string, decorators: string): FileMap => ({
  [`${ORDERS}/errors/orders.error.ts`]: errors,
  [`${CLOCK}/injector.ts`]: 'export const injector = (token: symbol) => token;\n',
  [`${CLOCK}/clock.decorators.ts`]: decorators,
  [`${ORDERS}/orders.service.ts`]: SERVICE,
});
const SOUND = files(codes("  Missing = 'ORDERS_MISSING',"), clock("export const CLOCK = Symbol('clock');\n"));

test('codes with the prefix of their capability and an exported token are silent', (t) => {
  assert.deepEqual(said(judged(t, COMPOSE_ERROR_RULES, { files: SOUND })), []);
});

test('a code without the prefix, with a suffix, computed, or declared twice', (t) => {
  assert.deepEqual(said(judged(t, COMPOSE_ERROR_RULES, { files: {
    ...SOUND,
    [`${ORDERS}/errors/orders.error.ts`]: codes("  A = 'MISSING',\n  B = 'ORDERS_B_ERROR',\n  C = 1,\n  D = 'ORDERS_D',\n  E = 'ORDERS_D',"),
  } })), [2, 3, 4, 6].map(line => `BE_ERROR_HOME ${ORDERS}/errors/orders.error.ts:${String(line)}`));
});

test('a token no unit spec can import', (t) => {
  assert.deepEqual(said(judged(t, COMPOSE_ERROR_RULES, { files: files(codes("  A = 'ORDERS_A',"), clock("const CLOCK = Symbol('clock');\n")) })), [`BE_RAW_INJECT ${CLOCK}/clock.decorators.ts:3`]);
});
