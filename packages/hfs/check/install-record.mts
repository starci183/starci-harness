// install-record.mts - whether the install is the one package-lock.json names, by npm's record and the manifests on disk. A verdict is keyed
// on the lock file while the tools read node_modules: judged on an install that is behind, it would stand after `npm ci` put the other package in.
import fs from 'node:fs';
import path from 'node:path';
import { readJson, sourceOf } from './lockfile.mjs';

interface Place { readonly version?: string; readonly integrity?: string; readonly resolved?: string; readonly link?: boolean; readonly optional?: boolean; readonly devOptional?: boolean }

/** The installed places (below a node_modules) of a lock file or of npm's record; undefined when the file cannot be read. */
function places(file: string): ReadonlyMap<string, Place> | undefined {
  try {
    const { packages = {} } = JSON.parse(fs.readFileSync(file, 'utf8')) as { packages?: Record<string, Place> };
    return new Map(Object.entries(packages).filter(([place]) => /(?:^|\/)node_modules\//u.test(place)));
  } catch { return undefined; }
}

const same = (wanted: Place, held: Place): boolean => wanted.version === held.version;
export { same as samePackageVersion };

const sameRecord = (wanted: Place, held: Place): boolean => wanted.link === true || held.link === true
  ? wanted.link === held.link && wanted.resolved === held.resolved
  : same(wanted, held) && (wanted.integrity === undefined || held.integrity === undefined || wanted.integrity === held.integrity);

/** npm can update both lock files before replacing the package the tools will actually load. */
function installedManifest(root: string, place: string): Place | undefined {
  if (path.isAbsolute(place) || place.split(/[\\/]/u).includes('..')) return undefined;
  try {
    const manifest = JSON.parse(fs.readFileSync(path.join(root, place, 'package.json'), 'utf8')) as Place | null;
    return !manifest || typeof manifest !== 'object' || Array.isArray(manifest) ? undefined : manifest;
  } catch { return undefined; }
}

/** How many differences the message names. */
const NAMED = 3;

const versionOf = (place: Place): string => place.version ?? place.resolved ?? 'another source';

/**
 * How the install of the app at `root` differs from its package-lock.json: the first packages that differ, with both versions; null when they agree or there is no lock
 * file to hold the install to. What differs is what a package holds (its version and the digest of its content), never where it came from; an optional package the
 * platform leaves out and a workspace link are no difference; a package the lock file no longer names is one.
 */
export function installDifference(root: string): string | null {
  const lock = path.join(root, 'package-lock.json');
  if (!fs.existsSync(lock)) return null;
  const wanted = places(lock);
  if (wanted === undefined) return 'package-lock.json cannot be read';
  if (wanted.size === 0) return null;
  const held = places(path.join(root, 'node_modules', '.package-lock.json'));
  if (held === undefined) return 'node_modules holds no record of an install';
  const differences: string[] = [];
  for (const [place, entry] of wanted) {
    const found = held.get(place);
    if (found === undefined) {
      if (entry.optional !== true && entry.devOptional !== true) differences.push(`${place} ${versionOf(entry)} is not installed`);
    } else if (!sameRecord(entry, found)) differences.push(`${place} is installed at ${versionOf(found)}, the lock file names ${versionOf(entry)}`);
    else if (entry.link !== true) {
      const manifest = installedManifest(root, place);
      if (manifest === undefined) differences.push(`${place}/package.json cannot be read`);
      else if (!same(entry, manifest)) differences.push(`${place} is installed at ${versionOf(manifest)}, the lock file names ${versionOf(entry)}`);
    }
  }
  for (const [place, entry] of held) if (!wanted.has(place)) differences.push(`${place} ${versionOf(entry)} is installed and the lock file no longer names it`);
  if (differences.length === 0) return null;
  const more = differences.length - NAMED;
  return `${differences.slice(0, NAMED).join('; ')}${more > 0 ? `; and ${String(more)} more` : ''}`;
}

/** What to do about a difference: `npm ci`, except through a node_modules that is a link to another tree's install, which `npm ci` would write into. */
export function installRemedy(root: string): string {
  const modules = path.join(root, 'node_modules');
  try {
    if (fs.lstatSync(modules).isSymbolicLink()) return `this node_modules is a link to ${fs.realpathSync(modules)}: npm ci would write into it. Remove the link (the link only, not its target), then run npm ci`;
  } catch { /* none yet: npm ci makes it */ }
  return 'run npm ci, then run the check again';
}

/** Where a path really lies, undefined when nothing is there. */
const real = (file: string): string | undefined => {
  try { return fs.realpathSync(file); } catch { return undefined; }
};

/**
 * Why the install at `root` is another tree's (review 207-1): node_modules lies outside the app, or a workspace link leads anywhere but to this app's own folder; null when
 * the install is the app's own. A tool follows such a link to real paths outside the app, so what it read is in no record's list of packages, and the workspace packages
 * it judged are the other tree's: a run on it reads no record and writes none.
 */
export function installElsewhere(root: string): string | null {
  const home = real(root);
  const modules = real(path.join(root, 'node_modules'));
  if (home === undefined || modules === undefined) return null;
  const within = path.relative(home, modules);
  if (within.startsWith('..') || path.isAbsolute(within)) return `node_modules is a link to ${modules}`;
  for (const [place, entry] of places(path.join(root, 'package-lock.json')) ?? []) {
    if (entry.link !== true || entry.resolved === undefined) continue;
    const led = real(path.join(root, place));
    const own = real(path.join(root, entry.resolved));
    if (led !== undefined && own !== undefined && path.relative(own, led) !== '') return `${place} leads to ${led}, not to ${entry.resolved} of this app`;
  }
  return null;
}

/**
 * The first installed package whose code the lockfile does not name: a link that leads out of the app (`npm link`), or a package of ours copied into the install with
 * neither an integrity nor a digest of its source. Its files can change and no lockfile, manifest or hash of the app says so. Null when there is none.
 */
export function foreignPackage(root: string): string | null {
  const home = real(root);
  if (home === undefined) return null;
  const locked = places(path.join(root, 'package-lock.json')) ?? new Map<string, Place>();
  const installs = new Set(['node_modules', ...[...locked.keys()].map((place) => place.slice(0, place.indexOf('node_modules/') + 'node_modules'.length))]);
  const entriesOf = (place: string): fs.Dirent[] => { try { return fs.readdirSync(path.join(root, place), { withFileTypes: true }); } catch { return []; } };
  for (const install of [...installs].sort()) {
    const packages = entriesOf(install).flatMap((entry) => (entry.name.startsWith('@') ? entriesOf(`${install}/${entry.name}`).map((inner) => [`${install}/${entry.name}/${inner.name}`, inner] as const) : [[`${install}/${entry.name}`, entry] as const]));
    for (const [place, entry] of packages) {
      if (entry.isSymbolicLink()) {
        const led = real(path.join(root, place));
        const within = led === undefined ? '' : path.relative(home, led);
        if (within.startsWith('..') || path.isAbsolute(within)) return `${place} is a link to ${String(led)}`;
      } else if (/(?:^|\/)node_modules\/@starci\/[^/]+$/u.test(place) && locked.get(place)?.integrity === undefined && sourceOf(readJson(path.join(root, place, 'package.json'))) === undefined) {
        return `${place} was copied into the install`;
      }
    }
  }
  return null;
}
