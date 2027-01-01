import test from 'node:test';
import assert from 'node:assert/strict';
import { sortFindings } from './finding-order.mjs';

test('findings have one order: line, column, rule, message, path', () => {
  const at = (line: number, column: number, path = 'a.ts') => ({ path, line, column, rule: 'r', message: 'm' });
  const sorted = [at(1, 9), at(1, 10), at(2, 1), at(2, 1, 'b.ts')];
  assert.deepEqual(sortFindings([...sorted].reverse()), sorted);
  assert.deepEqual(sortFindings([{ ...at(1, 0), column: 'session_id' as never }, at(1, 7)]).map((finding) => finding.column), [7, 'session_id'], 'a column with a name comes after every number');
});
