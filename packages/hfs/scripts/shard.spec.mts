// The parts of the package's spec run (scripts/shard.mts): no spec file is lost or run twice, the heavy machines end at about the same time and the light ones get as many files each.
import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { groupOf, parseShard, shardOf } from './shard.mjs';

const PACKAGE = path.resolve(import.meta.dirname, '..');
const seconds = JSON.parse(readFileSync(path.join(PACKAGE, 'test', 'heavy-seconds.json'), 'utf8')) as Record<string, number>;
const files = globSync('**/*.spec.mts', { cwd: PACKAGE, exclude: ['**/node_modules/**', 'templates/**'] }).map((file) => file.replaceAll('\\', '/'));
const heavy = groupOf(files, 'heavy');
const light = groupOf(files, 'light');
const dealtOf = (group: readonly string[], of: number): string[][] => Array.from({ length: of }, (_, at) => shardOf(group, seconds, { index: at + 1, of }));

test('every spec file of the package lies in exactly one part', () => {
  for (const parts of [1, 3, 6, 7]) {
    assert.deepEqual([...dealtOf(light, parts), ...dealtOf(heavy, parts)].flat().sort(), [...files].sort());
  }
});

test('the light parts differ by one file at most, whatever order the files are named in', () => {
  const sizes = dealtOf(light, 3).map((part) => part.length);
  assert.ok(Math.max(...sizes) - Math.min(...sizes) <= 1, sizes.join(', '));
  assert.deepEqual(dealtOf([...light].reverse(), 3), dealtOf(light, 3));
});

test('the parts take about the same time, also with a file the table does not know', () => {
  const sums = [1, 2, 3, 4, 5, 6].map((index) => shardOf(heavy, seconds, { index, of: 6 }).reduce((sum, file) => sum + (seconds[file] ?? 0), 0));
  assert.ok(Math.max(...sums) <= Math.min(...sums) * 1.2, `the parts take ${sums.join(', ')} s: test/heavy-seconds.json no longer deals them out evenly`);
  assert.deepEqual([1, 2].flatMap((index) => shardOf(['a', 'b', 'new'], { a: 9, b: 1 }, { index, of: 2 })).sort(), ['a', 'b', 'new']);
});

test('the table names only heavy spec files that exist', () => {
  assert.deepEqual(Object.keys(seconds).filter((file) => !heavy.includes(file)), []);
});

test('a shard that is none is refused', () => {
  assert.deepEqual(parseShard('2/4'), { index: 2, of: 4 });
  for (const text of ['0/4', '5/4', '1', '1/0', 'a/b', '', '1/4x']) assert.throws(() => parseShard(text), /--shard takes/u);
});
