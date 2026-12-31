// The union of what the unit specs reached folds through the preset's merge one record at a time (memory plan, streaming).
import test from 'node:test';
import assert from 'node:assert/strict';
import type { SourceItems } from './spec-store.mjs';
import { unionOfRecords } from './test-family.mjs';

test('the union folds the records one at a time and keeps each item\'s merged count in the merge\'s order', () => {
  const seen: string[] = [];
  const records = (function* records(): Generator<Readonly<Record<string, SourceItems>>> {
    seen.push('first');
    yield { 'be/a.ts': { s: [[1, 0, 1, 5, 1]], f: [], b: [] } };
    seen.push('second');
    yield { 'be/a.ts': { s: [[1, 0, 1, 5, 1]], f: [], b: [] } };
  })();
  // A stand-in for the preset's istanbul merge: it sums each statement's hits by its range, reading the records as they come.
  const union = unionOfRecords(records, (iterable) => {
    const hits = new Map<string, Map<string, number>>();
    for (const one of iterable) for (const [source, items] of Object.entries(one)) for (const item of items.s as number[][]) {
      const key = item.slice(0, 4).join(':');
      const file = hits.get(source) ?? new Map<string, number>();
      file.set(key, (file.get(key) ?? 0) + (item[4] ?? 0));
      hits.set(source, file);
    }
    return {
      files: () => [...hits.keys()],
      fileCoverageFor: (file) => ({
        toJSON: () => {
          const entries = [...(hits.get(file) ?? new Map<string, number>())];
          const loc = (key: string) => { const [sl = 0, sc = 0, el = 0, ec = 0] = key.split(':').map(Number); return { start: { line: sl, column: sc }, end: { line: el, column: ec } }; };
          return { statementMap: Object.fromEntries(entries.map(([key], index) => [String(index), loc(key)])), s: Object.fromEntries(entries.map(([, count], index) => [String(index), count])), fnMap: {}, f: {}, branchMap: {}, b: {} };
        },
      }),
    };
  });
  assert.deepEqual(seen, ['first', 'second']);
  assert.deepEqual(union, { 'be/a.ts': { s: [[1, 0, 1, 5, 2]], f: [], b: [] } });
});
