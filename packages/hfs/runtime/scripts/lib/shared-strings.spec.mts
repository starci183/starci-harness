// shared-strings.spec.mts - a string the threads share is made once and read back as it was made; one that cannot be shared is left to each caller.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SharedStrings, shareStrings, type Made } from './shared-strings.mjs';

/** Two callers over one memory, as two threads are. */
const pair = (count: number) => { const memory = shareStrings(count); return { memory, first: new SharedStrings(memory), second: new SharedStrings(memory) }; };
const never = (): Made => assert.fail('the string was made already');

test('whoever asks later reads what the first made, and nobody makes it twice', () => {
  const texts: readonly Made[] = ['plain', '', 'tiếng Việt, ảnh 🖼', Buffer.from('from the disk, é'), 'café'.normalize('NFC'), null];
  const { first, second } = pair(texts.length);
  for (const [index, text] of texts.entries()) {
    const wanted = Buffer.isBuffer(text) ? text.toString('utf8') : text;
    assert.equal(first.at(index, () => text), wanted);
    assert.equal(second.at(index, never), wanted);
  }
});

test('the memory grows with what it takes, and what was taken before stays', () => {
  const { first, second } = pair(4);
  const long = 'x'.repeat(9 * 1024 * 1024);
  first.at(0, () => 'before');
  assert.equal(first.at(1, () => long), long);
  assert.equal(second.at(1, never), long);
  assert.equal(second.at(0, never), 'before');
});

test('a string that is not to be shared, and one whose maker failed, are left to each caller', () => {
  const { first, second } = pair(2);
  assert.equal(first.at(0, () => undefined), undefined);
  assert.equal(second.at(0, never), undefined);
  assert.throws(() => first.at(1, () => { throw new Error('no such file'); }), /no such file/);
  assert.equal(second.at(1, never), undefined);
});

test('a caller waits a moment for a string another is making, then goes on without it', () => {
  const { first, second } = pair(1);
  let meanwhile: string | null | undefined = 'unasked';
  assert.equal(first.at(0, () => { meanwhile = second.at(0, never); return 'late'; }), 'late');
  assert.equal(meanwhile, undefined);
  assert.equal(second.at(0, never), 'late');
});
