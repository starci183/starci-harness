import fs from 'node:fs';
import path from 'node:path';

/**
 * The extra entries of a front-end package (contexts/code/fe/folder/second-entry.yaml): the one legal place of a second public entry next to the root `src/index.ts`.
 *
 * A package that must hand a consumer something its root barrel cannot (a server-safe subset the root barrel's hook-using composites
 * would poison in a Server Component) declares the entry in its `package.json` `exports` map as `"./<name>"` and writes it as
 * `src/entries/<name>.ts`, built to `dist/entries/<name>.js`. Nothing else is an entry: a key with a path or a pattern, a file with
 * another extension, a nested folder and an undeclared name are not. The entry names live here once; the source-layout check
 * (FE_SOURCE_LAYOUT_INVALID), the package-shape check (FE_PACKAGE_SHAPE) and the server-safe entry check (FE_ENTRY_REACHES_CLIENT) read them.
 */
export const ENTRIES_FOLDER = 'entries';

const ENTRY_NAME = /^[a-z][a-z0-9]*(?:-[a-z0-9]+)*$/u;

/** The entry name an `exports` subpath key declares (`./isomorphic` is `isomorphic`), or null for the root, a pattern, a nested path or a file name. */
export function entryNameOfKey(key: string): string | null {
  if (!key.startsWith('./')) return null;
  const name = key.slice(2);
  return ENTRY_NAME.test(name) ? name : null;
}

/** The entry name a path below a package's `src/` spells (`entries/isomorphic.ts` is `isomorphic`), or null when it is not an entry file path. */
export function entryNameOfFile(relativeToSrc: string): string | null {
  const parts = relativeToSrc.replaceAll('\\', '/').split('/');
  if (parts.length !== 2 || parts[0] !== ENTRIES_FOLDER || !parts[1]?.endsWith('.ts')) return null;
  const name = parts[1].slice(0, -'.ts'.length);
  return ENTRY_NAME.test(name) ? name : null;
}

/** The entry names the `exports` map of a parsed package.json declares. */
export function declaredEntryNames(exportsMap: unknown): string[] {
  if (exportsMap === null || typeof exportsMap !== 'object' || Array.isArray(exportsMap)) return [];
  return Object.keys(exportsMap).flatMap(key => entryNameOfKey(key) ?? []);
}

/** The names the package.json beside `srcRoot` declares as entries; none when it is unreadable or declares no exports map. */
export function declaredEntryNamesBeside(srcRoot: string): string[] {
  if (path.basename(srcRoot) !== 'src') return [];
  try {
    const manifest: unknown = JSON.parse(fs.readFileSync(path.join(path.dirname(srcRoot), 'package.json'), 'utf8'));
    return manifest !== null && typeof manifest === 'object' ? declaredEntryNames((manifest as { exports?: unknown }).exports) : []; // reason: parsed from disk; the field read is checked at use
  } catch {
    return [];
  }
}
