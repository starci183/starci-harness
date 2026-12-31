// content-index.mts - the tracked files of the app and their content hashes, hashed again on every run.
import path from 'node:path';
import { hashFile } from './hash.mjs';
import type { ContentIndex } from './types.mjs';

/** The index of `tracked` (app-relative posix paths) read from the work tree at `root`. A path the work tree no longer holds has no hash. */
export function createContentIndex(root: string, tracked: readonly string[]): ContentIndex {
  const hashes = new Map<string, string>();
  const paths: string[] = [];
  for (const file of tracked) {
    paths.push(file);
    const hash = hashFile(path.join(root, file));
    if (hash !== undefined) hashes.set(file, hash);
  }
  paths.sort();
  return { paths, hashOf: (file) => hashes.get(file) };
}
