// lock-manifests.mts - HFS_LOCKFILE_STALE (`lockfile-stale`): every tracked package-lock.json states the ranges of the tracked package.json files
// it stands for, else `npm ci` in its folder fails. A lock's own entries are the keys of `packages` that are no `node_modules/` path: "" (the
// package.json beside it) and its workspaces. Each of their four dependency sections is compared with the manifest's, both ways. A lock with no
// tracked package.json beside it is not judged, nor an entry whose package.json is not tracked.
// Known gap: a workspace the manifest's `workspaces` take in and the lock holds no entry for is not reported.
import path from 'node:path';
import { lockEntries, lockPackageName, readJson, type LockEntry } from '../../../../../check/lockfile.mjs';
import { found } from '../read.mjs';
import type { Finding } from '../rule-types.mjs';

const LOCKFILE_STALE = 'HFS_LOCKFILE_STALE';
const SECTIONS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;
type Section = (typeof SECTIONS)[number];
type Ranges = Partial<Record<Section, Record<string, string>>>;

const LOCK_NAME = 'package-lock.json';

/** The folder of a tracked path, '' for the root. */
const folderOf = (file: string): string => file.slice(0, Math.max(0, file.lastIndexOf('/')));

/** The ranges of one section as npm locks them: a name also among the optional dependencies is an optional one alone. */
const rangesOf = (of: Ranges, section: Section): Record<string, string> => {
  const ranges = of[section] ?? {};
  if (section !== 'dependencies') return ranges;
  return Object.fromEntries(Object.entries(ranges).filter(([name]) => of.optionalDependencies?.[name] === undefined));
};

const said = (range: string | undefined): string => (range === undefined ? 'absent' : `"${range}"`);

function entryFindings(lock: string, manifest: string, stated: Ranges, declared: Ranges): Finding[] {
  const folder = folderOf(lock);
  const mend = `run \`npm install --package-lock-only\` in ${folder === '' ? 'the app root' : folder}`;
  return SECTIONS.flatMap((section) => {
    const [inManifest, inLock] = [rangesOf(declared, section), rangesOf(stated, section)];
    return [...new Set([...Object.keys(inManifest), ...Object.keys(inLock)])].filter((name) => inManifest[name] !== inLock[name]).map((name) =>
      found(LOCKFILE_STALE, lock, `${lock} is behind ${manifest}: ${section} ${name} is ${said(inManifest[name])} in package.json and ${said(inLock[name])} in the lock, so \`npm ci\` fails; ${mend}`,
        { manifest, dependency: name, section, declared: inManifest[name] ?? null, locked: inLock[name] ?? null }));
  });
}

interface LockInput {
  repoRoot: string;
  /** Every tracked path of the app. */
  files: readonly string[];
  /** The paths a run is limited to: a lock is judged where it, or a package.json it stands for, is one of them. */
  only?: ReadonlySet<string> | null;
  /** The entries of the root lock, where the run has read them. */
  rootLock?: () => Readonly<Record<string, LockEntry>>;
}

/** The findings of `lockfile-stale` over the tracked paths `files` of `repoRoot`. */
export function lockManifestFindings({ repoRoot, files, only, rootLock }: LockInput): Finding[] {
  const tracked = new Set(files);
  return files.filter((file) => path.posix.basename(file) === LOCK_NAME).flatMap((lock) => {
    const folder = folderOf(lock);
    const manifestOf = (key: string): string => path.posix.join(folder, key, 'package.json');
    if (!tracked.has(manifestOf(''))) return [];
    const under = folder === '' ? '' : `${folder}/`;
    if (only && ![...only].some((file) => file === lock || (file.startsWith(under) && path.posix.basename(file) === 'package.json'))) return [];
    const entries = folder === '' && rootLock ? rootLock() : lockEntries(path.join(repoRoot, folder));
    return Object.entries(entries).flatMap(([key, entry]) => {
      const manifest = manifestOf(key);
      if (lockPackageName(key) !== null || !tracked.has(manifest)) return [];
      if (only && !only.has(lock) && !only.has(manifest)) return [];
      const declared = readJson(path.join(repoRoot, manifest));
      return declared === undefined ? [] : entryFindings(lock, manifest, entry, declared as Ranges);
    });
  });
}
