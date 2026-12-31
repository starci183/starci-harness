// fe-components.spec.mts - the split of a component and what its lower layers may import: an app that keeps each and one that breaks it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../test/helpers/tree-fixture.mjs';
import { FE_COMPONENT_RULES as RULES } from './fe-components.mjs';

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';
const BLOCK = `${S}/components/blocks/Card`;

test('class names stand in classNames.ts, and a pure half is reached by its own entry alone', (t) => {
  const block = { [`${BLOCK}/component.tsx`]: 'export const CardBase = 1;\n', [`${BLOCK}/classNames.ts`]: "import { cn } from '@starci/grammar';\n" };
  assert.deepEqual(of(t, 'FE_COMPONENT_API', { ...block, [`${BLOCK}/index.tsx`]: "import { CardBase } from './component';\nexport const Card = CardBase;\n" }), []);
  assert.deepEqual(of(t, 'FE_COMPONENT_API', { ...block, [`${BLOCK}/index.tsx`]: "import { cn } from 'x';\nexport { CardBase } from './component';\n" }), [`FE_COMPONENT_API ${BLOCK}/index.tsx:1`, `FE_COMPONENT_API ${BLOCK}/index.tsx:2`]);
  // Past another owner's entry is ARCH_OWNER_EXPORT_BYPASS's alone.
  assert.deepEqual(of(t, 'FE_COMPONENT_API', { ...block, [`${S}/components/leaves/Mark/index.tsx`]: "import { CardBase } from '../../blocks/Card/component';\n" }), []);
});

test('inside the shared package, one owner, a pure half is still reached by its own entry alone', (t) => {
  const files = {
    'packages/fixture-ui/package.json': JSON.stringify({ name: '@fixture/ui' }),
    'packages/fixture-ui/src/leaves/Card/component.tsx': 'export const CardBase = 1;\n',
    'packages/fixture-ui/src/leaves/Mark/index.tsx': "import { CardBase } from '../Card/component';\nexport const Mark = CardBase;\n",
  };
  assert.deepEqual(said(judged(t, RULES, { profile: 'fe', files, declaration: { optionalSlots: ['repo.packages', 'fe.package.ui'], grammar: 'core' } }).filter(item => item.ruleId === 'FE_COMPONENT_API')), ['FE_COMPONENT_API packages/fixture-ui/src/leaves/Mark/index.tsx:1']);
});

test('the Grammar Fragment opens the class names rule', (t) => {
  assert.deepEqual(of(t, 'FE_COMPONENT_API', { [`${BLOCK}/index.tsx`]: "import { Fragment } from '@starci/grammar';\nimport { cn } from 'x';\n" }), []);
});

test('a pure half reaches no data and no world', (t) => {
  const world = { [`${S}/hooks/cart/useCart.ts`]: 'export const useCart = () => 1;\n', [`${S}/hooks/cart/index.ts`]: "export * from './useCart';\n", [`${S}/modules/api/a.ts`]: 'export const a = 1;\n' };
  assert.deepEqual(of(t, 'FE_PURE_REACHES_DATA', { ...world, [`${BLOCK}/component.tsx`]: "import type { a } from '../../../modules/api/a';\n" }), []);
  assert.deepEqual(of(t, 'FE_PURE_REACHES_DATA', { ...world, [`${BLOCK}/component.tsx`]: "import { a } from '../../../modules/api/a';\nimport { useCart } from '../../../hooks/cart';\n" }), [`FE_PURE_REACHES_DATA ${BLOCK}/component.tsx:1`, `FE_PURE_REACHES_DATA ${BLOCK}/component.tsx:2`]);
  const right = "import { useState } from 'react';\n";
  const wrong = "import { useContext } from 'react';\nimport * as React from 'react';\nimport { useRouter } from 'next/navigation';\nimport 'next-intl';\n";
  assert.deepEqual(of(t, 'FE_PURE_WORLD_HOOK', { [`${BLOCK}/component.tsx`]: right }), []);
  assert.deepEqual(of(t, 'FE_PURE_WORLD_HOOK', { [`${BLOCK}/component.tsx`]: wrong }), [`FE_PURE_WORLD_HOOK ${BLOCK}/component.tsx:1`, `FE_PURE_WORLD_HOOK ${BLOCK}/component.tsx:2`]);
  assert.deepEqual(of(t, 'FE_PURE_WORLD_IMPORT', { [`${BLOCK}/component.tsx`]: right }), []);
  assert.deepEqual(of(t, 'FE_PURE_WORLD_IMPORT', { [`${BLOCK}/component.tsx`]: wrong }), [`FE_PURE_WORLD_IMPORT ${BLOCK}/component.tsx:3`]);
});

test('a layer under a block owns browser interaction only', (t) => {
  const at = `${S}/components/leaves/Mark/index.tsx`;
  const hooks = { [`${S}/hooks/ui/useOpen.ts`]: 'export const useOpen = () => 1;\n', [`${S}/hooks/cart/useCart.ts`]: 'export const useCart = () => 1;\n' };
  assert.deepEqual(of(t, 'FE_COMPONENT_WORLD_OWNERSHIP', { ...hooks, [at]: "import { useOpen } from '../../../hooks/ui/useOpen';\nimport { redirect } from 'next/navigation';\n", [`${BLOCK}/index.tsx`]: "import { useRouter } from 'next/navigation';\n" }), []);
  assert.deepEqual(of(t, 'FE_COMPONENT_WORLD_OWNERSHIP', { ...hooks, [at]: "import { useCart } from '../../../hooks/cart/useCart';\n" }), [`FE_COMPONENT_WORLD_OWNERSHIP ${at}:1`]);
  assert.deepEqual(of(t, 'FE_COMPONENT_WORLD_OWNERSHIP', { [at]: "import { useTranslations } from 'next-intl';\n" }), [`FE_COMPONENT_WORLD_OWNERSHIP ${at}:1`]);
});

test('a world import of a lower tier is told once, by its ownership', (t) => {
  const at = `${S}/components/leaves/Mark/component.tsx`;
  const findings = (code: string): string[] => said(judged(t, RULES, { profile: 'fe', files: { [`${S}/hooks/ui/useOpen.ts`]: 'export const useOpen = () => 1;\n', [at]: code } }));
  assert.deepEqual(findings("import { useTranslations } from 'next-intl';\n"), [`FE_COMPONENT_WORLD_OWNERSHIP ${at}:1`]);
  // What the pure half may not take is not lost: any name of the router, and a hook of `hooks/ui`; each import is told.
  assert.deepEqual(findings("import { notFound } from 'next/navigation';\nimport { useOpen } from '../../../hooks/ui/useOpen';\n"), [1, 2].map(line => `FE_COMPONENT_WORLD_OWNERSHIP ${at}:${line}`));
  // The request hooks of SWR are FE_SWR_OUTSIDE_FAMILY's.
  assert.deepEqual(findings("import useSWR from 'swr';\n"), []);
});
