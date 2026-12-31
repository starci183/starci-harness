import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { READONLY_RULES } from './be-contracts-readonly.mjs';

const DIR = 'src/modules/domain/orders';
const NEST = "import { Inject, Injectable } from '@nestjs/common';\nimport { CommandHandler } from '@nestjs/cqrs';\n";

test('what a built class and an injection take in is readonly, its base included', (t) => {
  assert.deepEqual(said(judged(t, READONLY_RULES, { files: {
    [`${DIR}/base.service.ts`]: 'export class Base { constructor(private clock: Date) {} }\n',
    [`${DIR}/a.service.ts`]: `${NEST}import { Base } from './base.service';
@Injectable()
export class A extends Base {
  @Inject('X') x: string;
  plain: string;
  constructor(private b: string, readonly c: string, d: string) { super(d as never); }
}
export class B { constructor(@Inject('Y') private y: string, private z: string) {} }
`,
  } })), [`BE_READONLY_BOUNDARY ${DIR}/a.service.ts:10`, `BE_READONLY_BOUNDARY ${DIR}/a.service.ts:6`, `BE_READONLY_BOUNDARY ${DIR}/a.service.ts:8`, `BE_READONLY_BOUNDARY ${DIR}/base.service.ts:1`]);
});

test('the message of a handler holds readonly fields and no setter, and each class is named once', (t) => {
  const handler = (name: string): string => `${NEST}import { PayCommand } from './pay.command';\n@CommandHandler(PayCommand)\nexport class ${name} {}\n`;
  const findings = judged(t, READONLY_RULES, { files: {
    [`${DIR}/money.command.ts`]: 'export class Money { total: number; static zero: number; }\n',
    [`${DIR}/pay.command.ts`]: "import { Money } from './money.command';\nexport class PayCommand extends Money {\n  readonly ok: string;\n  set id(value: string) {}\n  constructor(public note: string, readonly by: string, plain: string) { super(); }\n}\n",
    [`${DIR}/pay.handler.ts`]: handler('PayHandler'),
    [`${DIR}/again.handler.ts`]: handler('AgainHandler'),
    [`${DIR}/other.service.ts`]: 'export class Loose { field: string; }\n',
  } });
  assert.deepEqual(findings.map(item => `${item.line} ${item.message.split(';')[0]}`).sort(), [
    '1 Message field total must be readonly', '4 Message field id cannot expose a setter.', '5 Message field note must be readonly',
  ]);
});
