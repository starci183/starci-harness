// be-core-module.spec.mts - each demand on a module: a file that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { DECLARED_MOLDS } from '../mold.mjs';
import { BE_CORE_MODULE_RULES } from './be-core-module.mjs';

const ORDERS = 'src/modules/domain/orders';
const PLAN = 'src/modules/domain/plan';
const nest = "import { Global, Module, type DynamicModule } from '@nestjs/common';\n";
const kit = "import { defineCapabilityModule, defineConfigurableModule } from '@starci/nest-kit';\n";

test('globality, foreign modules, factories and one module per file', (t) => {
  const found = judged(t, BE_CORE_MODULE_RULES, { files: {
    [`${PLAN}/plan.module.ts`]: `${nest}@Module({})\nexport class PlanModule {}\n`,
    [`${PLAN}/plan.module-definition.ts`]: `${kit}export const { A, B } = defineCapabilityModule<object>();\n`,
    // wrong: each line one demand
    [`${ORDERS}/a.module.ts`]: `${nest}import * as common from '@nestjs/common';\nimport { PlanModule } from '../plan/plan.module';\n`
      + '@Global()\n@common.Global()\n@Module({ imports: [PlanModule,\n  PlanModule.register({ isGlobal: true }), { module: PlanModule, global: true }] })\n'
      + 'export class A {\n  static forRoot() {}\n  register() {}\n}\n@Module({})\nexport class B {}\n',
    [`${ORDERS}/b.options.ts`]: "import { ConfigurableModuleBuilder } from '@nestjs/common';\nexport const { X, Y } = new ConfigurableModuleBuilder().build();\n",
    // right: the app decides what is global, and the builder states its options
    'apps/core/src/app.module.ts': `${nest}import { PlanModule } from '../../../src/modules/domain/plan/plan.module';\n@Module({ imports: [PlanModule.register({ isGlobal: true })] })\nexport class AppModule {}\n`,
    [`${ORDERS}/c.module.ts`]: `${nest}import { ConfigurableModuleBuilder } from '@nestjs/common';\nexport const built = new ConfigurableModuleBuilder<object>().setClassMethodName('register').build();\n@Module({ imports: [] })\nexport class C {\n  static create() {}\n}\n`,
  } });
  assert.deepEqual(said(found), [
    `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:4`, `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:5`, `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:6`,
    `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:7`, `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:7`, `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:7`,
    `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:9`, `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:10`, `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:10`, `BE_MODULE_SHAPE ${ORDERS}/a.module.ts:12`,
    `BE_MODULE_SHAPE ${ORDERS}/b.options.ts:2`,
  ].sort());
});

test('a capability defines its module with the helper of its kind or the typed builder chain', (t) => {
  const builder = "import { ConfigurableModuleBuilder } from '@nestjs/common';\nexport const { A } = new ConfigurableModuleBuilder<object>()";
  const found = judged(t, BE_CORE_MODULE_RULES, { files: {
    'src/modules/domain/right/right.module-definition.ts': `${builder}.setExtras({ isGlobal: false }, (d: object) => d).build();\n`,
    'src/modules/domain/right/sub.module-definition.ts': `${kit}export const { A } = defineConfigurableModule<object>();\n`,
    'src/modules/domain/wrong/wrong.module-definition.ts': `${builder}.setExtras({ isGlobal: true }, (d: object) => d).setClassMethodName('forRoot');\n`,
    'src/modules/domain/wrong/sub.module-definition.ts': `${kit}export const { A } = defineCapabilityModule();\n`,
    'src/modules/domain/none/none.module-definition.ts': 'export const A = 1;\n',
  } });
  assert.deepEqual(found.map(item => `${item.path ?? ''}:${String(item.line)}:${String(item.column)} ${item.message.slice(item.message.indexOf('build()`)') > 0 ? item.message.indexOf('build()`)') + 11 : 0)}`).filter(item => !item.includes('`isGlobal: true` outside')).sort(), [
    'src/modules/domain/none/none.module-definition.ts:1:1 no `defineCapabilityModule<XOptions>()` is called here.',
    'src/modules/domain/wrong/sub.module-definition.ts:2:22 a sub-module, feature, transport or cli group is never global, so it defines itself with `defineConfigurableModule`; the call does not state its options type (`<XOptions>`).',
    'src/modules/domain/wrong/wrong.module-definition.ts:2:22 `.setExtras({ isGlobal: false }, ...)` is missing or does not default `isGlobal` to a literal `false`; `.setClassMethodName(...)` names a factory other than "register"; the chain does not end in `.build()`.',
  ]);
});

test('only a representative module overrides register, and only as the one override', (t) => {
  const override = 'static register(options: typeof OPTIONS_TYPE): DynamicModule { return super.register(options); }';
  const found = judged(t, BE_CORE_MODULE_RULES, { files: {
    'src/modules/domain/right/right.module.ts': `${nest}@Module({})\nexport class RightModule {\n  ${override}\n}\n`,
    'src/modules/domain/right/sub.module.ts': `${nest}@Module({})\nexport class SubModule {\n  ${override}\n}\n`,
    'src/modules/domain/wrong/wrong.module.ts': `${nest}@Module({})\nexport class WrongModule {\n  static register(options: object): DynamicModule { return options as never; }\n}\n`,
  } });
  assert.deepEqual(said(found), ['BE_MODULE_SHAPE src/modules/domain/right/sub.module.ts:4', 'BE_MODULE_SHAPE src/modules/domain/wrong/wrong.module.ts:4']);
});

test('the mold of a domain capability: its class, base, decorator, register and the files beside it', (t) => {
  const beside = (name: string): Record<string, string> => ({
    [`src/modules/domain/${name}/${name}.module-definition.ts`]: `${kit}export const { ConfigurableModuleClass } = defineCapabilityModule<object>();\n`,
    [`src/modules/domain/${name}/${name}.options.ts`]: 'export interface Options {}\n',
    [`src/modules/domain/${name}/index.ts`]: 'export {};\n',
  });
  const module = (name: string): string => `${nest}import { ConfigurableModuleClass } from './${name}.module-definition';\n@Module({})\nexport class ${name === 'right' ? 'Right' : 'Other'}Module extends ConfigurableModuleClass {\n  static register() {}\n}\n`;
  assert.deepEqual(said(judged(t, [DECLARED_MOLDS], { files: {
    ...beside('right'), 'src/modules/domain/right/right.module.ts': module('right'),
    'src/modules/domain/wrong/wrong.module.ts': `${nest}@Module({})\nexport class OtherModule {}\n`,
  } })), [
    'BE_MODULE_SHAPE src/modules/domain/wrong/wrong.module.ts', 'BE_MODULE_SHAPE src/modules/domain/wrong/wrong.module.ts', 'BE_MODULE_SHAPE src/modules/domain/wrong/wrong.module.ts',
    'BE_MODULE_SHAPE src/modules/domain/wrong/wrong.module.ts:2', 'BE_MODULE_SHAPE src/modules/domain/wrong/wrong.module.ts:2', 'BE_MODULE_SHAPE src/modules/domain/wrong/wrong.module.ts:2',
  ]);
});
