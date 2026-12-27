// nested-lock.mts - the lockfile of a managed sub-package. The package.json of a managed sub-package follows its template (gallery/package.json
// carries @starci/gallery and vite); a lockfile beside it that was committed before the last change no longer matches it, and `npm ci` in that folder
// then refuses (the dev stack's gallery never starts). The managed-file check names the mismatch with the command that fixes it. Only a sub-package that already has a package-lock.json is judged: the folder the app
// installs with `npm install` creates its own.
import fs from 'node:fs';
import type { ManagedIndex } from './hygiene.mjs';
import path from 'node:path';

/** The npm step that resolves a lockfile from its package.json without node_modules or lifecycle scripts. */
const NESTED_LOCK_STEP = 'npm install --package-lock-only --ignore-scripts --no-audit --no-fund';
const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'optionalDependencies'] as const;

/** One sub-package whose lockfile no longer matches its package.json: the folder and the dependency names that differ. */
export interface NestedLockDrift { dir: string; lock: string; names: string[] }

const readJson = (root: string, file: string, index?: ManagedIndex): any => {
  const staged = index?.get(file);
  try { return JSON.parse(index ? staged ?? '' : fs.readFileSync(path.join(root, file), 'utf8')); } catch { return null; }
};
const declaredOf = (manifest: any, field: string): Record<string, string> => (manifest && typeof manifest[field] === 'object' && manifest[field] !== null ? manifest[field] : {});

/** The folders of the sub-packages among the managed target paths (a package.json below the app root). */
export function nestedPackageDirs(paths: readonly string[]): string[] {
  return [...new Set(paths.filter(file => file.endsWith('/package.json')).map(file => path.posix.dirname(file)))].sort();
}

/** The dependency names whose declared range in `manifest` is not the one the lockfile records for the package itself. */
export function lockDifference(manifest: unknown, lock: unknown): string[] {
  const root = (lock as { packages?: Record<string, unknown> } | null)?.packages?.[''];
  if (root === undefined || typeof root !== 'object' || root === null) return ['lockfileVersion'];
  const names = new Set<string>();
  for (const field of DEPENDENCY_FIELDS) {
    const declared = declaredOf(manifest, field);
    const locked = declaredOf(root, field);
    for (const name of new Set([...Object.keys(declared), ...Object.keys(locked)])) if (declared[name] !== locked[name]) names.add(name);
  }
  return [...names].sort();
}

/** The sub-packages of the managed `paths` whose package-lock.json differs from package.json. */
export function nestedLockDrift(root: string, paths: readonly string[], index?: ManagedIndex): NestedLockDrift[] {
  const drift: NestedLockDrift[] = [];
  for (const dir of nestedPackageDirs(paths)) {
    const lock = `${dir}/package-lock.json`;
    if (index ? !index.has(lock) : !fs.existsSync(path.join(root, lock))) continue;
    const manifest = readJson(root, dir + '/package.json', index);
    if (manifest === null) continue;
    const names = lockDifference(manifest, readJson(root, lock, index));
    if (names.length) drift.push({ dir, lock, names });
  }
  return drift;
}

/** The command that fixes the lockfile of `dir`, named in the findings. */
export const nestedLockFix = (dir: string): string => `cd ${dir} && ${NESTED_LOCK_STEP}`;
