// proves: BE_THIRD_PARTY_OWNER
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const DOMAIN = 'src/modules/domain/order';
const MAILER = 'src/modules/integrations/mailer';
const OTHER = 'src/modules/integrations/other';
const DEPENDENCIES = {
  '@sendgrid/mail': '1.0.0', stripe: '1.0.0', googleapis: '1.0.0', '@new-vendor/io-sdk': '1.0.0',
  'class-validator': '1.0.0', rxjs: '1.0.0', '@nestjs/common': '1.0.0', '@nestjs/core': '1.0.0', '@starci/nest-kit': '1.0.0', '@starci/monitor': '1.0.0', typeorm: '1.0.0',
  axios: '1.0.0', bullmq: '1.0.0', dotenv: '1.0.0', '@aws-sdk/client-s3': '1.0.0', jose: '1.0.0',
};
const manifest = (extra: object = {}) => JSON.stringify({ name: 'sdk-owner-fixture', private: true, dependencies: DEPENDENCIES, ...extra });
const uses = (specifier: string, name = 'x') => `import ${name} from "${specifier}"; export { ${name} }\n`;

/** The findings per `path | SDK as named` after one run over the files. */
const judge = (t: Parameters<typeof archFixture>[0], files: FileMap, pkg = manifest()) =>
  findings(runArch(archFixture(t, { files: { '../package.json': pkg, ...files } })), 'BE_THIRD_PARTY_OWNER')
    .map((item) => `${item.path} | ${/multiple integrations/.test(item.message) ? 'multiple' : 'foreign'}`).sort();
const files = (paths: Record<string, string>): { files: FileMap; expected: string[] } => ({ files: paths, expected: Object.keys(paths).map((path) => `${path} | foreign`).sort() });

test('BE_THIRD_PARTY_OWNER: pure libraries, frameworks, internal imports and the infra table pass', (t) => {
  assert.deepEqual(judge(t, {
    [`${DOMAIN}/a.ts`]: 'import { IsString } from "class-validator"; import { map } from "rxjs/operators"; export { IsString, map }\n',
    [`${DOMAIN}/b.ts`]: 'import { defineConfigurableModule } from "@starci/nest-kit"; export { defineConfigurableModule }\n',
    [`${DOMAIN}/c.ts`]: 'import { counter } from "@starci/monitor"; import { JOBS_METRICS } from "@starci/monitor/jobs"; export { counter, JOBS_METRICS }\n',
    [`${DOMAIN}/d.ts`]: 'import { Injectable } from "@nestjs/common"; import type { EntityManager } from "typeorm"; export { Injectable }; export type { EntityManager }\n',
    [`${DOMAIN}/e.ts`]: 'import type { Mail } from "@modules/integrations/mailer"; import { helper } from "./order.policy"; export { helper }; export type { Mail }\n',
    [`${DOMAIN}/f.ts`]: 'import { randomUUID } from "node:crypto"; export { randomUUID }\n',
    'apps/core/src/main.ts': 'import { NestFactory } from "@nestjs/core"; export { NestFactory }\n',
    [`${DOMAIN}/g.ts`]: 'import axios from "axios"; import "dotenv/config"; import { Queue } from "bullmq"; export { axios, Queue }\n',
  }), []);
});

test('BE_THIRD_PARTY_OWNER: a declared SDK outside an integration is refused, in every form of reference', (t) => {
  const refused = files({
    [`${DOMAIN}/a.ts`]: uses('@sendgrid/mail'),
    [`${DOMAIN}/b.ts`]: uses('stripe'),
    [`${DOMAIN}/c.ts`]: 'import { google } from "googleapis"; export { google }\n',
    [`${DOMAIN}/d.ts`]: 'export const load = () => import("stripe/lib/resources")\n',
    [`${DOMAIN}/e.ts`]: 'const sdk = require("@new-vendor/io-sdk/client"); export { sdk }\n',
    [`${DOMAIN}/f.ts`]: 'import sdk = require("googleapis"); export { sdk }\n',
    [`${DOMAIN}/g.ts`]: 'export * from "stripe"\n',
    [`${DOMAIN}/h.ts`]: 'import type { Client } from "@new-vendor/io-sdk"; export type { Client }\n',
    'src/features/api/order/application/send.handler.ts': 'export { default as mail } from "@sendgrid/mail"\n',
    'src/modules/platform/http/http.client.ts': uses('stripe'),
    [`${DOMAIN}/order.service.spec.ts`]: uses('stripe'),
    'apps/core/src/main.ts': uses('@new-vendor/io-sdk'),
  });
  assert.deepEqual(judge(t, refused.files), refused.expected);
});

test('BE_THIRD_PARTY_OWNER: @starci/vendor-crypto is imported by a domain module and by each provider that owes the format', (t) => {
  const pkg = manifest({ dependencies: { ...DEPENDENCIES, '@starci/vendor-crypto': '0.1.0' } });
  const code = 'import { vendorCrypto } from "@starci/vendor-crypto"; export { vendorCrypto }\n';
  assert.deepEqual(judge(t, {
    [`${MAILER}/mailer.client.ts`]: code,
    [`${OTHER}/other.client.ts`]: code,
    [`${DOMAIN}/simulator.service.ts`]: code,
  }, pkg), []);
});

test('BE_THIRD_PARTY_OWNER: socket.io-client is a test library, and a source file importing it is refused', (t) => {
  const pkg = manifest({ dependencies: { ...DEPENDENCIES, 'socket.io-client': '1.0.0' } });
  const code = 'import { io } from "socket.io-client"; export { io }\n';
  assert.deepEqual(judge(t, {
    'src/features/realtime/orders/transport/websocket/orders.gateway.spec.ts': code,
    [`${DOMAIN}/order.service.spec.ts`]: code,
    [`${DOMAIN}/order.service.ts`]: code,
  }, pkg), [`${DOMAIN}/order.service.ts | foreign`]);
});

test('BE_THIRD_PARTY_OWNER: one provider uses its SDK in many files, specs included; a second provider is refused', (t) => {
  const mail = {
    [`${MAILER}/mailer.client.ts`]: uses('@sendgrid/mail'),
    [`${MAILER}/mail.model.ts`]: 'export type { SendMailOptions } from "@sendgrid/mail/lib/mail"\n',
    [`${MAILER}/mailer.client.spec.ts`]: 'import type { SendMailOptions } from "@sendgrid/mail/lib/mail"; export type { SendMailOptions }\n',
    'src/modules/integrations/object-storage/object-storage.client.ts': 'import { S3Client } from "@aws-sdk/client-s3"; import { createLocalJWKSet } from "jose"; export { S3Client, createLocalJWKSet }\n',
  };
  assert.deepEqual(judge(t, mail), []);
  assert.deepEqual(judge(t, { ...mail, [`${OTHER}/other.client.ts`]: uses('@sendgrid/mail') }),
    [`${MAILER}/mail.model.ts | multiple`, `${MAILER}/mailer.client.spec.ts | multiple`, `${MAILER}/mailer.client.ts | multiple`, `${OTHER}/other.client.ts | multiple`]);
});

test('BE_THIRD_PARTY_OWNER: dynamic imports, require, re-exports and npm aliases share one SDK identity', (t) => {
  const pkg = manifest({ optionalDependencies: { 'stripe-alias': 'npm:stripe@1.0.0' } });
  const legal = {
    [`${MAILER}/mailer.client.ts`]: 'export const open = () => import(`stripe/lib/resources`)\n',
    'src/modules/integrations/google/google.client.ts': 'const sdk = require("googleapis"); export { sdk }\n',
    'src/modules/integrations/new/new.client.ts': 'export * from "@new-vendor/io-sdk"\n',
  };
  assert.deepEqual(judge(t, legal, pkg), []);
  for (const [specifier, first] of [['stripe-alias', `${MAILER}/mailer.client.ts`], ['googleapis', 'src/modules/integrations/google/google.client.ts'], ['@new-vendor/io-sdk/client', 'src/modules/integrations/new/new.client.ts']] as const) {
    assert.deepEqual(judge(t, { ...legal, [`${OTHER}/other.client.ts`]: uses(specifier) }, pkg), [`${first} | multiple`, `${OTHER}/other.client.ts | multiple`].sort(), specifier);
  }
});

test('BE_THIRD_PARTY_OWNER: optional, peer and dev SDKs have an owner; local packages are internal', (t) => {
  const pkg = manifest({
    optionalDependencies: { 'optional-sdk': '1.0.0' }, peerDependencies: { 'peer-sdk': '1.0.0' },
    devDependencies: { 'dev-sdk': '1.0.0', '@starci/jest-preset': '1.0.0', '@testcontainers/postgresql': '1.0.0' },
    dependencies: { '@fixture/core': 'workspace:*', 'local-domain': 'file:./core' },
  });
  const legal = {
    '../core/package.json': JSON.stringify({ name: 'local-domain', private: true }),
    [`${DOMAIN}/a.ts`]: 'import core from "@fixture/core"; import local from "local-domain"; export { core, local }\n',
    [`${DOMAIN}/order.service.spec.ts`]: 'import { mock } from "@starci/jest-preset"; export { mock }\n',
    'src/tests/world/use-test-world.ts': 'import { PostgreSqlContainer } from "@testcontainers/postgresql"; export { PostgreSqlContainer }\n',
  };
  const refused = files({
    [`${DOMAIN}/b.ts`]: uses('optional-sdk'), [`${DOMAIN}/c.ts`]: uses('peer-sdk'), [`${DOMAIN}/d.ts`]: uses('dev-sdk'),
    [`${DOMAIN}/e.service.spec.ts`]: uses('dev-sdk'), [`${DOMAIN}/f.ts`]: 'import { PostgreSqlContainer } from "@testcontainers/postgresql"; export { PostgreSqlContainer }\n',
  });
  assert.deepEqual(judge(t, { ...legal, ...refused.files }, pkg), refused.expected);
});

test('BE_THIRD_PARTY_OWNER: an app-owned workspace package is first-party; a name no workspace owns stays third-party', (t) => {
  const own = {
    '../packages/sdk/package.json': JSON.stringify({ name: '@fixture/sdk', version: '0.1.0', private: true }),
    '../packages/module-loyalty/package.json': JSON.stringify({ name: '@fixture/module-loyalty', version: '0.1.0', private: true }),
  };
  const withWorkspaces = (workspaces: string[]) => manifest({ workspaces, dependencies: { ...DEPENDENCIES, '@fixture/sdk': '*', '@fixture/module-loyalty': '0.1.0' } });
  assert.deepEqual(judge(t, {
    ...own,
    [`${DOMAIN}/a.ts`]: 'import { node } from "@fixture/sdk/node"; import { loyalty } from "@fixture/module-loyalty/template"; export { node, loyalty }\n',
    'apps/core/src/main.ts': 'import { sdk } from "@fixture/sdk"; export { sdk }\n',
    [`${DOMAIN}/b.ts`]: uses('stripe'),
  }, withWorkspaces(['fe/apps/*', 'packages/*'])), [`${DOMAIN}/b.ts | foreign`]);
  assert.deepEqual(judge(t, {
    ...own,
    [`${DOMAIN}/a.ts`]: 'import { sdk } from "@fixture/sdk"; export { sdk }\n',
    [`${DOMAIN}/b.ts`]: 'import { loyalty } from "@fixture/module-loyalty"; export { loyalty }\n',
  }, withWorkspaces(['packages/sdk'])), [`${DOMAIN}/b.ts | foreign`]);
});
