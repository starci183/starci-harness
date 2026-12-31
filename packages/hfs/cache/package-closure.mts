// package-closure.mts - what a tool read to produce one cached result, beyond the files its own key already holds: the installed packages it loaded and the
// app files outside that key (contexts/work/lane.md). A record that carries its reads is reused only while each package has the
// installs the lockfile resolved when it ran and each file its hash, so a package bump re-runs the results that loaded the package and no other. A tool that
// reports what it loaded (Jest's runtime, `tsc --listFiles`, the boot proof's module cache) gives the reads; one that resolves from the lockfile (a CI build,
// the database step) takes the lockfile closure of the manifests it builds from.
import fs from 'node:fs';
import path from 'node:path';
import { lockEntries, lockPackageName, packageDigests, platformOwners, sourceOf } from './lockfile.mjs';
import { combineHashes, hashFile } from './hash.mjs';
import { contentDigestOf } from './package-content.mjs';
import type { CheckSession } from './types.mjs';

/** What a result read: installed packages by install path (`node_modules/x`, `be/node_modules/@s/y`) and app files, app-relative posix, sorted. */
export interface ToolReads {
  readonly packages: readonly string[];
  readonly files: readonly string[];
  /** Concrete paths within each observed StarCi install. A root, directory or missing probe needs the broad key. */
  readonly entries?: Readonly<Record<string, readonly string[]>>;
}

const posix = (file: string): string => file.split(path.sep).join('/');

/** The install path of the package a path lies in (its last `node_modules/<name>` or `node_modules/@scope/name`), or null for a path outside `node_modules`. */
export function installOf(relative: string): string | null {
  const parts = relative.split('/');
  const at = parts.lastIndexOf('node_modules');
  if (at < 0 || at + 1 >= parts.length) return null;
  return parts.slice(0, at + ((parts[at + 1] ?? '').startsWith('@') ? 3 : 2)).join('/');
}

/**
 * The reads of a tool from the absolute paths it reported: each path under `node_modules` stands for its package's install, any other path inside the app for
 * itself unless `covered` (the files the result's own key already holds). A path outside the app and outside any install is the harness's own code or a linked package,
 * which the fingerprint covers (a linked `@starci` package has no portable fingerprint). A package outside the app (a node_modules that is a link to another tree's
 * install) is in no lockfile of this app: the reads are unknown (null) and the result is judged, never kept. A build of a package for this computer's platform stands as the
 * package it was built for (`owners`, platformOwners of the lockfile).
 */
export function readsOfPaths(root: string, paths: Iterable<string>, covered: (file: string) => boolean = () => false, traceEntries = false, owners = platformOwners(lockEntries(root))): ToolReads | null {
  const packages = new Set<string>();
  const files = new Set<string>();
  const entries = new Map<string, Set<string>>();
  for (const absolute of paths) {
    const relative = posix(path.relative(root, path.resolve(root, absolute)));
    if (relative === '' || relative.startsWith('../') || path.isAbsolute(relative)) {
      if (installOf(relative) !== null) return null;
      continue;
    }
    const install = installOf(relative);
    if (install === null) {
      if (!covered(relative)) files.add(relative);
      continue;
    }
    const built = owners.get(lockPackageName(install) ?? install);
    if (built !== undefined) {
      for (const name of built) packages.add(`node_modules/${name}`);
      continue;
    }
    packages.add(install);
    if (traceEntries && lockPackageName(install)?.startsWith('@starci/')) {
      const names = entries.get(install) ?? new Set<string>();
      names.add(relative.slice(install.length + 1));
      entries.set(install, names);
    }
  }
  const packed = Object.fromEntries([...entries.keys()].sort().map((key) => [key, [...(entries.get(key) ?? [])].sort()]));
  return { packages: [...packages].sort(), files: [...files].sort(), ...(entries.size ? { entries: packed } : {}) };
}

/** How the reads of a record are judged now: the lockfile digest of each installed package name and the hash of each app file. */
export interface ReadsContext {
  /** The digest of every install of the package `name` as the lockfile resolves it; an unlocked install stands for the version its manifest on disk names. */
  packageDigest(install: string): string;
  hashOf(file: string): string;
}

/** The reads context of the app at `root`: the lockfile it holds now, and the content index (then the work tree) for files. */
export function readsContext(root: string, hashOf: (file: string) => string | undefined): ReadsContext {
  const digests = packageDigests(lockEntries(root), root);
  const onDisk = (install: string): string => {
    try {
      const manifest = JSON.parse(fs.readFileSync(path.join(root, install, 'package.json'), 'utf8')) as Record<string, unknown>;
      const source = sourceOf(manifest);
      return source === undefined ? `unlocked:${String(manifest['version'] ?? 'none')}` : `source:${source}`;
    } catch {
      return 'absent';
    }
  };
  // Ours count by the content they ship, so a raise that changed none judges nothing; unsure (no digest in one of its installs) stays bound to the lockfile.
  const content = new Map<string, string | undefined>();
  return {
    packageDigest: (install) => {
      const name = lockPackageName(install) ?? install;
      if (!content.has(name)) content.set(name, contentDigestOf(root, name));
      const shipped = content.get(name);
      return shipped === undefined ? digests.get(name) ?? onDisk(install) : `content:${shipped}`;
    },
    hashOf: (file) => hashOf(file) ?? hashFile(path.join(root, file)) ?? 'absent',
  };
}

/** The reads context of a session: its root's lockfile and its content index. */
export function sessionReadsContext(session: CheckSession): ReadsContext {
  return readsContext(session.root, (file) => session.index.hashOf(file));
}

/** The key of a result: the key of what it read by its own key (`base`), every package of its reads by its lockfile digest and every file by its hash. */
export function keyWithReads(base: string, reads: ToolReads, context: ReadsContext): string {
  const parts: Record<string, string> = { '#base': base };
  for (const install of reads.packages) parts[`package:${install}`] = context.packageDigest(install);
  for (const file of reads.files) parts[`file:${file}`] = context.hashOf(file);
  return combineHashes(parts);
}

/** No key when a package promised a table that does not match the installed files. */
export function checkedKey(base: string, reads: ToolReads, resolve: (reads: ToolReads) => ReadsContext | null): string | null {
  const context = resolve(reads);
  return context === null ? null : keyWithReads(base, reads, context);
}
