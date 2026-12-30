// proves: BE_MODULE_SHAPE
import test from 'node:test';
import assert from 'node:assert/strict';
import { assertMoldCases } from '../../../../test/helpers/mold-cases.mjs';
import { archFixture, runArch, findings } from '../../../../test/helpers/hfs-arch-fixture.mjs';

for (const rule of ['no-global-decorator', 'is-global-only-in-app', 'no-cross-owner-module-import', 'capability-module-shape', 'typed-module-definition', 'static-module-register', 'one-module-per-file']) {
  test(`${rule}: every case of the canon rule`, () => assertMoldCases(rule));
}

test('a root package file is judged as the back-end lint judges it there, and a front-end scope of a package is not', (t) => {
  const root = archFixture(t, { files: {
    '../package.json': JSON.stringify({ name: 'fixture', private: true, workspaces: ['packages/*'] }),
    '../packages/sdk/package.json': JSON.stringify({ name: '@fixture/sdk', private: true }),
    // `dotenv` and `export * from '../x'` are not judged in a package; `@Global()` is
    '../packages/sdk/src/index.ts': "declare const Global: () => ClassDecorator;\nimport 'dotenv';\n@Global() export class SdkModule {}\nexport const port = process.env.PORT;\n",
    'src/modules/domain/plan/plan.service.ts': 'export const settings = { isGlobal: true };\n',
  } });
  const found = findings(runArch(root), 'BE_MODULE_SHAPE').filter((item) => /global/i.test(item.message) && (item as unknown as { check: string }).check !== 'registerOnce');
  assert.deepEqual(found.map((item) => item.path).sort(), ['../packages/sdk/src/index.ts', 'src/modules/domain/plan/plan.service.ts']);
  assert.deepEqual(findings(runArch(root), 'BE_CONFIG_OWNER').filter((item) => String(item.path).startsWith('../')), []);
});
