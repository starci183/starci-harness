// fe-layout.spec.mts - each demand on the folders, roots, route slots and packages: an app that keeps it and one that breaks it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../test/helpers/tree-fixture.mjs';
import { FE_LAYOUT_RULES as RULES } from './fe-layout.mjs';

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';

test('a component tree holds folders of components, their own names, and reads no shape record', (t) => {
  assert.deepEqual(of(t, 'FE_SOURCE_FORM', {
    [`${S}/features/pages/Home/index.tsx`]: 'export const Home = 1;\n',
    [`${S}/features/pages/Home/component.tsx`]: 'export const HomeBase = 1;\n',
    [`${S}/components/leaves/Mark/index.tsx`]: "export const meta = { shape: 'leaf' };\nexport const Mark = 1;\n",
    [`${S}/app/[locale]/page.tsx`]: 'const Page = () => null;\nexport default Page;\n',
  }), []);
  assert.deepEqual(of(t, 'FE_SOURCE_FORM', {
    [`${S}/features/pages/Home/blocks/Card.tsx`]: 'export const Card = 1;\n',
    [`${S}/components/leaves/Mark/utils/sum.ts`]: 'export const sum = 1;\n',
    [`${S}/components/leaves/Mark/index.tsx`]: "import shape from './shape.json';\nexport const meta = { shape: 'block' };\nexport const Other = shape;\n",
    [`${S}/app/helper.ts`]: 'export const a = 1;\n',
    [`${S}/app/[locale]/page.tsx`]: 'const Home = () => null;\nexport default Home;\n',
    [`${S}/app/[locale]/layout.tsx`]: 'export const a = 1;\n',
  }), [
    `FE_SOURCE_FORM ${S}/app/[locale]/layout.tsx:1`, `FE_SOURCE_FORM ${S}/app/[locale]/page.tsx:2`, `FE_SOURCE_FORM ${S}/app/helper.ts:1`,
    `FE_SOURCE_FORM ${S}/components/leaves/Mark/index.tsx:1`, `FE_SOURCE_FORM ${S}/components/leaves/Mark/index.tsx:1`, `FE_SOURCE_FORM ${S}/components/leaves/Mark/index.tsx:2`,
    `FE_SOURCE_FORM ${S}/components/leaves/Mark/utils/sum.ts:1`, `FE_SOURCE_FORM ${S}/features/pages/Home/blocks/Card.tsx:1`,
  ]);
});

test('with two apps a layer that knows no feature lies in the shared package, and one that does lies in its app', (t) => {
  const apps = [{ name: 'web', kind: 'next' }, { name: 'admin', kind: 'next' }];
  const two = (files: FileMap): string[] => said(judged(t, RULES, { profile: 'fe', files, apps, declaration: { optionalSlots: ['repo.packages', 'fe.package.ui'], grammar: 'core' } }).filter(item => item.ruleId === 'FE_SOURCE_FORM'));
  const shared = { '../package.json': JSON.stringify({ private: true, workspaces: ['fe/apps/*', 'fe/packages/*'] }), 'packages/fixture-ui/package.json': JSON.stringify({ name: '@fixture/ui' }) };
  assert.deepEqual(two({ ...shared, [`${S}/components/blocks/Card/index.tsx`]: 'export const Card = 1;\n' }), []);
  assert.deepEqual(two({ ...shared, [`${S}/components/leaves/Mark/index.tsx`]: 'export const Mark = 1;\n', 'packages/fixture-ui/src/blocks/Card/index.tsx': 'export const Card = 1;\n' }), [
    `FE_SOURCE_FORM ${S}/components/leaves/Mark/index.tsx:1`, 'FE_SOURCE_FORM packages/fixture-ui/src/blocks/Card/index.tsx:1',
  ]);
});

test('source under an app belongs to a tier or is loaded by name', (t) => {
  assert.deepEqual(of(t, 'FE_SOURCE_LAYOUT_INVALID', { [`${S}/instrumentation.ts`]: '', [`${S}/hooks/cart/useCart.ts`]: '', [`${S}/components/leaves/Mark/index.tsx`]: '', [`${S}/features/index.ts`]: '' }), []);
  assert.deepEqual(of(t, 'FE_SOURCE_LAYOUT_INVALID', { [`${S}/helpers.ts`]: '', [`${S}/hooks/useCart.ts`]: '', [`${S}/components/shells/A/index.tsx`]: '', [`${S}/features/shared/a.ts`]: '' }), [
    `FE_SOURCE_LAYOUT_INVALID ${S}/components/shells/A/index.tsx:1`, `FE_SOURCE_LAYOUT_INVALID ${S}/features/shared/a.ts:1`, `FE_SOURCE_LAYOUT_INVALID ${S}/helpers.ts:1`, `FE_SOURCE_LAYOUT_INVALID ${S}/hooks/useCart.ts:1`,
  ]);
});

test('the only route handler is the liveness probe, and every slot file has a name its slot knows', (t) => {
  const roles = (files: FileMap): string[] => of(t, 'FE_SLOT_FILE_ROLE', files).filter(line => !line.includes('.keep'));
  assert.deepEqual(of(t, 'FE_ROUTE_HANDLER_FORBIDDEN', { [`${S}/app/health/live/route.ts`]: '' }), []);
  assert.deepEqual(of(t, 'FE_ROUTE_HANDLER_FORBIDDEN', { [`${S}/app/api/pay/route.ts`]: '' }), [`FE_ROUTE_HANDLER_FORBIDDEN ${S}/app/api/pay/route.ts:1`]);
  assert.deepEqual(roles({ [`${S}/hooks/cart/index.ts`]: '', [`${S}/hooks/cart/useCart.ts`]: '' }), []);
  assert.deepEqual(roles({ [`${S}/hooks/cart/page.tsx`]: '' }), [`FE_SLOT_FILE_ROLE ${S}/hooks/cart/page.tsx:1`]);
});

test('an app has its error boundaries', (t) => {
  const boundaries = Object.fromEntries(['global-error', '[locale]/error', '[locale]/not-found', '[locale]/loading'].map(name => [`${S}/app/${name}.tsx`, '']));
  assert.deepEqual(of(t, 'FE_ERROR_BOUNDARY_MISSING', boundaries), []);
  assert.equal(of(t, 'FE_ERROR_BOUNDARY_MISSING', { [`${S}/app/global-error.tsx`]: '' }).length, 3);
});

test('a shared package is built and exports what it built', (t) => {
  const source = { 'packages/ui/src/index.ts': '' };
  assert.deepEqual(of(t, 'FE_PACKAGE_SHAPE', { ...source, 'packages/ui/package.json': JSON.stringify({ name: '@fixture/ui', scripts: { build: 'tsc' }, exports: { '.': './dist/index.js' } }) }), []);
  assert.deepEqual(of(t, 'FE_PACKAGE_SHAPE', { ...source, 'packages/ui/package.json': JSON.stringify({ name: '@fixture/ui', scripts: { build: 'tsc' }, exports: { '.': './src/index.ts' } }) }), ['FE_PACKAGE_SHAPE packages/ui/package.json:1']);
});

test('a grammar tier imports nothing above itself and stamps its own folder', (t) => {
  const core = 'packages/grammar/src/core';
  const manifest = { 'packages/grammar/package.json': '{}', [`${core}/frame/Page/index.tsx`]: 'export const Page = 1;\n' };
  assert.deepEqual(of(t, 'FE_GRAMMAR_TIER_DIRECTION', { ...manifest, [`${core}/leaf/Text/index.tsx`]: 'export const Text = 1;\n' }), []);
  assert.deepEqual(of(t, 'FE_GRAMMAR_TIER_DIRECTION', { ...manifest, [`${core}/leaf/Text/index.tsx`]: "export { Page } from '../../frame/Page';\n" }), [`FE_GRAMMAR_TIER_DIRECTION ${core}/leaf/Text/index.tsx:1`]);
  assert.deepEqual(of(t, 'FE_GRAMMAR_TIER_STAMP', { ...manifest, [`${core}/leaf/Text/index.tsx`]: 'export const Text = <p data-tier="leaf" />;\n' }), []);
  assert.deepEqual(of(t, 'FE_GRAMMAR_TIER_STAMP', { ...manifest, [`${core}/leaf/Text/index.tsx`]: 'export const Text = <p data-tier="frame" />;\n' }), [`FE_GRAMMAR_TIER_STAMP ${core}/leaf/Text/index.tsx:1`]);
});
