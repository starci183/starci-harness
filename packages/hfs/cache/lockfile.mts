// lockfile.mts - what package-lock.json and the installed manifests say of a package (contexts/work/lane.md): where it is installed, by what its content is known,
// and which packages are builds of another one for a single platform.
import fs from 'node:fs';
import path from 'node:path';
import { hashText } from './hash.mjs';

export type LockEntry = { version?: string; integrity?: string; link?: boolean; resolved?: string; dependencies?: Record<string, string>; peerDependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; os?: readonly string[]; cpu?: readonly string[]; libc?: readonly string[] };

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

/**
 * Whether a lock entry is a workspace member of this repository: a link whose target is a relative folder inside the app root that the lockfile itself
 * records as a package. Its content is the repository's own tracked source, so it is portable on every host whether or not it is private or published.
 */
export function workspaceMemberOf(entry: LockEntry | undefined, lock: Readonly<Record<string, LockEntry>>): string | null {
  const target = entry?.link === true ? entry.resolved : undefined;
  if (typeof target !== 'string' || target === '' || path.isAbsolute(target) || /^[a-z][a-z0-9+.-]*:/iu.test(target)) return null;
  const parts = target.split(/[\\/]/u);
  if (parts.includes('..') || parts.includes('node_modules')) return null;
  return target in lock ? target : null;
}

/** The manifest field that carries the source digest of a packed harness or tool package: the digest of its tracked source files, equal for the local-registry and the npm build of one source. */
export const SOURCE_FIELD = 'starciSource';

/** The source digest a package manifest carries, or undefined (a build packed before the field existed, a checkout folder). */
export function sourceOf(manifest: Record<string, unknown> | undefined): string | undefined {
  const digest = manifest?.[SOURCE_FIELD];
  return typeof digest === 'string' && digest !== '' ? digest : undefined;
}

/**
 * Of each package the lockfile holds for one platform only (`os`, `cpu`, `libc`), the packages that bring it as an optional dependency. Every computer installs another of
 * these builds, so a record names the package they were built for, whose digest holds them all.
 */
export function platformOwners(entries: Readonly<Record<string, LockEntry>>): ReadonlyMap<string, readonly string[]> {
  const builds = new Set(Object.entries(entries).flatMap(([key, entry]) => ((entry.os ?? entry.cpu ?? entry.libc) === undefined ? [] : [lockPackageName(key) ?? key])));
  const askedBy = new Map<string, Set<string>>();
  for (const [key, entry] of Object.entries(entries)) for (const name of Object.keys(entry.optionalDependencies ?? {})) if (builds.has(name)) askedBy.set(name, (askedBy.get(name) ?? new Set()).add(lockPackageName(key) ?? key));
  const ownersOf = (name: string, trail: ReadonlySet<string>): string[] => [...askedBy.get(name) ?? []].flatMap((owner) => (!builds.has(owner) ? [owner] : trail.has(owner) ? [] : ownersOf(owner, new Set([...trail, owner]))));
  return new Map([...builds].flatMap((name) => { const owners = [...new Set(ownersOf(name, new Set([name])))].sort(); return owners.length === 0 ? [] : [[name, owners] as const]; }));
}

/**
 * One digest per installed package name: every install of it, by path and by what identifies its content: the source digest its installed manifest carries
 * (read from `root` when given), else its version and integrity. The digest of a package holds those of its builds for each platform.
 */
export function packageDigests(entries: Readonly<Record<string, LockEntry>>, root?: string): Map<string, string> {
  const installs = new Map<string, string[]>();
  for (const key of Object.keys(entries).sort()) {
    const name = lockPackageName(key);
    if (name === null) continue;
    const entry = entries[key] as LockEntry;
    const source = root === undefined ? undefined : sourceOf(readJson(path.join(root, ...key.split('/'), 'package.json')));
    installs.set(name, [...(installs.get(name) ?? []), source === undefined ? `${key}\0${entry.version ?? ''}\0${entry.integrity ?? entry.resolved ?? ''}` : `${key}\0source:${source}`]);
  }
  const builds = new Map<string, string[]>();
  for (const [name, owners] of platformOwners(entries)) for (const owner of owners) builds.set(owner, [...(builds.get(owner) ?? []), ...(installs.get(name) ?? [])]);
  return new Map([...installs].map(([name, lines]) => [name, hashText([...lines, ...(builds.get(name) ?? []).sort()].join('\n'))]));
}

/** `package.json` with its own version, every dependency version and every override's version blanked, the names kept, without its scripts (`manifestScripts`). */
export function manifestShape(file: string): string {
  const manifest = readJson(file);
  if (manifest === undefined) return 'absent';
  const blank = (value: unknown): unknown => (value !== null && typeof value === 'object' ? Object.fromEntries(Object.entries(value).sort(([a], [b]) => (a < b ? -1 : 1)).map(([key, inner]) => [key, blank(inner)])) : '');
  // A note (`//name`) and the description are read by no check.
  const shape = Object.fromEntries(Object.keys(manifest).filter((key) => !key.startsWith('//') && key !== 'description' && key !== 'scripts').sort().map((key) => [key, /^(?:dependencies|devDependencies|peerDependencies|optionalDependencies|overrides|version)$/u.test(key) ? blank(manifest[key]) : manifest[key]]));
  return hashText(JSON.stringify(shape));
}
