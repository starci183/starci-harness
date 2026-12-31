// fe-client.spec.mts - the line between client and server: an app that keeps each demand and one that breaks it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../test/helpers/tree-fixture.mjs';
import { FE_CLIENT_RULES as RULES } from './fe-client.mjs';

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';
const CLIENT = "'use client';\n";

test('the client directive stands on a boundary', (t) => {
  assert.deepEqual(of(t, 'FE_CLIENT_BOUNDARY', { [`${S}/components/leaves/Mark/index.tsx`]: CLIENT, [`${S}/app/[locale]/providers.tsx`]: CLIENT, [`${S}/hooks/cart/useCart.ts`]: CLIENT }), []);
  assert.deepEqual(of(t, 'FE_CLIENT_BOUNDARY', { [`${S}/app/[locale]/page.tsx`]: CLIENT, [`${S}/modules/utils/a.ts`]: CLIENT }), [`FE_CLIENT_BOUNDARY ${S}/app/[locale]/page.tsx:1`, `FE_CLIENT_BOUNDARY ${S}/modules/utils/a.ts:1`]);
});

test('a module that needs the server says so first', (t) => {
  const at = `${S}/modules/utils/a.ts`;
  const marked = { [`${S}/modules/utils/b.ts`]: "import 'server-only';\nexport const b = 1;\n" };
  assert.deepEqual(of(t, 'FE_SERVER_ONLY_MARK', { ...marked, [at]: "import 'server-only';\nimport { cookies } from 'next/headers';\nimport { b } from './b';\n", [`${S}/app/[locale]/page.tsx`]: "import 'next/headers';\n" }), []);
  assert.deepEqual(of(t, 'FE_SERVER_ONLY_MARK', { ...marked, [at]: "import { cookies } from 'next/headers';\nimport { b } from './b';\n" }), [`FE_SERVER_ONLY_MARK ${at}:1`, `FE_SERVER_ONLY_MARK ${at}:2`]);
});
