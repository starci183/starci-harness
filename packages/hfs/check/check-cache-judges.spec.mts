// The code of hfs that judges the unit specs can be read (check/judge-digest.mts): a family whose judge has no digest keeps no record at all, so a
// judge that stops being readable would silently switch the cache off.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { judgeDigest } from './judge-digest.mjs';
import { TEST_JUDGE } from './test-family.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('the judge of the unit specs has a digest', () => {
  assert.notEqual(judgeDigest(ROOT, TEST_JUDGE), null);
});
