// be-core-app.spec.mts - each demand on a composition file of an app: one that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../../../test/helpers/tree-fixture.mjs';
import { BE_CORE_APP_RULES } from './be-core-app.mjs';

const APP = 'apps/core/src';
const reader = 'export interface CoreEnv { readonly port: number }\nexport const readCoreEnv = (env: EnvSource): CoreEnv => ({ port: env.int() });\n';
const config = {
  'src/modules/platform/config/env-source.ts': 'export class EnvSource { int(): number { return 1; } }\n',
  'src/modules/platform/config/index.ts': "export { EnvSource } from './env-source';\n",
};
const head = "import { EnvSource } from '@modules/platform/config';\n";

test('the env file exports the typed reader, and neither it nor the options file composes', (t) => {
  const found = judged(t, BE_CORE_APP_RULES, { files: {
    ...config,
    [`${APP}/core.env.ts`]: `${head}${reader}export const hosts = ['a', 'b'];\n`,
    [`${APP}/core.options.ts`]: 'class A {}\nexport const ports = { approvalGate: A };\n',
    'apps/cli/src/cli.env.ts': `${head}export const readCliEnv = (env: EnvSource) => ({ port: env.int() });\nexport const module = PlanModule.register({});\nexport const list = [PlanModule];\nexport const options = { imports: [] };\n`,
    'apps/cli/src/cli.options.ts': 'export const o = [...platformModules];\n',
  }, apps: [{ name: 'core', kind: 'api' }, { name: 'cli', kind: 'cli' }] });
  assert.deepEqual(said(found), [
    'BE_APP_ENV_REQUIRED apps/cli/src/cli.env.ts:1', ...[3, 4, 5].map(line => `BE_APP_OPTIONS_COMPOSITION apps/cli/src/cli.env.ts:${line}`), 'BE_APP_OPTIONS_COMPOSITION apps/cli/src/cli.options.ts:1',
  ]);
});

test('app.module.ts spreads the groups and lists nothing but app-wide guards', (t) => {
  const nest = "import { Module } from '@nestjs/common';\nimport { APP_GUARD } from '@nestjs/core';\nimport { platform } from './compose/platform';\nimport { A } from './a';\n";
  const files = { [`${APP}/compose/platform.ts`]: 'export const platform: unknown[] = [];\n', [`${APP}/core.env.ts`]: `${head}${reader}`, ...config };
  assert.deepEqual(said(judged(t, BE_CORE_APP_RULES, { files: {
    ...files,
    [`${APP}/app.module.ts`]: `${nest}@Module({ imports: [...platform], providers: [{ provide: APP_GUARD, useClass: A }], exports: ['a'] })\nexport class AppModule {}\n`,
  } })).filter(item => item.includes('app.module')), []);
  assert.deepEqual(said(judged(t, BE_CORE_APP_RULES, { files: {
    ...files,
    [`${APP}/app.module.ts`]: `${nest}@Module({ imports: [...platform, A],\n  providers: [A] })\nexport class AppModule {}\nexport const more = [ARouteModule];\n`,
  } })).filter(item => item.includes('app.module')), [5, 6, 8].map(line => `BE_APP_MODULE_LIST_INLINE ${APP}/app.module.ts:${line}`));
});

test('a compose group writes the type of what it exports', (t) => {
  const nest = "import { Module, type DynamicModule, type Type } from '@nestjs/common';\n";
  const found = judged(t, BE_CORE_APP_RULES, { files: {
    [`${APP}/compose/right.ts`]: `${nest}interface Entry { provide: string; useValue: number }\ntype List = Array<DynamicModule | Type<unknown>>;\nexport const a: DynamicModule[] = [];\nexport const b: List = [];\nexport const c = (): ReadonlyArray<Entry> => [];\nexport function d(): Type<unknown>[] { return []; }\n`,
    [`${APP}/compose/wrong.ts`]: `${nest}export const a = [];\nexport const b: string[] = [];\nexport const c = (): string => 'a';\nexport function d() { return []; }\n`,
  } });
  assert.deepEqual(said(found).filter(item => item.includes('compose/')), [
    `BE_APP_BUSINESS_ROLE ${APP}/compose/wrong.ts:4`, ...[2, 3, 5].map(line => `BE_COMPOSITION_UNTYPED ${APP}/compose/wrong.ts:${line}`),
  ]);
});

test('the app folder holds composition alone: a role or a stray file is told once', (t) => {
  const found = said(judged(t, BE_CORE_APP_RULES, { files: {
    'apps/core/src/core.options.ts': 'export const options = {};\n',
    'apps/core/src/a.ts': "import { Injectable } from '@nestjs/common';\nclass A {}\n@Injectable()\nexport class B {}\n",
    'apps/core/src/b.ts': 'export class PayService {}\n',
    'apps/core/src/c.ts': 'export function payHandler() {}\nexport const x = 1;\n',
    'apps/core/src/pay.service.ts': 'export const x = 1;\n',
    'apps/core/src/thing.ts': 'export const x = 1;\n',
    'src/features/api/orders/application/pay.service.ts': 'export class PayService {}\n',
  } })).filter(line => /^BE_APP_(?:BUSINESS_ROLE|COMPOSITION_ONLY)/u.test(line));
  assert.deepEqual(found, ['BE_APP_BUSINESS_ROLE apps/core/src/a.ts:3', 'BE_APP_BUSINESS_ROLE apps/core/src/b.ts:1', 'BE_APP_BUSINESS_ROLE apps/core/src/c.ts:1', 'BE_APP_BUSINESS_ROLE apps/core/src/pay.service.ts:1', 'BE_APP_COMPOSITION_ONLY apps/core/src/thing.ts:1']);
});
