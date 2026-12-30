// proves: BE_MODULE_DEFINITION_MISSING
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const tsconfig = JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', noEmit: true, experimentalDecorators: true, types: [], paths: { '@modules/*': ['./src/modules/*'] } },
  include: ['src/**/*', 'apps/**/*'],
});
const FROM = (name: string) => `import { ConfigurableModuleClass } from "./${name}.module-definition"\n`;
const sides = (folder: string, name: string): FileMap => ({
  [`${folder}/${name}.module-definition.ts`]: 'export class ConfigurableModuleClass {}\n',
  [`${folder}/${name}.options.ts`]: 'export type Options = object\n',
});
const module = (name: string, head = FROM(name), decorator = '@Module({})', heritage = ' extends ConfigurableModuleClass') =>
  `${head}${decorator} export class ${name.replace(/(?:^|-)(\w)/g, (_, c: string) => c.toUpperCase())}Module${heritage} {}\n`;

const CATALOG = 'src/modules/domain/catalog';
const HOURS = 'src/features/api/hours';
const HTTP = `${HOURS}/transport/http`;
const APP = 'apps/core/src/app.module.ts';

const files: FileMap = {
  'tsconfig.json': tsconfig,
  ...sides('src/modules/domain/journal', 'journal'),
  'src/modules/domain/journal/journal.module.ts': module('journal'),
  ...sides(HOURS, 'hours'),
  [`${HOURS}/hours.module.ts`]: module('hours'),
  ...sides(CATALOG, 'catalog'),
  [`${CATALOG}/catalog.module.ts`]: `${FROM('catalog')}@Module({}) export class CatalogModule extends ConfigurableModuleClass { static register(o: object) { return { module: CatalogModule } } }\n`,
  [`${CATALOG}/index.ts`]: 'export { CatalogModule } from "./catalog.module"\n',
  // registered and package modules in imports are legal
  ...sides(HTTP, 'hours-http'),
  [`${HTTP}/hours-http.module.ts`]: module('hours-http', `${FROM('hours-http')}import { CatalogModule } from "@modules/domain/catalog"\nimport { SomePackageModule } from "some-package"\n`, '@Module({ imports: [CatalogModule.register({ isGlobal: false }), SomePackageModule] })'),
  [APP]: 'import { CatalogModule } from "../../../src/modules/domain/catalog"\n@Module({}) export class AppModule { static register(options: object) { return { module: AppModule, imports: [CatalogModule.register({ isGlobal: true })] } } }\n',
  [`${HOURS}/hours.module.spec.ts`]: 'import { CatalogModule } from "@modules/domain/catalog"\n@Module({ imports: [CatalogModule] }) class Probe {}\n',
  'src/tests/world/probe-job.module.ts': '@Module({}) export class ProbeJobModule {}\n',
  'src/modules/domain/journal/journal.service.ts': '@Injectable() export class JournalService {}\n',
};

const judge = (t: Parameters<typeof archFixture>[0], extra: FileMap) =>
  findings(runArch(archFixture(t, { files: { ...files, ...extra } })), 'BE_MODULE_DEFINITION_MISSING');
const shortOf = (items: { path?: string | null | undefined; message: string }[]) => items.map((item) => `${item.path} | ${/has no sibling `[\w-]+\.module-definition/.test(item.message) ? 'definition' : /has no sibling/.test(item.message) ? 'options' : /is imported as a bare class/.test(item.message) ? 'unregistered' : 'extends'}`).sort();

test('BE_MODULE_DEFINITION_MISSING accepts modules with their definition and options that import only through register', (t) => {
  assert.deepEqual(judge(t, {}), []);
});

test('BE_MODULE_DEFINITION_MISSING refuses a module without its sibling files', (t) => {
  const found = judge(t, {
    'src/features/api/plan/plan.module.ts': module('plan'),
    'src/features/api/plan/transport/graphql/plan-graphql.module.ts': module('plan-graphql'),
    'src/features/cli/migrate/migrate.module.ts': module('migrate'),
  });
  assert.deepEqual(shortOf(found), [
    'src/features/api/plan/plan.module.ts | definition', 'src/features/api/plan/plan.module.ts | options',
    'src/features/api/plan/transport/graphql/plan-graphql.module.ts | definition', 'src/features/api/plan/transport/graphql/plan-graphql.module.ts | options',
    'src/features/cli/migrate/migrate.module.ts | definition', 'src/features/cli/migrate/migrate.module.ts | options',
  ]);
});

test('BE_MODULE_DEFINITION_MISSING refuses a class that does not extend the base of its own definition', (t) => {
  const bases: [string, string, string][] = [
    ['a', '', ''], ['b', '', ' extends Other'],
    ['c', 'import { ConfigurableModuleClass } from "./other.module-definition"\n', ' extends ConfigurableModuleClass'],
    ['d', 'import { ConfigurableModuleClass } from "@nestjs/common"\n', ' extends ConfigurableModuleClass'],
    ['e', 'import { OPTIONS_TYPE as ConfigurableModuleClass } from "./e.module-definition"\n', ' extends ConfigurableModuleClass'],
  ];
  const extra: FileMap = {};
  for (const [name, head, heritage] of bases) Object.assign(extra, sides(`src/modules/domain/${name}`, name), { [`src/modules/domain/${name}/${name}.module.ts`]: module(name, head, '@Module({})', heritage) });
  assert.deepEqual(shortOf(judge(t, extra)), bases.map(([name]) => `src/modules/domain/${name}/${name}.module.ts | extends`));
});

test('BE_MODULE_DEFINITION_MISSING refuses a module of the product listed as a bare class', (t) => {
  const found = judge(t, {
    [`${HTTP}/hours-http.module.ts`]: module('hours-http', `${FROM('hours-http')}import { CatalogModule } from "@modules/domain/catalog"\n`, '@Module({ imports: [CatalogModule] })'),
    'src/features/api/checkout/application/checkout.module.ts': '@Module({}) export class CheckoutModule {}\n',
    ...sides(`${HOURS}/transport/graphql`, 'hours-graphql'),
    [`${HOURS}/transport/graphql/hours-graphql.module.ts`]: module('hours-graphql', `${FROM('hours-graphql')}import { CheckoutModule } from "../../../checkout/application/checkout.module"\n`, '@Module({ imports: [CheckoutModule] })'),
    [APP]: 'import { CatalogModule as Books } from "../../../src/modules/domain/catalog"\n@Module({}) export class AppModule { static register(options: object) { return { module: AppModule, imports: [Books] } } }\n',
  });
  assert.deepEqual(shortOf(found).filter((item) => item.endsWith('unregistered')), [
    `${APP} | unregistered`, `${HOURS}/transport/graphql/hours-graphql.module.ts | unregistered`, `${HTTP}/hours-http.module.ts | unregistered`,
  ].sort());
});
