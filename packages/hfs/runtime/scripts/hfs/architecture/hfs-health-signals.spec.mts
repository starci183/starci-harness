// proves: BE_HEALTH_SIGNALS
import test from 'node:test';
import assert from 'node:assert/strict';
import { archFixture, runArch, findings, type FileMap } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const HTTP = 'src/features/api/system-health/transport/http';
const APPS = [{ name: 'api', kind: 'api' }, { name: 'worker', kind: 'worker' }];
const live = '@Controller("health") export class LiveController { @Get("live") live() { return { ok: true } } }\n';
const ready = '@Controller("health") export class ReadyController { @Get("ready") ready() { return this.probe() } }\n';
const module = (body: string) => `import {LiveController} from "./live.controller"; import {ReadyController} from "./ready.controller";\n${body}\n`;
const BOTH = '@Module({ controllers:[LiveController,ReadyController] }) export class HealthModule {}';
const app = (imports = 'HealthModule', from = '@features/api/system-health/transport/http/health.module') => `import { HealthModule } from "${from}"; @Module({imports:[${imports}]}) export class AppModule {}\n`;
const BASE: FileMap = {
  [`${HTTP}/live.controller.ts`]: live,
  [`${HTTP}/ready.controller.ts`]: ready,
  [`${HTTP}/health.module.ts`]: module(BOTH),
  'apps/api/src/app.module.ts': app(),
  'apps/api/src/main.ts': 'bootstrap()\n',
  'apps/worker/src/app.module.ts': '@Module({}) export class AppModule {}\n',
  'apps/worker/src/main.ts': 'bootstrap()\n',
};
const judge = (t: Parameters<typeof archFixture>[0], files: FileMap) =>
  findings(runArch(archFixture(t, { files: { ...BASE, ...files }, apps: APPS })), 'BE_HEALTH_SIGNALS');

const legal: [string, FileMap][] = [
  ['both controllers in the composition; a worker owes none', {}],
  ['through a barrel re-export', { [`${HTTP}/index.ts`]: 'export * from "./health.module"\n', 'apps/api/src/app.module.ts': app('HealthModule', '@features/api/system-health/transport/http') }],
  ['through a static register and a constant list', { [`${HTTP}/health.module.ts`]: module('const DOORS = [LiveController, ReadyController]; export class HealthModule { static register() { return { module: HealthModule, controllers: DOORS } } }'), 'apps/api/src/app.module.ts': app('HealthModule.register()') }],
  ['readyz aliases are judged by their exact routes', { [`${HTTP}/ready.controller.ts`]: ready.replace('@Controller("health")', '@Controller()').replace('@Get("ready")', '@Get(["health/ready", "readyz"])') }],
];
for (const [name, files] of legal) test(`BE_HEALTH_SIGNALS accepts: ${name}`, (t) => assert.deepEqual(judge(t, files), []));

const refused: [string, FileMap, string][] = [
  ['an unregistered controller, though imported and named elsewhere', { [`${HTTP}/health.module.ts`]: module('void ReadyController; const unused=[ReadyController]; @Module({ controllers:[LiveController] }) export class HealthModule {}') }, '/health/ready'],
  ['a module imported but not wired', { 'apps/api/src/app.module.ts': app('') }, '/health/live, /health/ready'],
  ['no app module', { 'apps/api/src/app.module.ts': '' }, '/health/live, /health/ready'],
  ['only a POST route', { [`${HTTP}/live.controller.ts`]: live.replace('@Get', '@Post') }, '/health/live'],
  ['a type-only import', { 'apps/api/src/app.module.ts': app().replace('import {', 'import type {') }, '/health/live, /health/ready'],
];
for (const [name, files, missing] of refused) {
  test(`BE_HEALTH_SIGNALS refuses: ${name}`, (t) => {
    const found = judge(t, files);
    assert.deepEqual(found.map((item) => item.path), ['apps/api/src/main.ts']);
    assert.ok(found[0]?.message.endsWith(`(missing ${missing}).`), found[0]?.message);
  });
}
