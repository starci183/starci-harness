// The paths TypeScript considered before --listFiles reported its choice. A previously missing candidate or
// a redirected package entry can change that choice without touching any source the previous program listed.
import fs from 'node:fs';
import path from 'node:path';
import { hashText } from './hash.mjs';
import { isEmptyInstall } from './packages-in.mjs';

/** Preserve condition order within exports and imports. Installed package identity is tracked by package-content. */
export function entryDigest(text: string): string {
  try {
    const manifest = JSON.parse(text.replace(/^\uFEFF/u, '')) as Record<string, unknown>;
    const fields = ['name', 'type', 'main', 'types', 'typings', 'typesVersions', 'imports', 'exports', 'peerDependencies'];
    return hashText(JSON.stringify(fields.map((field) => manifest[field])));
  } catch { return hashText(text); }
}

export type Resolution = Readonly<Record<string, string>>;

/** An implicit type root can gain a package even when every previous candidate still exists. */
export const directoryDigest = (names: readonly string[]): string => hashText(JSON.stringify([...names].sort()));

function observe(root: string, file: string): string | undefined {
  try {
    const full = path.join(root, file);
    const stat = fs.statSync(full, { throwIfNoEntry: false });
    if (file.endsWith('/')) {
      if (!stat?.isDirectory() || isEmptyInstall(full)) return 'missing';
      const entries = fs.readdirSync(full, { withFileTypes: true });
      const names = entries.filter((entry) => entry.isDirectory() || (entry.isSymbolicLink() && fs.statSync(path.join(full, entry.name)).isDirectory()));
      return directoryDigest(names.map((entry) => entry.name));
    }
    if (!stat?.isFile()) return 'missing';
    if (path.posix.basename(file) === 'package.json') return entryDigest(fs.readFileSync(full, 'utf8'));
  } catch { /* An unreadable input cannot support a verdict. */ }
  return undefined;
}

/** Validate the saved shape and compare exactly the probes performed by this program. Memoize only within one input snapshot. */
export function resolutionMatches(root: string, probes: unknown, memo?: Map<string, string | undefined>): probes is Resolution {
  if (probes === null || typeof probes !== 'object' || Array.isArray(probes)) return false;
  for (const [file, expected] of Object.entries(probes)) {
    if (typeof expected !== 'string' || !file || file.includes('\\') || file.includes(':') || file.split('/').includes('..') || path.isAbsolute(file)) return false;
    const current = memo?.has(file) ? memo.get(file) : observe(root, file);
    if (current !== expected) return false;
    memo?.set(file, current);
  }
  return true;
}
