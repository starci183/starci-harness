// isInside (runtime/scripts/lib/walk.mts) answers as path.relative does, without resolving both paths for every pair: the project graph asks it for
// every file against every owner. Case on Windows, either separator, `includeSelf`, a sibling whose name starts with the root's, `..` and a root that
// is a drive or `/` are all held against path.relative itself.
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { isInside } from '../runtime/scripts/lib/walk.mjs';

/** The containment path.relative gives, which isInside replaced. */
const byRelative = (root: string, target: string): boolean => {
  const relative = path.relative(root, target);
  return relative === '' || (!relative.startsWith(`..${path.sep}`) && relative !== '..' && !path.isAbsolute(relative));
};

const base = path.resolve('/repo/app');
const PATHS = [
  path.parse(base).root, base, `${base}${path.sep}`, `${base}/a`, `${base}/a/`, `${base}/a/b`, `${base}/a/b/c.ts`, `${base}/a/bc`, `${base}/a/b.ts`,
  `${base}/a/..hidden`, `${base}/a/..hidden/x.ts`, `${base}/a/b/../bc`, `${base}/a//b`, `${base}/A/B`, `${base}/a/B/c.ts`, path.join(base, 'a', 'b'),
  `${base}-other/a`, '/repo', '/repo/ap', 'a/b', 'a', '.', 'a/b/..',
  ...(path.sep === '\\' ? ['C:\\repo\\app\\a', 'c:\\REPO\\app\\a\\b', 'D:\\repo\\app\\a', '\\\\host\\share', '\\\\host\\share\\a', '\\\\HOST\\share\\a\\b', '\\repo\\app\\a'] : []),
];

test('every pair answers as path.relative does, with and without the root itself', () => {
  const differs: string[] = [];
  for (const root of PATHS) {
    for (const target of PATHS) {
      const inside = byRelative(root, target);
      const self = path.relative(root, target) === '';
      for (const includeSelf of [true, false]) {
        const expected = inside && (includeSelf || !self);
        // Twice: the second answer comes from the kept keys.
        for (let round = 0; round < 2; round += 1) if (isInside(root, target, { includeSelf }) !== expected) differs.push(`${root} | ${target} | includeSelf ${String(includeSelf)}: not ${String(expected)}`);
      }
    }
  }
  assert.deepEqual(differs, []);
});

test('the cases by name', () => {
  assert.equal(isInside(`${base}/a/b`, `${base}/a/bc`), false, 'a sibling with the same prefix');
  assert.equal(isInside(`${base}/a`, `${base}\\a\\b`), path.sep === '\\', 'a backslash separates on Windows');
  assert.equal(isInside(`${base}/a`, `${base}/A/b`), path.sep === '\\', 'case counts except on Windows');
  assert.equal(isInside(base, base), true);
  assert.equal(isInside(base, `${base}${path.sep}`, { includeSelf: false }), false);
});

test('a relative path follows the current directory of the call', (t) => {
  const from = process.cwd();
  t.after(() => process.chdir(from));
  const root = path.join(from, 'runtime');
  assert.equal(isInside(root, 'scripts'), false);
  process.chdir(root);
  assert.equal(isInside(root, 'scripts'), true);
});
