// old-cache.mts - what the first check of an app removes from `.starcistacks/cache`: the records of steps that keep nothing in a commit any more. Nothing of them is
// read or carried over. What stays is the reference data of the quality services (the numbers the Sonar and Codecov predictions compare with).
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR } from './types.mjs';

/** The entries of the folder that stay, by name. */
const STAYS: ReadonlySet<string> = new Set([
  'sonar-baseline', 'codecov-baseline',
  // The lint still writes its records, with the parts of the fingerprint beside them.
  'lint', 'fingerprint.jsonl',
]);

/** The files under `folder`, counted for the line that says what is gone. */
function filesUnder(folder: string): number {
  if (!fs.lstatSync(folder).isDirectory()) return 1;
  return fs.readdirSync(folder).reduce((count, name) => count + filesUnder(path.join(folder, name)), 0);
}

/** Removes the old records of the app at `root` and answers how many files went; 0 for an app that has none, which is every run after the first. */
export function removeOldCache(root: string): number {
  let removed = 0;
  const folder = path.join(root, CACHE_DIR);
  if (fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true) return removed;
  for (const name of fs.readdirSync(folder)) {
    if (STAYS.has(name)) continue;
    removed += filesUnder(path.join(folder, name));
    fs.rmSync(path.join(folder, name), { recursive: true, force: true });
  }
  if (fs.readdirSync(folder).length === 0) fs.rmdirSync(folder);
  return removed;
}
