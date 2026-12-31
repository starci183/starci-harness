// be-core-injection.spec.mts - each demand on an injection: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_INJECTION_RULES } from './be-core-injection.mjs';

const DIR = 'src/modules/domain/orders';
const nest = "import { Inject, Injectable } from '@nestjs/common';\n";

test('an injector is no raw one and decorates a constructor parameter', (t) => {
  const found = judged(t, BE_CORE_INJECTION_RULES, { files: {
    [`${DIR}/orders.decorators.ts`]: 'export const InjectClock = () => null as never;\n',
    [`${DIR}/right.ts`]: "import { InjectClock } from './orders.decorators';\nexport class Right { constructor(@InjectClock() readonly clock: object) {} }\n",
    [`${DIR}/wrong.ts`]: `${nest}import { InjectClock } from './orders.decorators';\nexport class Wrong {\n  constructor(@Inject('A') readonly a: object) {}\n  @InjectClock() clock: object;\n  run(@InjectClock() clock: object) {}\n  b(@InjectRepository(Wrong) x: object) {}\n}\n`,
  } });
  // line 7 injects a repository: the data rule's line (BE_UNNAMED_DATA_ACCESS)
  assert.deepEqual(said(found), [4, 5, 6].map(line => `BE_RAW_INJECT ${DIR}/wrong.ts:${line}`));
});

test('infrastructure is received through an injector', (t) => {
  const platform = {
    'src/modules/platform/clock/clock.ts': 'export class Clock {}\n',
    'src/modules/platform/clock/index.ts': "export { Clock } from './clock';\n",
  };
  const head = `${nest}import { Clock } from '@modules/platform/clock';\nimport { Redis } from 'ioredis';\nimport { InjectClock } from './orders.decorators';\nimport { Own } from './own';\n`;
  const found = judged(t, BE_CORE_INJECTION_RULES, { files: {
    ...platform,
    [`${DIR}/orders.decorators.ts`]: 'export const InjectClock = () => null as never;\n',
    [`${DIR}/own.ts`]: 'export class Own {}\n',
    [`${DIR}/right.ts`]: `${head}@Injectable()\nexport class Right { constructor(@InjectClock() readonly clock: Clock, readonly own: Own, readonly at: Date) {} }\nexport class Plain { constructor(readonly clock: Clock) {} }\n`,
    [`${DIR}/wrong.ts`]: `${head}@Injectable()\nexport class Wrong { constructor(readonly clock: Clock,\n  readonly redis: Redis) {} }\n`,
  } });
  assert.deepEqual(found.map(item => `${String(item.line)} ${item.message.split(' is injected')[0] ?? ''}`).sort(), ['7 `Clock` is infrastructure (platform clock) and', '8 `Redis` is infrastructure (package ioredis) and']);
});

test('ModuleRef and forwardRef are not imported', (t) => {
  const found = judged(t, BE_CORE_INJECTION_RULES, { files: {
    [`${DIR}/right.ts`]: "import { Reflector } from '@nestjs/core';\nimport { forwardRef } from './own';\nimport { ModuleRef } from './own';\n",
    [`${DIR}/own.ts`]: 'export const forwardRef = 1;\nexport class ModuleRef {}\n',
    [`${DIR}/wrong.ts`]: "import { ModuleRef as Ref } from '@nestjs/core';\nimport { forwardRef } from '@nestjs/common';\nexport { ModuleRef } from '@nestjs/core';\n",
  } });
  assert.deepEqual(said(found), [1, 2, 3].map(line => `BE_RAW_INJECT ${DIR}/wrong.ts:${line}`));
});
