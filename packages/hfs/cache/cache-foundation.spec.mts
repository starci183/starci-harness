import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { hashBytes, hashFile, hashText, isText, combineHashes } from './hash.mjs';
import { canonicalJson, sortFindings } from './canonical.mjs';
import { createFakeSession } from './fake-session.mjs';

test('a CRLF checkout and an LF checkout of one text hash alike', () => {
  assert.equal(hashText('a\r\nb\r\n'), hashText('a\nb\n'));
  assert.notEqual(hashText('a\rb'), hashText('a\nb'));
});

test('binary bytes are hashed as they are, by git\'s NUL test', () => {
  const binary = Uint8Array.from([0x61, 0x0d, 0x0a, 0x00, 0x62]);
  assert.equal(isText(binary), false);
  assert.notEqual(hashBytes(binary), hashBytes(Uint8Array.from([0x61, 0x0a, 0x00, 0x62])));
  assert.equal(isText(Buffer.from('plain\r\n')), true);
});

test('combined hashes ignore part order and separate names from values', () => {
  assert.equal(combineHashes({ a: '1', b: '2' }), combineHashes({ b: '2', a: '1' }));
  assert.notEqual(combineHashes({ a: '12' }), combineHashes({ a1: '2' }));
});

test('one value has one canonical text, and findings one order', () => {
  assert.equal(canonicalJson({ b: 1, a: { d: undefined, c: 2 } }), '{"a":{"c":2},"b":1}');
  const at = (line: number, column: number) => ({ path: 'a.ts', line, column, rule: 'r', message: 'm' });
  assert.deepEqual(sortFindings([at(2, 1), at(1, 9)]).map((finding) => finding.line), [1, 2]);
});

test('the fake session logs progress and reports, and serves the tree it is given', () => {
  const session = createFakeSession({ files: { 'a.ts': 'x' } });
  const step = session.progress.step('format', 'prettier', 1);
  step.tick(1, 0, 1);
  step.end();
  assert.deepEqual(session.events.map((e) => e.kind), ['start', 'tick', 'end']);
  assert.equal(session.index.hashOf('a.ts'), hashText('x'));
  session.setFile('a.ts', undefined);
  assert.equal(session.index.hashOf('a.ts'), undefined);
});

test('a file is hashed as its bytes are, whatever part of it a read ends in', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'cache-hash-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  // One read takes a MiB less one byte: a CRLF, a lone CR and the end of the file are put on both sides of that edge.
  const edge = 1024 * 1024 - 1;
  const cases = {
    empty: '', short: 'a\r\nb\rc\n', 'only a CR': '\r', 'CR | LF': `${'x'.repeat(edge - 1)}\r\ny`, 'CR | other': `${'x'.repeat(edge - 1)}\ry`, 'CR | end': `${'x'.repeat(edge - 1)}\r`,
    'CRLF |': `${'x'.repeat(edge - 2)}\r\ny`, 'CR CR LF': `${'x'.repeat(edge - 1)}\r\r\n`, 'all CRLF': 'ab\r\n'.repeat(700_000), binary: `\0${'x'.repeat(edge)}\r\n\r\n`,
  };
  for (const [name, content] of Object.entries(cases)) {
    const file = path.join(root, 'file');
    fs.writeFileSync(file, content);
    assert.equal(hashFile(file), hashBytes(fs.readFileSync(file)), name);
  }
  assert.equal(hashFile(root), undefined, 'a directory');
  assert.equal(hashFile(path.join(root, 'absent')), undefined);
});
