import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { DOOR_IMPORT_RULES } from './be-doors-imports.mjs';

const lib = 'src/modules/platform/a';
const api = 'src/features/api/orders';

test('the table of names and modules', (t) => {
  const e2e = 'src/tests/e2e/orders/pay.e2e-spec.ts';
  assert.deepEqual(said(judged(t, DOOR_IMPORT_RULES, { files: {
    [`${lib}/jwt.ts`]: "import { jwtVerify, SignJWT } from 'jose';\n",
    [`${lib}/log.ts`]: "import { Logger, Injectable } from '@nestjs/common';\n",
    [e2e]: "import OpenAI from 'openai';\nimport { CommandBus } from '@nestjs/cqrs';\n",
    [`${lib}/run.ts`]: "import { Command } from 'nest-commander';\nimport yargs from 'yargs';\n",
    [`${lib}/up.ts`]: "import multer from 'multer';\nimport { UploadedFile, FileInterceptor } from '@nestjs/common';\n",
    [`${lib}/bus.ts`]: "import { OnEvent } from '@nestjs/event-emitter';\nimport { EventBus } from '@nestjs/cqrs';\n",
    [`${lib}/ai.ts`]: "import { AzureChatOpenAI, ChatOpenAI } from '@langchain/openai';\nimport * as openai from '@langchain/openai';\nexport const a = new openai.OpenAI();\n",
  } })), [
    `BE_AI_GATEWAY_CLIENT ${lib}/ai.ts:1`, `BE_AI_GATEWAY_CLIENT ${lib}/ai.ts:2`, `BE_AUTH_JWT_OWN_JWKS ${lib}/jwt.ts:1`, `BE_CLI_OWNER ${lib}/run.ts:1`, `BE_CLI_OWNER ${lib}/run.ts:2`,
    `BE_CQRS_SHAPE ${lib}/bus.ts:1`, `BE_CQRS_SHAPE ${lib}/bus.ts:2`, `BE_LOGGER_REQUIRED ${lib}/log.ts:1`, `BE_SPEC_QUALITY ${e2e}:1`, `BE_SPEC_QUALITY ${e2e}:2`,
    `BE_UPLOAD_BUFFERED ${lib}/up.ts:1`, `BE_UPLOAD_BUFFERED ${lib}/up.ts:2`,
  ].sort());
});

test('the same names where they belong', (t) => {
  assert.deepEqual(said(judged(t, DOOR_IMPORT_RULES, { files: {
    [`${lib}/jwt.ts`]: "import { SignJWT } from 'jose';\nimport { Injectable } from '@nestjs/common';\nimport { ChatOpenAI, type ClientOptions } from '@langchain/openai';\n",
    'src/modules/platform/logging/a.ts': "import { Logger } from '@nestjs/common';\nexport class A extends Logger {}\nexport const b = new Logger();\n",
    'src/features/cli/db/db.cli.ts': "import { Command } from 'nest-commander';\n",
    'src/tests/e2e/orders/pay.e2e-spec.ts': "import type { CommandBus } from '@nestjs/common';\n",
  } })), []);
});

test('where an import leads, and the bases nobody stands on', (t) => {
  const client = 'src/features/client-cli/admin/users/users.module.ts';
  const e2e = 'src/tests/e2e/orders/pay.e2e-spec.ts';
  const spec = 'src/tests/integration/orders/x.integration-spec.ts';
  assert.deepEqual(said(judged(t, DOOR_IMPORT_RULES, { files: {
    [`${api}/application/pay.handler.ts`]: 'export class PayHandler {}\n',
    'src/modules/domain/orders/a.ts': "import { PayHandler } from '@features/api/orders/application/pay.handler';\n",
    'src/modules/domain/orders/index.ts': 'export const x = 1;\n',
    'src/features/cli/db/db.cli.ts': 'export class DbCli {}\n',
    [client]: "import { x } from '@modules/domain/orders';\nimport pg from 'pg';\n",
    [e2e]: "import { PayHandler } from '@features/api/orders/application/pay.handler';\n",
    [spec]: "import { DataSource } from 'typeorm';\nimport { GenericContainer } from 'testcontainers';\nimport { DbCli } from '../../../features/cli/db/db.cli';\n",
    [`${lib}/own.ts`]: "import { ConsoleLogger as Base } from '@nestjs/common';\nimport { Subject } from 'rxjs';\nexport class Own extends Base {}\nexport class Bus extends Subject {}\nexport const bus = new Subject();\n",
  } })), [
    `BE_CLI_CLIENT_BOUNDARY ${client}:1`, `BE_CLI_CLIENT_BOUNDARY ${client}:2`,
    `BE_CQRS_SHAPE ${lib}/own.ts:4`, `BE_CQRS_SHAPE ${lib}/own.ts:5`,
    `BE_LOGGER_REQUIRED ${lib}/own.ts:1`, `BE_LOGGER_REQUIRED ${lib}/own.ts:3`, `BE_SPEC_QUALITY ${e2e}:1`,
    `BE_TEST_TOPOLOGY ${spec}:1`, `BE_TEST_TOPOLOGY ${spec}:2`, `BE_TEST_TOPOLOGY ${spec}:3`,
    `BE_TRANSPORT_SHAPE src/modules/domain/orders/a.ts:1`,
  ].sort());
});
