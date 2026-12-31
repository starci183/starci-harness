// fe-hooks.spec.mts - where a hook is declared, what `hooks/` holds and who reaches for SWR: an app that keeps each and one that breaks it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../test/helpers/tree-fixture.mjs';
import { DECLARED_MOLDS } from '../../mold.mjs';
import { FE_HOOK_RULES } from './fe-hooks.mjs';
const RULES = [...FE_HOOK_RULES, DECLARED_MOLDS];

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';

test('a hook is declared under hooks, whether by its own name or the name it is exported under', (t) => {
  assert.deepEqual(of(t, 'FE_CUSTOM_HOOK_LOCATION', {
    [`${S}/hooks/cart/useCart.ts`]: 'export const useCart = () => 1;\n',
    [`${S}/redux/hooks.ts`]: 'export const useAppStore = () => 1;\n',
    [`${S}/modules/utils/a.ts`]: 'export const useful = () => 1;\nexport const useAge = 3;\n',
    [`${S}/modules/utils/b.ts`]: "const kit = create(1);\nconst { useRouter } = kit;\nexport const go = () => useRouter();\n",
  }), []);
  assert.deepEqual(of(t, 'FE_CUSTOM_HOOK_LOCATION', {
    [`${S}/modules/utils/a.ts`]: 'export function useCart() { return 1; }\nexport const useStore = create(1);\nconst read = () => 1;\nexport { read as useRead };\nexport class A { useThing() {} }\n',
  }), [1, 2, 3, 5].map(line => `FE_CUSTOM_HOOK_LOCATION ${S}/modules/utils/a.ts:${line}`));
});

test('a hook file exports one hook that is a function, and at most its key', (t) => {
  const right = { [`${S}/hooks/cart/index.ts`]: "export * from './useCart';\n", [`${S}/hooks/cart/useCart.ts`]: "export const CART_SWR_KEY = 'c';\nexport const useCart = () => 1;\n", [`${S}/hooks/cart/cart.shared.ts`]: 'export const sum = () => 1;\n', [`${S}/hooks/cart/title.server.ts`]: "import 'server-only';\nexport const readTitle = () => 1;\n" };
  assert.deepEqual(of(t, 'FE_HOOKS_ARE_HOOKS', right), []);
  assert.deepEqual(of(t, 'FE_HOOKS_ARE_HOOKS', {
    [`${S}/hooks/cart/useCart.ts`]: "import 'server-only';\nexport const sum = () => 1;\nexport const useCart = () => 1;\nexport const useOther = 1;\n",
    [`${S}/hooks/cart/useName.ts`]: "export { useCart } from './useCart';\n",
    [`${S}/hooks/cart/useNone.ts`]: 'export default function useNone() {}\n',
    [`${S}/hooks/cart/cart.shared.ts`]: 'export const useShared = () => 1;\n',
    [`${S}/hooks/cart/total.ts`]: 'export const a = 1;\n',
    [`${S}/hooks/loose.ts`]: '',
    [`${S}/hooks/rhf/Cart.ts`]: '',
  }), [
    `FE_HOOKS_ARE_HOOKS ${S}/hooks/cart/cart.shared.ts:1`, `FE_HOOKS_ARE_HOOKS ${S}/hooks/cart/total.ts:1`,
    ...[1, 2, 4, 4].map(line => `FE_HOOKS_ARE_HOOKS ${S}/hooks/cart/useCart.ts:${line}`),
    `FE_HOOKS_ARE_HOOKS ${S}/hooks/cart/useName.ts:1`, `FE_HOOKS_ARE_HOOKS ${S}/hooks/cart/useNone.ts:1`, `FE_HOOKS_ARE_HOOKS ${S}/hooks/loose.ts:1`, `FE_HOOKS_ARE_HOOKS ${S}/hooks/rhf/Cart.ts:1`,
  ].sort());
});

test('a domain has one shared file, and writes a helper once', (t) => {
  assert.deepEqual(of(t, 'FE_HOOKS_ARE_HOOKS', { [`${S}/hooks/cart/useA.ts`]: 'export const useA = () => 1;\nconst sum = 1;\n', [`${S}/hooks/cart/useB.ts`]: 'export const useB = () => 1;\n' }), []);
  assert.deepEqual(of(t, 'FE_HOOKS_ARE_HOOKS', { [`${S}/hooks/cart/useA.ts`]: 'export const useA = () => 1;\nconst sum = () => 1;\n', [`${S}/hooks/cart/useB.ts`]: 'export const useB = () => 1;\nfunction sum() {}\n', [`${S}/hooks/cart/other.shared.ts`]: '' }), [
    `FE_HOOKS_ARE_HOOKS ${S}/hooks/cart/other.shared.ts:1`, `FE_HOOKS_ARE_HOOKS ${S}/hooks/cart/other.shared.ts:1`, `FE_HOOKS_ARE_HOOKS ${S}/hooks/cart/useB.ts:2`,
  ]);
});

test('the request hooks of SWR are imported by the SWR family alone', (t) => {
  assert.deepEqual(of(t, 'FE_SWR_OUTSIDE_FAMILY', {
    [`${S}/hooks/swr/api/graphql/queries/useQueryCartSwr.ts`]: "import useSWR from 'swr';\nexport const useCartSwr = () => useSWR;\n",
    [`${S}/modules/utils/a.ts`]: "import { mutate, SWRConfig } from 'swr';\nimport type { SWRResponse } from 'swr';\n",
  }), []);
  assert.deepEqual(of(t, 'FE_SWR_OUTSIDE_FAMILY', {
    [`${S}/modules/utils/a.ts`]: "import useSWR from 'swr';\nimport { useSWRMutation } from 'swr/mutation';\nimport * as swr from 'swr';\nexport * from 'swr';\n",
  }), [1, 2, 3, 4].map(line => `FE_SWR_OUTSIDE_FAMILY ${S}/modules/utils/a.ts:${line}`));
});

test('the slot of the SWR hooks asks a hook file for its hook and its library', (t) => {
  const at = `${S}/hooks/swr/api/graphql/queries/useQueryCartSwr.ts`;
  assert.deepEqual(of(t, 'FE_HOOKS_ARE_HOOKS', { [at]: "import useSWR from 'swr';\nexport const useCartSwr = () => useSWR;\n" }), []);
  assert.deepEqual(of(t, 'FE_HOOKS_ARE_HOOKS', { [at]: 'export const useCart = () => 1;\n' }), [`FE_HOOKS_ARE_HOOKS ${at}`, `FE_HOOKS_ARE_HOOKS ${at}`]);
});
