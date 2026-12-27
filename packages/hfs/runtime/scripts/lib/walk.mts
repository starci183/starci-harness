// walk.mts - filesystem walking helpers: isInside (containment) and walkFiles (depth-first file listing).
import fs from 'node:fs';
import path from 'node:path';

// The project graph asks containment for every file against every owner: path.relative resolves and lower-cases both sides on each call, and was
// two fifths of the graph's build. A path is normalised once here, as path.relative compares it, and each pair is then one prefix comparison.
const keys = new Map<string, string>();
/** A full path (a drive or share on Windows, a leading slash elsewhere): its key does not depend on the current directory, so it is kept. */
const FULL = path.sep === '\\' ? /^(?:[A-Za-z]:[\\/]|[\\/]{2})/u : /^\//u;
function keyOf(file: string): string {
  const kept = keys.get(file);
  if (kept !== undefined) return kept;
  const resolved = path.resolve(file);
  const key = path.sep === '\\' ? resolved.toLowerCase() : resolved;
  if (FULL.test(file)) keys.set(file, key);
  return key;
}

/** Whether `target` is `root` itself or inside it (filesystem paths, either separator; Windows ignores case). `includeSelf: false` excludes `target === root`. */
export function isInside(root: string, target: string, { includeSelf = true }: { includeSelf?: boolean } = {}): boolean {
  const from = keyOf(root);
  const to = keyOf(target);
  if (to === from) return includeSelf;
  return to.startsWith(from.endsWith(path.sep) ? from : from + path.sep);
}
/** The options of walkFiles. */
export interface WalkOptions {
  filter?: (name: string, full: string) => boolean;
  sorted?: boolean;
  exclude?: (name: string, full: string, entry: fs.Dirent) => boolean;
  maxDepth?: number;
  ignoreReadErrors?: boolean;
}

/**
 * Every entry under `dir` that is not a directory, depth-first; `filter` sees the entry name and full
 * path. `sorted` sorts each directory's entries by name (default: readdir order). `exclude`
 * applies to files and directories before descent; `maxDepth` counts from the starting dir.
 */
export function walkFiles(dir: string, {filter = () => true, sorted = false, exclude = () => false,
  maxDepth = Infinity, ignoreReadErrors = false}: WalkOptions = {}): string[] {
  const out: string[] = [];
  const visit = (current: string, depth: number): void => {
    if (depth > maxDepth) return;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(current, {withFileTypes: true}); }
    catch (error) {
      if (ignoreReadErrors) {
        return;
      }
      throw error;
    }
    if (sorted) entries = entries.sort((a, b) => a.name.localeCompare(b.name));
    for (const entry of entries) {
      const full = path.join(current, entry.name);
      if (exclude(entry.name, full, entry)) continue;
      if (entry.isDirectory()) visit(full, depth + 1);
      else if (filter(entry.name, full)) out.push(full);
    }
  };
  visit(dir, 0);
  return out;
}
