// The declaration without its memory figures: only the block the check writes goes, and only while it holds nothing but figures.
import assert from 'node:assert/strict';
import test from 'node:test';
import { withoutFigures } from './unmeasured-stacks.mjs';

const FIGURES = 'heavyMemoryMiB:\n  eslint:\n    be:\n      cache: 3100\n      "no-cache":\n        plain: 730\n        29a13da5c43b: 214\n    docs/guide:\n      cache: 12\n';

test('the block of figures goes and everything beside it stays, wherever the block stands and whatever ends its lines', () => {
  assert.equal(withoutFigures(`schema: x\n${FIGURES}stacks: {}\n`), 'schema: x\nstacks: {}\n');
  assert.equal(withoutFigures(`schema: x\n${FIGURES}`), 'schema: x\n');
  assert.equal(withoutFigures(`schema: x\n${FIGURES}`.trimEnd()), 'schema: x\n');
  assert.equal(withoutFigures(`${FIGURES}\nstacks: {}\n`), '\nstacks: {}\n');
  assert.equal(withoutFigures(`schema: x\n${FIGURES}stacks: {}\n`.replaceAll('\n', '\r\n')), 'schema: x\r\nstacks: {}\r\n');
});

test('a block that says more than figures stays whole', () => {
  for (const line of ['      cache: secret\n', '  # why\n', '  eslint: &alias\n', '  eslint: {be: 1}\n', '  - 1\n', '      cache: 1 # why\n']) {
    for (const block of [`${FIGURES}${line}`, `heavyMemoryMiB:\n${line}  eslint:\n    be: 1\n`]) assert.equal(withoutFigures(`schema: x\n${block}stacks: {}\n`), `schema: x\n${block}stacks: {}\n`, line);
  }
  for (const text of ['heavyMemoryMiB: {eslint: 1}\nstacks: {}\n', 'a:\n  heavyMemoryMiB:\n    eslint: 1\n', 'other_heavyMemoryMiB:\n  eslint: 1\n', 'heavyMemoryMiB:\nstacks: {}\n']) assert.equal(withoutFigures(text), text);
});
