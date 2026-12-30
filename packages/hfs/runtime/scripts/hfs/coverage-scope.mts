// coverage-scope.mts - THE derivation of what a back end measures (`coverage-scope-drift` HFS_COVERAGE_SCOPE_DRIFT).
//
// One input: the slot manifest. Every tracked slot of the be profile declares `coverage: required | none`,
// `ruleParams.be.logicRoles` names the roles that carry logic, and a required slot may declare in `logic` the files of its own that
// carry logic without a logic-role suffix. A file `<name>.<role>.ts` of a logic role inside a required slot, and every declared logic
// file, is measured at its coverage tier (contexts/code/be/test/coverage.yaml); every other file of the back end is not. Three consumers read this module and nothing else:
//   - the jest preset: `jestCoverage` (roots x roles, the declared logic files, and the none subtrees inside a root) becomes the
//     per-file thresholds and collectCoverageFrom of the rendered be/jest.config.js;
//   - Sonar: `sonarCoverageExclusions` are the complement (SonarQube has no inclusions and no negation), rendered into
//     sonar.coverage.exclusions;
//   - Codecov: `codecovPaths` are the measured roots, and `coverageComponents` one component per service app plus platform,
//     each at the patch bar (the tier components hold the tier bars), rendered into codecov.yml.
// the managed templates render the three for an app, scripts/checks/check-examples-ci.mjs for the example apps of the runtime repository,
// and `starci app check` compares the files with this derivation. Nothing here lists a path of a product: it all comes from slots.yaml.
import { braceVariants, globExpression } from '../lib/glob.mjs';
import { declaredLogicOf, logicRolesOf, type Slot, type SlotManifest } from './manifest-shape.mjs';
import { byCodeUnit } from '../lib/list.mjs';
import { trimTrailingSlashes } from './trailing-slashes.mjs';
import { nivoosPackagesOf } from './nivoos-side.mjs';
import { PACKAGE_ALWAYS_UNMEASURED, PACKAGE_SLOTS_FILE, judgePackageSlots, readPackageSlots, unmeasuredGlobs, type PackageSlots } from './package-slots.mjs';
import { PROJECT_EXT_MANIFEST } from '../lib/project-ext.mjs';

/** The slot and manifest shapes the coverage derivation reads (manifest-shape.mts). */
export type ScopeSlot = Slot;
export type ScopeManifest = SlotManifest;

/** What `coverageScope` derives from the manifest. */
export interface CoverageScope {
  roles: string[];
  roots: string[];
  files: string[];
  excludes: string[];
  none: string[];
  sonar: string[];
  codecovPaths: string[];
}

/** A Codecov component: one service app, or the platform. */
export interface CoverageComponent { id: string; name: string; paths: string[] }

/** A declared back-end app. */
export interface BeApp { name: string; kind: string }

/** The providers the app's connections declare; a connection that names none contributes undefined, which enables no slot. */
type Providers = readonly (string | undefined)[];

/** The component that holds the shared infrastructure: the platform tier and every capability more than one service app composes. */
const PLATFORM_COMPONENT = 'platform';
const SERVICE_APP_KINDS = new Set(['api', 'worker', 'server']);
/** `text` with every `<placeholder>` (a `<`, at least one character, the next `>`) replaced by `*`; a `<` with no closing `>` stays. */
export const star = (text: unknown): string => {
  const source = String(text);
  let result = '';
  let copied = 0;
  let open = source.indexOf('<');
  while (open !== -1) {
    const close = source.indexOf('>', open + 1);
    if (close === -1) break;
    if (close === open + 1) {
      open = source.indexOf('<', close);
      continue;
    }
    result += `${source.slice(copied, open)}*`;
    copied = close + 1;
    open = source.indexOf('<', copied);
  }
  return result + source.slice(copied);
};
export const segments = (dir: string, trimSlashes = false): string[] => (trimSlashes ? trimTrailingSlashes(dir) : dir).split('/').filter(Boolean);
const isDir = (path: string): boolean => path.endsWith('/');

/** True when directory pattern `inner` lies inside `outer` (an outer `*` segment matches any one inner segment) or is the same. */
export function nested(inner: string, outer: string): boolean {
  const a = segments(inner, true);
  const b = segments(outer, true);
  return a.length >= b.length && b.every((segment, index) => segment === '*' ? true : segment === a[index]);
}

/** The directory patterns (be-relative, placeholders as `*`, trailing slash) of a slot's path variants; a file pattern keeps its name. */
const variantsOf = (slot: ScopeSlot): string[] => braceVariants(slot.path).map(star);

/**
 * The tracked slots of the be profile, in manifest order. A slot gated by a connection provider holds files only in an
 * app whose connection declares that provider (`providers`), so it takes no part in the scope of any other app.
 */
const beSlots = (manifest: ScopeManifest, providers: Providers): ScopeSlot[] => manifest.slots.filter((slot) => slot.profiles.includes('be') && slot.tracked === 'tracked' && (slot.provider === undefined || providers.includes(slot.provider)));

function addRequiredPatterns(sonar: Set<string>, required: ScopeSlot[], suffixes: string[]): void {
  const escapedSuffixes = suffixes.map((suffix) => suffix.replaceAll('-', String.raw`\-`)).join('|');
  const isRole = new RegExp(String.raw`\.(?:${escapedSuffixes})\.ts$`);
  for (const slot of required) {
    for (const entry of [...(slot.requires ?? []), ...(slot.allows ?? [])]) {
      addEntryPatterns(sonar, slot, entry, isRole);
    }
  }
}

function addEntryPatterns(sonar: Set<string>, slot: ScopeSlot, entry: string, isRole: RegExp): void {
  if (!entry.endsWith('.ts') || entry.includes('<role>') || declaredLogicOf(slot).includes(entry)) return;
  for (const name of braceVariants(entry)) {
    if (isRole.test(star(name).replaceAll('*', 'x'))) continue;
    for (const dir of variantsOf(slot)) sonar.add(`be/${dir}${star(name)}`.replace(/\/\/+/g, '/'));
  }
}

/** Whether `text` fits `pattern`, where each `*` stands for any run of characters. */
function wildcardMatches(pattern: string, text: string): boolean {
  const parts = pattern.split('*') as [string, ...string[]];
  if (!text.startsWith(parts[0])) return false;
  let at = parts[0].length;
  for (const part of parts.slice(1, -1)) {
    const found = text.indexOf(part, at);
    if (found < 0) return false;
    at = found + part.length;
  }
  const last = parts.at(-1) as string;
  return parts.length === 1 ? text === pattern : text.length - last.length >= at && text.endsWith(last);
}

/** Whether glob segments `glob` match path-or-glob segments `entry` (`**` crosses directories, `*` stays inside one segment). */
function segmentsCover(glob: string[], entry: string[]): boolean {
  if (glob.length === 0) return entry.length === 0;
  const [head, ...rest] = glob as [string, ...string[]];
  if (head === '**') return Array.from({ length: entry.length + 1 }, (_, skipped) => skipped).some((skipped) => segmentsCover(rest, entry.slice(skipped)));
  if (entry.length === 0 || (entry[0] as string).includes('**')) return false;
  const matches = head.includes('*') ? wildcardMatches(head, entry[0] as string) : head === entry[0];
  return matches && segmentsCover(rest, entry.slice(1));
}

/** The exclusion entries that no other entry already matches: a glob covered by a broader one adds nothing to the scope. */
export const withoutCovered = (entries: string[]): string[] => entries.filter((entry) => !entries.some((other) => other !== entry && segmentsCover(other.split('/'), entry.split('/'))));

/** The directory a path pattern lives in (itself when it is one). */
const dirOf = (path: string): string => (isDir(path) ? path : path.slice(0, path.lastIndexOf('/') + 1));

/** The unique directory patterns not nested inside another one. */
const minimal = (patterns: string[]): string[] => {
  const unique = [...new Set(patterns)];
  return unique.filter((pattern) => !unique.some((other) => other !== pattern && nested(pattern, other)));
};

/**
 * The scope of an app's back end, derived from the manifest: { roles, roots, excludes, none, sonar, codecovPaths }.
 *   roles     ruleParams.be.logicRoles;
 *   roots     the minimal required directories (be-relative, `*` for a placeholder, trailing slash), sorted;
 *   excludes  the none directories inside a root (never measured though their root is);
 *   files     the declared logic files of the required slots (be-relative, `*` for a placeholder) outside every none directory, sorted;
 *   none      the minimal none paths of the whole back end (a directory ends in a slash), sorted;
 *   sonar     sonar.coverage.exclusions, repository-relative from the app root, sorted;
 *   codecovPaths  the measured roots as `be/<root>**`.
 */
export function coverageScope(manifest: ScopeManifest, providers: Providers = []): CoverageScope {
  const roles = [...logicRolesOf(manifest)];
  const slots = beSlots(manifest, providers);
  const required = slots.filter((slot) => slot.coverage === 'required');
  const none = slots.filter((slot) => slot.coverage === 'none');
  const requiredDirs = required.flatMap((slot) => variantsOf(slot).map((dir) => {
    if (!isDir(dir)) throw new Error(`slot ${slot.id} is coverage: required but its path ${slot.path} is not a directory`);
    return dir;
  }));
  const roots = minimal(requiredDirs).sort(byCodeUnit);
  const nonePaths = none.flatMap((slot) => variantsOf(slot));
  for (const dir of nonePaths.filter(isDir)) if (requiredDirs.some((other) => nested(other, dir))) throw new Error(`a coverage: none directory ${dir} contains a coverage: required slot`);
  const noneUnique = [...new Set(nonePaths)];
  const noneMinimal = noneUnique.filter((path) => !noneUnique.some((other) => other !== path && isDir(other) && nested(dirOf(path), other)));
  const excludes = noneMinimal.filter((path) => isDir(path) && roots.some((root) => nested(path, root))).sort(byCodeUnit);
  const declared = required.flatMap((slot) => declaredLogicOf(slot).flatMap((file: string) => variantsOf(slot).map((dir) => `${dir}${file}`)));
  const files = [...new Set(declared)].filter((file) => !noneMinimal.some((path) => isDir(path) && nested(dirOf(file), path))).sort(byCodeUnit);
  const suffixes = manifest.ruleParams.be.suffixes;
  const sonar = new Set(noneMinimal.filter((path) => !/^src\/tests\/.*\.ya?ml$/iu.test(path)).map((path) => `be/${path}${isDir(path) ? '**' : ''}`));
  for (const role of suffixes.filter((suffix) => !roles.includes(suffix))) sonar.add(`be/**/*.${role}.ts`);
  addRequiredPatterns(sonar, required, suffixes);
  sonar.add('fe/**');
  noneMinimal.sort(byCodeUnit);
  return { roles, roots, files, excludes, none: noneMinimal, sonar: withoutCovered([...sonar]).sort(byCodeUnit), codecovPaths: roots.map((root) => `be/${root}**`) };
}

/** The glob a root measures: every file of a logic role below it (`src/modules/domain/*\/**\/*.{service,policy}.ts`). */
export const rootGlob = (root: string, roles: string[]): string => {
  const roleGlob = roles.length === 1 ? roles[0] : `{${roles.join(',')}}`;
  return `${root}**/*.${roleGlob}.ts`;
};

/** The jest coverage options of the rendered be/jest.config.js: { roots, roles, files, excludes }. */
export function jestCoverage(manifest: ScopeManifest, providers: Providers = []): { roots: string[]; roles: string[]; files: string[]; excludes: string[] } {
  const { roots, roles, files, excludes } = coverageScope(manifest, providers);
  return { roots, roles, files, excludes: excludes.map((dir) => `${dir}**`) };
}

/** Sonar's sonar.coverage.exclusions of an app: the complement of the measured files, repository-relative from the app root. */
export const sonarCoverageExclusions = (manifest: ScopeManifest, providers: Providers = []): string[] => coverageScope(manifest, providers).sonar;

/** The Codecov paths of an app: the measured roots, repository-relative from the app root. */
export const codecovPaths = (manifest: ScopeManifest, providers: Providers = []): string[] => coverageScope(manifest, providers).codecovPaths;

/**
 * The capability a be-relative file belongs to inside a root, or null: the folder the root's last `*` stands for
 * (`src/modules/domain/*\/` and `src/modules/domain/order/order.service.ts` give `order`).
 */
function capabilityOf(root: string, file: string): string | null {
  const parts = segments(root, true);
  const at = parts.length - 1;
  if (parts[at] !== '*') return null;
  const own = file.split('/');
  return parts.slice(0, at).every((part, index) => part === own[index]) && own.length > at + 1 ? own[at] as string : null;
}

function escapeImportPart(part: string): string {
  return part.replace(/[/.]/g, String.raw`\$&`);
}

/**
 * The Codecov components of an app, [{ id, name, paths }] (paths repository-relative from the app root): one per service app (api or worker)
 * that composes the capabilities nothing else composes, then `platform`. A capability of a root whose last segment is a placeholder
 * (`src/modules/domain/<capability>/`, projections, integrations) belongs to the one service app whose composition root
 * (`apps/<app>/`) imports `@modules/<tier>/<capability>`; when several import it, the service app named like the capability (the
 * `identity` service and the `identity` capability) owns it; one that nothing singles out belongs to platform, as does the whole platform tier. The measured roots of the tier `platform` are never split.
 *
 * @param manifest the slot manifest
 * @param source be-relative source files, a reader, the declared be apps
 */
export function coverageComponents(manifest: ScopeManifest, { files, read, apps, providers = [] }: { files: string[]; read: (file: string) => string; apps: readonly BeApp[]; providers?: Providers }): CoverageComponent[] {
  const { roots } = coverageScope(manifest, providers);
  const services = apps.filter((app) => SERVICE_APP_KINDS.has(app.kind));
  const imports = new Map<string, string>(services.map((app): [string, string] => [app.name, files.filter((file) => file.startsWith(`apps/${app.name}/`) && /\.[cm]?ts$/.test(file)).map((file) => read(file)).join('\n')]));
  const platformPaths: string[] = [];
  const ownedBy = new Map<string, string[]>(services.map((app): [string, string[]] => [app.name, []]));
  for (const root of roots) assignRoot({ root, files, services, imports, platformPaths, ownedBy });
  const components = services.filter((app) => (ownedBy.get(app.name) as string[]).length).map((app): CoverageComponent => {
    const paths = ownedBy.get(app.name) as string[];
    paths.sort(byCodeUnit);
    return { id: app.name, name: app.name, paths };
  });
  if (platformPaths.length) platformPaths.sort(byCodeUnit);
  return [
    ...components,
    ...(platformPaths.length ? [{ id: PLATFORM_COMPONENT, name: PLATFORM_COMPONENT, paths: platformPaths }] : []),
  ];
}

/** Puts the measured root, or each capability below it, into the platform paths or the paths of the one service app that composes it. */
function assignRoot({ root, files, services, imports, platformPaths, ownedBy }: { root: string; files: string[]; services: BeApp[]; imports: Map<string, string>; platformPaths: string[]; ownedBy: Map<string, string[]> }): void {
  const module = /^src\/modules\/(.+)\/\*\/$/.exec(root)?.[1] ?? null;
  const capabilities = [...new Set(files.map((file) => capabilityOf(root, file)).filter((name): name is string => Boolean(name)))].sort(byCodeUnit);
  const base = root.slice(0, -2);
  if (module === null || module === 'platform' || !capabilities.length) {
    platformPaths.push(`be/${root}**`);
    return;
  }
  for (const capability of capabilities) {
    const spec = new RegExp(String.raw`from\s+["']@modules/${escapeImportPart(module)}/${escapeImportPart(capability)}["']`);
    const importers = services.filter((app) => spec.test(imports.get(app.name) as string));
    const owners = importers.length === 1 ? importers : importers.filter((app) => app.name === capability);
    if (owners.length === 1) (ownedBy.get((owners[0] as BeApp).name) as string[]).push(`be/${base}${capability}/**`);
    else platformPaths.push(`be/${base}${capability}/**`);
  }
}

/**
 * The one test of whether a be-relative file is measured, over a coverage scope: a declared logic file of `files`, or `<name>.<role>.ts`
 * of a logic role below a measured root and inside no none directory of it. isMeasured and `coverage-below` (rules/coverage-below.mts) ask it.
 */
export function measuredBy({ roots, roles, files, excludes }: { roots: string[]; roles: string[]; files: string[]; excludes: string[] }): (file: string) => boolean {
  const declared = files.map((file) => globExpression(file));
  const rootGlobs = roots.map((dir) => globExpression(`${dir}**`));
  const excludeGlobs = excludes.map((dir) => globExpression(`${dir}**`));
  return (file: string): boolean => {
    if (declared.some((glob) => glob.test(file))) return true;
    const role = /\.([a-z][a-z0-9-]*)\.ts$/.exec(file)?.[1];
    return Boolean(role) && roles.includes(role as string) && rootGlobs.some((glob) => glob.test(file)) && !excludeGlobs.some((glob) => glob.test(file));
  };
}

/** True when the be-relative `file` is measured by the scope of the whole manifest (measuredBy). */
export const isMeasured = (manifest: ScopeManifest, file: string): boolean => measuredBy(coverageScope(manifest))(file);

/**
 * The type modules of a root workspace package: `<name>.types.ts` and `<name>-types.ts` declare types and compile to nothing, so the unit run has no
 * line of theirs to measure. One that holds runtime code is refused by `coverage-below` (rules/coverage-below.mts, typeModuleRuntime).
 */
export const PACKAGE_TYPE_MODULE = /[.-]types\.ts$/;

/** The measured scope of the app's root packages, every path app-relative: the folders that hold specs, the files measured and the ones never measured. */
export interface PackagesCoverage { folders: string[]; files: string[]; excludes: string[] }

/**
 * THE derivation of what the root packages measure (contexts/code/be/test/coverage.yaml): every TypeScript file below a package's `src/` but its barrels and type modules
 * (PACKAGE_ALWAYS_UNMEASURED) and the slots the project opts out with a reason (ext/manifest.json packages), at its coverage tier and the per-file floor in the back end's unit run. The rendered be/jest.config.js, Sonar's coverage exclusions and sources, Codecov's paths and `coverage-below` read it.
 */
export function packagesCoverage(folders: readonly string[], declared: (folder: string) => readonly string[] | null = () => null): PackagesCoverage {
  const sorted = [...new Set(folders)].sort(byCodeUnit);
  // A package whose slots the project declares (ext/manifest.json packages, contexts/lane/lint/package-slots.yaml) is measured by them: everything but its barrels, type files and opted-out slots.
  return { folders: sorted, files: sorted.map((folder) => `${folder}/src/**/*.ts`), excludes: sorted.flatMap((folder) => (declared(folder) ?? PACKAGE_ALWAYS_UNMEASURED).map((glob) => `${folder}/${glob}`)) };
}

/** The id of the Codecov component of one root package (`packages/ui-kit` is `package-ui-kit`): no service app or `platform` is ever named so. */
export const packageComponentId = (folder: string): string => `package-${folder.slice(folder.lastIndexOf('/') + 1)}`;

/** One Codecov component per root package, over everything below its `src/`: the patch bar is read for each package apart (its tier bar is its tier component), not only for the project and the patch. */
export const packageComponents = (folders: readonly string[]): CoverageComponent[] => [...new Set(folders)].sort(byCodeUnit).map((folder): CoverageComponent => ({ id: packageComponentId(folder), name: packageComponentId(folder), paths: [`${folder}/src/**`] }));

/**
 * The slots of each package the project declares soundly, read through `read` (app-relative text or null); null for the rest. The declaration is the
 * project's extension manifest (`packages["<folder>"]`), else the package's own slots.yaml while that read path lasts.
 */
export function declaredPackageSlots(read: (file: string) => string | null): (folder: string) => PackageSlots | null {
  let packages: Record<string, unknown> | null | undefined;
  const declared = (): Record<string, unknown> | null => {
    if (packages === undefined) {
      packages = null;
      try {
        const manifest = JSON.parse(read(PROJECT_EXT_MANIFEST) ?? 'null') as { packages?: unknown } | null;
        if (manifest !== null && typeof manifest === 'object' && manifest.packages !== null && typeof manifest.packages === 'object' && !Array.isArray(manifest.packages)) packages = manifest.packages as Record<string, unknown>;
      } catch { /* an unreadable manifest declares nothing here; `ext-invalid` reports it */ }
    }
    return packages;
  };
  return (folder) => {
    const inManifest = declared();
    let manifest: PackageSlots;
    if (inManifest !== null && Object.hasOwn(inManifest, folder)) manifest = judgePackageSlots(inManifest[folder]);
    else {
      const text = read(`${folder}/${PACKAGE_SLOTS_FILE}`);
      if (text === null) return null;
      manifest = readPackageSlots(text);
    }
    return manifest.problems.length > 0 ? null : manifest;
  };
}

/**
 * The globs a declared nivoos package leaves unmeasured (package-relative): its barrels and type modules, like every root package. The rest of its src/
 * is measured at the business bar (contexts/code/be/test/coverage.yaml: knowledge/sonar-gate.yaml `overall.coverage.business`) and the per-file floor.
 */
export const NIVOOS_UNMEASURED: readonly string[] = PACKAGE_ALWAYS_UNMEASURED;

/** The folders of the nivoos packages an hfs.json text declares (`packages/<name>`), or none when it declares none or cannot be read. */
export function nivoosFoldersOf(hfsJson: string | null): ReadonlySet<string> {
  try { return new Set(nivoosPackagesOf((JSON.parse(hfsJson ?? 'null') as { sides?: unknown } | null)?.sides).map((entry) => `packages/${entry.name}`)); } catch { return new Set(); }
}

/** The unmeasured globs of each package the project declares sound slots for (declaredPackageSlots) and of a declared nivoos package; null for the rest. */
export function declaredPackageScopes(read: (file: string) => string | null): (folder: string) => readonly string[] | null {
  const slots = declaredPackageSlots(read);
  let nivoos: ReadonlySet<string> | undefined;
  /** The folders of the nivoos packages hfs.json declares (slot app.nivoos-package): measured at the business bar, `nivoos package check` proving the seed beside it. */
  const nivoosFolders = (): ReadonlySet<string> => {
    nivoos ??= nivoosFoldersOf(read('hfs.json'));
    return nivoos;
  };
  return (folder) => {
    if (nivoosFolders().has(folder)) return NIVOOS_UNMEASURED;
    const manifest = slots(folder);
    return manifest === null ? null : unmeasuredGlobs(manifest);
  };
}

/** The app-relative folders of the root packages a tracked file list holds: each `packages/<name>/` with a `package.json` and a `src/`. */
export function rootPackageFoldersOf(files: readonly string[]): string[] {
  const names = new Set(files.map((file) => /^packages\/([^/]+)\/package\.json$/.exec(file)?.[1]).filter((name): name is string => name !== undefined));
  return [...names].filter((name) => files.some((file) => file.startsWith(`packages/${name}/src/`))).map((name) => `packages/${name}`).sort(byCodeUnit);
}

/** The one test of whether an app-relative file is measured by a packages scope (a spec never is): `coverage-below` asks it. */
export function packageMeasuredBy({ files, excludes }: PackagesCoverage): (file: string) => boolean {
  const measured = files.map((glob) => globExpression(glob));
  const unmeasured = excludes.map((glob) => globExpression(glob));
  return (file: string): boolean => !/\.spec\.ts$/.test(file) && measured.some((glob) => glob.test(file)) && !unmeasured.some((glob) => glob.test(file));
}
