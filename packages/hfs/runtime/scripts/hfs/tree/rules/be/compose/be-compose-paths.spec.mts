import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_PATH_RULES } from './be-compose-paths.mjs';

const ORDERS = 'src/modules/domain/orders';
const FEATURE = 'src/features/api/orders';
const unit = 'export class OrdersService {}\n';

test('a feature holding its slots and a subject with its spec are silent', (t) => {
  assert.deepEqual(said(judged(t, COMPOSE_PATH_RULES, { files: {
    [`${FEATURE}/orders.module.ts`]: 'export class OrdersModule {}\n',
    [`${FEATURE}/application/place.handler.ts`]: 'export class PlaceHandler {}\n',
    [`${ORDERS}/orders.service.ts`]: unit,
    [`${ORDERS}/orders.service.spec.ts`]: 'export {};\n',
    [`${ORDERS}/orders.service.retry.spec.ts`]: 'export {};\n',
  } })), []);
});

test('a stray feature file, a banned test kind, an orphan spec and a subject without one', (t) => {
  assert.deepEqual(said(judged(t, COMPOSE_PATH_RULES, { files: {
    [`${FEATURE}/helpers/x.ts`]: 'export const x = 1;\n',
    [`${ORDERS}/orders.test.ts`]: 'export {};\n',
    [`${ORDERS}/lost.service.spec.ts`]: 'export {};\n',
    [`${ORDERS}/orders.module.spec.ts`]: 'export {};\n',
    [`${ORDERS}/orders.service.ts`]: unit,
  } })), [
    `BE_FEATURE_SHAPE ${FEATURE}/helpers/x.ts:1`,
    // `orders.test.ts` is spec-placement's line (BE_SPEC_PLACEMENT, rules/test/spec-placement.mts)
    `BE_SPEC_PLACEMENT ${ORDERS}/lost.service.spec.ts:1`,
    `BE_SPEC_PLACEMENT ${ORDERS}/orders.module.spec.ts:1`,
    `BE_UNIT_SPEC_MISSING ${ORDERS}/orders.service.ts:1`,
  ].sort());
});
