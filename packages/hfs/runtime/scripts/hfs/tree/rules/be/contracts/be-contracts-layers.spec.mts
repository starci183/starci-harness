import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { LAYER_RULES } from './be-contracts-layers.mjs';

const APPLICATION = 'src/features/api/orders/application';
const TRANSPORT = 'src/features/api/orders/transport/http';

test('an app file holds no business role', (t) => {
  assert.deepEqual(said(judged(t, LAYER_RULES, { files: {
    'apps/core/src/core.options.ts': 'export const options = {};\n',
    'apps/core/src/a.ts': "import { Injectable } from '@nestjs/common';\nclass A {}\n@Injectable()\nexport class B {}\n",
    'apps/core/src/b.ts': 'export class PayService {}\n',
    'apps/core/src/c.ts': 'export function payHandler() {}\nexport const x = 1;\n',
    'apps/core/src/pay.service.ts': 'export const x = 1;\n',
    [`${APPLICATION}/pay.service.ts`]: 'export class PayService {}\n',
  } })), ['BE_APP_BUSINESS_ROLE apps/core/src/a.ts:3', 'BE_APP_BUSINESS_ROLE apps/core/src/b.ts:1', 'BE_APP_BUSINESS_ROLE apps/core/src/c.ts:1', 'BE_APP_BUSINESS_ROLE apps/core/src/pay.service.ts:1']);
});

test('an app holds the files its slot names, and its environment file reaches no feature', (t) => {
  assert.deepEqual(said(judged(t, LAYER_RULES, { files: {
    'apps/core/src/main.ts': 'export {};\n',
    'apps/core/src/thing.ts': 'export const x = 1;\n',
    'apps/core/src/core.env.ts': "import type { Order } from '../../../src/modules/domain/orders';\nimport { clock } from '../../../src/modules/domain/clock';\n",
    'src/modules/domain/orders/index.ts': "export type { Order } from '../../../features/api/orders/index';\n",
    'src/modules/domain/clock/index.ts': 'export const clock = 1;\n',
    'src/features/api/orders/index.ts': 'export interface Order { readonly id: string }\n',
  } })), ['BE_APP_COMPOSITION_ONLY apps/core/src/core.env.ts:1', 'BE_APP_COMPOSITION_ONLY apps/core/src/thing.ts:1']);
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
