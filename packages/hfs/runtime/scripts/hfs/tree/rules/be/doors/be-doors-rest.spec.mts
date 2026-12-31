import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { DOOR_REST_RULES } from './be-doors-rest.mjs';

const http = 'src/features/api/orders/transport/http/orders.controller.ts';
const sse = 'src/features/realtime/orders/transport/sse/orders.controller.ts';
const base = {
  'src/modules/domain/identity/index.ts': "export enum PublicReason { Health = 'h', PodBearer = 'p', PublicAsset = 'a', Other = 'o' }\nexport const Public = (_: unknown): any => () => undefined;\nexport const Credential = (_: unknown): any => () => undefined;\nimport type { CanActivate } from '@nestjs/common';\nexport class CredentialGuard implements CanActivate {}\n",
  'src/modules/platform/operations/index.ts': 'export const defineOperations = <T,>(rows: T): T => rows;\nexport type OperationRequest<T> = T;\nexport type OperationReply<T> = T;\n',
  'src/features/api/orders/contracts.ts': "import { defineOperations } from '@modules/platform/operations';\nexport const table = defineOperations({ a: 1 });\n",
};
const HEAD = `import { Body, Controller, Get, Headers, Post, Redirect, Sse, StreamableFile, UseInterceptors } from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { CommandBus } from '@nestjs/cqrs';
import { Credential, Public, PublicReason } from '@modules/domain/identity';
import { OperationReply, OperationRequest } from '@modules/platform/operations';
import { table } from '../../contracts';
`;

test('a reason at the route, or a declared table', (t) => {
  assert.deepEqual(said(judged(t, DOOR_REST_RULES, { files: {
    ...base,
    [http]: `${HEAD}@Controller() export class C {
  @Redirect('/') @Get() a() {}
  @Public({ reason: PublicReason.Health }) @Get() b() {}
  @Public({ reason: PublicReason.PodBearer }) @Get() c(@Headers('authorization') t: string) {}
  @Public({ reason: PublicReason.PublicAsset }) @Get() d() {}
  @Credential({ kind: 'key' }) @Get() e() {}
  @UseInterceptors(FileInterceptor('f')) @Post() f() {}
  @Get() g(): Promise<StreamableFile> { throw 1; }
  @Post() h(@Body() body: OperationRequest<typeof table>): Promise<OperationReply<typeof table>> { throw 1; }
}
`,
    [sse]: `${HEAD.replace("'../../contracts'", "'../../../../api/orders/contracts'")}@Controller() export class S {\n  @Sse() a() {}\n}\n`,
  } })), []);
});

test('a plain route is told twice where it stands in a door, once elsewhere', (t) => {
  assert.deepEqual(said(judged(t, DOOR_REST_RULES, { files: {
    ...base,
    [http]: `${HEAD}@Controller() export class C {
  @Get() a() {}
  @Public({ reason: PublicReason.PodBearer }) @Get() b() {}
}
@Public({ reason: PublicReason.PublicAsset })
@Controller() export class D {
  constructor(readonly bus: CommandBus) {}
  @Get() c() {}
}
`,
    'src/modules/platform/a/a.controller.ts': `${HEAD}@Controller() export class P {\n  @Sse() a() {}\n}\n`,
  } })), [
    `BE_REST_DOOR_EVIDENCE ${http}:8`, `BE_REST_DOOR_EVIDENCE ${http}:9`, `BE_REST_DOOR_EVIDENCE ${http}:14`, 'BE_REST_DOOR_EVIDENCE src/modules/platform/a/a.controller.ts:8',
    `BE_REST_ROUTE_UNDECLARED ${http}:8`, `BE_REST_ROUTE_UNDECLARED ${http}:9`, `BE_REST_ROUTE_UNDECLARED ${http}:14`,
  ].sort());
});
