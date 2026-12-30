// proves: BE_WEBHOOK_SHAPE BE_WEBHOOK_SCOPE
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const tsconfig = JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', strict: true, noEmit: true, experimentalDecorators: true, types: [], paths: { '@modules/*': ['./src/modules/*'] } },
  include: ['src/**/*', 'apps/**/*'],
});
const DOOR = 'src/features/webhooks/payment/transport/http/payment.webhook.ts';
const MODULE = 'src/features/webhooks/payment/transport/http/payment-http.module.ts';
const CONTROLLER = 'src/features/api/payment/transport/http/payment.controller.ts';
const SERVICE = 'src/modules/domain/payment/payment.service.ts';

const BASE: FileMap = {
  'tsconfig.json': tsconfig,
  'src/modules/domain/identity/index.ts': `export enum PublicReason { Health = "health", AuthHandshake = "auth-handshake", SignedWebhook = "signed-webhook" }
export const Public = (_o: { reason: PublicReason }): any => () => undefined
`,
  'src/modules/domain/payment/index.ts': 'export { PaymentService } from "./payment.service"\n',
  [SERVICE]: 'export class PaymentService { acceptNotification(_: unknown): Promise<void> { return Promise.resolve() } }\n',
  'src/modules/platform/http-security/index.ts': 'export class WebhookSignatureService { verify(_: unknown): void {} }\n',
  'src/modules/platform/bus/index.ts': 'export class CommandBus {}\nexport const InjectBus = (): any => () => undefined\n',
};

const HEAD = `import { Body, Controller, Get, Post } from "@nestjs/common"
import { Public, PublicReason } from "@modules/domain/identity"
import { PaymentService } from "@modules/domain/payment"
import { WebhookSignatureService } from "@modules/platform/http-security"
`;
const CTOR = 'private readonly signature: WebhookSignatureService, private readonly payments: PaymentService';
const SIGNED = '@Post()\n  @Public({ reason: PublicReason.SignedWebhook })';
const door = ({ ctor = CTOR, decorators = SIGNED, extra = '', imports = '' } = {}) => `${HEAD}${imports}
@Controller("webhooks/payment")
export class PaymentWebhook {
  constructor(${ctor}) {}
  ${decorators}
  async receive(@Body() body: object): Promise<void> { this.signature.verify(body); await this.payments.acceptNotification(body) }
  ${extra}
}
`;
const get = (name: string) => `@Get()\n  @Public({ reason: PublicReason.SignedWebhook })\n  async ${name}(): Promise<string> { return "" }`;

const judge = (t: Parameters<typeof archFixture>[0], files: FileMap, rule: string) =>
  findings(runArch(archFixture(t, { files: { ...BASE, ...files }, declaration: { patterns: ['webhooks', 'realtime'] } })), rule);

const SHAPE = 'BE_WEBHOOK_SHAPE';
const shapeKinds = (items: { message: string }[]) => items.map((item) => /declares one `@Controller`/.test(item.message) ? 'noDoor' : /is injected into/.test(item.message) ? 'injects'
  : /exactly one `@Post`/.test(item.message) ? 'route' : /signature is the authentication/.test(item.message) ? 'notPublic' : item.message);

const shape: [string, string, string[]][] = [
  ['a signed door passes', door(), []],
  ['a signed GET challenge beside the POST', door({ extra: get('challenge') }), []],
  ['a challenge door beside its exported acknowledgement', door({ extra: get('challenge'), imports: 'export const PROVIDER_ACK = { success: true, details: { code: -1, values: [null, false, 2] } } as const\n' }), []],
  ['aliased and namespace verb decorators', door({ imports: 'import * as Nest from "@nestjs/common"\nimport { Get as Subscribe } from "@nestjs/common"\n', extra: get('challenge').replace('@Get()', '@Subscribe()') }).replace('@Post()', '@Nest.Post()'), []],
  ['a bus beside the two allowed values', door({ imports: 'import { CommandBus, InjectBus } from "@modules/platform/bus"\n', ctor: `${CTOR}, @InjectBus() private readonly bus: CommandBus` }), ['injects']],
  ['an injected property', door({ imports: 'import { CommandBus, InjectBus } from "@modules/platform/bus"\nimport { Inject } from "@nestjs/common"\n', extra: '@Inject("x") private readonly bus!: CommandBus' }), ['injects']],
  ['an untyped parameter', door({ ctor: `${CTOR}, private readonly other` }), ['injects']],
  ['another public reason', door({ decorators: '@Post()\n  @Public({ reason: PublicReason.Health })' }), ['notPublic']],
  ['no public metadata', door({ decorators: '@Post()' }), ['notPublic']],
  ['a second POST', door({ extra: '@Post("b")\n  @Public({ reason: PublicReason.SignedWebhook })\n  async other(): Promise<void> {}' }), ['route']],
  ['two GET challenges', door({ extra: `${get('first')}\n  ${get('second')}` }), ['route']],
  ['a GET and no POST', door({ decorators: '@Get()\n  @Public({ reason: PublicReason.SignedWebhook })' }), ['route']],
  ['stacked verbs on one method', door({ decorators: `@Get()\n  ${SIGNED}` }), ['route']],
  ['no door', 'export class NotADoor {}\n', ['noDoor']],
  ['a file with no class', 'export const x = 1\n', ['noDoor']],
  ['two doors', `${door()}\n@Controller("second")\nexport class Second {}\n`, ['noDoor']],
];
shape.push(['a static POST is no route', door().replace('async receive', 'static async receive'), ['route']]);
shape.push(['a static GET beside the POST is no route', door({ extra: get('challenge').replace('async', 'static async') }), []]);
for (const [name, code, expected] of shape) test(`${SHAPE}: ${name}`, (t) => assert.deepEqual(shapeKinds(judge(t, { [DOOR]: code }, SHAPE)), expected));

test(`${SHAPE}: a webhook file outside the webhook slot, and a spec, are not doors`, (t) => {
  const bad = door({ decorators: '@Post()' });
  assert.deepEqual(judge(t, { 'src/features/api/payment/transport/http/payment.webhook.ts': bad, 'src/features/webhooks/payment/transport/http/payment.webhook.spec.ts': 'export const a = 1\n' }, SHAPE), []);
});

// ---- scope ----

const SCOPE = 'BE_WEBHOOK_SCOPE';
const IMPORTS = 'import { Controller, Post, Get } from "@nestjs/common"\nimport { Public, PublicReason } from "@modules/domain/identity"\n';
const route = ({ verb = 'Post', prefix = '"payment"', path = '"notify"', options = '{ reason: PublicReason.Health }', before = '', classMetadata = '', metadata = true } = {}) => `${IMPORTS}${before}
${classMetadata}
@Controller(${prefix})
export class PaymentController {
  ${metadata ? `@Public(${options})` : ''}
  @${verb}(${path}) receive(): void {}
}
`;
const signed = '{ reason: PublicReason.SignedWebhook }';
const handshake = '{ reason: PublicReason.AuthHandshake }';

const legal: [string, FileMap][] = [
  ['a signed door in its slot', { [DOOR]: route({ prefix: '"webhooks/payment"', options: signed }) }],
  ['an ordinary sign-in route', { [CONTROLLER]: route({ path: '"sign-in"', options: handshake }) }],
  ['a path with no public metadata', { [CONTROLLER]: route({ path: '"events"', metadata: false }) }],
  ['a GET OAuth callback', { [CONTROLLER]: route({ verb: 'Get', path: '"callback"', options: handshake }) }],
  ['a GET OAuth callback under a prefix', { [CONTROLLER]: route({ verb: 'Get', prefix: '"api/connections/google"', path: '"callback"', options: handshake }) }],
  ['class metadata on a GET callback', { [CONTROLLER]: route({ verb: 'Get', prefix: '"callback"', path: '""', metadata: false, classMetadata: '@Public({ reason: PublicReason.AuthHandshake })' }) }],
  ['options behind a constant', { [CONTROLLER]: route({ verb: 'Get', path: '"callback"', before: `const h = ${handshake} as const`, options: 'h' }) }],
  ['a local enum is no identity reason', { [CONTROLLER]: route({ before: "enum LocalReason { SignedWebhook = 'signed-webhook' }", options: '{ reason: LocalReason.SignedWebhook }' }) }],
  ['the last write wins', { [CONTROLLER]: route({ before: `const s = ${signed} as const`, options: '{ ...s, reason: PublicReason.Health }' }) }],
  ['a spec is not judged', { 'src/features/webhooks/payment/transport/http/payment.webhook.spec.ts': route({ path: '"webhook"', options: signed }) }],
  ['a domain method the webhook module declares', {
    [SERVICE]: `${IMPORTS}export class PaymentService { @Public(${signed}) async acceptVerified(): Promise<void> {} acceptNotification(_: unknown): Promise<void> { return Promise.resolve() } }\n`,
    [MODULE]: 'import { PaymentService } from "@modules/domain/payment"\nexport const webhookVerifiers = [PaymentService.prototype.acceptVerified] as const\n',
  }],
];
for (const [name, files] of legal) test(`${SCOPE} accepts: ${name}`, (t) => assert.deepEqual(judge(t, files, SCOPE), []));

const refused: [string, string, string][] = [
  ['signed metadata outside a door', CONTROLLER, route({ options: signed })],
  ['a door file in another slot', 'src/features/api/payment/transport/http/payment.webhook.ts', route({ options: signed })],
  ['signed options behind a constant', CONTROLLER, route({ before: `const o = ${signed} as const`, options: 'o' })],
  ['a computed reason key', CONTROLLER, route({ options: "({ ['reason']: PublicReason.SignedWebhook } as const)" })],
  ['a spread of signed options', CONTROLLER, route({ before: `const s = ${signed} as const`, options: '{ ...s }' })],
  ...['webhook', 'callback', 'events', 'provider/CALLBACK/confirm'].map((path): [string, string, string] => [`a public ${path} route`, CONTROLLER, route({ path: JSON.stringify(path) })]),
  ['controller options with a path list', CONTROLLER, route({ prefix: '{ path: ["events", "payment"] }', path: '""' })],
  ['a POST callback with AuthHandshake', CONTROLLER, route({ path: '"callback"', options: handshake })],
  ...['webhook', 'events', 'provider/webhook/callback'].map((path): [string, string, string] => [`a GET ${path} with AuthHandshake`, CONTROLLER, route({ verb: 'Get', path: JSON.stringify(path), options: handshake })]),
  ['a webhook prefix before a GET callback', CONTROLLER, route({ verb: 'Get', prefix: '"payment/webhook"', path: '"callback"', options: handshake })],
  ['a GET callback with another reason', CONTROLLER, route({ verb: 'Get', path: '"callback"' })],
  ['a GET callback with a local enum', CONTROLLER, route({ verb: 'Get', path: '"callback"', before: "enum LocalReason { AuthHandshake = 'auth-handshake' }", options: '{ reason: LocalReason.AuthHandshake }' })],
  ['a path through a spread constant', CONTROLLER, route({ before: "const provider = 'webhook'; const prefix = { path: provider } as const", prefix: '{ ...prefix }' })],
  ['a concatenated path', CONTROLLER, route({ path: "'web' + 'hook'" })],
  ['a template path', CONTROLLER, route({ before: "const segment = 'events'", path: '`provider/${segment}`' })],
  ['class metadata on a callback prefix', CONTROLLER, route({ classMetadata: '@Public({ reason: PublicReason.Health })', prefix: '"callback"', metadata: false })],
  ['aliased decorators', CONTROLLER, 'import * as Identity from "@modules/domain/identity"\nimport { Controller as Door, Post as Receive } from "@nestjs/common"\n@Door("payment") export class PaymentController {\n  @Identity.Public({ reason: Identity.PublicReason.SignedWebhook }) @Receive() receive(): void {}\n}\n'],
  ['an undeclared domain method', SERVICE, `${IMPORTS}export class PaymentService { @Public(${signed}) async acceptNotification(): Promise<void> {} }\n`],
  ['another file of the webhook slot', 'src/features/webhooks/payment/transport/http/payment.controller.ts', route({ options: signed })],
];
test(`${SCOPE} refuses: signed metadata through a renaming re-export`, (t) => assert.deepEqual(judge(t, {
  'src/modules/platform/open/index.ts': 'export { Public as Open, PublicReason as Why } from "@modules/domain/identity"\n',
  [CONTROLLER]: 'import { Controller, Post } from "@nestjs/common"\nimport { Open, Why } from "@modules/platform/open"\n@Controller("payment") export class PaymentController { @Open({ reason: Why.SignedWebhook }) @Post() receive(): void {} }\n',
}, SCOPE).map((item) => item.path), [CONTROLLER]));
for (const [name, at, code] of refused) {
  test(`${SCOPE} refuses: ${name}`, (t) => assert.deepEqual(judge(t, { [at]: code }, SCOPE).map((item) => item.path), [at]));
}
