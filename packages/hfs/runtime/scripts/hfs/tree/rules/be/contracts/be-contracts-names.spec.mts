import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { SOURCE_NAME_RULES } from './be-contracts-names.mjs';

const FEATURE = 'src/features/api/orders';
const DIR = 'src/modules/domain/orders';
const lines = (findings: ReturnType<typeof judged>): string[] => findings.map(item => `${(item.path ?? '').split('/').at(-1)}:${item.line} ${item.message}`).sort();

test('the names rule leaves the layers of a feature and its schemas to the rules of the place', (t) => {
  assert.deepEqual(said(judged(t, SOURCE_NAME_RULES, { files: {
    [`${FEATURE}/application/pay.command.ts`]: 'export class PayCommand {}\n',
    [`${FEATURE}/transport/graphql/pay.resolver.ts`]: 'export class PayResolver {}\n',
    [`${FEATURE}/index.ts`]: 'export {};\n',
    [`${DIR}/order.entity.ts`]: "import { Entity } from 'typeorm';\n@Entity()\nexport class OrderEntity {}\n",
  } })), []);
  assert.deepEqual(said(judged(t, SOURCE_NAME_RULES, { files: {
    [`${FEATURE}/pay.command.ts`]: 'export class PayCommand {}\n',
    [`${FEATURE}/application/pay.resolver.ts`]: 'export class PayResolver {}\n',
    [`${FEATURE}/application/transport/x/pay.ts`]: 'export {};\n',
    [`${FEATURE}/transport/pay.query.ts`]: 'export class PayQuery {}\n',
    [`${FEATURE}/migrations/1700000000-Init.ts`]: 'export class Init {}\n',
    [`${FEATURE}/application/pay.entity.ts`]: "import { Entity, EntitySchema } from 'typeorm';\n@Entity()\nexport class PayEntity {}\nexport const table = [new EntitySchema({})];\n",
  } })), [
  ]);
  // a role in the wrong layer is BE_FEATURE_SHAPE's line, an entity or a schema BE_SCHEMA_OWNER's: the names rule says nothing of the place
});

test('a file name, a class, a class value, an enum and an object contract say the role', (t) => {
  const port = { [`${DIR}/clock.port.ts`]: 'export interface Clock {}\n' };
  assert.deepEqual(said(judged(t, SOURCE_NAME_RULES, { files: {
    ...port,
    [`${DIR}/pay.service.ts`]: "import { Clock } from './clock.port';\nexport class PayService {}\nexport class SystemClock implements Clock {}\nclass Helper {}\nexport const OtherService = class InnerService {};\nexport const count = 1;\n",
    [`${DIR}/state.enum.ts`]: "export enum State { Open = 'open' }\n",
    [`${DIR}/pay.input.ts`]: 'export interface PayInput { id: string }\nexport type Id = string;\n',
    [`${DIR}/pay.rows.ts`]: 'export interface IThing {}\n@Sealed()\nclass Thing {}\n',
  } })), []);
  assert.deepEqual(lines(judged(t, SOURCE_NAME_RULES, { files: {
    [`${DIR}/Pay_Now.service.ts`]: 'export class PayNowService {}\n',
    [`${DIR}/pay.service.ts`]: 'export class Payer {}\nclass Inner {}\nexport const Alias = Inner;\nexport const Made = class {};\n',
    [`${DIR}/state.ts`]: "export const enum State { Open = 'open' }\nexport enum state { open = 'open', Shut = 2 }\n",
    [`${DIR}/pay.input.ts`]: 'export interface Payment {}\nexport type Refund = Partial<Payment> | null;\n',
  } })), [
    'pay.input.ts:1 Public object contract Payment in a input source file must end in Input.',
    'pay.input.ts:2 Public object contract Refund in a input source file must end in Input.',
    'pay.service.ts:1 Exported class Payer must end in Service for a service source file, or in the name of the port it implements.',
    'pay.service.ts:3 Exported class value Alias must end in Service for a service source file.',
    'pay.service.ts:4 Exported class value Made must end in Service for a service source file.',
    'state.ts:1 Enums must be non-const declarations with PascalCase names.',
    'state.ts:2 Enum members must use PascalCase names with explicit static string values.',
    'state.ts:2 Enum members must use PascalCase names with explicit static string values.',
    'state.ts:2 Enums must be non-const declarations with PascalCase names.',
  ]);
});

test('GraphQL fields are camelCase and their methods, arguments are `input`, and DTOs stand under transport/graphql', (t) => {
  const head = "import { Args, ObjectType, Query, Mutation, Subscription } from '@nestjs/graphql';\n";
  assert.deepEqual(said(judged(t, SOURCE_NAME_RULES, { files: {
    [`${FEATURE}/transport/graphql/pay.type.ts`]: `${head}@ObjectType()\nexport class PayType {}\n`,
    [`${FEATURE}/transport/graphql/pay.resolver.ts`]: `${head}export class PayResolver {\n  @Query(() => String, { name: 'order' }) order(@Args('input') a: string) {}\n  @Mutation(() => String, { name: dynamic }) Pay() {}\n}\n`,
  } })), []);
  assert.deepEqual(lines(judged(t, SOURCE_NAME_RULES, { files: {
    [`${DIR}/pay.type.ts`]: `${head}@ObjectType()\nexport class PayType {}\n`,
    [`${FEATURE}/transport/graphql/pay.resolver.ts`]: `${head}export class PayResolver {\n  @Query(() => String, { name: 'Order' }) order(@Args('data') a: string) {}\n  @Mutation(() => String) Pay() {}\n}\n`,
    'src/features/cli/seed/seed.resolver.ts': `${head}export class SeedResolver {\n  @Subscription(() => String) Watch() {}\n  @Query(() => String) Load() {}\n}\n`,
  } })), [
    'pay.resolver.ts:3 GraphQL @Query field name Order must equal its method name order.',
    'pay.resolver.ts:3 GraphQL field name Order must be camelCase.',
    'pay.resolver.ts:3 GraphQL request arguments use the literal name input.',
    'pay.resolver.ts:4 GraphQL field name Pay must be camelCase.',
    'pay.type.ts:3 GraphQL DTO classes belong under a feature transport/graphql/ boundary.',
    'seed.resolver.ts:3 GraphQL field name Watch must be camelCase.',
  ]);
});
