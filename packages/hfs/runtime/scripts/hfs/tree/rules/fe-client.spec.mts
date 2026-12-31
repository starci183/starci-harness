// fe-client.spec.mts - the line between client and server: an app that keeps each demand and one that breaks it.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { FileMap } from '../../../../../test/helpers/hfs-arch-fixture.mjs';
import { judged, said } from '../../../../../test/helpers/tree-fixture.mjs';
import { FE_CLIENT_RULES as RULES } from './fe-client.mjs';

/** The findings of one code over an app with these files, paths from the fe side. */
const of = (t: TestContext, code: string, files: FileMap, apps?: { name: string; kind: string }[]): string[] => said(judged(t, RULES, { profile: 'fe', files, ...(apps ? { apps } : {}) }).filter(item => item.ruleId === code));
const S = 'apps/web/src';
const CLIENT = "'use client';\n";
const TSCONFIG = JSON.stringify({ compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', allowJs: true, noEmit: true }, include: ['src/**/*', 'apps/**/*', 'packages/**/*'] });

test('the client directive stands on a boundary', (t) => {
  assert.deepEqual(of(t, 'FE_CLIENT_BOUNDARY', { [`${S}/components/leaves/Mark/index.tsx`]: CLIENT, [`${S}/app/[locale]/providers.tsx`]: CLIENT, [`${S}/hooks/cart/useCart.ts`]: CLIENT }), []);
  assert.deepEqual(of(t, 'FE_CLIENT_BOUNDARY', { [`${S}/app/[locale]/page.tsx`]: CLIENT, [`${S}/modules/utils/a.ts`]: CLIENT }), [`FE_CLIENT_BOUNDARY ${S}/app/[locale]/page.tsx:1`, `FE_CLIENT_BOUNDARY ${S}/modules/utils/a.ts:1`]);
});

test('a client file imports no server API', (t) => {
  const at = `${S}/components/leaves/Mark/index.tsx`;
  assert.deepEqual(of(t, 'FE_CLIENT_SERVER_IMPORT', { [at]: `${CLIENT}import type { NextRequest } from 'next/server';\n`, [`${S}/modules/utils/a.ts`]: "import 'node:fs';\n" }), []);
  assert.deepEqual(of(t, 'FE_CLIENT_SERVER_IMPORT', { [at]: `${CLIENT}import 'server-only';\nimport { cookies } from 'next/headers';\nimport fs from 'node:fs';\n` }), [2, 3, 4].map(line => `FE_CLIENT_SERVER_IMPORT ${at}:${line}`));
});

test('a module that needs the server says so first', (t) => {
  const at = `${S}/modules/utils/a.ts`;
  const marked = { [`${S}/modules/utils/b.ts`]: "import 'server-only';\nexport const b = 1;\n" };
  assert.deepEqual(of(t, 'FE_SERVER_ONLY_MARK', { ...marked, [at]: "import 'server-only';\nimport { cookies } from 'next/headers';\nimport { b } from './b';\n", [`${S}/app/[locale]/page.tsx`]: "import 'next/headers';\n" }), []);
  assert.deepEqual(of(t, 'FE_SERVER_ONLY_MARK', { ...marked, [at]: "import { cookies } from 'next/headers';\nimport { b } from './b';\n" }), [`FE_SERVER_ONLY_MARK ${at}:1`, `FE_SERVER_ONLY_MARK ${at}:2`]);
});

test('no chain from a client module reaches the server', (t) => {
  const at = `${S}/components/leaves/Mark/index.tsx`;
  const chain = { [at]: `${CLIENT}import { a } from '../../../modules/utils/a';\n` };
  assert.deepEqual(of(t, 'FE_CLIENT_REACHES_SERVER', { ...chain, [`${S}/modules/utils/a.ts`]: "import type { b } from 'next/headers';\nexport const a = 1;\n" }), []);
  assert.deepEqual(of(t, 'FE_CLIENT_REACHES_SERVER', { ...chain, [`${S}/modules/utils/a.ts`]: "import { cookies } from 'next/headers';\nexport const a = cookies;\n" }), [`FE_CLIENT_REACHES_SERVER ${at}:2`]);
});

test('a server-safe entry reaches no hook and no client value', (t) => {
  const at = 'packages/ui/src/entries/safe.ts';
  const ui = {
    'tsconfig.json': TSCONFIG,
    '../package.json': JSON.stringify({ private: true, workspaces: ['fe/packages/*'] }), 'packages/ui/package.json': JSON.stringify({ name: '@fixture/ui' }),
    'packages/ui/src/button.tsx': `${CLIENT}export const Button = () => null;\nexport const sizes = 1;\nexport const draw = () => null;\n`,
    'packages/ui/src/text.ts': 'export const text = 1;\n',
  };
  assert.deepEqual(of(t, 'FE_ENTRY_REACHES_CLIENT', { ...ui, [at]: "export { Button, draw } from '../button';\nexport { text } from '../text';\n" }), []);
  assert.deepEqual(of(t, 'FE_ENTRY_REACHES_CLIENT', { ...ui, [at]: "export { sizes } from '../button';\n" }), [`FE_ENTRY_REACHES_CLIENT ${at}:1`]);
  assert.deepEqual(of(t, 'FE_ENTRY_REACHES_CLIENT', { ...ui, [at]: "export { text } from '../held';\n", 'packages/ui/src/held.ts': "import { useState } from 'react';\nexport const text = useState;\n" }), [`FE_ENTRY_REACHES_CLIENT ${at}:1`]);
  assert.deepEqual(of(t, 'FE_ENTRY_REACHES_CLIENT', { ...ui, [at]: "import * as react from 'react';\nexport const id = () => react.useId();\n" }), [`FE_ENTRY_REACHES_CLIENT ${at}:1`]);
});
