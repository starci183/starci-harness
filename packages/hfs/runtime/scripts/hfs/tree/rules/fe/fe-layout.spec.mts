// fe-layout.spec.mts - each demand on the folders, route slots and packages: an app that keeps it and one that breaks it.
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
    [`${S}/components/leaves/Mark/index.tsx`]: "export const meta = { shape: 'block' };\nexport const Other = 1;\n",
    [`${S}/app/[locale]/page.tsx`]: 'const Home = () => null;\nexport default Home;\n',
    [`${S}/app/[locale]/layout.tsx`]: 'export const a = 1;\n',
  }), [
    `FE_SOURCE_FORM ${S}/app/[locale]/layout.tsx:1`, `FE_SOURCE_FORM ${S}/app/[locale]/page.tsx:2`,
    `FE_SOURCE_FORM ${S}/components/leaves/Mark/index.tsx:1`, `FE_SOURCE_FORM ${S}/components/leaves/Mark/index.tsx:1`,
  ]);
});

test('with two apps a component that uses nothing of its app lies in the shared package, and one that does lies in its app', (t) => {
  const apps = [{ name: 'web', kind: 'next' }, { name: 'admin', kind: 'next' }];
  const two = (files: FileMap): string[] => said(judged(t, RULES, { profile: 'fe', files, apps, declaration: { optionalSlots: ['repo.packages', 'fe.package.ui'], grammar: 'core' } }).filter(item => item.ruleId === 'FE_SOURCE_FORM'));
  const shared = { '../package.json': JSON.stringify({ private: true, workspaces: ['fe/apps/*', 'fe/packages/*'] }), 'packages/fixture-ui/package.json': JSON.stringify({ name: '@fixture/ui' }) };
  assert.deepEqual(two({ ...shared, [`${S}/components/blocks/Card/index.tsx`]: 'export const Card = 1;\n' }), []);
  const part = `${S}/components/composites/CardHead`;
  for (const from of ['@/modules/types/card', '../../../modules/types/card']) {
    assert.deepEqual(two({ ...shared, [`${S}/modules/types/card.ts`]: 'export type Card = string;\n', [`${part}/index.tsx`]: `import type { Card } from '${from}';\nexport const CardHead = (card: Card) => card;\n`, [`${part}/classNames.ts`]: 'export const NAMES = {};\n' }), [], from);
  }
  assert.deepEqual(two({ ...shared, [`${part}/index.tsx`]: "import { NAMES } from './classNames';\nexport const CardHead = NAMES;\n", [`${part}/classNames.ts`]: 'export const NAMES = {};\n' }), [
    `FE_SOURCE_FORM ${part}/classNames.ts:1`, `FE_SOURCE_FORM ${part}/index.tsx:1`,
  ]);
  assert.deepEqual(two({ ...shared, [`${S}/components/leaves/Mark/index.tsx`]: 'export const Mark = 1;\n', 'packages/fixture-ui/src/blocks/Card/index.tsx': 'export const Card = 1;\n' }), [
    `FE_SOURCE_FORM ${S}/components/leaves/Mark/index.tsx:1`, 'FE_SOURCE_FORM packages/fixture-ui/src/blocks/Card/index.tsx:1',
  ]);
});

/** Every finding of these rules over an app with these files, the fixture's placeholders left out. */
const all = (t: TestContext, files: FileMap): string[] => said(judged(t, RULES, { profile: 'fe', files, declaration: { grammar: 'core' } })).filter(line => !line.includes('.keep'));

test('a stray file is told once, by the slot that refuses it', (t) => {
  for (const file of [`${S}/components/leaves/Mark/utils/sum.ts`, `${S}/features/pages/Home/blocks/Card.tsx`, `${S}/app/api/pay/route.ts`, `${S}/app/orders/page.tsx`,
    `${S}/hooks/useCart.ts`, `${S}/hooks/cart/sum.ts`, `${S}/hooks/cart/user.ts`, `${S}/hooks/cart/useCart.server.ts`, `${S}/components/blocks/Card/card.css`, `${S}/modules/cart/cart.css`]) {
    const code = file.endsWith('page.tsx') ? 'export default function Page() { return null; }\n' : '';
    assert.deepEqual(all(t, { [file]: code }), [`FE_SLOT_FILE_ROLE ${file}:1`], file);
  }
  assert.deepEqual(all(t, { [`${S}/modules/brand/brand.css`]: '', [`${S}/app/globals.css`]: '', [`${S}/app/health/live/route.ts`]: '', [`${S}/hooks/cart/useCart.ts`]: '', [`${S}/hooks/cart/og.server.ts`]: '' }), []);
  // A picture beside the code is HFS_STATIC_ASSET_OUTSIDE_STATICS's alone.
  assert.deepEqual(all(t, { [`${S}/components/leaves/Mark/a.png`]: '' }), []);
});

test('a page default-exports one function of its own file', (t) => {
  const page = `${S}/app/[locale]/page.tsx`;
  for (const code of ["export { Home as default } from './other';\n", "export { Page as default } from './other';\n", "import Page from './other';\nexport default Page;\n"]) {
    assert.equal(of(t, 'FE_SOURCE_FORM', { [page]: code }).length, 1, code);
  }
});

test('a shape record is read by the gallery alone', (t) => {
  const index = `${S}/components/leaves/Mark/index.tsx`;
  assert.deepEqual(all(t, { [index]: "import shape from './shape.json';\nexport const Mark = shape;\n" }), [`FE_SHAPE_IMPORT ${index}:1`]);
});

test('a shared component package holds tiers and declared entries, no helper folder', (t) => {
  const manifest = { '../package.json': JSON.stringify({ private: true, workspaces: ['fe/apps/*', 'fe/packages/*'] }), 'packages/fixture-ui/package.json': JSON.stringify({ name: '@fixture/ui', scripts: { build: 'tsc' }, exports: { '.': './dist/index.js' } }), 'packages/fixture-ui/src/leaves/Mark/index.tsx': 'export const Mark = 1;\n' };
  const of2 = (files: FileMap): string[] => said(judged(t, RULES, { profile: 'fe', files: { ...manifest, ...files }, declaration: { optionalSlots: ['repo.packages', 'fe.package.ui'], grammar: 'core' } })).filter(line => !line.includes('.keep'));
  assert.deepEqual(of2({ 'packages/fixture-ui/src/shells/a.ts': 'export const a = 1;\n' }), ['FE_PACKAGE_SHAPE packages/fixture-ui/src/shells/a.ts:1']);
  assert.deepEqual(of2({ 'packages/fixture-ui/src/leaves/Mark/utils/sum.ts': 'export const sum = 1;\n' }), ['FE_SOURCE_FORM packages/fixture-ui/src/leaves/Mark/utils/sum.ts:1']);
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
