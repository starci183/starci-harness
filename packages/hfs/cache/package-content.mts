// package-content.mts - an installed @starci package by the content it ships, not by its version. A packed package carries `starciContent` (cli pack-stamped.ts):
// the digest of its source without the version number, the changelog and the tests. A record that loaded such a package keys on that digest, so a raise that
// changed nothing keeps it. A package without the field (a third-party package, a checkout, an older pack) is keyed as before (package-closure.mts).
import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { lockEntries, lockPackageName } from './fingerprint.mjs';
import { hashFile, hashText } from './hash.mjs';
import { samePackageVersion } from './install-record.mjs';
import type { ReadsContext, ToolReads } from './package-closure.mjs';

/** The manifest field a packed harness package carries beside `starciSource`: the digest of its source without the version. */
export const CONTENT_FIELD = 'starciContent';

/** The content digest a package folder's manifest carries, or undefined. */
export function contentOf(folder: string): string | undefined {
  try {
    const value = (JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as Record<string, unknown>)[CONTENT_FIELD];
    return typeof value === 'string' && value !== '' ? value : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The digest of every install of the @starci package `name` the lockfile records, by install path and content, or undefined when one of them carries no content
 * digest (then nothing can be said of it and the version-bound digest stands).
 */
export function contentDigestOf(root: string, name: string): string | undefined {
  if (!name.startsWith('@starci/')) return undefined;
  const lines: string[] = [];
  for (const key of Object.keys(lockEntries(root)).sort()) {
    if (lockPackageName(key) !== name) continue;
    const content = contentOf(path.join(root, ...key.split('/')));
    if (content === undefined) return undefined;
    lines.push(`${key}\0${content}`);
  }
  return lines.length === 0 ? undefined : hashText(lines.join('\n'));
}

const installed = new Map<string, string>();

/** The files of a package folder below `at`, relative and sorted; its own installs and its notes are no code of its. */
function shippedFiles(folder: string, at = ''): string[] {
  return fs.readdirSync(path.join(folder, at), { withFileTypes: true }).flatMap((entry) => {
    const relative = at === '' ? entry.name : `${at}/${entry.name}`;
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : shippedFiles(folder, relative);
    return relative === 'package.json' || entry.name.endsWith('.md') ? [] : [relative];
  }).sort();
}

/**
 * The digest of what lies in an installed package's folder: every file it ships, and its manifest without the number. For a package from elsewhere (the compiler,
 * Prettier), which carries no content digest of its own. Read once a process and a folder; undefined when there is nothing to read.
 */
export function installedContent(folder: string): string | undefined {
  let digest = installed.get(folder);
  if (digest !== undefined) return digest;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as Record<string, unknown>;
    const lines = shippedFiles(folder).map((file) => `${file}\0${hashFile(path.join(folder, file)) ?? 'unread'}`);
    digest = hashText([JSON.stringify({ ...manifest, version: undefined }), ...lines].join('\n'));
  } catch {
    return undefined;
  }
  installed.set(folder, digest);
  return digest;
}

/** `context` with each @starci package keyed by its content where it says one. */
export function byContent(root: string, context: ReadsContext): ReadsContext {
  const known = new Map<string, string | undefined>();
  return {
    hashOf: (file) => context.hashOf(file),
    packageDigest: (install) => {
      const name = lockPackageName(install) ?? install;
      if (!known.has(name)) known.set(name, contentDigestOf(root, name));
      const content = known.get(name);
      return content === undefined ? context.packageDigest(install) : `content:${content}`;
    },
  };
}

type PackedDigest = (paths: readonly string[]) => string | null;
const TABLE = 'starci-files.json';
const rawHash = (bytes: Buffer): string => createHash('sha256').update(bytes).digest('hex');
const invalid: PackedDigest = () => null;

/** Paths matter even when a file was never opened. A new sibling can win resolution. Do not follow links. */
function inventory(folder: string, directories: string[], parent = ''): string[] {
  return fs.readdirSync(path.join(folder, parent), { withFileTypes: true }).flatMap((entry) => {
    const name = parent ? `${parent}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      directories.push(name);
      return entry.name === 'node_modules' ? [] : inventory(folder, directories, name);
    }
    if (!entry.isFile()) throw new Error('untracked package link');
    return name === 'package.json' || name === TABLE ? [] : [name];
  });
}

const metadataOf = (manifest: Record<string, unknown>) => Object.fromEntries(Object.entries(manifest).filter(([key]) =>
  !['version', 'gitHead', 'starciContent', 'starciSource', 'starciSourceParts', 'starciFiles'].includes(key)));

/** Per-file inputs for local comparisons. Only a table pinned by the installed manifest can stand in for the shipped bytes. */
export function packageInputs(folder: string, name: string): Record<string, string> {
  const manifest = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as Record<string, unknown>;
  if (manifest['name'] !== name) throw new Error('Installed package name mismatch.');
  const file = path.join(folder, TABLE);
  const metadata = hashText(JSON.stringify(metadataOf(manifest)));
  if (!Object.hasOwn(manifest, 'starciFiles') && !fs.existsSync(file)) {
    const files = inventory(folder, []).sort().map(key => [key, rawHash(fs.readFileSync(path.join(folder, key)))]);
    return { ...Object.fromEntries(files), 'package.json': metadata };
  }
  const bytes = fs.readFileSync(file);
  if (rawHash(bytes) !== manifest['starciFiles']) throw new Error('Unverified starci-files.json.');
  const table = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
  if (!table || typeof table !== 'object' || Array.isArray(table) || Object.entries(table).some(([key, value]) =>
    !key || key === 'package.json' || key === TABLE || key.startsWith('/') || key.includes(':') || key.includes('\\') || key.split('/').includes('..') ||
    typeof value !== 'string' || !/^[0-9a-f]{64}$/u.test(value))) throw new Error('Invalid starci-files.json.');
  return { ...table as Record<string, string>, 'package.json': metadata };
}

/** Undefined means the package carries no table. A missing or corrupt promised table gives no proof. */
function packedDigest(folder: string, name: string, places: readonly string[]): PackedDigest | undefined {
  try {
    const raw = fs.readFileSync(path.join(folder, 'package.json'));
    const manifest = JSON.parse(raw.toString('utf8')) as Record<string, unknown>;
    if (!Object.hasOwn(manifest, 'starciFiles')) return fs.existsSync(path.join(folder, TABLE)) ? invalid : undefined;
    if (manifest['name'] !== name || fs.lstatSync(folder).isSymbolicLink()) return invalid;
    const bytes = fs.readFileSync(path.join(folder, TABLE));
    if (rawHash(bytes) !== manifest['starciFiles']) return invalid;
    const table = JSON.parse(bytes.toString('utf8')) as Record<string, unknown>;
    const directories: string[] = [];
    const names = inventory(folder, directories).sort();
    if (Array.isArray(table) || names.length !== Object.keys(table).length || !names.every((file) =>
      Object.hasOwn(table, file) && typeof table[file] === 'string' && /^[0-9a-f]{64}$/u.test(table[file]))) return invalid;
    const metadata = metadataOf(manifest);
    const nested = names.filter((file) => file.endsWith('/package.json'));
    const shape = hashText(JSON.stringify([names, metadata]));
    const whole = hashText(JSON.stringify([rawHash(raw), directories.sort()]));
    const verified = new Map<string, boolean>();
    const matches = (file: string): boolean => {
      if (!verified.has(file)) {
        try { verified.set(file, rawHash(fs.readFileSync(path.join(folder, file))) === table[file]); }
        catch { verified.set(file, false); }
      }
      return verified.get(file) === true;
    };
    return (paths) => {
      // Older reporters, raw manifest reads, directory listings and absent probes observe more than file contents.
      const broad = paths.length === 0 || paths.some((file) => !Object.hasOwn(table, file));
      const used = broad ? names : [...paths, ...nested];
      if (!used.every(matches)) return null;
      const key = broad ? ['whole', whole] : ['files', shape, used.map((file) => [file, table[file]])];
      return 'packed:' + hashText(JSON.stringify([places, key]));
    };
  } catch { return invalid; }
}

/** One verified view per installation and observation pass. An old package retains the existing whole-package key. */
export function withPackedFiles(root: string, context: ReadsContext): (reads: ToolReads) => ReadsContext | null {
  const known = new Map<string, PackedDigest | undefined>();
  const locked = lockEntries(root);
  return (reads) => {
    const keys = new Map<string, string>();
    for (const install of reads.packages) {
      const name = lockPackageName(install);
      if (!name?.startsWith('@starci/')) continue;
      if (!Object.hasOwn(locked, install)) return null;
      if (!known.has(install)) {
        // TypeScript can merge duplicate declarations with the same package identity. Record which
        // installs share it, so a split or merge matters but a uniform version bump does not.
        const copies = Object.keys(locked).filter((key) => lockPackageName(key) === name).sort();
        const places = copies.map((key) => {
          const first = copies.findIndex((other) => samePackageVersion(locked[other] ?? {}, locked[key] ?? {}));
          return `${key}#${String(first)}`;
        });
        known.set(install, packedDigest(path.join(root, install), name, places));
      }
      const digest = known.get(install);
      if (digest === undefined) continue;
      const key = digest(reads.entries?.[install] ?? []);
      if (key === null) return null;
      keys.set(install, key);
    }
    return { hashOf: context.hashOf, packageDigest: (install) => keys.get(install) ?? context.packageDigest(install) };
  };
}
