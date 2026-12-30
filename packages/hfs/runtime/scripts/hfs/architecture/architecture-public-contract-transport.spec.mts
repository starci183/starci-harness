import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const publicContract = (report: Parameters<typeof findings>[0]) => findings(report, 'BE_PUBLIC_CONTRACT_FORM');

test('BE_PUBLIC_CONTRACT_FORM: a @Controller method in transport/http returning an inline object literal is refused, while a named DTO passes', t => {
  const root = archFixture(t, {
    files: {
      'src/features/api/orders/index.ts': [
        "export { OrdersController } from './transport/http/orders.controller';",
        "export { GoodOrdersController } from './transport/http/good-orders.controller';",
        '',
      ].join('\n'),
      'src/features/api/orders/transport/http/orders.controller.ts': [
        "import { Controller, Get } from '@nestjs/common';",
        '@Controller("orders")',
        'export class OrdersController {',
        '  @Get()',
        '  async getLink(): Promise<{ readonly url: string }> {',
        '    return { url: "https://example.com" };',
        '  }',
        '}',
        '',
      ].join('\n'),
      'src/features/api/orders/transport/http/good-orders.controller.ts': [
        "import { Controller, Get } from '@nestjs/common';",
        'export interface OrderLinkDto { readonly url: string; }',
        '@Controller("good-orders")',
        'export class GoodOrdersController {',
        '  @Get()',
        '  async getLink(): Promise<OrderLinkDto> {',
        '    return { url: "https://example.com" };',
        '  }',
        '}',
        '',
      ].join('\n'),
    },
  });
  const report = runArch(root);
  const hits = publicContract(report);
  assert.equal(hits.length, 1, JSON.stringify(hits));
  assert.equal(hits[0]?.path, 'src/features/api/orders/transport/http/orders.controller.ts');
  assert.match(hits[0]?.message ?? '', /inline/i);
});
