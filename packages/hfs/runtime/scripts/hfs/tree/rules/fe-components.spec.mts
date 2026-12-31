// fe-components.spec.mts - the split of a component and what its lower layers may import: an app that keeps each and one that breaks it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../test/helpers/hfs-arch-fixture.mjs';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { FE_COMPONENT_RULES as RULES } from './fe-components.mjs';

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';
const BLOCK = `${S}/components/blocks/Card`;

test('class names stand in classNames.ts, and a pure half is reached by its own entry alone', (t) => {
  const block = { [`${BLOCK}/component.tsx`]: 'export const CardBase = 1;\n', [`${BLOCK}/classNames.ts`]: "import { cn } from '@starci/grammar';\n" };
  assert.deepEqual(of(t, 'FE_COMPONENT_API', { ...block, [`${BLOCK}/index.tsx`]: "import { CardBase } from './component';\nexport const Card = CardBase;\n" }), []);
  assert.deepEqual(of(t, 'FE_COMPONENT_API', {
    ...block,
    [`${BLOCK}/index.tsx`]: "import { cn } from 'x';\nexport { CardBase } from './component';\n",
    [`${S}/components/leaves/Mark/index.tsx`]: "import { CardBase } from '../../blocks/Card/component';\n",
  }), [`FE_COMPONENT_API ${BLOCK}/index.tsx:1`, `FE_COMPONENT_API ${BLOCK}/index.tsx:2`, `FE_COMPONENT_API ${S}/components/leaves/Mark/index.tsx:1`]);
});

test('the Grammar Fragment opens the class names rule', (t) => {
  assert.deepEqual(of(t, 'FE_COMPONENT_API', { [`${BLOCK}/index.tsx`]: "import { Fragment } from '@starci/grammar';\nimport { cn } from 'x';\n" }), []);
});

test('components enter data hooks through the barrel, and a pure half reaches no data and no world', (t) => {
  const world = { [`${S}/hooks/cart/useCart.ts`]: 'export const useCart = () => 1;\n', [`${S}/hooks/cart/index.ts`]: "export * from './useCart';\n", [`${S}/modules/api/a.ts`]: 'export const a = 1;\n' };
  assert.deepEqual(of(t, 'FE_COMPONENT_DEEP_HOOK_IMPORT', { ...world, [`${BLOCK}/index.tsx`]: "import { useCart } from '../../../hooks/cart';\n" }), []);
  assert.deepEqual(of(t, 'FE_COMPONENT_DEEP_HOOK_IMPORT', { ...world, [`${BLOCK}/index.tsx`]: "import { useCart } from '../../../hooks/cart/useCart';\n" }), [`FE_COMPONENT_DEEP_HOOK_IMPORT ${BLOCK}/index.tsx:1`]);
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
