import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { DOOR_DECORATOR_RULES } from './be-doors-decorators.mjs';

const http = 'src/features/api/orders/transport/http';
const identity = {
  'src/modules/domain/identity/index.ts': "export enum PublicReason { Health = 'health' }\nexport const Public = (_: unknown): any => () => undefined;\n",
};
const HEAD = "import { Controller, Module, UseGuards as Guards } from '@nestjs/common';\nimport { CommandBus } from '@nestjs/cqrs';\nimport { Public, PublicReason } from '@modules/domain/identity';\n";

test('a controller, its guards, what it is given and why it is public', (t) => {
  assert.deepEqual(said(judged(t, DOOR_DECORATOR_RULES, { files: {
    ...identity,
    [`${http}/a.controller.ts`]: `${HEAD}const REASON = PublicReason.Health;\n@Controller('a') export class A {\n  constructor(private readonly bus: CommandBus) {}\n  @Public({ reason: REASON }) a() {}\n  @Public({ reason: PublicReason.Health }) b() {}\n  @Public({ reason: Elsewhere.Health }) c() {}\n  @Public(makeOptions()) d() {}\n}\n@Module({}) export class M { constructor(readonly other: Other) {} }\n`,
  } })), []);
  assert.deepEqual(said(judged(t, DOOR_DECORATOR_RULES, { files: {
    ...identity,
    'src/modules/domain/orders/a.ts': `${HEAD}@Controller('a') export class A {}\n`,
    [`${http}/a.controller.ts`]: `${HEAD}enum Local { Health }\n@Guards(Some)\nexport class A {\n  constructor(private readonly service: Service) {}\n  @Public() a() {}\n  @Public({ reason: Local.Health }) b() {}\n}\n`,
  } })), [
    `BE_DEFAULT_DENY ${http}/a.controller.ts:5`, `BE_DEFAULT_DENY ${http}/a.controller.ts:8`, `BE_DEFAULT_DENY ${http}/a.controller.ts:9`,
    `BE_TRANSPORT_SHAPE ${http}/a.controller.ts:7`, `BE_TRANSPORT_SHAPE src/modules/domain/orders/a.ts:4`,
  ].sort());
});

test('no free-form JSON at a door', (t) => {
  const dto = 'src/features/api/orders/transport/graphql/dto/a.input.ts';
  assert.deepEqual(said(judged(t, DOOR_DECORATOR_RULES, { files: {
    [dto]: "import { Int } from '@nestjs/graphql';\nexport class A {\n  @Field(() => Int) a: number;\n}\n",
    'src/modules/platform/a/a.ts': "import JSON from 'graphql-type-json';\n",
  } })), []);
  assert.deepEqual(said(judged(t, DOOR_DECORATOR_RULES, { files: {
    'src/modules/platform/graphql/json.ts': "export { default as Loose } from 'graphql-type-json';\n",
    [dto]: "import GraphQLJSON from 'graphql-type-json';\nimport { Loose } from '@modules/platform/graphql/json';\nexport class A {\n  @Field(() => GraphQLJSON)\n  a: unknown;\n  b: typeof GraphQLJSON;\n}\n",
  } })), [`BE_DOOR_UNTYPED ${dto}:1`, `BE_DOOR_UNTYPED ${dto}:2`]);
});

test('a server-sent event stream is opened only by the sse door of a realtime channel', (t) => {
  const door = 'src/features/realtime/room/transport/sse/room.controller.ts';
  const refused = {
    'src/features/api/orders/transport/http/orders.controller.ts': "import { Sse } from '@nestjs/common';\nexport class C { @Sse('stream') s() {} }\n",
    'src/features/api/orders/transport/http/export.controller.ts': "export const open = (res: any) => res.setHeader('Content-Type', 'text/event-stream');\n",
    'src/modules/platform/realtime/hub.service.ts': "export const open = (reply: any) => reply.type('text/event-stream');\n",
  };
  const found = said(judged(t, DOOR_DECORATOR_RULES, { files: refused }));
  assert.deepEqual(found.map((line) => line.split(':')[0]).sort(), Object.keys(refused).map((file) => `BE_TRANSPORT_SHAPE ${file}`).sort());
  assert.deepEqual(said(judged(t, DOOR_DECORATOR_RULES, { files: {
    [door]: "import { Controller, Sse } from '@nestjs/common';\n@Controller() export class C { @Sse() s() {} }\n",
    'src/features/api/orders/transport/http/notes.controller.ts': '// use @Sse( in realtime\n/** Sets Content-Type: text/event-stream there. */\nexport class N {}\n',
    'src/features/api/orders/transport/http/client.ts': "export const headers = { Accept: 'text/event-stream' };\n",
  } })), []);
});

test('a stand-in door of a spec is no door of the app; the same code in a source file is refused', (t) => {
  const standIn = "import { Controller, Sse, UseGuards } from '@nestjs/common';\nimport { Public } from '@modules/domain/identity';\n@Controller() export class C {\n  constructor(readonly service: Service) {}\n  @Sse() @Public() @UseGuards(Some) s() {}\n}\n";
  const specs = ['src/modules/domain/orders/a.interceptor.spec.ts', 'src/modules/domain/orders/a.guard.int-spec.ts', 'src/tests/e2e/a.e2e-spec.ts', `${http}/a.controller.spec.ts`];
  assert.deepEqual(said(judged(t, DOOR_DECORATOR_RULES, { files: { ...identity, ...Object.fromEntries(specs.map((file) => [file, standIn])) } })), []);
  const source = 'src/modules/domain/orders/a.interceptor.ts';
  assert.deepEqual(said(judged(t, DOOR_DECORATOR_RULES, { files: { ...identity, [source]: standIn } })), [
    `BE_DEFAULT_DENY ${source}:5`, `BE_DEFAULT_DENY ${source}:5`, `BE_TRANSPORT_SHAPE ${source}:3`, `BE_TRANSPORT_SHAPE ${source}:5`,
  ]);
});
