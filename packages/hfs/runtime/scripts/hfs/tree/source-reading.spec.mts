// source-reading.spec.mts - in a run a source is parsed once for everything asked of it, and a thread that did not parse it gets the very skeleton the parse gave.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test, type TestContext } from 'node:test';
import { ts } from '../../../../test/helpers/side-fixture.mjs';
import { mkdtemp } from '../../../../test/helpers/tmpdir.mjs';
import { shareTexts, TreeTexts, withTexts } from '../../lib/tree-texts.mjs';
import type { TypeScriptApi } from '../architecture/config.mjs';
import { skeletonReader } from './read-skeleton.mjs';
import { shareReading, SourceReading, survivesJson } from './source-reading.mjs';

const SOURCES: Readonly<Record<string, string>> = {
  'plain.ts': "import { Injectable } from '@nestjs/common';\nexport type { Kind } from './kind';\n@Injectable()\nexport class Notes { constructor(private readonly of: Map<string, number>) {} }\n",
  'pattern.ts': "import { define } from 'kit';\nexport const { Base, TOKEN, TYPE } = define<Options>();\n",
  'numbers.ts': 'export const zero = -0, most = 1e999, none = 0;\n',
  'broken.ts': 'export const one = ;\n',
};

/** A run over the sources, its compiler counting the parses, with two readings of one share, as two threads have. */
const inRun = async (t: TestContext, run: (run: { at: (file: string) => string; counting: TypeScriptApi; parses: () => number; first: SourceReading; second: SourceReading }) => void): Promise<void> => {
  const root = mkdtemp(t, 'starci-source-reading-'), files = Object.keys(SOURCES);
  for (const file of files) fs.writeFileSync(path.join(root, file), SOURCES[file] as string);
  let parses = 0;
  const counting: TypeScriptApi = { ...ts, createSourceFile: (...args: Parameters<TypeScriptApi['createSourceFile']>) => { parses += 1; return ts.createSourceFile(...args); } };
  const shared = shareReading(files.length);
  await withTexts(new TreeTexts(shareTexts(root, files)), () => run({ at: file => path.join(root, file), counting, parses: () => parses, first: new SourceReading(shared), second: new SourceReading(shared) }));
};

/** Every place of a value that holds an object held before, with the place it was held first. */
const heldTwice = (value: unknown): string[] => {
  const first = new Map<object, string>(), twice: string[] = [];
  const walk = (item: unknown, at: string): void => {
    if (typeof item !== 'object' || item === null) return;
    const known = first.get(item);
    if (known !== undefined) { twice.push(`${at} is ${known}`); return; }
    first.set(item, at);
    for (const [key, held] of Object.entries(item)) walk(held, `${at}/${key}`);
  };
  walk(value, '');
  return twice;
};

test('a skeleton another thread read is the one the parse gives, to the sign of a zero and the value the names of a pattern hold together', (t) => inRun(t, ({ at, counting, first, second }) => {
  for (const file of Object.keys(SOURCES)) {
    const wanted = skeletonReader(ts)(at(file), SOURCES[file] as string);
    for (const reading of [first, second]) {
      const given = reading.skeletonOf(counting, at(file));
      assert.deepStrictEqual(given, wanted, file);
      assert.deepEqual(heldTwice(given), heldTwice(wanted), file);
    }
  }
  // The rules say a call once for the three names it gives, and tell it by being one object.
  assert.equal(heldTwice(second.skeletonOf(counting, at('pattern.ts'))).length, 2);
}));

test('a source is parsed once for its skeleton and its packages, whoever asks', (t) => inRun(t, ({ at, counting, parses, first, second }) => {
  const uses = first.usesOf(counting, at('plain.ts'));
  assert.deepEqual(uses.map(use => use.specifier), ['@nestjs/common']);
  second.skeletonOf(counting, at('plain.ts'));
  assert.deepEqual(second.usesOf(counting, at('plain.ts')), uses);
  assert.equal(parses(), 1);
}));

test('a skeleton nobody else asks for is not kept for another, and its packages are', (t) => inRun(t, ({ at, counting, parses, first, second }) => {
  const own = first.skeletonOf(counting, at('plain.ts'), true);
  second.usesOf(counting, at('plain.ts'));
  assert.equal(parses(), 1);
  assert.deepStrictEqual(second.skeletonOf(counting, at('plain.ts')), own);
  assert.equal(parses(), 2);
}));

test('what JSON would change is told apart from what it gives back', () => {
  const shared = { is: 'name' };
  for (const value of [{ a: 1, b: [null, 'x', true], c: {} }, [{ ...shared }, { ...shared }]]) assert.equal(survivesJson(value), true);
  for (const value of [[shared, shared], { a: -0 }, { a: Infinity }, { a: Number.NaN }, { a: undefined }]) assert.equal(survivesJson(value), false);
});
