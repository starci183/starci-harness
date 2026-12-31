import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { DOOR_CLASS_RULES } from './be-doors-classes.mjs';

const app = 'src/features/api/orders/application';
const CQRS = "import { Command, CommandHandler } from '@nestjs/cqrs';\n";
const platform = {
  'src/modules/platform/logging/index.ts': 'export abstract class Logger {}\n',
  'src/modules/platform/realtime/index.ts': 'export class RealtimeHub {}\n',
  'src/modules/platform/cqrs/index.ts': 'export class Principal {}\n',
  'src/modules/domain/orders/orders.service.ts': "import type { Observable } from 'rxjs';\nimport { Base } from './base';\nexport class OrdersService extends Base {\n  watch(): Observable<string> { throw 1; }\n  private write(): void {}\n}\n",
  'src/modules/domain/orders/base.ts': "import type { Observable } from 'rxjs';\nexport class Base { later(): Promise<Observable<string>> { throw 1; } }\n",
  'src/modules/domain/orders/write.service.ts': 'export class WriteService { write(): void {} }\n',
};

test('a handler, its message and no use case', (t) => {
  assert.deepEqual(said(judged(t, DOOR_CLASS_RULES, { files: {
    ...platform,
    [`${app}/pay.command.ts`]: `${CQRS}export class PayCommand extends Command<string> { constructor(readonly params: P) { super(); } }\n`,
    [`${app}/pay.handler.ts`]: `${CQRS}import { Logger } from '@modules/platform/logging';\nimport { OrdersService } from '@modules/domain/orders/orders.service';\n@CommandHandler(X) export class PayHandler { constructor(readonly orders: OrdersService, readonly logger: Logger) {} }\n`,
  } })), []);
  assert.deepEqual(said(judged(t, DOOR_CLASS_RULES, { files: {
    ...platform,
    [`${app}/pay.command.ts`]: `${CQRS}export class PayCommand extends Command {\n  private readonly id = 1;\n  constructor(private params: P) { super(); }\n}\n`,
    [`${app}/base.ts`]: `${CQRS}export class Mid extends Command<string> {}\n`,
    [`${app}/get.command.ts`]: "import { Mid } from './base';\nexport class GetCommand extends Mid {}\n",
    [`${app}/pay.handler.ts`]: `${CQRS}@CommandHandler(X) export class PayHandler {\n  constructor(readonly bus: Bus) {}\n}\n`,
    [`${app}/pay.use-case.ts`]: 'export class PayUseCase {}\n',
  } })), [
    `BE_CQRS_SHAPE ${app}/get.command.ts:2`, `BE_CQRS_SHAPE ${app}/get.command.ts:2`,
    `BE_CQRS_SHAPE ${app}/pay.command.ts:2`, `BE_CQRS_SHAPE ${app}/pay.command.ts:3`, `BE_CQRS_SHAPE ${app}/pay.command.ts:4`,
    `BE_CQRS_SHAPE ${app}/pay.handler.ts:3`, `BE_CQRS_SHAPE ${app}/pay.use-case.ts:1`, `BE_CQRS_SHAPE ${app}/pay.use-case.ts:1`,
  ].sort());
});

test('where a command sits', (t) => {
  const head = "import { Command, CommandRunner, SubCommand } from 'nest-commander';\n";
  const cli = 'src/features/cli/db';
  assert.deepEqual(said(judged(t, DOOR_CLASS_RULES, { files: {
    [`${cli}/db.cli.ts`]: `${head}@Command({}) export class Db {}\n`,
    [`${cli}/subs/seed.cli.ts`]: `${head}@SubCommand({}) export class Seed extends CommandRunner {}\n`,
  } })), []);
  assert.deepEqual(said(judged(t, DOOR_CLASS_RULES, { files: {
    'src/modules/platform/a/a.ts': `${head}@Command({}) export class A {}\n`,
    [`${cli}/db.cli.ts`]: `${head}@SubCommand({}) export class Db {}\n`,
    [`${cli}/subs/seed.cli.ts`]: `${head}@SubCommand({}) export class Seed {}\n@SubCommand({}) export class Two {}\n`,
  } })), [
    `BE_CLI_COMMAND_SHAPE ${cli}/db.cli.ts:2`, `BE_CLI_COMMAND_SHAPE ${cli}/subs/seed.cli.ts:2`, `BE_CLI_COMMAND_SHAPE ${cli}/subs/seed.cli.ts:3`,
    'BE_CLI_COMMAND_SHAPE src/modules/platform/a/a.ts:2',
  ].sort());
});

test('a realtime door: its role, what it is given, what that may do', (t) => {
  const sse = 'src/features/realtime/orders/transport/sse/orders.controller.ts';
  const socket = 'src/features/realtime/orders/transport/websocket/orders.gateway.ts';
  const sub = 'src/features/realtime/orders/transport/graphql/orders.subscription.ts';
  const head = "import { Controller, Get, Sse } from '@nestjs/common';\nimport { WebSocketGateway, WebSocketServer, SubscribeMessage } from '@nestjs/websockets';\nimport { Resolver, Query } from '@nestjs/graphql';\nimport { RealtimeHub } from '@modules/platform/realtime';\nimport { Principal } from '@modules/platform/cqrs';\nimport { OrdersService } from '@modules/domain/orders/orders.service';\nimport { WriteService } from '@modules/domain/orders/write.service';\n";
  assert.deepEqual(said(judged(t, DOOR_CLASS_RULES, { files: {
    ...platform,
    [sse]: `${head}@Controller() export class C {\n  constructor(readonly hub: RealtimeHub, readonly orders: OrdersService) {}\n  @Sse() watch() {}\n}\n`,
    [socket]: `${head}@WebSocketGateway() export class G {\n  @WebSocketServer() server: unknown;\n  open(who: Principal) {}\n}\n`,
  } })), []);
  assert.deepEqual(said(judged(t, DOOR_CLASS_RULES, { files: {
    ...platform,
    [sse]: `${head}@Controller() export class C {\n  constructor(readonly a: OrdersService, readonly b: OrdersService, readonly w: WriteService) {}\n  @Sse() a1() {}\n  @Sse() a2() {}\n  @Get() g() {}\n}\n`,
    [socket]: `${head}@WebSocketGateway() export class G {}\n`,
    [sub]: 'export class S {}\n',
  } })), [
    `BE_REALTIME_SHAPE ${sse}:8`, `BE_REALTIME_SHAPE ${sse}:12`, `BE_REALTIME_SHAPE ${sub}:1`, `BE_REALTIME_SHAPE ${socket}:8`,
    `BE_REALTIME_WRITES ${sse}:9`, `BE_REALTIME_WRITES ${sse}:9`,
  ].sort());
});
