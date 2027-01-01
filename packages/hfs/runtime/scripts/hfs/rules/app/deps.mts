// deps.mts - HFS_DEP_VERSION_SKEW (`dep-version-skew`): one version per dependency in the workspace.
//   - the root and every workspace package.json declare a dependency at one spec (a `file:`, `link:` or `workspace:` spec is
//     a workspace link, not a version); a docs site's package.json (docs/<site>/, `docs-site-undeclared`) is none of them: the site is its own npm
//     project with its own lockfile, outside the workspace;
//   - a dependency the root `overrides` pins to a version (a string that is not a `$name` reference) is declared at that version everywhere
//     it is declared: an override the manifests disagree with is a second version in disguise;
//   - the lockfile (package-lock.json, read, never installed) holds no nested copy of a dependency the workspace declares:
//     `node_modules/<a>/node_modules/<name>` or `apps/<app>/node_modules/<name>` next to the hoisted `node_modules/<name>`. A
//     bundled copy (`inBundle`: it ships inside its parent's tarball, its bundleDependencies) is not one: no range, override or
//     dedupe of the workspace can move it, so it is the parent's, not a second copy the workspace keeps.
import { lockEntries } from '../../../../../check/lockfile.mjs';
import { siteOfPath } from '../../slot/docs-sites.mjs';
import { found, readJson } from '../read.mjs';
import type { Finding, Parsed } from '../rule-types.mjs';

const DEP_VERSION_SKEW = 'HFS_DEP_VERSION_SKEW';
const SECTIONS = ['dependencies', 'devDependencies', 'optionalDependencies'];
const LINK = /^(?:file|link|workspace|portal):/;
const NESTED = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/;
const HOISTED = /^node_modules\/((?:@[^/]+\/)?[^/]+)$/;

/** Every package.json a repository tracks: the root and each workspace's. A docs site (docs/<site>/, `docs-site-undeclared`) is its own npm project outside the workspace, with its own lockfile, so its manifest is not one of them. */
const manifestsOf = (files: string[]) => files.filter((file: string) => file === 'package.json' || (file.endsWith('/package.json') && !file.includes('node_modules/') && siteOfPath(file) === null));

function recordDependencySpec(specs: Parsed, file: string, name: string, spec: Parsed) {
  if (typeof spec !== 'string' || LINK.test(spec)) return;
  if (!specs.has(name)) specs.set(name, new Map());
  const at = specs.get(name);
  if (!at.has(spec)) at.set(spec, []);
  at.get(spec).push(file);
}

function collectManifestSpecs(repoRoot: string, file: string, specs: Parsed) {
  const pkg = readJson(repoRoot, file);
  if (!pkg) return;
  for (const section of SECTIONS) {
    for (const [name, spec] of Object.entries<Parsed>(pkg[section] ?? {})) recordDependencySpec(specs, file, name, spec);
  }
}

function versionSkewFindings(specs: Parsed) {
  const findings = [];
  for (const [name, bySpec] of specs) {
    if (bySpec.size < 2) continue;
    const list = [...bySpec].map(([spec, where]) => `${spec} (${where.join(', ')})`);
    findings.push(found(DEP_VERSION_SKEW, [...bySpec.values()][0][0], `${name} is declared at ${bySpec.size} versions in the workspace: ${list.join('; ')}; keep one`, { dependency: name, versions: [...bySpec.keys()] }));
  }
  return findings;
}

function overrideFindings(specs: Parsed, overrides: Parsed) {
  const findings = [];
  for (const [name, pin] of Object.entries<Parsed>(overrides && typeof overrides === 'object' ? overrides : {})) {
    if (typeof pin !== 'string' || pin.startsWith('$') || !specs.has(name)) continue;
    const off = [...specs.get(name)].filter(([spec]) => spec !== pin);
    if (off.length) {
      const declarations = off.map(([spec, where]) => `${spec} (${where.join(', ')})`).join('; ');
      findings.push(found(DEP_VERSION_SKEW, off[0][1][0], `${name} is pinned to ${pin} by the root overrides but declared at ${declarations}; declare the pinned version`, { dependency: name, versions: off.map(([spec]) => spec), pinned: pin }));
    }
  }
  return findings;
}

/** The versions of the top-level (hoisted) packages of a lockfile, by package name. */
function hoistedVersions(packages: Parsed) {
  const hoisted = new Map();
  for (const [key, entry] of Object.entries<Parsed>(packages)) {
    const top = HOISTED.exec(key);
    if (top && !entry.link) hoisted.set(top[1], entry.version);
  }
  return hoisted;
}

/** The finding for a lockfile entry that nests a second copy of a declared dependency, or null. */
function nestedCopyFinding(key: string, entry: Parsed, declared: Parsed, hoisted: Parsed) {
  const nested = NESTED.exec(key);
  if (!nested || entry.link || entry.inBundle || HOISTED.test(key) || !declared.has(nested[1])) return null;
  const name = nested[1];
  const versionNote = entry.version ? ` ${entry.version}` : '';
  const hoistedNote = hoisted.has(name) ? ` next to the hoisted ${hoisted.get(name)}` : '';
  return found(DEP_VERSION_SKEW, 'package-lock.json', `${key} is a nested copy of ${name}${versionNote}${hoistedNote}; the workspace keeps one copy (align the ranges or add a root override)`, { dependency: name, lockPath: key, version: entry.version });
}

function nestedLockFindings(specs: Parsed, packages: Parsed) {
  const declared = new Set(specs.keys());
  const hoisted = hoistedVersions(packages);
  return Object.entries<Parsed>(packages).map(([key, entry]) => nestedCopyFinding(key, entry, declared, hoisted)).filter((finding): finding is Finding => Boolean(finding));
}

/** The findings of `dep-version-skew` over the tracked paths `files` of `repoRoot`. */
export function depFindings({ repoRoot, files }: { repoRoot: string; files: string[] }) {
  const specs = new Map();
  for (const file of manifestsOf(files)) collectManifestSpecs(repoRoot, file, specs);
  const findings = versionSkewFindings(specs);
  const overrides = readJson(repoRoot, 'package.json')?.overrides;
  findings.push(...overrideFindings(specs, overrides));
  // The lock's own reader, which has no size limit: the one of source files would pass over a lock above 1 MB without a word.
  if (files.includes('package-lock.json')) findings.push(...nestedLockFindings(specs, lockEntries(repoRoot)));
  return findings;
}
