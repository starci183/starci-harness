// proves: BE_MODULE_SHAPE
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const GROUP = 'apps/core/src/compose/worker.ts';
const ROOT = 'apps/core/src/app.module.ts';
const MAIN = 'apps/core/src/main.ts';
const module = (name: string) => `import { Module } from '@nestjs/common';
@Module({})
export class ${name} { static register(options: { isGlobal?: boolean }) { return { module: ${name}, ...options } } }
`;

const BASE: FileMap = {
  '../node_modules/@nestjs/common/package.json': JSON.stringify({ name: '@nestjs/common', types: 'index.d.ts' }),
  '../node_modules/@nestjs/common/index.d.ts': 'export declare function Module(metadata: object): ClassDecorator;\n',
  '../node_modules/@nestjs/core/package.json': JSON.stringify({ name: '@nestjs/core', types: 'index.d.ts' }),
  '../node_modules/@nestjs/core/index.d.ts': 'export declare const NestFactory: { create(root: unknown, options?: object): Promise<{ listen(port: number): Promise<void> }> };\n',
  'src/modules/platform/clock/index.ts': "export { ClockModule } from './clock.module';\n",
  'src/modules/platform/clock/clock.module.ts': module('ClockModule'),
  'src/modules/domain/orders/index.ts': "export { OrdersModule } from './orders.module';\n",
  'src/modules/domain/orders/orders.module.ts': module('OrdersModule'),
  'src/modules/domain/invoices/index.ts': "export { InvoicesModule } from './invoices.module';\n",
  'src/modules/domain/invoices/invoices.module.ts': module('InvoicesModule'),
};
const IMPORTS = `import { ClockModule } from '../../../../src/modules/platform/clock';
import { OrdersModule } from '../../../../src/modules/domain/orders';
import { InvoicesModule } from '../../../../src/modules/domain/invoices';
`;
const CLOCK = 'ClockModule.register({ isGlobal: true })';
const ORDERS = 'OrdersModule.register({ isGlobal: true })';
const INVOICES = 'InvoicesModule.register({ isGlobal: true })';
const group = (name: string, ...modules: string[]) => `${IMPORTS}export const ${name} = () => [${modules.join(', ')}];\n`;

interface Shape { metadata?: string; members?: string; main?: string; worker?: string[]; whole?: string[]; extra?: FileMap }
const START = `static start(chosen: { role: string }) {
    if (chosen.role === 'whole') return AppModule.register()
    return { module: AppModule, imports: [...workerModules()] }
  }`;
const BOOT = `import { NestFactory } from '@nestjs/core';
import { AppModule } from './app.module';
const bootstrap = async (): Promise<void> => {
  const app = await NestFactory.create(AppModule.start({ role: process.argv[2] ?? 'whole' }));
  await app.listen(3000);
}
bootstrap().catch(() => undefined);
`;
/** An app that boots the whole shop or, by the role it is given, its worker alone: both list the clock and the orders. */
const shop = ({ metadata = '{}', members = START, main = BOOT, worker = [CLOCK, ORDERS], whole = [CLOCK, ORDERS, INVOICES], extra = {} }: Shape = {}): FileMap => ({
  ...BASE,
  [MAIN]: main,
  [ROOT]: `import { Module } from '@nestjs/common';
${IMPORTS.replaceAll('../../../../', '../../../')}import { wholeModules } from './compose/whole';
import { workerModules } from './compose/worker';
@Module(${metadata})
export class AppModule {
  static register() { return { module: AppModule, imports: [...wholeModules()] } }
  ${members}
}
`,
  'apps/core/src/compose/whole.ts': group('wholeModules', ...whole),
  [GROUP]: group('workerModules', ...worker),
  ...extra,
});
/** The modules of the app said to be registered twice, each with its file. */
const twice = (t: Parameters<typeof archFixture>[0], files: FileMap): string[] => findings(runArch(archFixture(t, { files })), 'BE_MODULE_SHAPE')
  .filter(item => /registered more than once/.test(item.message)).map(item => `${/^(\w+)Module/.exec(item.message)?.[1]} ${item.path}`).sort();
const BOTH = [`Clock ${GROUP}`, `Orders ${GROUP}`];

const apart: [string, Shape][] = [
  ['two returns of the function that builds the root', {}],
  ['the two arms of a conditional', { members: "static start(chosen: { role: string }) { return chosen.role === 'whole' ? AppModule.register() : { module: AppModule, imports: [...workerModules()] } }" }],
  ['a conditional kept in a const at the boot', { members: 'static work() { return { module: AppModule, imports: [...workerModules()] } }',
    main: BOOT.replace('const app = await NestFactory.create(AppModule.start({ role: process.argv[2] ?? \'whole\' }))', "const root = process.argv[2] === 'work' ? AppModule.work() : AppModule.register();\n  const app = await NestFactory.create(root)") }],
];
for (const [name, shape] of apart) test(`register-once: one boot that chooses between two lists loads each module once: ${name}`, (t) => {
  assert.deepEqual(twice(t, shop(shape)), []);
});

const together: [string, Shape, string[]][] = [
  ['a module twice in the list of one branch', { worker: [CLOCK, ORDERS, CLOCK] }, [`Clock ${GROUP}`]],
  ['one branch spreads the other list beside its own', { members: START.replace('[...workerModules()]', '[...AppModule.register().imports, ...workerModules()]') }, BOTH],
  ['one branch takes the other list through a const', { members: START.replace('return { module: AppModule, imports: [...workerModules()] }', 'const base = AppModule.register();\n    return { ...base, imports: [...base.imports, ...workerModules()] }') }, ['App apps/core/src/app.module.ts', ...BOTH]],
  ['the metadata of the root class, which every branch loads', { metadata: `{ imports: [${INVOICES}] }`, worker: [CLOCK, INVOICES] }, ['Invoices apps/core/src/compose/whole.ts', `Invoices ${GROUP}`]],
  ['a list no branch is seen to reach', { extra: { 'apps/core/src/compose/unread.ts': group('unreadModules', CLOCK) } }, [`Clock ${GROUP}`, 'Clock apps/core/src/compose/whole.ts'].sort()],
  ['both lists in one composition', { members: 'static start(_chosen: { role: string }) { return { module: AppModule, imports: [...wholeModules(), ...workerModules()] } }' }, BOTH],
  ['two boots in one process', { members: 'static work() { return { module: AppModule, imports: [...workerModules()] } }',
    main: BOOT.replace("AppModule.start({ role: process.argv[2] ?? 'whole' })", 'AppModule.register()').replace('await app.listen(3000)', 'await NestFactory.create(AppModule.work())') }, BOTH],
  ['one boot called for each role', { main: BOOT.replace('async ()', 'async (role: string)').replace("process.argv[2] ?? 'whole'", 'role').replace('bootstrap()', "void bootstrap('whole');\nbootstrap('work')") }, BOTH],
  ['one boot in a loop', { main: BOOT.replace('const app =', "for (const role of ['whole', 'work']) await NestFactory.create(AppModule.start({ role }));\n  const app =").replace(/ {2}const app = .*\n.*\n/, '') }, BOTH],
  ['a root the app does not boot', { main: 'void 0;\n' }, BOTH],
  ['a branch that ends at a value the app does not write out', { members: START.replace('return { module: AppModule, imports: [...workerModules()] }', "return JSON.parse('{}') as object").replace('static start', 'static worker = { imports: [...workerModules()] }\n  static start') }, BOTH],
];
for (const [name, shape, expected] of together) test(`register-once: a module two lists of one process hold is still refused: ${name}`, (t) => {
  assert.deepEqual(twice(t, shop(shape)), expected);
});
