// The files that take a changed name (cache/changed-names.mts): what of a signature reaches which importer, and what reaches nobody.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import ts from 'typescript';
import { takersOf } from '../cache/changed-names.mjs';

const ROOT = path.resolve('/side');
/** The takers in a side of `files` whose `changed` files read as given at the base. */
const takers = (files: Record<string, string>, changed: Record<string, string | null>): string[] => {
  const at = new Map(Object.entries(files).map(([file, text]) => [path.join(ROOT, file), text]));
  const known = (file: string): string | undefined => at.get(path.normalize(file));
  const host = { ts, sideRoot: ROOT, readText: (file: string) => known(file) ?? null, fileExists: (file: string) => known(file) !== undefined, directoryExists: () => true };
  return takersOf(host, Object.keys(files), new Map(Object.entries(changed).map(([file, before]) => [file, { before, after: files[file] ?? null }])));
};
const TOOLS = 'export function tool(a: string): string { return a; }\nexport const other: number = 1;\n';
const USES = "import { tool } from './tools';\nexport const used: string = tool('x');\n";
const OTHER = "import { other } from './tools';\nexport const two: number = other;\n";

test('a changed signature reaches the files that import that name, not those that import another name of the file', () => {
  assert.deepEqual(takers({ 'tools.ts': TOOLS, 'uses.ts': USES, 'other.ts': OTHER }, { 'tools.ts': TOOLS.replace('a: string)', 'a: unknown)') }), ['uses.ts']);
});

test('a body, a new export and a new file reach nobody', () => {
  const files = { 'tools.ts': TOOLS, 'uses.ts': USES, 'other.ts': OTHER };
  assert.deepEqual(takers(files, { 'tools.ts': TOOLS.replace('return a;', "return a + '';") }), []);
  assert.deepEqual(takers(files, { 'tools.ts': TOOLS.replace('export const other: number = 1;\n', '') }), []);
  assert.deepEqual(takers(files, { 'tools.ts': null }), []);
});

test('a type changes every export of its file that names it, however far, and an inferred export changes with its file', () => {
  const now = 'interface Inner { a: string }\ninterface Options { inner: Inner }\nexport function tool(options: Options): void { void options; }\nexport const other: number = 1;\n';
  const files = { 'tools.ts': now, 'uses.ts': USES, 'other.ts': OTHER };
  assert.deepEqual(takers(files, { 'tools.ts': now.replace('a: string', 'a: number') }), ['uses.ts']);
  const inferred = "import { make } from './make';\nexport const tool = make();\nexport const other: number = 1;\n";
  assert.deepEqual(takers({ ...files, 'tools.ts': inferred, 'make.ts': 'export const make = (): string => "";\n' }, { 'tools.ts': inferred.replace('make()', 'make().length') }), ['uses.ts']);
});

test('a name is followed through re-exports, renamed or not, and an import handed on; the file that only hands it on is not judged', () => {
  const files = {
    'tools.ts': TOOLS, 'index.ts': "export * from './tools';\n", 'public.ts': "export { tool as utensil } from './index';\n", 'passed.ts': "import { tool } from './tools';\nexport { tool as handed };\n",
    'a.ts': "import { utensil } from './public';\nutensil('x');\n", 'b.ts': "import { handed } from './passed';\nhanded('x');\n", 'c.ts': "import { other } from './index';\nvoid other;\n",
  };
  assert.deepEqual(takers(files, { 'tools.ts': TOOLS.replace('a: string)', 'a: unknown)') }), ['a.ts', 'b.ts', 'passed.ts']);
});

test('a namespace, a dynamic import and an import type take the names their text says; a default is taken under any name', () => {
  const files = {
    'tools.ts': TOOLS, 'ns.ts': "import * as tools from './tools';\ntools.tool('x');\n", 'ns2.ts': "import * as tools from './tools';\nvoid tools.other;\n",
    'lazy.ts': "export const run = async (): Promise<void> => { (await import('./tools')).tool('x'); };\n", 'type.ts': "export type T = typeof import('./tools').tool;\n",
  };
  assert.deepEqual(takers(files, { 'tools.ts': TOOLS.replace('a: string)', 'a: unknown)') }), ['lazy.ts', 'ns.ts', 'type.ts']);
  const now = 'export default function page(a: string): string { return a; }\n';
  assert.deepEqual(takers({ 'page.ts': now, 'uses.ts': "import Home from './page';\nHome('x');\n", 'no.ts': "import Home from './gone';\nHome('x');\n" }, { 'page.ts': now.replace('a: string)', 'a: number)') }), ['uses.ts']);
});

test('two files that import each other end', () => {
  const a = "import { b } from './b';\nexport function a(x: string): string { return b(x); }\nexport { b };\n", b = "import { a } from './a';\nexport function b(x: string): string { return a(x); }\nexport { a };\n";
  assert.deepEqual(takers({ 'a.ts': a, 'b.ts': b }, { 'a.ts': a.replace('a(x: string)', 'a(x: unknown)') }), ['b.ts']);
});
