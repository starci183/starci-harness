// Which unit specs load a file, read from the app's own Jest (check/related-specs.mts): its projects, its module names and the barrels its straight imports pass by.
import test from 'node:test';
import assert from 'node:assert/strict';
import { indexSpecs } from './related-specs.mjs';
import { jestApp, jestAppMissing } from '../test/helpers/jest-app.mts';

const SHOP: Record<string, string> = {
  'be/src/modules/domain/shop/index.ts': 'export { priceOf } from "./price";\nexport { report } from "./report";\n',
  'be/src/modules/domain/shop/price.ts': 'export const priceOf = (): number => 1;\n',
  'be/src/modules/domain/shop/report.ts': 'export const report = (): string => "all";\n',
  'be/src/modules/domain/cart/cart.service.ts': 'import { priceOf } from "@modules/domain/shop";\nexport const total = (count: number): number => count * priceOf();\n',
  'be/src/modules/domain/cart/cart.service.spec.ts': 'import { total } from "./cart.service";\ntest("total", () => expect(total(2)).toBe(2));\n',
  'be/src/modules/domain/cart/mocked.spec.ts': 'import { total } from "./cart.service";\njest.mock("./cart.helper", () => ({}), { virtual: true });\ntest("total", () => expect(total(2)).toBe(2));\n',
};

test('a spec is related to every local file it loads, the setup files too, and to no neighbour behind a barrel unless it mocks', { skip: jestAppMissing }, async (t) => {
  const { specs, closureOf } = await indexSpecs(jestApp(t, SHOP));
  const unit = (name: string): string => `be/src/modules/domain/${name}.spec.ts`;
  assert.deepEqual(specs, ['alpha/alpha.service', 'beta/beta.service', 'cart/cart.service', 'cart/mocked', 'gamma/gamma.service'].map(unit).concat('packages/sdk/src/pick.spec.ts'));
  const loads = (spec: string, module: string): string[] => closureOf(spec).filter((file) => file.startsWith(`be/src/modules/domain/${module}/`)).map((file) => file.slice(file.lastIndexOf('/') + 1));
  assert.deepEqual(loads(unit('beta/beta.service'), 'alpha'), ['alpha.service.ts'], 'through the module name of the project');
  assert.deepEqual(loads(unit('gamma/gamma.service'), 'alpha'), []);
  assert.deepEqual(loads(unit('cart/cart.service'), 'shop'), ['price.ts'], 'the file the name comes from, not the barrel');
  assert.deepEqual(loads(unit('cart/mocked'), 'shop'), ['index.ts', 'price.ts', 'report.ts']);
  const sdk = closureOf('packages/sdk/src/pick.spec.ts');
  assert.ok(sdk.includes('packages/sdk/src/pick.ts'));
  for (const spec of specs) {
    assert.ok(closureOf(spec).some((file) => file.endsWith('matchers.js')), `${spec} loads the setup file of its project`);
    assert.ok(closureOf(spec).every((file) => !file.includes('node_modules') && file !== spec));
  }
});
