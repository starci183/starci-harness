// scripts/lib/package-at.mts — a package the runtime does not ship (playwright, esbuild, tailwindcss) comes from the
// project that owns it: node resolution from that project's directory, walking up its node_modules.
import path from 'node:path';
import { createRequire } from 'node:module';

/** The package.json of `name` as resolved from `dir`, or null. */
export const packageAt = (dir: string, name: string): string | null => {
  try { return createRequire(path.join(dir, 'package.json')).resolve(`${name}/package.json`); } catch { return null; }
};



/** A package located by findPackage. */
export interface FoundPackage { name: string; root: string; packageFile: string; version: string }

/** The first of `names` resolvable from the first of `dirs` that has one: {name, root, packageFile, version} or null. */
export function findPackage(dirs: readonly (string | null | undefined)[], names: readonly string[]): FoundPackage | null {
  for (const dir of dirs.filter((entry): entry is string => Boolean(entry))) {
    for (const name of names) {
      const packageFile = packageAt(dir, name);
      if (!packageFile) continue;
      const require = createRequire(packageFile);
      return { name, root: path.dirname(packageFile), packageFile, version: require(packageFile).version };
    }
  }
  return null;
}

/** The CommonJS entry of a package found by findPackage. */
// reason: a package loaded by a runtime-resolved name has no static type; each caller states the module shape it expects.
export const requirePackage = (found: FoundPackage): any => createRequire(found.packageFile)(found.name);

/** The TypeScript compiler resolvable from the first of `dirs` (an app root, then the caller's own), or null. */
export const loadTypescript = (...dirs: (string | null | undefined)[]): typeof import('typescript') | null => {
  const located = findPackage(dirs, ['typescript']);
  return located ? requirePackage(located) : null;
};
