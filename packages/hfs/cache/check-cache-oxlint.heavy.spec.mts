// The configuration of the `oxlint` step against the installed oxlint: every rule it names exists and finds its fault, on its side alone (contexts/work/lane.md).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { nativeTestNode } from '../test/fixtures/heavy-node.mts';
import { BACK_END_RULES, NOT_IN_SPECS, OXLINT_CONFIG, createOxlintRun, oxlintScopes, type FRONT_END_RULES } from './oxlint-family.mjs';

const TSCONFIG = JSON.stringify({ compilerOptions: { strict: true, noEmit: true, module: 'nodenext', target: 'es2023', lib: ['es2023', 'dom'], jsx: 'preserve', types: [] }, include: ['**/*.ts', '**/*.tsx'] });
const COMMON = "const later = async (): Promise<number> => { await Promise.resolve(); return 1; };\nconst list = [1];\n";

/** One fault of each rule both sides answer to; a file each, named by the rule. */
const FAULTS: Readonly<Record<string, string>> = {
  'typescript/no-floating-promises': `${COMMON}export const run = (): void => { later(); };\n`,
  'typescript/no-misused-promises': `${COMMON}export const run = (): number => { if (later()) return 1; return 2; };\n`,
  'typescript/await-thenable': 'export const run = async (): Promise<void> => { await 1; };\n',
  'typescript/require-await': 'export const run = async (): Promise<number> => 1;\n',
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
  'import/first': "export const run = 1;\nimport { other } from './other.js';\nexport const two = other;\n",
  'import/no-duplicates': "import { other } from './other.js';\nimport { more } from './other.js';\nexport const run = other + more;\n",
  'eslint/no-await-in-loop': `${COMMON}export const run = async (): Promise<void> => { for (const one of list) { await later(); String(one); } };\n`,
  'eslint/no-empty': 'export const run = (): void => { try { String(1); } catch {} };\n',
  'eslint/no-empty-function': 'export const run = (): void => {};\n',
  'eslint/no-console': "export const run = (): void => { console.log('a'); };\n",
  'unicorn/prefer-code-point': "export const run = 'a'.charCodeAt(0);\n",
  'unicorn/prefer-string-raw': "export const run = 'C:\\\\\\\\a\\\\\\\\b';\n",
  'unicorn/prefer-export-from': "import { other } from './other.js';\nexport { other };\n",
  'eslint/no-nested-ternary': 'export const run = (a: boolean, b: boolean): number => (a ? 1 : b ? 2 : 3);\n',
  'eslint/no-void': 'export const run = (): undefined => void 0;\n',
  'eslint/no-unused-vars': 'export const run = (): number => { const unused = 1; return 2; };\n',
  'eslint/max-params': 'export const run = (a: number, b: number, c: number, d: number, e: number, f: number, g: number, h: number): number => a + b + c + d + e + f + g + h;\n',
  'eslint/no-warning-comments': `// ${['to', 'do'].join('')} later\nexport const run = 1;\n`,
};
const BACK_END: Readonly<Record<(typeof BACK_END_RULES)[number], string>> = {
  'typescript/no-unsafe-function-type': 'export type Run = Function;\n',
  'typescript/no-implied-eval': "export const run = (): void => { setTimeout('a()', 1); };\n",
  'typescript/no-unnecessary-type-parameters': 'export const run = <T,>(a: T): string => String(typeof a);\n',
  'eslint/no-eval': "export const run = (): void => { eval('1'); };\n",
  'eslint/no-new-func': "export const run = (): unknown => new Function('return 1');\n",
  'eslint/preserve-caught-error': "export const run = (): void => { try { String(1); } catch (error) { throw new Error('a'); } };\n",
  'oxc/no-const-enum': 'export const enum Run { A = 1 }\n',
};
const FRONT_END: Readonly<Record<(typeof FRONT_END_RULES)[number], string>> = {
  'react/jsx-key': 'export const Run = () => <ul>{[1].map((one) => <li>{one}</li>)}</ul>;\n',
  'react/no-array-index-key': 'export const Run = () => <ul>{[1].map((one, at) => <li key={at}>{one}</li>)}</ul>;\n',
  'react/no-unstable-nested-components': 'export const Run = () => { const Inner = () => <b>a</b>; return <Inner />; };\n',
  'react/rules-of-hooks': "import { useState } from 'react';\nexport const Run = ({ a }: { a: boolean }) => { if (a) { useState(1); } return <b>a</b>; };\n",
  'react/exhaustive-deps': "import { useEffect } from 'react';\nexport const Run = ({ a }: { a: string }) => { useEffect(() => { String(a); }, []); return <b>a</b>; };\n",
  'react/jsx-no-useless-fragment': 'export const Run = () => <><b>a</b></>;\n',
  'react/no-children-prop': "import { Box } from './box.js';\nexport const Run = () => <Box children=\"a\" />;\n",
  'react/hook-use-state': "import { useState } from 'react';\nexport const Run = () => { const [a, change] = useState(1); return <b onClick={() => { change(2); }}>{a}</b>; };\n",
  'jsx-a11y/media-has-caption': 'export const Run = () => <video src="a" />;\n',
  'jsx-a11y/prefer-tag-over-role': 'export const Run = () => <div role="button">a</div>;\n',
};
const JEST = 'jest/expect-expect';
const SPEC_WITHOUT = "import { it } from '@jest/globals';\nit('runs', () => { String(1); });\n";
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

test('every rule of the configuration finds its fault, those of one side on that side alone', async (t) => {
  const named = Object.keys((JSON.parse(fs.readFileSync(OXLINT_CONFIG, 'utf8')) as { rules: object }).rules);
  assert.deepEqual([...Object.keys(FAULTS), ...Object.keys(BACK_END), ...Object.keys(FRONT_END), JEST].sort(), [...named].sort(), 'a rule without a planted fault is not proved');
  const at = (dir: string, faults: Readonly<Record<string, string>>, end: string): Record<string, string> => Object.fromEntries(Object.entries(faults).map(([rule, text]) => [`${dir}/${fileOf(rule, end)}`, text]));
  const BE = 'be/src';
  const FE = 'fe/apps/web/src';
  const files: Record<string, string> = {
    ...at(BE, FAULTS, '.ts'), ...at(BE, BACK_END, '.ts'), ...at(FE, FAULTS, '.ts'), ...at(FE, BACK_END, '.ts'), ...at(FE, FRONT_END, '.tsx'),
    [`${BE}/other.ts`]: 'export const other = 1;\nexport const more = 2;\n', [`${FE}/other.ts`]: 'export const other = 1;\nexport const more = 2;\n', [`${FE}/box.tsx`]: 'export const Box = ({ children }: { children: string }) => <b>{children}</b>;\n',
    [`${BE}/a.spec.ts`]: SPEC_WITHOUT,
  };
  const found = await judged(app(t, files), files);
  const missed = (dir: string, faults: Readonly<Record<string, string>>, end: string): string[] => Object.keys(faults).filter((rule) => found.get(`${dir}/${fileOf(rule, end)}`)?.has(rule) !== true);
  assert.deepEqual({ be: missed(BE, FAULTS, '.ts'), beOnly: missed(BE, BACK_END, '.ts'), fe: missed(FE, FAULTS, '.ts'), feOnly: missed(FE, FRONT_END, '.tsx') }, { be: [], beOnly: [], fe: [], feOnly: [] });
  assert.deepEqual(missed(FE, BACK_END, '.ts').sort(), [...BACK_END_RULES].sort(), 'the front end does not answer to the rules of the back end');
  assert.ok(found.get(`${BE}/a.spec.ts`)?.has(JEST));
  assert.equal(found.has(`${BE}/other.ts`), false, 'a clean file has no finding');
});

test('a spec is free of the rules of style, a comment for ESLint switches nothing off, and a configuration of the app is not read', async (t) => {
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
  assert.equal([...(found.get('be/src/loop.spec.ts') ?? [])].some((rule) => NOT_IN_SPECS.has(rule)), false);
  assert.deepEqual([...(found.get('be/src/off.ts') ?? [])], ['eslint/no-console']);
});
