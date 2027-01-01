// lockfile.mts - what package-lock.json says of a package: where it is installed and from where it came.
import fs from 'node:fs';
import path from 'node:path';

export type LockEntry = { version?: string; integrity?: string; link?: boolean; resolved?: string; dependencies?: Record<string, string>; devDependencies?: Record<string, string>; peerDependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; os?: readonly string[]; cpu?: readonly string[]; libc?: readonly string[] };

/** A JSON object read from `file`, undefined when it cannot be read or holds none. */
export function readJson(file: string): Record<string, unknown> | undefined {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(file, 'utf8'));
    return parsed !== null && typeof parsed === 'object' ? (parsed as Record<string, unknown>) : undefined;
  } catch {
    return undefined;
  }
}

/** The `packages` of the app's `package-lock.json`, keyed by install path (`node_modules/x`, `fe/node_modules/@s/y`). */
export function lockEntries(root: string): Record<string, LockEntry> {
  const packages = readJson(path.join(root, 'package-lock.json'))?.['packages'];
  return packages !== null && typeof packages === 'object' ? (packages as Record<string, LockEntry>) : {};
}

/** The installed package name of a lock path (`fe/node_modules/@s/y/node_modules/z` is `z`), or null for a workspace entry. */
export function lockPackageName(key: string): string | null {
  const at = key.lastIndexOf('node_modules/');
  return at < 0 ? null : key.slice(at + 'node_modules/'.length);
}

/** Whether a lockfile `resolved` URL names this machine: a registry CI and production cannot reach. */
export function resolvedOnThisMachine(resolved: string | undefined): boolean {
  if (resolved === undefined) return false;
  try {
    const host = new URL(resolved).hostname.replace(/^\[|\]$/gu, '');
    return host === 'localhost' || host.endsWith('.localhost') || host === '::1' || /^127(?:\.\d{1,3}){3}$/u.test(host);
  } catch {
    return false;
  }
}
