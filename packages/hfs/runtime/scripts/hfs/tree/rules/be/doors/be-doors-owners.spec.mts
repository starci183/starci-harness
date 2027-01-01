import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { DOOR_OWNER_RULES } from './be-doors-owners.mjs';

const orders = 'src/modules/domain/orders';
const errors = `${orders}/errors/orders.error.ts`;
const HEAD = "import { DomainError, ErrorKind } from '@starci/common';\n";
const ENUM = "export enum OrdersErrorCode { Missing = 'ORDERS_MISSING' }\n";
const TABLE = 'export const ORDERS_ERROR_KINDS: Record<OrdersErrorCode, ErrorKind> = {};\n';

test('an error family and its file', (t) => {
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: {
    [errors]: `${HEAD}${ENUM}${TABLE}export class OrdersError extends DomainError<OrdersErrorCode> {}\n`,
    'src/modules/domain/other/errors/other.error.ts': `${HEAD}export enum OtherErrorCode { Missing = prefix('x') }\nexport const OTHER_ERROR_KINDS: Record<OtherErrorCode, ErrorKind> = {};\nexport class OtherError extends DomainError<OtherErrorCode> {}\n`,
    [`${orders}/a.spec.ts`]: `${HEAD}class Double extends DomainError<string> {}\n`,
  } })), []);
  const wrong = judged(t, DOOR_OWNER_RULES, { files: {
    [errors]: `${HEAD}export enum OrdersErrorCode { Missing = 'MISSING' }\nexport const ORDERS_ERROR_KINDS = {};\nexport class OrdersError extends DomainError<string> {}\nexport const other = 1;\nexport * from './x';\n`,
    [`${orders}/a.ts`]: `${HEAD}export class AError extends DomainError<string> {}\nexport class BError extends Error {}\n`,
  } });
  assert.deepEqual(said(wrong), [
    `BE_ERROR_HOME ${orders}/a.ts:2`, `BE_ERROR_HOME ${orders}/a.ts:3`,
    `BE_ERROR_HOME ${errors}:2`, `BE_ERROR_HOME ${errors}:3`, `BE_ERROR_HOME ${errors}:4`, `BE_ERROR_HOME ${errors}:5`, `BE_ERROR_HOME ${errors}:6`,
  ].sort());
  assert.equal(judged(t, DOOR_OWNER_RULES, { files: { [errors]: 'export const a = 1;\n' } }).length, 4);
});

test('a schema and where zod is named', (t) => {
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: {
    [`${orders}/a.schema.ts`]: "import { z } from 'zod';\nimport { b } from './b.schema';\nconst MAX = 3;\nexport const a = z.object({}).max(MAX).or(b);\nexport type A = z.infer<typeof a>;\n",
  } })), []);
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: {
    [`${orders}/a.schema.ts`]: "import { z } from 'zod';\nimport { IsInt } from 'class-validator';\nexport const a = make();\nexport function f() {}\n",
    [`${orders}/b.schema.ts`]: 'export const b = 1;\n',
    [`${orders}/c.ts`]: "import { z } from 'zod';\n",
    'src/features/api/orders/transport/http/dto/a.request.ts': "import { z } from 'zod';\n",
    'src/features/api/orders/application/a.contracts.ts': "import { z } from 'zod';\n",
  } })), [
    'BE_SCHEMA_PLACE src/features/api/orders/application/a.contracts.ts:1', 'BE_SCHEMA_PLACE src/features/api/orders/transport/http/dto/a.request.ts:1',
    `BE_SCHEMA_PLACE ${orders}/a.schema.ts:1`, `BE_SCHEMA_PLACE ${orders}/a.schema.ts:1`, `BE_SCHEMA_PLACE ${orders}/a.schema.ts:2`,
    `BE_SCHEMA_PLACE ${orders}/b.schema.ts:1`, `BE_SCHEMA_PLACE ${orders}/c.ts:1`,
  ].sort());
});

test('the parts of a schema file: tables, makers and the constants its own schemas read', (t) => {
  const file = `${orders}/a.schema.ts`;
  const head = "import { z } from 'zod';\nimport { b } from './b.schema';\n";
  const parts = [
    'const KEY = /^[a-z]+$/u;', "const KINDS: readonly Kind[] = ['run', 'end'];",
    'const keySchema = z.string().regex(KEY);', 'const shape = { key: keySchema, at: z.int() };',
    'const MEMBERS = { run: { required: { keySchema }, optional: { b, ...shape } }, end: { required: {} } } as const satisfies Members;',
    'const named = (words: string): z.ZodType => keySchema.describe(words);',
    'const stepOf = (kind: Kind): z.ZodType<Step> => {\n  const shape = { kind: z.literal(kind), ...MEMBERS[kind].required };\n  return z.strictObject(shape);\n};',
    'const maybe = (one: z.ZodString): z.ZodOptional<z.ZodString> => one.optional();',
    'export const stepSchema = z.union(KINDS.map(stepOf)).or(MEMBERS.run.optional.b);', "export const titleSchema = named('The title.');", 'export const MAX = 3;',
  ];
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: { [file]: `${head}${parts.join('\n')}\n` } })), []);
  const refused = [
    'export const KEY = /^[a-z]+$/u;', "const KINDS = ['run'];\nexport { KINDS };",
    'const count = (kind: Kind): number => KINDS.length;', 'const open = (words: string) => z.string().describe(words);',
    'const read = (raw: string): z.infer<typeof b> => b.parse(raw);', 'const failed = (raw: string): z.ZodError => b.safeParse(raw).error;',
    'const stop = (): z.ZodType => {\n  throw new Error();\n};', 'const env = z.object({}).parse(process.env);', 'const port = b.parse(process.env).port;',
    "const KINDS = ['run'];\nconst UPPER = KINDS.map(upper);", 'const table = { b, now: Date.now() };', 'const home = process.env.HOME;', 'function made(): z.ZodType { return z.string(); }',
  ];
  const files = Object.fromEntries(refused.map((line, at) => [`${orders}/r${String(at)}.schema.ts`, `${head}${line}\n`]));
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files })), Object.keys(files).map(rel => `BE_SCHEMA_PLACE ${rel}:1`).sort());
});

test('a spec names zod and is no schema', (t) => {
  const spec = "import { z } from 'zod';\nconst given = z.object({});\n";
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: { [`${orders}/a.service.spec.ts`]: spec, [`${orders}/a.schema.spec.ts`]: spec } })), []);
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: { [`${orders}/a.service.ts`]: spec } })), [`BE_SCHEMA_PLACE ${orders}/a.service.ts:1`]);
});

test('a projection, a consumer and the payload of its event', (t) => {
  const projection = 'src/modules/projections/totals';
  const consumers = 'src/features/api/orders/transport/message';
  const event = 'src/modules/events/orders/order-paid.event.ts';
  const shared = {
    'src/modules/platform/event-bus/index.ts': 'export interface EventConsumer {}\n',
    [event]: "interface P { dedupeKey: string }\ntype Q = P & { id: string };\nexport class OrderPaidEvent extends BaseEvent { static readonly eventName = 'order.paid'; declare payload: Q; }\n",
  };
  const consumer = `import type { EventConsumer } from '@modules/platform/event-bus';\nimport { OrderPaidEvent } from '../../../../../modules/events/orders/order-paid.event';\nexport class C implements EventConsumer { readonly event = OrderPaidEvent; }\n`;
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: {
    ...shared,
    [`${consumers}/order-paid.consumer.ts`]: consumer,
    [`${projection}/totals.projection.ts`]: 'export class Totals { recompute() {} getOne() {} private other() {} }\n',
    [`${consumers}/far.consumer.ts`]: "import type { EventConsumer } from '@modules/platform/event-bus';\nimport { FarEvent } from '@far/events';\nexport class F implements EventConsumer { readonly event = FarEvent; }\n",
    'src/modules/events/orders/far.event.ts': "import type { P } from '@far/events';\nexport class FarEvent extends BaseEvent { static readonly eventName = 'far'; declare payload: P; }\n",
  } })), []);
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: {
    ...shared,
    [event]: 'interface P { id: string }\nexport class OrderPaidEvent extends BaseEvent { declare payload: P; }\n',
    [`${consumers}/order-paid.consumer.ts`]: consumer,
    [`${consumers}/b.consumer.ts`]: 'export class B {}\n',
    [`${orders}/c.ts`]: consumer,
    [`${projection}/totals.projection.ts`]: 'export class Totals {\n  getter() {}\n}\n',
    [`${projection}/index.ts`]: "export * from './totals.projection-entity';\n",
  } })), [
    `BE_EVENT_BUS_SHAPE ${event}:2`, `BE_EVENT_CONSUMER_SHAPE ${consumers}/b.consumer.ts:1`, `BE_EVENT_CONSUMER_SHAPE ${consumers}/order-paid.consumer.ts:3`,
    `BE_EVENT_CONSUMER_SHAPE ${orders}/c.ts:3`, `BE_PROJECTION_SHAPE ${projection}/index.ts:1`, `BE_PROJECTION_SHAPE ${projection}/totals.projection.ts:2`,
  ].sort());
});

test('the one test world', (t) => {
  const e2e = 'src/tests/e2e/orders/pay.e2e-spec.ts';
  const integration = 'src/tests/integration/orders/pay.integration-spec.ts';
  const head = "import { useTestWorld } from '../../world';\n";
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: {
    [e2e]: `${head}const world = useTestWorld({ apps: ['core'] });\n`,
    [integration]: `${head}describe('a', () => { useTestWorld({ modules: [] }); });\n`,
  } })), []);
  assert.deepEqual(said(judged(t, DOOR_OWNER_RULES, { files: {
    [e2e]: `${head}const world = useTestWorld({ modules: [] });\n`,
    [integration]: "describe('a', () => {});\n",
    'src/tests/e2e/orders/b.e2e-spec.ts': `${head}const world = useTestWorld(options);\n`,
  } })), ['BE_SPEC_WORLD_MISSING src/tests/e2e/orders/b.e2e-spec.ts:2', `BE_SPEC_WORLD_MISSING ${e2e}:2`].sort());
});
