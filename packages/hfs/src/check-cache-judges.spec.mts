// The code of hfs that judges types, format and the unit specs can be read (cache/judge-digest.mts): a family whose judge has no digest keeps no record at all, so a
// judge that stops being readable would silently switch the cache off.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { judgeDigest } from '../cache/judge-digest.mjs';
import { FORMAT_JUDGE } from '../cache/format-family.mjs';
import { TEST_JUDGE } from '../cache/test-family.mjs';
import { TYPES_JUDGE } from '../cache/types-family.mjs';

const ROOT = path.resolve(import.meta.dirname, '..');

test('each of the three judges has a digest, and no two share one', () => {
  const digests = [TYPES_JUDGE, FORMAT_JUDGE, TEST_JUDGE].map((entries) => judgeDigest(ROOT, entries));
  assert.ok(digests.every((digest) => digest !== null), JSON.stringify(digests));
  assert.equal(new Set(digests).size, 3);
});
