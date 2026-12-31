// fe-owners.spec.mts - one library per concern, one i18n stack, and what a route file declares and mounts.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../../test/helpers/side-fixture.mjs';
import { judged, said } from '../../../../../../test/helpers/tree-fixture.mjs';
import { FE_OWNER_RULES as RULES } from './fe-owners.mjs';

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';
const UTIL = `${S}/modules/utils/a.ts`;

test('a library the Grammar alone reaches is not imported by the app; what the manifest forbids is told there', (t) => {
  assert.deepEqual(of(t, 'FE_STACK_FORBIDDEN', { [UTIL]: "import clsx from 'clsx';\nimport moment from 'moment';\n", [`${S}/modules/utils/b.ts`]: "import { Fragment } from '@starci/grammar';\nimport 'elkjs';\n" }), []);
  assert.deepEqual(of(t, 'FE_STACK_FORBIDDEN', { [UTIL]: "import { ReactFlow } from '@xyflow/react';\n" }), [`FE_STACK_FORBIDDEN ${UTIL}:1`]);
});

test('the proxy takes no routes barrel', (t) => {
  const proxy = `${S}/proxy.ts`;
  const routes = { [`${S}/modules/routes/index.ts`]: 'export const r = 1;\n' };
  assert.deepEqual(of(t, 'FE_I18N_PLACEMENT', { ...routes, [proxy]: "import createProxy from '@starci/next-i18n/proxy';\nexport default createProxy({});\n" }), []);
  assert.deepEqual(of(t, 'FE_I18N_PLACEMENT', { ...routes, [proxy]: "import { r } from './modules/routes';\nexport default r;\n" }), [`FE_I18N_PLACEMENT ${proxy}:1`]);
});

test('navigation knows the locale, and one module loads the font', (t) => {
  assert.deepEqual(of(t, 'FE_I18N_NAVIGATION', { [UTIL]: "import { notFound } from 'next/navigation';\nimport type Link from 'next/link';\n", [`${S}/modules/routes/index.ts`]: "import Link from 'next/link';\n" }), []);
  assert.deepEqual(of(t, 'FE_I18N_NAVIGATION', { [UTIL]: "import Link from 'next/link';\nimport { useRouter } from 'next/navigation';\n" }), [`FE_I18N_NAVIGATION ${UTIL}:1`, `FE_I18N_NAVIGATION ${UTIL}:2`]);
  assert.deepEqual(of(t, 'FE_FONT_OWNER', { [`${S}/modules/brand/font.ts`]: "import { Inter } from 'next/font/google';\n", [`${S}/app/[locale]/layout.tsx`]: "import { Inter } from 'next/font/google';\n" }), []);
  assert.deepEqual(of(t, 'FE_FONT_OWNER', { [UTIL]: "import { Inter } from 'next/font/google';\n" }), [`FE_FONT_OWNER ${UTIL}:1`]);
});

test('a page exports its metadata', (t) => {
  const page = `${S}/app/[locale]/page.tsx`;
  assert.deepEqual(of(t, 'FE_PAGE_METADATA_MISSING', { [page]: 'export const metadata = {};\nconst Page = () => null;\nexport default Page;\n' }), []);
  assert.deepEqual(of(t, 'FE_PAGE_METADATA_MISSING', { [page]: 'export default function Page() {}\n' }), [`FE_PAGE_METADATA_MISSING ${page}:1`]);
});

test('a mounting route file imports one feature and declares no second component', (t) => {
  const at = `${S}/app/[locale]/layout.tsx`;
  const features = { [`${S}/features/layouts/Shell/index.tsx`]: 'export const Shell = 1;\n', [`${S}/features/layouts/Side/index.tsx`]: 'export const Side = 1;\n' };
  const one = "import { Shell } from '../../features/layouts/Shell';\nconst Layout = () => <Shell />;\nexport default Layout;\n";
  assert.deepEqual(of(t, 'FE_ROUTE_FILES_THIN', { ...features, [at]: one }), []);
  assert.deepEqual(of(t, 'FE_ROUTE_FILES_THIN', { ...features, [at]: `import { Side } from '../../features/layouts/Side';\n${one}const Extra = () => null;\n` }), [`FE_ROUTE_FILES_THIN ${at}:1`, `FE_ROUTE_FILES_THIN ${at}:5`]);
});
