import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { DOOR_WEBHOOK_RULES } from './be-doors-webhooks.mjs';

const door = 'src/features/webhooks/payment/transport/http/payment.webhook.ts';
const http = 'src/features/webhooks/payment/transport/http/payment-http.module.ts';
const controller = 'src/features/api/payment/transport/http/payment.controller.ts';
const service = 'src/modules/domain/payment/payment.service.ts';
const base = {
  'src/modules/domain/identity/index.ts': "export enum PublicReason { Health = 'health', AuthHandshake = 'auth', SignedWebhook = 'signed' }\nexport const Public = (_: unknown): any => () => undefined;\n",
  'src/modules/platform/http-security/index.ts': 'export class WebhookSignatureService {}\n',
};
const HEAD = "import { Controller, Get, Post } from '@nestjs/common';\nimport { Public, PublicReason } from '@modules/domain/identity';\nimport { WebhookSignatureService } from '@modules/platform/http-security';\nimport { PaymentService } from '@modules/domain/payment/payment.service';\n";
const SIGNED = '@Public({ reason: PublicReason.SignedWebhook })';

test('a signed door passes, and a verifier its module declares', (t) => {
  assert.deepEqual(said(judged(t, DOOR_WEBHOOK_RULES, { files: {
    ...base,
    [door]: `${HEAD}@Controller('webhooks/payment') export class PaymentWebhook {\n  constructor(readonly signature: WebhookSignatureService, readonly payments: PaymentService) {}\n  @Post() ${SIGNED} receive() {}\n  @Get() ${SIGNED} challenge() {}\n}\n`,
    [service]: `${HEAD}export class PaymentService { ${SIGNED} verified() {} }\n`,
    [http]: "import { PaymentService } from '@modules/domain/payment/payment.service';\nexport const webhookVerifiers = [PaymentService.prototype.verified] as const;\n",
    [controller]: `${HEAD}@Controller('payment') export class C {\n  @Public({ reason: PublicReason.AuthHandshake }) @Get('callback') a() {}\n  @Post('events') b() {}\n}\n`,
  } })), []);
});

test('what a door is, and where signed and public routes may not stand', (t) => {
  assert.deepEqual(said(judged(t, DOOR_WEBHOOK_RULES, { files: {
    ...base,
    [door]: `${HEAD}@Controller('webhooks/payment') export class PaymentWebhook {\n  constructor(readonly bus: Bus) {}\n  @Post() receive() {}\n}\n`,
    'src/features/webhooks/mail/transport/http/mail.webhook.ts': `${HEAD}@Controller('m') export class M {\n  @Post() ${SIGNED} a() {}\n  @Post('b') ${SIGNED} b() {}\n}\n`,
    'src/features/webhooks/sms/transport/http/sms.webhook.ts': 'export const x = 1;\n',
    [service]: `${HEAD}export class PaymentService {\n  ${SIGNED} verified() {}\n}\n`,
    [controller]: `${HEAD}const SIGN = { reason: PublicReason.SignedWebhook } as const;\nconst PREFIX = { path: ['events'] };\n@Controller(PREFIX) export class C {\n  @Public({ ...SIGN }) @Get() a() {}\n  @Public({ reason: PublicReason.Health }) @Post() b() {}\n}\n`,
  } })), [
    'BE_WEBHOOK_SCOPE src/features/api/payment/transport/http/payment.controller.ts:8', 'BE_WEBHOOK_SCOPE src/features/api/payment/transport/http/payment.controller.ts:9',
    `BE_WEBHOOK_SCOPE ${service}:6`,
    'BE_WEBHOOK_SHAPE src/features/webhooks/mail/transport/http/mail.webhook.ts:5', `BE_WEBHOOK_SHAPE ${door}:6`, `BE_WEBHOOK_SHAPE ${door}:7`,
    'BE_WEBHOOK_SHAPE src/features/webhooks/sms/transport/http/sms.webhook.ts:1',
  ].sort());
});
