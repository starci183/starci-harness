// Straight imports (straight-imports.ts): an import of a barrel becomes one of the file that defines the name, in the unit transform alone, and stays as written
// wherever following it would not be certain or would lose something the barrel does.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import ts from 'typescript';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { straightImportsOf, straightSpecifier }: typeof import('../src/straight-imports.ts') = require('../dist/straight-imports.js');

const BARREL = 'src/modules/shop/index.ts';
const FILES: Record<string, string> = {
  [BARREL]: 'export { ShopService } from "./shop.service"\nexport { ShopError, type Reason, Code } from "./shop.error"\nexport * from "./rules"\nexport { Old as New } from "./shop.error"\nexport { z } from "zod"\n',
  'src/modules/shop/shop.service.ts': 'export class ShopService {}\n',
  'src/modules/shop/shop.error.ts': 'export class ShopError {}\nexport class Old {}\nexport type Reason = string\nexport interface Code { readonly code: string }\n',
  'src/modules/shop/rules/index.ts': '"use strict"\nimport { limit } from "./limit"\nexport { limit }\nexport { a, second } from "./limit"\nexport * from "./open"\n',
  'src/modules/shop/rules/limit.ts': 'export const limit = 3, { a, b: [second] } = { a: 1, b: [2] }\n',
  'src/modules/shop/rules/open.ts': 'export enum Open { Yes }\nexport default class Shop {}\n',
};

/** Straightens `source` as `src/app/one.ts` of an app that holds `FILES` and `more`. */
function straighten(t: { after(run: () => void): void }, source: string, more: Record<string, string> = {}): { text: string; targets: string[]; passed: string[]; imports: string } {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'preset-straight-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [file, text] of Object.entries({ ...FILES, ...more, 'src/app/one.ts': source })) {
    fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    fs.writeFileSync(path.join(root, file), text);
  }
  const answer = straightImportsOf(ts, { moduleNameMapper: [['^@modules/(.*)$', path.join(root, 'src/modules/$1')]] })(path.join(root, 'src/app/one.ts'));
  const own = (file: string): string => path.relative(root, file).split(path.sep).join('/');
  return { ...answer, targets: answer.targets.map(own), passed: answer.passed.map(own) };
}

test('an import of a barrel becomes one of each file that defines a name, in the order the barrel loads them, and no line moves', (t) => {
  const source = 'import {\n  limit,\n  ShopError as Refused,\n} from "@modules/shop"\nexport const here = [limit, Refused]\n';
  const { text, targets, passed } = straighten(t, source);
  assert.equal(text, 'import { ShopError as Refused } from "../modules/shop/shop.error.ts#@modules/shop"; import { limit } from "../modules/shop/rules/limit.ts#@modules/shop";\n\n\n\nexport const here = [limit, Refused]\n');
  assert.deepEqual(targets, ['src/modules/shop/rules/limit.ts', 'src/modules/shop/shop.error.ts']);
  assert.deepEqual(passed, [BARREL]);
});

test('names are followed through stars, a local re-export, destructuring and enums', (t) => {
  const { targets } = straighten(t, 'import { second, a, Open } from "../modules/shop"\nexport { second, a, Open }\n');
  assert.deepEqual(targets, ['src/modules/shop/rules/limit.ts', 'src/modules/shop/rules/open.ts']);
});

test('a type is never a file to load, with and without the word', (t) => {
  const { text, targets, passed } = straighten(t, 'import { type Reason, Code } from "@modules/shop"\nimport { ShopService, type Code as C } from "@modules/shop"\n');
  assert.deepEqual(targets, ['src/modules/shop/shop.service.ts']);
  assert.deepEqual(passed, [BARREL]);
  assert.match(text, /import \{ type Reason \} from "\.\/#@modules\/shop"/u);
  const plain = straighten(t, 'import { Code } from "../modules/shop/shop.error"\nexport const one: Code = { code: "a" }\n');
  assert.deepEqual([plain.targets, plain.passed], [[], ['src/modules/shop/shop.error.ts']], 'a file that is only asked for a type is not loaded either');
});

const AS_WRITTEN: ReadonlyArray<readonly [string, string, Record<string, string>?]> = [
  ['a namespace import', 'import * as shop from "@modules/shop"\n'],
  ['a default import', 'import shop from "@modules/shop"\n'],
  ['a side-effect import', 'import "@modules/shop"\n'],
  ['a type import', 'import type { ShopError } from "@modules/shop"\n'],
  ['a renamed name: a mock of the barrel has it under the other name', 'import { New } from "@modules/shop"\n'],
  ['a name a package defines', 'import { z } from "@modules/shop"\n'],
  ['a name nobody defines', 'import { Missing, ShopError } from "@modules/shop"\n'],
  ['a package', 'import { z } from "zod"\n'],
  ['the file that defines the name', 'import { ShopError } from "@modules/shop/shop.error"\n'],
  ['two stars that both know the name', 'import { twin } from "@modules/twins"\n', { 'src/modules/twins/index.ts': 'export * from "./a"\nexport * from "./b"\n', 'src/modules/twins/a.ts': 'export const twin = 1\n', 'src/modules/twins/b.ts': 'export const twin = 2\n' }],
  ['a barrel that does something itself', 'import { x } from "@modules/doing"\n', { 'src/modules/doing/index.ts': 'export { x } from "./x"\nregister()\n', 'src/modules/doing/x.ts': 'export const x = 1\n' }],
  ['a barrel that declares something itself', 'import { x } from "@modules/doing"\n', { 'src/modules/doing/index.ts': 'export { x } from "./x"\nexport const y = made()\n', 'src/modules/doing/x.ts': 'export const x = 1\n' }],
  ['barrels that lead to each other', 'import { x } from "@modules/round"\n', { 'src/modules/round/index.ts': 'export * from "./other"\n', 'src/modules/round/other.ts': 'export * from "./index"\n' }],
];
for (const [name, source, more] of AS_WRITTEN) {
  test(`stays as written: ${name}`, (t) => {
    assert.deepEqual(straighten(t, source, more), { text: source, imports: '', targets: [], passed: [] });
  });
}

test('a file of the barrel that acts when it is loaded is loaded still', (t) => {
  const { text, targets } = straighten(t, 'import { x } from "@modules/acting"\n', { 'src/modules/acting/index.ts': 'export { x } from "./x"\nexport { y } from "./y"\nexport { quiet } from "./quiet"\n', 'src/modules/acting/x.ts': 'export const x = 1\n', 'src/modules/acting/y.ts': 'export const y = 1\nregister(y)\n', 'src/modules/acting/quiet.ts': 'export const quiet = 1\n' });
  assert.equal(text.trim(), 'import { x } from "../modules/acting/x.ts#@modules/acting"; import "../modules/acting/y.ts#@modules/acting";');
  assert.deepEqual(targets, ['src/modules/acting/x.ts', 'src/modules/acting/y.ts']);
});

test('a barrel the file names elsewhere too is still one it loads', (t) => {
  for (const other of ['jest.mock("@modules/shop")', 'const all = require("../modules/shop")', 'export * from "@modules/shop"', 'import * as shop from "@modules/shop"']) {
    const { targets, passed } = straighten(t, `import { ShopError } from "@modules/shop"\n${other}\n`);
    assert.deepEqual([targets, passed], [['src/modules/shop/shop.error.ts'], []], other);
  }
});

test('the runtime reads both sides of a specifier back', () => {
  assert.deepEqual(straightSpecifier('../shop/shop.error.ts#@modules/shop'), { file: '../shop/shop.error.ts', source: '@modules/shop' });
  assert.deepEqual(straightSpecifier('./#@modules/shop'), { file: '@modules/shop', source: '@modules/shop' });
  assert.equal(straightSpecifier('#internal/a'), undefined);
  assert.equal(straightSpecifier('@modules/shop'), undefined);
});
