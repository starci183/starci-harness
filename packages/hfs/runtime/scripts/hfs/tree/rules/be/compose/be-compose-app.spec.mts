import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { COMPOSE_APP_RULES } from './be-compose-app.mjs';

const ROOT = 'apps/core/src/app.module.ts';
const HEALTH = 'src/features/api/system-health/transport/http';
const SECURITY = 'src/modules/platform/http-security';
const IDENTITY = 'src/modules/domain/identity';
const ERRORS = 'src/modules/platform/errors';
const HEAD = `import { APP_GUARD, APP_FILTER } from '@nestjs/core';
import { Module } from '@nestjs/common';
import { RateLimitGuard, OriginGuard } from '@modules/platform/http-security/guards';
import { CredentialGuard, AuthGuard } from '@modules/domain/identity/guards';
import { ErrorsFilter } from '@modules/platform/errors/errors.filter';
import { HealthModule } from '@features/api/system-health/transport/http/health.module';
`;
const guard = (name: string) => `{ provide: APP_GUARD, useClass: ${name} },`;
const app = (providers: readonly string[]) => `${HEAD}@Module({}) export class AppModule { static register() { return { module: AppModule, imports: [HealthModule], providers: [
${providers.join('\n')}
] }; } }
`;
const FILTER = '{ provide: APP_FILTER, useClass: ErrorsFilter },';
const ORDER = [guard('RateLimitGuard'), guard('OriginGuard'), guard('CredentialGuard'), guard('AuthGuard')];
const SOUND: FileMap = {
  [`${SECURITY}/guards.ts`]: 'export class RateLimitGuard {}\nexport class OriginGuard {}\n',
  [`${IDENTITY}/guards.ts`]: 'export class CredentialGuard {}\nexport class AuthGuard {}\n',
  [`${ERRORS}/errors.filter.ts`]: 'export class ErrorsFilter {}\nexport const formatError = (error: unknown) => error;\n',
  [`${HEALTH}/health.controller.ts`]: "import { Controller, Get } from '@nestjs/common';\n@Controller('health') export class HealthController { @Get('live') live() {} @Get(['ready', 'readyz']) ready() {} }\n",
  [`${HEALTH}/health.module.ts`]: "import { Module } from '@nestjs/common';\nimport { HealthController } from './health.controller';\n@Module({ controllers: [HealthController] }) export class HealthModule {}\n",
  [ROOT]: app([FILTER, ...ORDER]),
  'apps/core/src/main.ts': "import { NestFactory } from '@nestjs/core';\nvoid NestFactory;\n",
};
const judge = (t: TestContext, files: FileMap) => said(judged(t, COMPOSE_APP_RULES, { files: { ...SOUND, ...files } }));

test('an app with its guards in order, one masking filter and health routes is silent', (t) => {
  assert.deepEqual(judge(t, {
    'src/modules/platform/graph/graph.module.ts': "import { GraphQLModule } from '@nestjs/graphql';\nimport { formatError } from '@modules/platform/errors/errors.filter';\nexport const graph = GraphQLModule.forRoot({ formatError: (error: unknown) => formatError(error) });\n",
  }), []);
});

test('a helper of the app is followed, and what cannot be read is no finding', (t) => {
  const helped = (body: string, spread: string) => ({
    'src/modules/platform/boot/guards.ts': `${HEAD}export function appGuards() { const first = ${body}; return [${FILTER} ...first]; }\nexport const rest = () => { void 0; return [${ORDER.join(' ')}]; };\n`,
    [ROOT]: app([spread]).replace(HEAD, `${HEAD}import { appGuards, rest } from '@modules/platform/boot/guards';\n`),
  });
  assert.deepEqual(judge(t, helped('[]', '...rest(), { provide: APP_FILTER, useClass: ErrorsFilter }')), []);
  // `first` is bound by a statement of the body: nobody can say that a guard is missing.
  assert.deepEqual(judge(t, helped(`[${ORDER.join(' ')}]`, '...appGuards()')), []);
  assert.deepEqual(judge(t, { [ROOT]: app([FILTER, ...ORDER.slice(1), '...(process.env.LIMIT ? [RateLimitGuard] : [])']) }), []);
  assert.deepEqual(judge(t, { [ROOT]: app([FILTER, ...ORDER.slice(1), '{ provide: APP_GUARD, useFactory: () => null }']) }), []);
});

test('a missing, a doubled and a misplaced guard', (t) => {
  assert.deepEqual(judge(t, { [ROOT]: app([FILTER, guard('OriginGuard'), guard('RateLimitGuard'), guard('AuthGuard'), guard('AuthGuard')]) }), [
    `BE_DEFAULT_DENY ${ROOT}:9`,
    `BE_DEFAULT_DENY ${ROOT}:12`,
  ].sort());
  assert.deepEqual(judge(t, { [ROOT]: app([FILTER, guard('OriginGuard'), guard('RateLimitGuard'), guard('CredentialGuard'), guard('AuthGuard')]) }), [`BE_DEFAULT_DENY ${ROOT}:9`]);
});

test('a second filter, a filter from elsewhere and a GraphQL module that shows its errors', (t) => {
  assert.deepEqual(judge(t, {
    [ROOT]: app([FILTER, '{ provide: APP_FILTER, useClass: RateLimitGuard },', ...ORDER]),
    'src/modules/platform/graph/graph.module.ts': "import { GraphQLModule } from '@nestjs/graphql';\nexport const graph = GraphQLModule.forRoot({ autoSchemaFile: true });\n",
  }), [`BE_ERROR_MASKED ${ROOT}:8`, `BE_ERROR_MASKED ${ROOT}:9`, 'BE_ERROR_MASKED src/modules/platform/graph/graph.module.ts:2']);
});

test('a health route missing from the composition', (t) => {
  assert.deepEqual(judge(t, { [`${HEALTH}/health.controller.ts`]: "import { Controller, Get } from '@nestjs/common';\n@Controller('health') export class HealthController { @Get('live') live() {} }\n" }), ['BE_HEALTH_SIGNALS apps/core/src/main.ts:1']);
});

test('NestFactory outside main.ts of an app', (t) => {
  assert.deepEqual(judge(t, {
    'src/modules/platform/boot/boot.ts': "import { NestFactory } from '@nestjs/core';\nimport * as core from '@nestjs/core';\nexport const boot = () => core.NestFactory.create(NestFactory);\n",
  }), ['BE_ENTRYPOINT_ONLY_IN_APPS src/modules/platform/boot/boot.ts:1', 'BE_ENTRYPOINT_ONLY_IN_APPS src/modules/platform/boot/boot.ts:2']);
});
