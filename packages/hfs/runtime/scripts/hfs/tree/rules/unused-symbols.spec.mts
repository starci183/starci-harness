import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged } from '../../../../../test/helpers/tree-fixture.mjs';
import { UNUSED_SYMBOL_RULES } from './unused-symbols.mjs';

const DIR = 'src/modules/domain/orders';
const names = (findings: ReturnType<typeof judged>): string[] => findings.map(item => / declares unused (.+?);/u.exec(item.message)?.[1] ?? '').sort();
const TYPES = 'export enum State { Active = "active", Gone = "gone" }\n';

test('an error code, a queue name and an enum member are read by the code', (t) => {
  assert.deepEqual(names(judged(t, UNUSED_SYMBOL_RULES, { files: {
    [`${DIR}/orders.type.ts`]: TYPES,
    [`${DIR}/errors/orders.error.ts`]: 'export enum OrdersErrorCode { Missing = "ORDERS_MISSING", Obsolete = "ORDERS_OBSOLETE", Told = "ORDERS_TOLD" }\nexport const ORDER_ERROR_KINDS = { [OrdersErrorCode.Missing]: "not-found", [OrdersErrorCode.Obsolete]: "conflict" };\n',
    'src/modules/queues/orders/orders.queue.ts': 'export const ORDERS_QUEUE = "orders";\nexport const RETIRED_QUEUE = "retired";\n',
    [`${DIR}/index.ts`]: "export { State as OrderState } from './orders.type';\nexport { OrdersErrorCode } from './errors/orders.error';\n",
    [`${DIR}/orders.service.ts`]: "import { OrderState as S, OrdersErrorCode } from './index';\nimport { ORDERS_QUEUE } from '../../queues/orders/orders.queue';\nexport function run(send: (...all: unknown[]) => void) { send(ORDERS_QUEUE, S['Active'], 'ORDERS_TOLD'); throw new Error(OrdersErrorCode.Missing); }\n",
  } })), ['enum member State.Gone', 'error code OrdersErrorCode.Obsolete', 'queue constant RETIRED_QUEUE']);
});

test('a type, a re-export, a comment, a look-alike and a spec read nothing; a member asked for by a key reads them all', (t) => {
  const type = (name: string) => ({ [`${DIR}/${name}.type.ts`]: TYPES });
  assert.deepEqual(names(judged(t, UNUSED_SYMBOL_RULES, { files: {
    ...type('orders'),
    [`${DIR}/index.ts`]: "export { State } from './orders.type';\n",
    [`${DIR}/a.service.ts`]: "import { State } from './index';\nexport type Gone = State.Gone; // State.Gone\nexport const run = (state: { Gone: string }) => [State.Active, state.Gone];\n",
    [`${DIR}/a.service.spec.ts`]: "import { State } from './index';\nvoid State.Gone;\n",
  } })), ['enum member State.Gone']);
  assert.deepEqual(names(judged(t, UNUSED_SYMBOL_RULES, { files: {
    ...type('orders'), [`${DIR}/a.service.ts`]: "import { State } from './orders.type';\nexport const run = (key: keyof typeof State) => State[key];\n",
  } })), []);
});
