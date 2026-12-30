// proves: FE_HOOKS_ARE_HOOKS
import assert from 'node:assert/strict';
import test from 'node:test';
import { assertMoldCases } from '../../../../test/helpers/fe-mold-fixture.mjs';
import { archFixture, findings, runArch } from '../../../../test/helpers/hfs-arch-fixture.mjs';

const tsconfig = (options: object, include: string[]): string => `${JSON.stringify({
  compilerOptions: { target: 'ES2022', module: 'ESNext', moduleResolution: 'Bundler', jsx: 'preserve', strict: true, noEmit: true, types: [], lib: ['ES2022', 'DOM'], ...options },
  include,
})}\n`;

test('the hooks mold answers every case of hooks-folder-holds-hooks-only', (t) => assertMoldCases(t, 'fe-hooks-mold', () => 'feHooksMold', { renames: true }));

test('a file is typed under its own app\'s tsconfig, not under the side\'s one that lists it too', (t) => {
  const web = 'apps/web/src';
  const root = archFixture(t, {
    profile: 'fe',
    apps: [{ name: 'web', kind: 'next' }],
    files: {
      // The side's tsconfig lists every file and knows no alias, as the scaffold lays it.
      'tsconfig.json': tsconfig({}, ['apps/**/*']),
      'apps/web/tsconfig.json': tsconfig({ paths: { '@/*': ['./src/*'] } }, ['src/**/*']),
      [`${web}/hooks/auth/useCan.ts`]: '"use client"\nimport { useOpen } from "@/hooks/menu"\nexport const useCan = (): boolean => useOpen()\n',
      [`${web}/hooks/auth/index.ts`]: 'export { useCan } from "./useCan"\n',
      [`${web}/hooks/menu/useOpen.ts`]: '"use client"\nimport { useState } from "react"\nexport const useOpen = (): boolean => useState(false)[0]\n',
      [`${web}/hooks/menu/index.ts`]: 'export { useOpen } from "./useOpen"\n',
    },
  });
  assert.deepEqual(findings(runArch(root), 'FE_HOOKS_ARE_HOOKS').map((found) => `${found.path}: ${found.message}`), []);
});
