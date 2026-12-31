import test from 'node:test'
import assert from 'node:assert/strict'
import ts from '/ts/lib/typescript.js'

test('a light spec that loads a compiler and ends', () => {
  assert.equal(ts.transpileModule('const a: number = 1', {}).outputText.trim(), 'var a = 1;')
})
