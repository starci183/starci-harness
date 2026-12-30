// fingerprint.mts - the fingerprint of the app check cache, judged per family. A part is anything a step reads that is not an app source and that no record
// keys itself, and each part names the families that read it (`familiesOfPart`): a part that differs makes only those families full, so a bump of `@starci/hfs`
// re-runs no check that keys on its own code (the structure and secrets checks, wiring, db) and no unit spec, and a bump of a library is no part at all (the records that loaded it carry it in their own key,
// package-closure.mts, and the lint family's import graph re-judges the files that import it). Parts are portable (equal on every host for one commit): the cache
// format, the @starci/hfs that runs, every installed @starci package by version and recorded integrity, each tool family's toolchain as the lockfile resolved it,
// the Node major lint and the unit specs run on, and the configuration files by normalised content. A harness or tool package (every @starci package, starci-harness) is
// keyed by its source digest (`starciSource` of its package.json, stamped when it is packed) when it carries one, so the local-registry build and the npm build of
// one source yield the same keys; one without a digest is keyed by version and integrity. A run whose CLI or any @starci package is linked or copied from a local
// folder, or resolved from a registry on this machine without a source digest, has no portable fingerprint. A workspace member of the app itself (a lock link
// to a folder inside the repository that the lockfile records as a package) is the repository's own source: portable, keyed by its folder and version.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { combineHashes, hashFile, hashText } from './hash.mjs';
import { codeDigest } from './rule-digest.mjs';
import { typescriptOf } from './screen-reach.mjs';
import { RECORD_SHAPE, READS_SHAPE, FAMILIES, type FamilyId, type FingerprintPart } from './types.mjs';

/**
 * The tracked files (by base name) that are parts by content. `package-lock.json` is not one: each tool family reads its own toolchain from it (`lock:<family>`)
 * and a record that loaded packages keys on them itself. A `package.json` is a part by its shape alone (`shape:`).
 */
const extensionLintInput = (file: string): boolean => file === 'ext/manifest.json' || file.startsWith('ext/rules/eslint/') || file.startsWith('ext/lint/');
const CONFIG_NAME = /^(hfs\.json|package\.json|tsconfig[^/]*\.json|eslint\.config\.mjs|stylelint\.config\.mjs|jest\.config\.[cm]?[jt]s|jest\.config\.json|\.prettierrc[^/]*|prettier\.config\.[cm]?[jt]s|\.prettierignore|\.editorconfig|sonar-project\.properties|codecov\.yml)$/;

/** The families the code of `@starci/hfs` computes: a new hfs re-runs these and no other. The CLI that runs it computes none of their records. */
const HFS_RUN: readonly FamilyId[] = ['uiaudit']; // hfs, secrets and wiring key on the code of their own judge and on what each of them read

/**
 * The pure-data files of `@starci/hfs` that are parts of their own, by part name, with the families whose cached records read them. The package's source digest
 * (`starciSource`) covers every tracked file, so a change of one data file would make the `hfs` part differ and re-run every hfs-run family; a data file that only
 * rules which run every run read is stamped apart (`starciSourceParts`, cli `SOURCE_SPLITS`) and the `hfs` part holds the rest. `canon-pins.yaml` is read by
 * canon-pins.mts alone: the pin rules (pin-findings.mts `HFS_CANON_PIN_DRIFT`, the pipeline rule's hfs pin) judge it every run and no record is derived from it,
 * so no family's records depend on it. A data file with a cached reader is never listed here: it stays in the `hfs` part.
 */
const SPLIT_PARTS: Readonly<Record<string, readonly FamilyId[]>> = {
  'canon-pins': [],
};

/** The manifest field that carries the source digest in parts (core plus each split data file), stamped beside `starciSource`. */
export const SOURCE_PARTS_FIELD = 'starciSourceParts';

/** The source digest in parts a package manifest carries (its `core` is the digest of every file but the split data files), or undefined when it carries none. */
export function sourcePartsOf(manifest: Record<string, unknown> | undefined): Readonly<Record<string, string>> | undefined {
  const parts = manifest?.[SOURCE_PARTS_FIELD];
  if (parts === null || typeof parts !== 'object' || Array.isArray(parts)) return undefined;
  const found = parts as Record<string, unknown>;
  if (typeof found['core'] !== 'string' || found['core'] === '' || sourceOf(manifest) === undefined) return undefined;
  return Object.fromEntries(Object.entries(found).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));
}

/**
 * The toolchain of each tool family as the lockfile resolves it: the installed packages whose version can change that family's results while no record keys
 * on them. `test` is the runner (Jest, its transform and the compiler the transform runs); a package a spec loads is in that spec's own record
 * (package-closure.mts), and a program's packages in its `tsc` record.
 */
const LOCK_TOOLCHAIN: Readonly<Record<'lint' | 'format' | 'test', RegExp>> = {
  lint: /^(?:eslint|eslint-.+|@eslint\/.+|@eslint-community\/.+|typescript|typescript-eslint|@typescript-eslint\/.+|@stylistic\/.+|stylelint|stylelint-.+|postcss|postcss-.+|globals|jiti|@next\/eslint-plugin-next)$/u,
  format: /^(?:prettier|prettier-plugin-.+|@prettier\/.+)$/u,
  test: /^(?:jest|jest-.+|@jest\/.+|babel-jest|babel-plugin-istanbul|babel-preset-jest|ts-jest|typescript|@swc\/jest|@swc\/core|expect|pretty-format|v8-to-istanbul|@bcoe\/v8-coverage|collect-v8-coverage|istanbul-lib-.+|istanbul-reports)$/u,
};

/** The @starci packages a family is made of, by name; any other @starci package is a library like any other. */
const STARCI_FAMILIES: Readonly<Record<string, readonly FamilyId[]>> = {
  hfs: HFS_RUN,
  'eslint-canon-be': ['lint', 'sonar'],
  'eslint-canon-fe': ['lint', 'sonar'],
  'eslint-grammar': ['lint', 'sonar'],
  'stylelint-canon': ['lint', 'sonar'],
  'prettier-config': ['format'],
  tsconfig: ['types', 'lint', 'test', 'sonar'],
  'jest-preset': ['test', 'sonar'],
  'test-world': ['test', 'sonar'],
};

/**
 * The families a configuration file is read by, by base name. `hfs.json` is the declaration every hfs-run family reads (the sides the rules, the
 * secret custody and the boot proof judge by), and the lint canons read it too.
 */
function familiesOfConfig(base: string): readonly FamilyId[] {
  if (base === 'hfs.json') return [...HFS_RUN, 'lint', 'sonar'];
  if (/^tsconfig/u.test(base)) return ['types', 'lint', 'test', 'sonar'];
  if (base === 'eslint.config.mjs' || base === 'stylelint.config.mjs') return ['lint', 'sonar'];
  if (/^jest\.config/u.test(base)) return ['test', 'sonar'];
  if (/^(?:\.prettier|prettier\.config)/u.test(base) || base === '.editorconfig') return ['format'];
  if (base === 'sonar-project.properties' || base === 'codecov.yml') return ['sonar'];
  return [];
}

/**
 * The families a part voids, before any key of theirs is asked. `cache-format` is read by every family; `shape:<path>/package.json` (a manifest with every
 * dependency version blanked and its scripts apart: workspaces, type, exports, dependency names) by the tool families (the structure steps record the manifests they read in their own key); a version bump reaches a family only through its `lock:<family>` part or the reads of the records that loaded the package. `node` is the Node
 * major lint and the unit specs run on. `scripts:<path>/package.json` is read by the lint: a program's key holds the manifests of its folders, a `typecheck` script that
 * names one more tsconfig makes a program no record stands for, a script that builds or generates shows in the content that is built or generated, and a spec
 * that reads a manifest holds it in its record. A part a family's own key holds (`HELD_BY_KEY`) voids nothing of that family.
 */
export function familiesOfPart(name: string): readonly FamilyId[] {
  return familiesReading(name).filter((family) => !(HELD_BY_KEY[family]?.test(name) ?? false));
}

/**
 * The parts each of these gates holds in the key of every record, so the record itself moves where the change reaches. The field of the key, part by part:
 * - types: `pkg:@starci/tsconfig` and every tsconfig file: `#settings` (`programSettings`: the resolved compiler options, references and file list, whatever
 *   file of the `extends` chain sets them; a tsconfig under the program's folders is also a tracked file of the key). What a shared package ships as
 *   declarations is in the record's reads.
 * - format: `pkg:@starci/prettier-config`, `.prettierrc*`, `prettier.config*`: the options Prettier resolves for the file (`data.settings`, `options`);
 *   `lock:format` (prettier, its plugins): the content of the install of prettier and of every plugin those options name (`base`, `plugins`); `.editorconfig`:
 *   `editorconfig` (each one above the file, by text); `.prettierignore`: `base`; a manifest: its `prettier` field and its `type` show in the resolved options.
 * - test: `pkg:@starci/jest-preset` and `test-world`: `#harness` (the content of their install) beside what each spec loaded; `pkg:@starci/tsconfig` and every
 *   tsconfig file: `compiler:<n>` (the resolved options and what `include`, `files` and `exclude` say) beside the files a spec read; the Jest config of the
 *   back end: `project:<n>` (the resolved config) and the spec's closure, which holds the file and what it imports. A Jest config elsewhere is held by none.
 * - lint (its record of a side; a moved field judges the rules and files it reaches, lint-family.mts): `hfs` and the canons: the code each rule reaches, the slot
 *   view it asks and the frame of the config (rule-digest.mts), with the project graph built again and compared; `pkg:@starci/stylelint-canon`: `style`;
 *   `hfs.json`: the slot view, the graph, and `declaration` for a rule that opens it itself; `pkg:@starci/tsconfig` and every tsconfig file: `compilers` (the
 *   settings each one comes to through what it extends and refers to; the parser asks the project service, which reads no other name); a manifest:
 *   `manifests` (how it decides what an import resolves to), the inputs a rule declares, and `dependencies` and `scripts` for a rule that opens it itself.
 *   Held by none, so the side is judged whole: `lock:lint`, the config modules of ESLint and stylelint, the app's own rules (`ext/`), and `judge:lint`.
 */
const HELD_BY_KEY: Partial<Record<FamilyId, RegExp>> = {
  types: /^(?:pkg:@starci\/tsconfig|file:(?:.*\/)?tsconfig[^/]*)$/u,
  format: /^(?:pkg:@starci\/prettier-config|lock:format|shape:.*|file:(?:.*\/)?(?:\.prettier[^/]*|prettier\.config[^/]*|\.editorconfig))$/u,
  test: /^(?:pkg:@starci\/(?:jest-preset|test-world|tsconfig)|file:(?:.*\/)?tsconfig[^/]*|file:be\/jest\.config[^/]*)$/u,
  lint: /^(?:hfs|pkg:@starci\/(?:hfs|eslint-canon-be|eslint-canon-fe|eslint-grammar|stylelint-canon|tsconfig)|shape:.*|scripts:.*|file:hfs\.json|file:(?:.*\/)?tsconfig[^/]*\.json)$/u,
};

export function familiesReading(name: string): readonly FamilyId[] {
  if (name === 'cache-format') return FAMILIES;
  if (name.startsWith('cache-format:')) {
    const owner = FAMILIES.find((family) => name === `cache-format:${family}`);
    return owner === undefined ? FAMILIES : [owner];
  }
  if (name === LINT_JUDGE) return ['lint'];
  if (name === 'hfs' || name === 'pkg:@starci/hfs') return [...HFS_RUN, 'lint', 'sonar'];
  for (const [part, families] of Object.entries(SPLIT_PARTS)) if (name === `hfs:${part}` || name === `pkg:@starci/hfs:${part}`) return families;
  if (name === 'node') return ['lint', 'test', 'sonar'];
  if (name.startsWith('pkg:@starci/')) return STARCI_FAMILIES[name.slice('pkg:@starci/'.length)] ?? [];
  if (name.startsWith('lock:')) {
    const family = name.slice('lock:'.length);
    return family === 'lint' || family === 'test' ? [family, 'sonar'] : (FAMILIES as readonly string[]).includes(family) ? [family as FamilyId] : [];
  }
  if (name.startsWith('shape:')) return ['lint', 'types', 'test', 'format', 'sonar'];
  if (name.startsWith('scripts:')) return ['lint', 'sonar'];
  if (name.startsWith('file:') && extensionLintInput(name.slice('file:'.length))) return ['lint', 'sonar'];
  if (name.startsWith('file:')) return familiesOfConfig(path.posix.basename(name.slice('file:'.length)));
  return FAMILIES;
}

/** The sides whose lint records are folders of their own (`lint/<side>`). */
export type LintSide = 'be' | 'fe';

const LINT_SIDES: readonly LintSide[] = ['be', 'fe'];
/** The @starci lint packages one side alone lints with. */
const STARCI_LINT_SIDE: Readonly<Record<string, LintSide>> = { 'eslint-canon-be': 'be', 'eslint-canon-fe': 'fe', 'eslint-grammar': 'fe', 'stylelint-canon': 'fe' };

/**
 * The sides whose lint a part can change, among those of `familiesOfPart` that reads it: a canon reaches the side that lints with it, and a configuration file below
 * `be/` or `fe/` its own side. `be/contracts/` reaches both (the front end reads it). Every part no rule places (a root file, a manifest's shape, which a rule
 * of the other side reads (third-party-import-owner), the toolchain, a shared library of the lint) reaches both sides: where the cache cannot prove a verdict, the file is linted.
 */
export function lintSidesOfPart(name: string): readonly LintSide[] {
  if (name.startsWith('pkg:@starci/')) {
    const own = STARCI_LINT_SIDE[name.slice('pkg:@starci/'.length)];
    return own === undefined ? LINT_SIDES : [own];
  }
  const file = /^file:(.*)$/u.exec(name)?.[1];
  if (file === undefined || file.startsWith('be/contracts/')) return LINT_SIDES;
  const own = LINT_SIDES.find((side) => file.startsWith(`${side}/`));
  return own === undefined ? LINT_SIDES : [own];
}

/** The part that stands for the code of @starci/hfs that runs the lint, decides what is judged again and makes the records. */
const LINT_JUDGE = 'judge:lint';

/** By statement, so a raise of hfs that leaves this code alone leaves the part alone; the source digest of hfs where the code cannot be read (then every raise judges whole). */
function lintJudge(root: string, hfsDir: string, source: string): string {
  const ts = typescriptOf(root, 'be') ?? typescriptOf(root, 'fe');
  if (ts === null) return `hfs ${source}`;
  try { return codeDigest({ ts, hfs: hfsDir, starts: { 'lint/run.mjs': ['cachedLinters'] }, runs: ['lint/eslint-list.cjs', 'lint/bound-sys.cjs'] }); } catch { return `hfs ${source}`; }
}

/** The fingerprint of a run: its parts, and whether it is portable (and if not, why). */
export interface Fingerprint {
  readonly parts: readonly FingerprintPart[];
  readonly portable: boolean;
  readonly localReasons: readonly string[];
  /** Whether every reason is a local-registry install (the one cause `--env local` reports instead of refusing). */
  readonly localRegistry?: boolean;
}

/** The manifest field that carries the source digest of a packed harness or tool package: the digest of its tracked source files, equal for the local-registry and the npm build of one source. */
export const SOURCE_FIELD = 'starciSource';

/** The source digest a package manifest carries, or undefined (a build packed before the field existed, a checkout folder). */
export function sourceOf(manifest: Record<string, unknown> | undefined): string | undefined {
  const digest = manifest?.[SOURCE_FIELD];
  return typeof digest === 'string' && digest !== '' ? digest : undefined;
}

export interface FingerprintInput {
  readonly root: string;
  readonly tracked: readonly string[];
  /** Where @starci/hfs runs from; defaults to this package. */
  readonly hfsDir?: string | undefined;
  /** The Node version lint and the unit specs run on; defaults to this process's. */
  readonly nodeVersion?: string | undefined;
}

export type LockEntry = { version?: string; integrity?: string; link?: boolean; resolved?: string; dependencies?: Record<string, string>; peerDependencies?: Record<string, string>; optionalDependencies?: Record<string, string>; os?: readonly string[]; cpu?: readonly string[]; libc?: readonly string[] };

const sorted = (parts: FingerprintPart[]): FingerprintPart[] => [...parts].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

function readJson(file: string): Record<string, unknown> | undefined {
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

/** Why an installed `@starci` package has no portable fingerprint (linked, copied, or resolved from a registry on this machine), or null when it is a published install. */
export function localReasonOf(name: string, entry: LockEntry | undefined, linked: boolean, source?: string): string | null {
  if (source !== undefined && !linked) return null;
  if (resolvedOnThisMachine(entry?.resolved)) return `@starci/${name} is installed from a registry on this machine and carries no source digest (starci npm install-local)`;
  if (linked || entry?.integrity === undefined) return `@starci/${name} is linked or copied from a local folder (no recorded integrity)`;
  return null;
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

/** The `scripts` of a manifest, a part of their own; null when it has none. */
function manifestScripts(file: string): string | null {
  const scripts = readJson(file)?.['scripts'];
  return scripts === undefined ? null : hashText(JSON.stringify(scripts));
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

function installedStarci(root: string): string[] {
  try {
    return fs.readdirSync(path.join(root, 'node_modules', '@starci'));
  } catch {
    return [];
  }
}

/** Whether the directory sits in an install (a `node_modules` segment of its real path) rather than a local checkout. */
function installedUnderNodeModules(dir: string): boolean {
  let real = dir;
  try { real = fs.realpathSync(dir); } catch { /* an unreadable directory is judged by its given path */ }
  return real.split(/[\\/]/).includes('node_modules');
}

/** The fingerprint of the app at `root`. */
export function computeFingerprint({ root, tracked, hfsDir = fileURLToPath(new URL('..', import.meta.url)), nodeVersion = process.versions.node }: FingerprintInput): Fingerprint {
  const parts: FingerprintPart[] = [];
  const localReasons: string[] = [];
  let registryOnly = true;
  const add = (name: string, value: string): void => void parts.push({ name, sha256: hashText(value) });
  add('cache-format', JSON.stringify(RECORD_SHAPE));
  for (const family of ['lint', 'hfs']) add(`cache-format:${family}`, 'architecture-in-hfs-v1');
  for (const family of ['types', 'test', 'wiring']) add(`cache-format:${family}`, JSON.stringify(READS_SHAPE));
  add('node', nodeVersion.split('.')[0] ?? nodeVersion);
  const hfsManifest = readJson(path.join(hfsDir, 'package.json'));
  const hfsParts = sourcePartsOf(hfsManifest);
  const hfsSource = hfsParts?.['core'] ?? sourceOf(hfsManifest) ?? String(hfsManifest?.['version'] ?? 'unknown');
  add('hfs', hfsSource);
  add(LINT_JUDGE, lintJudge(root, hfsDir, hfsSource));
  for (const part of Object.keys(SPLIT_PARTS)) if (hfsParts?.[part] !== undefined) add(`hfs:${part}`, hfsParts[part] as string);
  if (!installedUnderNodeModules(hfsDir)) { localReasons.push(`@starci/hfs runs from a local folder (${path.basename(path.resolve(hfsDir))})`); registryOnly = false; }
  const lock = lockEntries(root);
  for (const name of installedStarci(root).sort()) {
    const dir = path.join(root, 'node_modules', '@starci', name);
    const manifest = readJson(path.join(dir, 'package.json'));
    const version = String(manifest?.['version'] ?? 'unknown');
    const source = sourceOf(manifest);
    const split = sourcePartsOf(manifest);
    const entry = lock[`node_modules/@starci/${name}`];
    const member = workspaceMemberOf(entry, lock);
    if (member !== null) { add(`pkg:@starci/${name}`, `workspace:${member}\0${version}`); continue; }
    let linked = entry?.link === true;
    try { linked = linked || fs.lstatSync(dir).isSymbolicLink(); } catch { /* absent: not installed */ }
    const reason = localReasonOf(name, entry, linked, source);
    if (reason !== null) { localReasons.push(reason); registryOnly &&= resolvedOnThisMachine(entry?.resolved) && !linked; }
    add(`pkg:@starci/${name}`, source === undefined ? `${version}\0${entry?.integrity ?? 'local'}` : `source:${split?.['core'] ?? source}`);
    if (name === 'hfs') for (const part of Object.keys(SPLIT_PARTS)) if (split?.[part] !== undefined) add(`pkg:@starci/hfs:${part}`, split[part] as string);
  }
  const digests = packageDigests(lock, root);
  for (const [family, toolchain] of Object.entries(LOCK_TOOLCHAIN)) {
    const lines = [...digests].filter(([name]) => toolchain.test(name)).map(([name, digest]) => `${name}\0${digest}`);
    add(`lock:${family}`, lines.join('\n'));
  }
  for (const file of tracked) {
    const base = path.posix.basename(file);
    if ((!CONFIG_NAME.test(base) && !extensionLintInput(file)) || file.startsWith('node_modules/')) continue;
    const absolute = path.join(root, file);
    if (base === 'package.json') {
      parts.push({ name: `shape:${file}`, sha256: manifestShape(absolute) });
      const scripts = manifestScripts(absolute);
      if (scripts !== null) parts.push({ name: `scripts:${file}`, sha256: scripts });
    } else parts.push({ name: `file:${file}`, sha256: hashFile(absolute) ?? 'absent' });
  }
  return { parts: sorted(parts), portable: localReasons.length === 0, localReasons, localRegistry: localReasons.length > 0 && registryOnly };
}

/** `fingerprint.jsonl`: one line per part. */
export function serializeFingerprint(parts: readonly FingerprintPart[]): string {
  const lines = sorted([...parts]).map((part) => JSON.stringify({ name: part.name, sha256: part.sha256 }));
  return lines.length === 0 ? '' : `${lines.join('\n')}\n`;
}

/** The parts of a `fingerprint.jsonl`; a line that is not a part is dropped. */
export function parseFingerprint(text: string): FingerprintPart[] {
  const parts: FingerprintPart[] = [];
  for (const raw of text.split('\n')) {
    const line = raw.trim();
    if (line === '') continue;
    try {
      const value = JSON.parse(line) as { name?: unknown; sha256?: unknown };
      if (typeof value.name === 'string' && typeof value.sha256 === 'string') parts.push({ name: value.name, sha256: value.sha256 });
    } catch { /* a damaged line is a part that cannot match */ }
  }
  return sorted(parts);
}

/**
 * The part names that differ between the cache's fingerprint and this run's: changed, added, removed, and a name held twice with
 * two digests (a union merge of two branches), which never matches.
 */
export function fingerprintDifferences(cached: readonly FingerprintPart[], current: readonly FingerprintPart[]): string[] {
  const differing = new Set<string>();
  const byName = new Map<string, Set<string>>();
  for (const part of cached) byName.set(part.name, (byName.get(part.name) ?? new Set()).add(part.sha256));
  for (const part of current) {
    const held = byName.get(part.name);
    if (held === undefined || held.size !== 1 || !held.has(part.sha256)) differing.add(part.name);
  }
  const names = new Set(current.map((part) => part.name));
  for (const name of byName.keys()) if (!names.has(name)) differing.add(name);
  return [...differing].sort();
}

/** The differing parts each family reads: a family absent from the map has a matching fingerprint. */
export function differencesByFamily(differences: readonly string[]): Map<FamilyId, string[]> {
  const byFamily = new Map<FamilyId, string[]>();
  for (const name of differences) for (const family of familiesOfPart(name)) byFamily.set(family, [...(byFamily.get(family) ?? []), name]);
  return byFamily;
}

/** The family whose records a cache folder holds (`check/<family>`, the CI build's verdicts in `check/build` among them, `lint/<side>`, `test-coverage`, the Sonar and Codecov baselines). */
export function familyOfFolder(folder: string): FamilyId | null {
  const [head, second] = folder.split('/');
  if (head === 'check') return (FAMILIES as readonly string[]).includes(second ?? '') ? (second as FamilyId) : null;
  if (head === 'lint') return 'lint';
  if (head === 'test-coverage') return 'test';
  if (head === 'sonar-baseline' || head === 'codecov-baseline') return 'sonar';
  return null;
}

/** One digest of all parts, for the run log. */
export function fingerprintDigest(parts: readonly FingerprintPart[]): string {
  return combineHashes(Object.fromEntries(parts.map((part) => [part.name, part.sha256])));
}
