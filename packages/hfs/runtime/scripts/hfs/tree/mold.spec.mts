// mold.spec.mts - each demand a slot can declare: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../test/helpers/tree-fixture.mjs';
import { moldProblems } from '../slot/mold-shape.mjs';
import { DECLARED_MOLDS, judgeByMolds, pascal, type SlotMold } from './mold.mjs';
import type { TreeRule } from './rule.mjs';

const DIR = 'src/modules/domain/orders';
/** The messages about one file of the domain capability `orders`, judged by one mold. */
const messages = (t: TestContext, mold: Omit<SlotMold, 'rule'>, text: string, files: FileMap = {}): string[] => {
  const rule: TreeRule = { codes: ['X'], sides: ['be'], judge(judging) { for (const file of judging.tree.sources.values()) if (file.slot === 'be.domain') judgeByMolds(judging, file, [{ rule: 'X', ...mold }]); } };
  return judged(t, [rule], { files: { [`${DIR}/refund-order.service.ts`]: text, ...files } }).map(item => `${item.line ?? 0} ${item.message}`);
};
const file = '<action>.service.ts';

test('a file name binds its parts, and the class is named after them', (t) => {
  assert.equal(pascal('refund-order.v'), 'RefundOrderV');
  assert.deepEqual(messages(t, { file, class: '<Capability><Action>' }, 'export class OrdersRefundOrder {}\n'), []);
  assert.deepEqual(messages(t, { file, class: '<Action>Service' }, 'export class RefundService {}\nclass Helper {}\n'), ['1 The class of this file is `RefundOrderService`, after its name.', '2 `Helper` is a second class: one file holds one.']);
  assert.deepEqual(messages(t, { file, class: '<Action>Service' }, 'export const a = 1;\n'), ['0 This file holds one class, `RefundOrderService`.']);
  assert.deepEqual(messages(t, { file: '<action>.policy.ts', class: 'X' }, 'export const a = 1;\n'), []);
});

test('a base, an interface and a decorator are followed to where they come from', (t) => {
  const kit = {
    'src/modules/platform/kit/index.ts': "export * from './base';\n", 'src/modules/platform/kit/base.ts': 'export abstract class Base {}\nexport interface Port {}\n',
    [`${DIR}/middle.ts`]: "import { Base as Root } from '@modules/platform/kit';\nexport class Middle extends Root {}\n",
  };
  const mold = { file, extends: { name: 'Base', from: '@modules/platform/kit' }, implements: { name: 'Port', from: ['@starci/kit', '@modules/platform/kit'] }, decorator: { oneOf: ['Injectable'], from: '@nestjs/common' } };
  assert.deepEqual(messages(t, mold, "import * as nest from '@nestjs/common';\nimport type { Port } from '@starci/kit';\nimport { Middle } from './middle';\n@nest.Injectable()\nexport class A extends Middle implements Port {}\n", kit), []);
  assert.deepEqual(messages(t, mold, "import { Injectable } from './own';\nimport { Base } from '@starci/other';\ninterface Port {}\n@Injectable()\nexport class A extends Base implements Port {}\n", { ...kit, [`${DIR}/own.ts`]: 'export const Injectable = () => () => {};\n' }), [
    '4 The class of this file extends `Base` of `@modules/platform/kit`.', '4 The class of this file implements `Port` of `@starci/kit` or `@modules/platform/kit`.', '4 The class of this file carries `@Injectable()` of `@nestjs/common`.',
  ]);
});

test('members: written, written with override, not written, and no more than that', (t) => {
  const mold = { file, override: ['process'], require: ['static register'], forbid: ['execute', 'constructor'], extra: 'none' } as const;
  assert.deepEqual(messages(t, mold, 'export class A {\n  static register() {}\n  protected override process() {}\n  readonly id = 1;\n}\n'), []);
  assert.deepEqual(messages(t, mold, 'export class A {\n  constructor() {}\n  register() {}\n  process() {}\n  execute = () => 1;\n  private more() {}\n}\n'), [
    '1 The class of this file writes `static register`.', '4 `process` is written with `override`: the base calls it.', '5 `execute` is not written here.', '2 `constructor` is not written here.', '6 `more` is one method more than this file may hold (process, static register).',
  ]);
  assert.deepEqual(messages(t, { file, require: ['run'], extra: { public: ['on*'] } }, 'export class A {\n  run() {}\n  onDone() {}\n  private a() {}\n  #b() {}\n  open() {}\n}\n'), ['6 `open` is a further public method; what only this class calls is private.']);
});

test('injections go by the name of the injector, and each with its type', (t) => {
  const mold = { file, inject: { must: ['InjectClock'], pairs: { InjectLogger: 'Logger' } } };
  assert.deepEqual(messages(t, mold, 'export class A { constructor(@InjectClock() readonly clock: Clock, @InjectLogger() readonly logger: Logger, readonly other: Other) {} }\n'), []);
  assert.deepEqual(messages(t, mold, 'export class A { constructor(\n@InjectLogger() readonly logger: Console) {} }\n'), ['1 The constructor of this class takes `@InjectClock()`.', '2 What `@InjectLogger()` gives is typed `Logger`.']);
});

test('imports, exports, directives and the files beside it', (t) => {
  const mold = { file, imports: { must: [['swr', 'swr/*']], forbid: ['typeorm', 'useContext#react'] }, export: ['use<Action>', '*_KEY'], directive: { 'use client': 'must', 'server-only': 'forbid' }, beside: [['<action>.config.ts', '<action>.options.ts'], ['<capability>.module.ts']] } as const;
  assert.deepEqual(messages(t, mold, "'use client';\nimport swr from 'swr/mutation';\nimport { memo } from 'react';\nexport const useRefundOrder = swr, A_KEY = memo;\n", { [`${DIR}/refund-order.options.ts`]: '', [`${DIR}/orders.module.ts`]: '' }), []);
  assert.deepEqual(messages(t, mold, "'server-only';\nimport { Repository } from 'typeorm';\nimport * as react from 'react';\n"), [
    '0 This file imports `swr` or `swr/*`.', '2 `typeorm` is not imported here.', '3 `useContext` is not imported here.', '0 `refund-order.config.ts` or `refund-order.options.ts` stands beside this file.', '0 `orders.module.ts` stands beside this file.',
    '0 This file exports `useRefundOrder`.', '0 This file exports `*_KEY`.', "0 This file starts with `'use client'`.", "0 This file carries no `'server-only'`.",
  ]);
});

test('the molds of the slots judge a handler and its command', (t) => {
  const at = 'src/features/api/orders/application';
  const cqrs = { 'src/modules/platform/cqrs/index.ts': 'export abstract class ICQRSHandler<C, R> { protected abstract process(c: C): R }\n' };
  const command = "import { Command } from '@nestjs/cqrs';\nexport class PayOrderCommand extends Command<string> { constructor(readonly id: string) { super(); } }\n";
  const handler = (body: string): string => `import { CommandHandler } from '@nestjs/cqrs';\nimport { ICQRSHandler } from '@modules/platform/cqrs';\nimport { PayOrderCommand } from './pay-order.command';\n@CommandHandler(PayOrderCommand)\nexport class PayOrderHandler extends ICQRSHandler<PayOrderCommand, string> {\n  ${body}\n}\n`;
  assert.deepEqual(said(judged(t, [DECLARED_MOLDS], { files: { ...cqrs, [`${at}/pay-order.command.ts`]: command, [`${at}/pay-order.handler.ts`]: handler("protected override process() { return ''; }") } })), []);
  assert.deepEqual(said(judged(t, [DECLARED_MOLDS], { files: { ...cqrs, [`${at}/pay-order.handler.ts`]: handler("process() { return ''; }\n  helper() {}") } })), [
    `BE_CQRS_SHAPE ${at}/pay-order.handler.ts`, `BE_CQRS_SHAPE ${at}/pay-order.handler.ts:6`, `BE_CQRS_SHAPE ${at}/pay-order.handler.ts:7`,
  ]);
});

test('a mold of another shape is refused by the manifest', () => {
  const problems = (mold: object): string[] => moldProblems({ rules: ['BE_A'], molds: [mold] }, 'slot x');
  assert.deepEqual(problems({ file: 'a.ts', rule: 'BE_A', extra: { public: [] }, extends: [{ name: 'A', from: 'b' }] }), []);
  assert.deepEqual(problems({ file: 'a.ts', rule: 'BE_B', extra: 'some', methods: ['a'] }), ['slot x: mold a.ts: extra is none, any or {public: [patterns]}', 'slot x: mold a.ts: unknown field methods', 'slot x: mold a.ts: rule BE_B is none of the rules of the slot']);
  assert.deepEqual(problems({ class: 'A' }), ['slot x: mold 1: file is missing', 'slot x: mold 1: rule is missing']);
  assert.deepEqual(moldProblems({ molds: [] }, 'slot x'), ['slot x: molds is a list of molds']);
});
