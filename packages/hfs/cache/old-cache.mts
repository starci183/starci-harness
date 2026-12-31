// old-cache.mts - what the first check of an app removes from `.starcistacks/cache`: the records of steps that keep nothing in a commit any more. Nothing of them is
// read or carried over. What stays is the reference data of the quality services (the numbers the Sonar and Codecov predictions compare with).
import fs from 'node:fs';
import path from 'node:path';
import { CACHE_DIR } from './types.mjs';

/** The entries of the folder that stay, by their path under it. */
const STAYS: ReadonlySet<string> = new Set([
  'sonar-baseline', 'codecov-baseline',
  // The lint and the structure check still write these, with the parts of the fingerprint beside them; each entry goes with the records it names.
  'lint', 'check/hfs', 'fingerprint.jsonl',
]);

/** The files under `folder`, counted for the line that says what is gone. */
function filesUnder(folder: string): number {
  if (!fs.lstatSync(folder).isDirectory()) return 1;
  return fs.readdirSync(folder).reduce((count, name) => count + filesUnder(path.join(folder, name)), 0);
}

/** Removes the old records of the app at `root` and answers how many files went; 0 for an app that has none, which is every run after the first. */
export function removeOldCache(root: string): number {
  let removed = 0;
  const visit = (rel: string): void => {
    const folder = path.join(root, CACHE_DIR, rel);
    if (fs.lstatSync(folder, { throwIfNoEntry: false })?.isDirectory() !== true) return;
    for (const name of fs.readdirSync(folder)) {
      const entry = rel === '' ? name : `${rel}/${name}`;
      if (STAYS.has(entry)) continue;
      if ([...STAYS].some((one) => one.startsWith(`${entry}/`))) { visit(entry); continue; }
      const target = path.join(folder, name);
      removed += filesUnder(target);
      fs.rmSync(target, { recursive: true, force: true });
    }
    if (fs.readdirSync(folder).length === 0) fs.rmdirSync(folder);
  };
  visit('');
  return removed;
}
