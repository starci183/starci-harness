import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { LAYER_RULES } from './be-contracts-layers.mjs';

const APPLICATION = 'src/features/api/orders/application';
const TRANSPORT = 'src/features/api/orders/transport/http';

test('the environment file of an app reaches no feature', (t) => {
  assert.deepEqual(said(judged(t, LAYER_RULES, { files: {
    'apps/core/src/main.ts': 'export {};\n',
    'apps/core/src/core.env.ts': "import type { Order } from '../../../src/modules/domain/orders';\nimport { clock } from '../../../src/modules/domain/clock';\n",
    'src/modules/domain/orders/index.ts': "export type { Order } from '../../../features/api/orders/index';\n",
    'src/modules/domain/clock/index.ts': 'export const clock = 1;\n',
    'src/features/api/orders/index.ts': 'export interface Order { readonly id: string }\n',
  } })), ['BE_APP_COMPOSITION_ONLY apps/core/src/core.env.ts:1']);
});

test('the application layer imports no transport surface and no transport file', (t) => {
  const findings = judged(t, LAYER_RULES, { files: {
    [`${TRANSPORT}/pay.request.ts`]: 'export class PayRequest {}\n',
    [`${TRANSPORT}/index.ts`]: "export * from './pay.request';\n",
    'src/modules/domain/web/index.ts': "export * from './pipe';\nexport * from './list';\nexport { Module } from '@nestjs/common';\n",
    'src/modules/domain/web/pipe.ts': "export { ValidationPipe, UsePipes } from '@nestjs/common';\n",
    'src/modules/domain/web/list.ts': "import { json } from 'express';\nexport { json as body };\n",
    [`${APPLICATION}/a.handler.ts`]: "import { IsString } from 'class-validator';\nimport { Injectable, Body } from '@nestjs/common';\n",
    [`${APPLICATION}/b.handler.ts`]: "import type { PayRequest } from '../transport/http';\n",
    [`${APPLICATION}/c.handler.ts`]: "import { UsePipes } from '../../../../modules/domain/web';\n",
    [`${APPLICATION}/d.handler.ts`]: "import { body } from '../../../../modules/domain/web';\n",
    [`${APPLICATION}/e.handler.ts`]: "import { ValidationPipe, Module } from '../../../../modules/domain/web';\n",
    [`${TRANSPORT}/pay.controller.ts`]: "import { Body } from '@nestjs/common';\n",
  } });
  assert.deepEqual(said(findings), [
    `BE_APPLICATION_IMPORTS_TRANSPORT ${APPLICATION}/b.handler.ts:1`,
    `BE_APPLICATION_TRANSPORT_FRAMEWORK ${APPLICATION}/a.handler.ts:1`, `BE_APPLICATION_TRANSPORT_FRAMEWORK ${APPLICATION}/a.handler.ts:2`,
    `BE_APPLICATION_TRANSPORT_FRAMEWORK ${APPLICATION}/c.handler.ts:1`, `BE_APPLICATION_TRANSPORT_FRAMEWORK ${APPLICATION}/d.handler.ts:1`,
  ]);
  assert.match(findings.find(item => item.path?.endsWith('c.handler.ts'))?.message ?? '', /surface UsePipes re-exported from @nestjs\/common through/u);
  assert.match(findings.find(item => item.path?.endsWith('d.handler.ts'))?.message ?? '', /surface body re-exported from express through/u);
});

test('the application layer reaches no transport through files in between, and a ring of imports ends', (t) => {
  const findings = judged(t, LAYER_RULES, { files: {
    [`${TRANSPORT}/pay.request.ts`]: 'export class PayRequest {}\n',
    'src/modules/domain/web/near.ts': "import { far } from './far';\nexport const near = far;\n",
    'src/modules/domain/web/far.ts': `import { near } from './near';\nimport { PayRequest } from '../../../../${TRANSPORT}/pay.request';\nexport const far = [near, PayRequest];\n`,
    'src/modules/domain/web/apart.ts': 'export const apart = 1;\n',
    [`${APPLICATION}/a.handler.ts`]: "import { apart } from '../../../../modules/domain/web/apart';\nimport { near } from '../../../../modules/domain/web/near';\nexport const used = [apart, near];\n",
  } });
  assert.deepEqual(said(findings), [`BE_APPLICATION_IMPORTS_TRANSPORT ${APPLICATION}/a.handler.ts:2`]);
});
