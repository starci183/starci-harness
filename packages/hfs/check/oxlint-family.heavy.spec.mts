// The configuration of the `oxlint` step against the installed oxlint: every rule it names exists and finds its fault (contexts/work/lane.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';
import { OXLINT_CONFIG, createOxlintRun, oxlintScopes } from './oxlint-family.mjs';

const TSCONFIG = JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: 'nodenext', target: 'es2023', lib: ['es2023', 'dom'], jsx: 'preserve', types: [] }, include: ['**/*.ts', '**/*.tsx'] });
const COMMON = "const later = async (): Promise<number> => { await Promise.resolve(); return 1; };\nconst list = [1];\n";

/** One fault of each rule; a file each, named by the rule. */
const FAULTS: Readonly<Record<string, string>> = {
  'typescript/no-floating-promises': `${COMMON}export const run = (): void => { later(); };\n`,
  'typescript/no-misused-promises': `${COMMON}export const run = (): number => { if (later()) return 1; return 2; };\n`,
  'typescript/await-thenable': 'export const run = async (): Promise<void> => { await 1; };\n',
  'typescript/switch-exhaustiveness-check': "export const run = (kind: 'a' | 'b'): number => { switch (kind) { case 'a': return 1; } return 2; };\n",
  'typescript/no-unsafe-assignment': "export const run = (): void => { const read = JSON.parse('1'); String(read); };\n",
  'typescript/no-unsafe-member-access': "export const run = (): string => String(JSON.parse('1').a);\n",
  'typescript/no-unsafe-call': "export const run = (): void => { JSON.parse('1')(); };\n",
  'typescript/no-unsafe-return': "export const run = (): number => { return JSON.parse('1'); };\n",
  'typescript/no-unsafe-argument': "export const run = (): number => Math.abs(JSON.parse('1'));\n",
  'typescript/no-deprecated': '/** @deprecated gone */\nconst old = (): number => 1;\nexport const run = (): number => old();\n',
  'typescript/no-base-to-string': 'export const run = (): string => String({ a: 1 });\n',
  'typescript/no-explicit-any': 'export type Run = any;\n',
  'typescript/no-non-null-assertion': 'export const run = (a?: string): string => a!;\n',
  'typescript/consistent-type-assertions': "export const run = JSON.parse('1') as number;\n",
  'eslint/no-empty': 'export const run = (): void => { try { String(1); } catch {} };\n',
  'eslint/no-console': "export const run = (): void => { console.log('a'); };\n",
  'eslint/no-warning-comments': `// ${['to', 'do'].join('')} later\nexport const run = 1;\n`,
  'typescript/no-unsafe-function-type': 'export type Run = Function;\n',
  'typescript/no-implied-eval': "export const run = (): void => { setTimeout('a()', 1); };\n",
  'eslint/no-eval': "export const run = (): void => { eval('1'); };\n",
  'eslint/no-new-func': "export const run = (): unknown => new Function('return 1');\n",
  'eslint/preserve-caught-error': "export const run = (): void => { try { String(1); } catch (error) { throw new Error('a'); } };\n",
  'oxc/no-const-enum': 'export const enum Run { A = 1 }\n',
};
/** Those that need markup. */
const MARKUP: Readonly<Record<string, string>> = {
  'react/jsx-key': 'export const Run = () => <ul>{[1].map((one) => <li>{one}</li>)}</ul>;\n',
  'react/no-array-index-key': 'export const Run = () => <ul>{[1].map((one, at) => <li key={at}>{one}</li>)}</ul>;\n',
  'react/no-unstable-nested-components': 'export const Run = () => { const Inner = () => <b>a</b>; return <Inner />; };\n',
  'react/rules-of-hooks': "import { useState } from 'react';\nexport const Run = ({ a }: { a: boolean }) => { if (a) { useState(1); } return <b>a</b>; };\n",
  'react/exhaustive-deps': "import { useEffect } from 'react';\nexport const Run = ({ a }: { a: string }) => { useEffect(() => { String(a); }, []); return <b>a</b>; };\n",
  'jsx-a11y/media-has-caption': 'export const Run = () => <video src="a" />;\n',
};
const fileOf = (rule: string, end: string): string => `${rule.replace('/', '--')}${end}`;

function app(t: test.TestContext, files: Readonly<Record<string, string>>): string {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'hfs-oxlint-')));
  t.after(() => { fs.unlinkSync(path.join(root, 'node_modules')); fs.rmSync(root, { recursive: true, force: true }); });
  for (const [file, text] of Object.entries({ 'package.json': '{"type":"module"}\n', 'be/tsconfig.json': TSCONFIG, 'fe/apps/web/tsconfig.json': TSCONFIG, ...files })) { fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true }); fs.writeFileSync(path.join(root, file), text); }
  fs.symlinkSync(path.resolve(import.meta.dirname, '..', 'node_modules'), path.join(root, 'node_modules'), 'junction');
  return root;
}
/** The rules found in each file, by its name. */
async function judged(root: string, files: Readonly<Record<string, string>>): Promise<Map<string, Set<string>>> {
  const run = createOxlintRun({ appRoot: root, execute: nativeTestNode });
  const found = new Map<string, Set<string>>();
  for (const scope of oxlintScopes(Object.keys(files))) for (const finding of (await run(scope)).findings) found.set(finding.path, (found.get(finding.path) ?? new Set()).add(finding.rule));
  return found;
}

test('every rule of the configuration finds its fault', async (t) => {
  const config = JSON.parse(fs.readFileSync(OXLINT_CONFIG, 'utf8')) as { rules: object; overrides: readonly { rules: object }[] };
  const named = [config, ...config.overrides].flatMap(({ rules }) => Object.keys(rules));
  assert.deepEqual([...Object.keys(FAULTS), ...Object.keys(MARKUP)].sort(), [...named].sort(), 'a rule without a planted fault is not proved');
  const at = (dir: string, faults: Readonly<Record<string, string>>, end: string): Record<string, string> => Object.fromEntries(Object.entries(faults).map(([rule, text]) => [`${dir}/${fileOf(rule, end)}`, text]));
  const BE = 'be/src';
  const FE = 'fe/apps/web/src';
  const files: Record<string, string> = {
    ...at(BE, FAULTS, '.ts'), ...at(FE, FAULTS, '.ts'), ...at(FE, MARKUP, '.tsx'),
    [`${BE}/other.ts`]: 'export const other = 1;\n', [`${FE}/other.ts`]: 'export const other = 1;\n',
  };
  const found = await judged(app(t, files), files);
  const missed = (dir: string, faults: Readonly<Record<string, string>>, end: string): string[] => Object.keys(faults).filter((rule) => found.get(`${dir}/${fileOf(rule, end)}`)?.has(rule) !== true);
  assert.deepEqual({ be: missed(BE, FAULTS, '.ts'), fe: missed(FE, FAULTS, '.ts'), markup: missed(FE, MARKUP, '.tsx') }, { be: [], fe: [], markup: [] });
  assert.equal(found.has(`${BE}/other.ts`), false, 'a clean file has no finding');
});

test('right code passes: a function named like a hook on the back end, a component handed over as a prop, a switch with a default', async (t) => {
  const files: Record<string, string> = {
    'be/src/world.ts': 'const useWorld = (): number => 1;\nif (Number(process.env["A"]) > 1) useWorld();\nexport const world = 1;\n',
    'be/src/order.ts': "export const run = (kind: 'a' | 'b'): number => { switch (kind) { case 'a': return 1; default: return 2; } };\n",
    'fe/apps/web/src/frame.tsx': 'const Frame = ({ render }: { render: () => unknown }) => <b>{String(render())}</b>;\nexport const Run = () => <Frame render={() => <i>a</i>} />;\n',
    'fe/apps/web/src/useRun.ts': "import { useState } from 'react';\nexport const useRun = (a: boolean) => { if (a) useState(1); return 1; };\n",
  };
  const found = await judged(app(t, files), files);
  assert.equal(found.get('be/src/world.ts')?.has('react/rules-of-hooks') ?? false, false);
  assert.equal(found.get('be/src/order.ts')?.has('typescript/switch-exhaustiveness-check') ?? false, false);
  assert.equal(found.get('fe/apps/web/src/frame.tsx')?.has('react/no-unstable-nested-components') ?? false, false);
  assert.ok(found.get('fe/apps/web/src/useRun.ts')?.has('react/rules-of-hooks'), 'a hook of the front end lies in a .ts file too');
});

test('a comment for ESLint switches nothing off, and a configuration of the app is not read', async (t) => {
  const files: Record<string, string> = {
    'be/src/loop.spec.ts': `import { expect, it } from '@jest/globals';\n${COMMON}it('runs', async () => { for (const one of list) expect(await later()).toBe(one); later(); });\n`,
    'be/src/off.ts': `/* ${['eslint', '-disable'].join('')} */\n${FAULTS['eslint/no-console'] ?? ''}`,
    'be/.oxlintrc.json': '{"rules":{"no-console":"off"}}\n',
    // This package installs no Jest: without the types the runner's names are untyped, and the rules of unsafe values would speak of the spec.
    'be/src/jest.d.ts': "declare module '@jest/globals' {\n  export const it: (name: string, run: () => void | Promise<void>) => void;\n  export const expect: (value: unknown) => { toBe: (other: unknown) => void };\n}\n",
  };
  const root = app(t, files);
  fs.writeFileSync(path.join(root, '.oxlintrc.json'), '{"rules":{"no-console":"off"}}\n');
  const found = await judged(root, files);
  assert.deepEqual([...(found.get('be/src/loop.spec.ts') ?? [])], ['typescript/no-floating-promises']);
  assert.deepEqual([...(found.get('be/src/off.ts') ?? [])], ['eslint/no-console']);
});
