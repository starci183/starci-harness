// starci app sync: render, verify and write the files an app cannot `extends`.
//
// An app is one repository: its root holds the one package.json (all dependencies, all scripts), the lockfile, the hfs.json of
// kind app, CI, the hooks, the formatter and Sonar configuration and .starciwork; its sides be/ and fe/ hold each side's tool
// configuration. The managed set is read from the slot manifest (knowledge/hfs/slots.yaml): every slot that names `managedBy`
// lists, in its `path`, the whole files sync renders, and `managedBy` names the template directory they are rendered from:
// templates/<scope or common>/<managedBy>/<file path with each leading dot dropped>, with dotted skeleton paths tried when no
// undotted template exists. The scope is app for a root slot and the
// side (be, fe) for a side slot, whose files land under that side's folder. Two targets are not whole files of a managedBy slot
// and are listed in this module: the marked blocks of the root .gitignore and README.md, and .starciwork/.gitignore, which lives inside the
// .starciwork directory slot. Every file is rendered with the app's hfs.json (both sides and their apps) and, for the Sonar
// exclusions, the jest preset the app installs for its be side and the one coverage scope derived from the slot manifest
// (scripts/hfs/coverage-scope.mts: the be/jest.config.js scope, sonar.coverage.exclusions and the codecov.yml paths, components and exclusions). The default run (a dry run) compares the sha256 of the rendered content with the
// file on disk and fails on any drift; `--execute` rewrites the drifted files. `.gitignore` and README.md are shared files: only the marked
// block is managed and the app's own lines around it are left alone. The root package.json is managed by its `scripts` block
// only (mode scripts, compared as parsed JSON): the rest of the file (dependencies, the npm workspaces fe/apps/* and fe/packages/*,
// HFS_MONO_WORKSPACES) is the app's. The fe side runs through turbo (turbo.json, app.task-graph): each fe app and package is a workspace.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { braceVariants } from '../runtime/scripts/lib/glob.mjs';
import { coverageBar } from '../runtime/scripts/gates/sonar-gate.mjs';
import { tierComponentId, tierScopes, type TierScope } from '../runtime/scripts/hfs/coverage-tiers.mjs';
import { codecovPaths, coverageComponents, coverageScope, declaredPackageScopes, jestCoverage, packageComponents, packagesCoverage, sonarCoverageExclusions, type PackagesCoverage } from '../runtime/scripts/hfs/coverage-scope.mjs';
import { restDoorVariables } from './rest-doors.mjs';
import { declaredSidesEdits, type DeclarationEdit } from './declared-sides.mjs';
import { grammarLintDependencyEdits } from './grammar-lint-dependency.mjs';
import { devServicesUpgrade, STORAGE_IMAGE } from './dev-services.mjs';
import { storageNeed, staticsFilesOnDisk } from '../runtime/scripts/lib/storage-need.mjs';
import { APP_SCOPE, SIDES, declaredAppSides, loadSlotManifest, presenceOf, resolveAppDeclaration, sideDeclared, type ProjectSide, type RepoView } from '../runtime/scripts/hfs/slots.mjs';
import type { AppRepo } from '../runtime/scripts/hfs/slot-app-view.mjs';
import type { Slot, SlotManifest } from '../runtime/scripts/hfs/manifest-shape.mjs';
import { declaredSlotEnabled } from '../runtime/scripts/hfs/declaration-slots.mjs';
import { DESKTOP_SIDE } from '../runtime/scripts/hfs/desktop-side.mjs';
import { desktopVariables } from './desktop.mjs';
import { docsVariables } from './docs-sites.mjs';
import { FE_PACKAGES_WORKSPACE, LIBRARY_WORKSPACES, ROOT_PACKAGES_WORKSPACE, feAppPackageName } from '../runtime/scripts/hfs/rules/monorepo.mjs';
import { bundledPins } from '../runtime/scripts/hfs/canon-pins.mjs';
import { declaredDefaultLocale, galleryAllowedHosts, galleryParams, galleryPort, galleryTexts } from '../runtime/scripts/hfs/gallery.mjs';
import { DEFAULT_PORT, NODE_IMAGE, dockerfilePath } from '../runtime/scripts/hfs/rules/docker.mjs';
import { IMAGE_ROOT_INPUTS } from '../runtime/scripts/hfs/rules/image-inputs.mjs';
import { isFile } from '../runtime/scripts/lib/fs-kind.mjs';
import { readDeclaredSonarKey } from './sonar-key.mjs';
import { NESTED_LOCK_STEP, nestedLockDrift, nestedLockFix, npmResolveLock, type NestedLockResult } from './nested-lock.mjs';
import { RETIRED_GROUP, guardWrites, heldLines, isGuardedSource, type GuardedWrite } from './compile-guard.mjs';
import { HARNESS_CHECK_COPIES, harnessCheckScriptEdits, looseCheckNotices } from './harness-checks.mjs';
import { readDeclaredStack, stackWorkflowVariables } from './stack-images.mjs';
import type { ImageApp } from './stack-images.mjs';
import { DB_DOCKERFILE, DB_IMAGE_APP, jobImageDockerfile, MC_IMAGE, RETIRED_DB_DOCKERFILE, STORAGE_DOCKERFILE, STORAGE_IMAGE_APP } from '../db/image.mjs';
import { byCodeUnit } from '../report/order.mjs';
import { isRuntimeExampleApp } from '../runtime/scripts/lib/runtime-example.mjs';
import { BUILD_MODULES, ciWorkflowCommands } from './ci-commands.mjs';
import { canonImport, canonList } from './canon-layout.mjs';
import { dependabotUpdates, readDeclaredQuality, readDeclaredBadges, sonarHostLine } from './quality-services.mjs';
import { qualityServices } from '../runtime/scripts/hfs/ci-declaration.mjs';
import { grammarLintFor } from '../runtime/scripts/lib/grammar-lint.mjs';
import { LIST } from '../runtime/scripts/lib/loosening-config.mjs';
import { readTruths } from '../runtime/scripts/lib/loosening-state.mjs';
import { parseYaml as bundledParseYaml } from '../runtime/engine/yaml.mjs';
import { defaultBootModule } from '../runtime/scripts/hfs/app-boot.mjs';
import { bootstrapSection } from '../runtime/scripts/hfs/rules/database-constants.mjs';
import { DB_BASE_IMAGE } from '../db/image.mjs';

export const TEMPLATES_DIR = path.join(import.meta.dirname, '..', 'templates');
const NODE_MAJOR = 22;
const APP_BINARY = 'starci app';
/** The scopes a target is rendered for: the app root, then each side. */
export const SCOPES: readonly string[] = Object.freeze([APP_SCOPE, ...SIDES]);
type AppEntry = AppSide['apps'][number];
interface ImageEntry { side: 'be' | 'fe'; entry: AppEntry }
const BLOCK_BEGIN = '# >>> starci app sync (managed block; do not edit) >>>';
const BLOCK_END = '# <<< starci app sync <<<';
const HEADER = (scope: string): string => `# Generated by ${APP_BINARY} sync (${scope === APP_SCOPE ? 'app root' : scope + ' side'}). Do not edit: run "npx ${APP_BINARY} sync --execute".`;

export class SyncError extends Error {
  code: string;

  constructor(code: string, message: string) {
    super(`${code}: ${message}`);
    this.code = code;
  }
}

/** A side of the app (be or fe) as the resolved hfs.json declares it. */
export type AppSide = RepoView;
/** The app declaration hfs.json resolves to (resolveRepoDeclaration): the project, the optional slots and both sides. */
export type ResolvedApp = AppRepo;
/** A slot of the slot manifest (knowledge/hfs/slots.yaml). */
type ManifestSlot = Slot;
export type { SlotManifest };
/** A file sync manages, before it is rendered: its path (relative to its scope), template and mode. */
export interface Target { path: string; template: string; mode: string; slot?: string; group?: string; markdown?: boolean }
/** The markers around a managed block. */
export interface Markers { begin: string; end: string }
/** A rendered target: its path (app-relative), scope, mode, content and hash, with the parsed scripts of a scripts target. */
export interface RenderedTarget {
  path: string; scope: string; mode: string; content: string; hash: string; scripts?: Record<string, unknown>; markdown?: boolean | undefined; markers?: Markers;
  /** The managed group of a slot's file (`managedBy`), which sync writes or holds whole (compile-guard.mts). */
  group?: string;
}
/** What comparing a rendered target with the disk answers. */
export interface TargetCheck {
  path: string; status: 'ok' | 'missing' | 'drift'; expectedHash: string; actualHash?: string; difference?: { line: number; expected: string; actual: string } | null;
}
/** What sync reads from the jest preset: the Sonar exclusions. */
export interface Presets { sonarExclusions: string }
// reason: the stack declaration (YAML) is parsed from disk; sync reads only the fields it names and the readers check them
type ParseYaml = (text: string) => any;
/** The app's source facts sync renders from (appSource). */
export interface AppSourceFacts {
  runtimeExample: boolean; files: string[]; read: (file: string) => string; workPresent: boolean; hasImage: (file: string) => boolean;
  /** The project needs its own object store: statics/ holds a file, or its back end uses storage (storage-need.mts). Absent: the starter's yes. */
  storageNeeded?: boolean;
  hasBrandStatics: boolean; // the repository holds statics/brand/, the shared brand a package bakes into its seed (package.static.from: ../../statics/brand/<name>)
  hasContracts: boolean; // the back end holds be/contracts/ (a back end that emits no contract has none)
  /** The root workspace packages of the app: the names of the folders of packages/ that hold a package.json and a src/, sorted. */
  rootPackages?: readonly string[];
  /** The root packages whose `src/` holds a `*.spec.ts`, a subset of rootPackages: their specs run in the unit run, measured or not. */
  rootPackageSpecs?: readonly string[];
  /** The unmeasured globs of each root package the project declares sound slots for (ext/manifest.json packages, PROJECT-LINT-3), by app-relative folder. */
  packageScopes?: Readonly<Record<string, readonly string[]>>;
  /** The default locale the app declares in its i18n routing source (the gallery's UI language, ruleParams.gallery); absent when none is declared. */
  defaultLocale?: string | null;
  stack: any; quality: any; badges: string; // reason: stack and quality come from the YAML-parsed declaration
}

/**
 * The condition a slot's `managedWhen` names: `storage` (the project needs its own object store), `swarm` (some environment of the stack declaration runs
 * docker-swarm, the one runtime stack-deploy.yml deploys) or `k3s-ci` (some k3s environment declares deploy.auto, which k3s-deploy.yml deploys). Without source facts (a render of the declaration alone, a scaffold) the starter's facts hold: its
 * prod/app is a Swarm unit.
 */
const factHolds = (fact: string, source: AppSourceFacts | undefined): boolean => {
  // A stack the declaration does not decide (no declaration file, a hand-built stub) keeps the starter's Swarm workflow.
  if (fact === 'swarm') return source?.stack?.swarm !== false;
  // k3s-ci: some k3s environment declares deploy.auto (the one condition under which k3s-deploy.yml is rendered); the starter declares none.
  if (fact === 'k3s-ci') return source?.stack?.k3sCi === true;
  return fact !== 'storage' || source?.storageNeeded === true;
};

// mode: file = whole file, block = the marked block inside a file the app also writes to, scripts = the `scripts` block of
// package.json, section = the whole file but the one marked section a database verb owns (db/bootstrap.sql, whose squash section
// `starci app db baseline --squash` writes). A template that can hold a comment opens with {{header}}; a file whose exact content is
// specified (JSON, the eslint one-liner) has no header.
const MODE_OF_GROUP: Readonly<Record<string, string>> = Object.freeze({ 'package-scripts': 'scripts', 'db-bootstrap': 'section' });
const GLOB_CHARACTERS = new Set('*?<>{}[]');
const literalFile = (file: string): boolean => file.length >= 2 && !file.endsWith('/') && ![...file].some(character => GLOB_CHARACTERS.has(character));

/** The targets no managedBy slot lists as a whole file (see the header of this module); both belong to the app root. */
const UNLISTED_TARGETS: readonly Readonly<Target>[] = Object.freeze([
  { path: '.gitignore', template: 'app/gitignore', mode: 'block' },
  { path: '.starciwork/.gitignore', template: 'app/starciwork.gitignore', mode: 'file' },
].map((target) => Object.freeze(target)));

const templateName = (scope: string, group: string, file: string): string => `${scope}/${group}/${file.split('/').map(segment => segment.replace(/^\./, '')).join('/')}`;
const onSide = (scope: string, file: string): string => (scope === APP_SCOPE ? file : `${scope}/${file}`);

function managedTemplate(scope: string, group: string, file: string, hasTemplate: (name: string) => boolean): string | undefined {
  const directories = [scope, 'common'];
  const undotted = directories.map(dir => templateName(dir, group, file)).find(name => hasTemplate(name));
  if (undotted || group !== 'skeleton') return undotted;
  return directories.map(dir => `${dir}/${group}/${file}`).find(name => hasTemplate(name));
}

/** The placeholder of a managed slot path that stands for the fe app serving sign-in (the folder name under fe/apps). */
const SIGN_IN_APP = '__app__';

/**
 * The fe app that serves sign-in: the one marked `signIn` in hfs.json, else the only kind-next app. Null when the side has no next app;
 * several next apps with none marked is refused, since sync cannot choose which one holds the session client.
 */
export function signInAppOf(apps: readonly { name: string; kind: string; signIn?: boolean }[]): string | null {
  const marked = apps.filter(entry => entry.signIn === true);
  if (marked.length === 1) return (marked[0] as { name: string }).name;
  const next = apps.filter(entry => entry.kind === 'next');
  if (next.length === 0) return null;
  if (next.length === 1) return (next[0] as { name: string }).name;
  throw new SyncError('HFS_SYNC_SIGN_IN_APP_AMBIGUOUS', `the fe side declares several next apps (${next.map(entry => entry.name).join(', ')}) and none is marked signIn: add "signIn": true to the one app that serves sign-in in hfs.json sides.fe.apps`);
}

function slotTargets(slot: ManifestSlot, scope: string, hasTemplate: (name: string) => boolean, enabled: (slot: ManifestSlot) => boolean, declares: (side: string) => boolean, needs: (fact: string) => boolean, feApps: readonly { name: string; kind: string; signIn?: boolean }[]): Target[] {
  if (!slot.profiles.includes(scope)) return [];
  // A slot whose managed files serve a side renders them only for a project that declares it (managedWhenSides, PROJECT-1).
  if ((slot.managedWhenSides ?? []).some(side => !declares(side))) return [];
  // A slot whose managed files serve a condition (managedWhen: storage) renders them only for a project where it holds (storage-need.mts).
  if ((slot.managedWhen ?? []).some(fact => !needs(fact))) return [];
  // An opt-in slot is rendered only for a repository that enables it (app.browser-config with `browser: true`).
  if (slot.presence === 'opt-in' && !enabled(slot)) return [];
  if (presenceOf(slot, scope) === 'forbidden') return [];
  const group = slot.managedBy;
  if (group === undefined) return [];
  const variants = braceVariants(slot.path) as string[];
  const signIn = variants.some(file => file.includes(`apps/${SIGN_IN_APP}/`)) ? signInAppOf(feApps) : undefined;
  if (signIn === null) return [];
  return variants.map((file): Target => {
    if (!literalFile(file)) throw new SyncError('HFS_SYNC_MANIFEST_MANAGED', `slot ${slot.id} names managedBy but its path ${slot.path} is not a list of literal files (${file})`);
    const template = managedTemplate(scope, group, file, hasTemplate);
    if (!template) throw new SyncError('HFS_SYNC_TEMPLATE_MISSING', `slot ${slot.id} manages ${file} for ${scope}, but templates/{${scope},common}/${group} has no template for it`);
    return { path: signIn === undefined ? file : file.replace(`apps/${SIGN_IN_APP}/`, `apps/${signIn}/`), template, mode: MODE_OF_GROUP[group] ?? 'file', slot: slot.id, group };
  });
}

function unlistedTargets(scope: string): Target[] {
  if (scope !== APP_SCOPE) return [];
  return UNLISTED_TARGETS.map(target => ({ ...target }));
}

/**
 * Every target of `scope` (app, be or fe), its path relative to that scope's folder: the files the manifest's managedBy slots
 * list, then (app root) the unlisted ones. A slot that names managedBy lists literal files only, and each has a template under
 * its scope or under common. `enabled(slot)` decides an opt-in slot (renderTargets passes the declaration's); without it every slot
 * counts, which is what an inventory of the templates needs.
 */
export function targetsOf(scope: string, { manifest = loadSlotManifest() as SlotManifest, hasTemplate = (name: string): boolean => fs.existsSync(path.join(TEMPLATES_DIR, name)), enabled = (_slot: ManifestSlot): boolean => true, declares = (_side: string): boolean => true, needs = (_fact: string): boolean => true, feApps = [] }: {
  manifest?: SlotManifest; hasTemplate?: (name: string) => boolean; enabled?: (slot: ManifestSlot) => boolean; declares?: (side: string) => boolean; needs?: (fact: string) => boolean; feApps?: readonly { name: string; kind: string; signIn?: boolean }[];
} = {}): Target[] {
  const listed = manifest.slots.flatMap(slot => slotTargets(slot, scope, hasTemplate, enabled, declares, needs, feApps));
  return [...listed, ...unlistedTargets(scope)];
}

const lf = (text: string): string => text.replace(/\r\n/g, '\n');
export const hashOf = (text: string): string => createHash('sha256').update(lf(text)).digest('hex');

/**
 * The hfs.json sync reads: an app declaration valid for the manifest it pins (both sides, their apps, connections, optional slots,
 * reads). Sync never renders configs for a declaration the eslint canons and starci app check would refuse, so a pin bump cannot leave
 * lint unable to start. Answers the resolved app.
 */
export function validateHfs(hfs: unknown, manifest: SlotManifest = loadSlotManifest()): ResolvedApp {
  try {
    return resolveAppDeclaration(manifest, hfs);
  } catch (error) {
    throw new SyncError('HFS_SYNC_HFS_INVALID', `hfs.json is not a valid app declaration for manifest ${manifest.version}: ${(error as Error).message}`);
  }
}

function readBundled(name: string): string {
  return lf(fs.readFileSync(path.join(TEMPLATES_DIR, name), 'utf8'));
}

/**
 * Fill `{{name}}` from vars and expand `{{> partial}}` lines. A partial line may be written as a line comment (`// {{> partial}}`)
 * so a JavaScript template stays valid source before rendering. Variable-only lines may also use a line comment;
 * empty variable-only lines disappear and an unknown name is an error.
 */
export function render(text: string, vars: Record<string, string>, readTemplate: (name: string) => string = readBundled): string {
  const withPartials = text.replace(/^(?:\/\/ )?\{\{> ([\w./-]+)\}\}\n/gm, (_: string, name: string) => trailingNewline(render(readTemplate(name), vars, readTemplate)));
  const presentLines = withPartials.replace(/^[ \t]*(?:\/\/ )?\{\{([A-Za-z]\w*)\}\}[ \t]*(?:\n|$)/gm,
    (line: string, key: string) => vars[key] === '' ? '' : line.replace(/^(\s*)\/\/ /, '$1'));
  return presentLines.replace(/\{\{([A-Za-z]\w*)\}\}/g, (_: string, key: string) => {
    if (!Object.hasOwn(vars, key)) throw new SyncError('HFS_SYNC_TEMPLATE_VARIABLE', `template names {{${key}}}, which sync does not provide`);
    return vars[key] as string;
  });
}

function trailingNewline(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end -= 1;
  return text.slice(0, end) + '\n';
}

/**
 * The image an app's managed .starcistacks/images/db/Dockerfile is FROM (contexts/stack/pins.yaml images postgresql): the StarCi PostgreSQL
 * by digest, which already holds pgvector, pgmq and the contrib set, so the app's build adds nothing and reaches no package repository.
 */
export { DB_BASE_IMAGE };
/** The local tag the development db container and the drift scratch database run, built from the app's .starcistacks/images/db/Dockerfile. */
export const dbLocalImage = (project: string): string => `${project}-db:local`;
/**
 * The digest-pinned image of an app's declared Redis, in every environment that runs it (R212): the Docker Official redis as is (contexts/stack/pins.yaml
 * images redis); the app's stack runs it with `--appendonly yes`.
 */
export const REDIS_IMAGE = 'redis:7.4.11@sha256:c6eabf748fc7a61dbb5a705c78bcf3d6377b1127a97d0ce965c11c44ba46896f';

const redisDevText = (project: string): string => render(readBundled('app/package-scripts/redis-dev.json'), { project, redisImage: REDIS_IMAGE });

/** The development scripts of an app's declared Redis (create once, then start and stop it), as a scripts object. */
export const redisDevScripts = (project: string): Record<string, string> => JSON.parse(`{${redisDevText(project).trim().replace(/,$/, '')}}`);

/** What the app's sync reads from the jest preset it installs for its be side: the Sonar exclusions ({ sonarExclusions }); every app installs it (R212). */
export async function loadPresets(root: string): Promise<Presets> {
  const name = '@starci/jest-preset';
  const require = createRequire(path.join(root, 'package.json'));
  let resolved: string;
  try {
    resolved = require.resolve(name);
  } catch {
    throw new SyncError('HFS_SYNC_PRESET_MISSING', `${name} is not installed under ${root}; set it to the exact version in knowledge/hfs/canon-pins.yaml and reinstall`);
  }
  return { sonarExclusions: require(resolved).sonarExclusions() };
}

/**
 * The jest preset's Sonar exclusions as @starci/hfs ships them: `@starci/jest-preset/sonar-exclusions.cjs` (a require-free module),
 * carried byte for byte in packages/hfs/runtime, so a fresh `starci app scaffold` (nothing installed
 * yet) and an upgrade render the same list the app's installed preset answers. A missing copy is a refusal, never a render without it.
 */
const BUNDLED_SONAR_EXCLUSIONS = new URL('../runtime/packages/jest-preset/sonar-exclusions.cjs', import.meta.url);

/** The presets ({ sonarExclusions }) of the jest preset version this @starci/hfs pins, read from its bundled copy. */
export function bundledPresets(): Presets {
  let list: string[];
  try {
    list = createRequire(import.meta.url)(fileURLToPath(BUNDLED_SONAR_EXCLUSIONS));
  } catch {
    throw new SyncError('HFS_SYNC_PRESET_MISSING', '@starci/hfs ships no runtime/packages/jest-preset/sonar-exclusions.cjs; reinstall @starci/hfs at its published version');
  }
  return { sonarExclusions: list.join(',') };
}

/** Where the be unit run writes the lcov report (jest `coverageDirectory` coverage under be/, reporter lcov), from the app root. */
const LCOV_REPORT = 'be/coverage/lcov.info';
/** The design truths this package ships: the one list of the exceptions the canon allows, each with its reason. */
const DESIGN_TRUTHS = path.join(import.meta.dirname, '..', 'runtime', 'knowledge', 'hfs', 'design-truths.yaml');
/** Every entry the design truths allow on `list`, in manifest order. */
const designTruthEntries = (list: string): string[] => [...new Set(readTruths(bundledParseYaml(fs.readFileSync(DESIGN_TRUTHS, 'utf8'))).literal.filter((allow: { list: string }) => allow.list === list).flatMap((allow: { entries: string[] }) => allow.entries))] as string[];
/**
 * The entries Sonar's copy-paste detection leaves out: every `cpd-exclusions` entry the design truths
 * (knowledge/hfs/design-truths.yaml) allow, today the message catalogs: a catalog
 * holds one block per language with the same keys, which CPD reads as duplicated code. They are still sources: linted, analysed
 * and held to every other rule. The rendered properties carry them inside the generated Sonar block, and `starci check loosening`
 * accepts the block only as this manifest derives it.
 */
export const SONAR_CPD_EXCLUSIONS = Object.freeze(designTruthEntries(LIST.cpd));

/**
 * The Sonar scope of the jest preset's exclusions (presets.sonarExclusions): its file patterns are the tests, which
 * `sonar.test.inclusions` takes and `sonar.exclusions` moves out of the sources (`sonar.tests` names every source folder, so the
 * two sets stay disjoint and each test is analysed as a test, never dropped); its folder patterns (`/**`) and the front end's
 * build and dependency folders are no source at all. Nothing else is excluded: a generated file is analysed like any other.
 */
export function sonarScope(presets: Presets | null | undefined): { tests: string[]; exclusions: string[] } {
  const preset = String(presets?.sonarExclusions ?? '').split(',').map(glob => glob.trim()).filter(Boolean);
  const tests = preset.filter(glob => !glob.endsWith('/**'));
  return { tests, exclusions: [...new Set([...preset, '**/.next/**', '**/node_modules/**'])] };
}

/** The managed ESLint config at the app root that lints the root workspace packages. */
export const PACKAGES_LINT_FILE = 'eslint.config.mjs';
const LINE = '\n';

const SOURCE_FILE = /\.[cm]?ts$/;
const SOURCE_SKIPPED = new Set(['node_modules', 'dist', 'coverage']);

/**
 * The be source of the app at `root` the coverage components read: { files, read }, `files` be-relative posix paths of every `*.ts` file under
 * be/apps and be/src (build output and dependencies skipped) and `read` their text. `workPresent` records whether the optional
 * brand tree exists, so sync can preserve its absence. `hasImage` identifies authored optional Dockerfiles without reading
 * their content. An app with no be folder has no source files.
 */
/**
 * The root workspace packages of the app: every folder of `packages/` that holds a `package.json` and a `src/` (an install folder the workspaces
 * leave there, `packages/node_modules`, is none).
 */
function rootPackagesOf(root: string): string[] {
  try {
    return fs.readdirSync(path.join(root, 'packages'), { withFileTypes: true })
      .filter(entry => entry.isDirectory()
        && isFile(path.join(root, 'packages', entry.name, 'package.json'), { followLinks: false }) && fs.existsSync(path.join(root, 'packages', entry.name, 'src')))
      .map(entry => entry.name).sort(byCodeUnit);
  } catch { return []; }
}

/** The root packages whose `src/` holds at least one `*.spec.ts` (a nested folder counts; build output and installed packages do not). */
function rootPackageSpecsOf(root: string, names: readonly string[]): string[] {
  const holdsSpec = (dir: string): boolean => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return false; }
    return entries.some(entry => entry.isDirectory() ? !SOURCE_SKIPPED.has(entry.name) && holdsSpec(path.join(dir, entry.name)) : entry.name.endsWith('.spec.ts'));
  };
  return names.filter(name => holdsSpec(path.join(root, 'packages', name, 'src')));
}

/** The app-relative folders of the root packages, whose logic the back end's unit run measures. */
export const rootPackageFolders = (source: Partial<Pick<AppSourceFacts, 'rootPackages'>> | undefined): string[] =>
  (source?.rootPackages ?? []).map(name => `packages/${name}`);

/**
 * The root packages the back end measures and builds as libraries: the root workspace packages less the nivoos packages the project declares. A declared
 * nivoos package is SDK-authored business content that `nivoos package check` proves (PROJECT-BUSINESS-1): it has no unit specs, no dist and no `build`
 * script, so it is no jest project, Codecov path or component, Sonar source, test or tsconfig, and no `build:modules` or dev watch entry. Its source is
 * still linted (packagesLintTargets) and its seed output is kept out of the formatter (nivoosSeedIgnore).
 */
export const libraryPackageFolders = (app: Pick<ResolvedApp, 'nivoosPackages'>, source: Partial<Pick<AppSourceFacts, 'rootPackages'>> | undefined): string[] => {
  const declared = new Set((app.nivoosPackages ?? []).map(entry => `packages/${entry.name}`));
  return rootPackageFolders(source).filter(folder => !declared.has(folder));
};

/**
 * The library workspaces the managed `build:modules` script builds: those of LIBRARY_WORKSPACES (the one list of the workspaces hfs admits, monorepo.mts)
 * the app has. The fe packages (their exports are dist-only) count when the fe side opens packages; the root packages when it has a library one.
 */
export const libraryWorkspaces = (app: ResolvedApp, source: Partial<Pick<AppSourceFacts, 'rootPackages'>> | undefined): string[] =>
  LIBRARY_WORKSPACES.filter(glob => glob === FE_PACKAGES_WORKSPACE ? opensPackages(app.sides.fe) : glob === ROOT_PACKAGES_WORKSPACE && libraryPackageFolders(app, source).length > 0);

/** The `build:modules` command over `workspaces`: turbo builds each library after the libraries it depends on (^build), so the order of the filters is no order. */
export const buildModulesCommand = (workspaces: readonly string[]): string => `turbo run build ${workspaces.map(glob => `--filter=./${glob}`).join(' ')}`;

/**
 * The managed .prettierignore lines of the declared nivoos packages: the folder each seed document is built into (`packages/<name>/<out>/`, out defaults
 * to seed). `nivoos package build` writes it raw and `nivoos package check` needs it byte for byte, so no formatter may rewrite it.
 */
export const nivoosSeedIgnore = (app: Pick<ResolvedApp, 'nivoosPackages'>): string[] =>
  (app.nivoosPackages ?? []).map(entry => `packages/${entry.name}/${path.posix.normalize(entry.out).replace(/^(?:\.\/)+/, '').replace(/\/+$/, '')}/`);

/** The i18n routing files an app declares its languages in: the product i18n package of an app, then each web app's i18n module (FE-I18N-1). */
function routingFiles(root: string): string[] {
  const names = (dir: string): string[] => { try { return fs.readdirSync(path.join(root, dir), { withFileTypes: true }).filter(entry => entry.isDirectory()).map(entry => entry.name).sort(byCodeUnit); } catch { return []; } };
  return [
    ...names('fe/packages').filter(name => name.endsWith('-i18n')).map(name => `fe/packages/${name}/src/routing.ts`),
    ...names('fe/apps').map(name => `fe/apps/${name}/src/modules/i18n/routing.ts`),
  ];
}

/** The default locale of the app at `root` (its routing source's `DEFAULT_LOCALE`), or null when it declares none. */
export function appDefaultLocale(root: string): string | null {
  for (const file of routingFiles(root)) {
    let text: string;
    try { text = fs.readFileSync(path.join(root, file), 'utf8'); } catch { continue; }
    const declared = declaredDefaultLocale(text);
    if (declared !== null) return declared;
  }
  return null;
}

const readJson = (file: string): unknown => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const readStackDoc = (root: string, parse: ParseYaml | undefined): unknown => { try { return (parse ?? bundledParseYaml)(fs.readFileSync(path.join(root, '.starcistacks', 'application-stacks.yaml'), 'utf8')); } catch { return null; } };

export function appSource(root: string, { parseYaml, notices }: { parseYaml?: ParseYaml | undefined; notices?: string[] | undefined } = {}): AppSourceFacts {
  const files: string[] = [];
  const walk = (dir: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(root, 'be', dir), { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (!SOURCE_SKIPPED.has(entry.name)) walk(rel); } else if (SOURCE_FILE.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ['apps', 'src']) walk(dir);
  return { runtimeExample: isRuntimeExampleApp(root), files: files.sort(byCodeUnit), read: (file: string) => fs.readFileSync(path.join(root, 'be', file), 'utf8'),
    rootPackages: rootPackagesOf(root),
    rootPackageSpecs: rootPackageSpecsOf(root, rootPackagesOf(root)),
    packageScopes: Object.fromEntries(rootPackageFolders({ rootPackages: rootPackagesOf(root) }).flatMap((folder) => {
      const scope = declaredPackageScopes((file) => { try { return fs.readFileSync(path.join(root, file), 'utf8'); } catch { return null; } })(folder);
      return scope === null ? [] : [[folder, scope]];
    })),
    workPresent: fs.existsSync(path.join(root, '.starciwork')), hasContracts: fs.existsSync(path.join(root, 'be', 'contracts')), hasBrandStatics: fs.existsSync(path.join(root, 'statics', 'brand')), hasImage: (file: string) => isFile(path.join(root, file), { followLinks: false }),
    stack: readDeclaredStack(root, { parseYaml }), quality: readDeclaredQuality(root, { parseYaml }),
    badges: readDeclaredBadges(root, { parseYaml, notices }),
    defaultLocale: appDefaultLocale(root),
    storageNeeded: storageNeed({ staticsFiles: staticsFilesOnDisk(root), packageJson: readJson(path.join(root, 'package.json')), stack: readStackDoc(root, parseYaml) }).needed,
  };
}

/**
 * The Codecov `individual_components` entries of components [{ id, name, paths }]: one `component_id` block each, `prefix` ahead of every path
 * (the app folder in the runtime repository) and `ids` mapping a component id to its name there.
 */
export function componentsYaml(components: readonly { id: string; name: string; paths: readonly string[] }[], { prefix = '', ids = (id: string): string => id }: { prefix?: string; ids?: (id: string) => string } = {}): string {
  return components.map(component => [`    - component_id: ${ids(component.id)}`, `      name: ${ids(component.name)}`, '      paths:', ...component.paths.map(glob => `        - ${JSON.stringify(prefix + glob)}`)].join('\n')).join('\n');
}

/**
 * The managed be/jest.config.js option text of a coverage scope { roots, roles, files, excludes } and the canon's per-file floor (`perFile`, every metric of
 * every measured file, knowledge/sonar-gate.yaml overall.coverage.minPercent; owner 2026-11-25), laid out exactly as prettier lays it out (width 120, indent 4).
 */
export function jestCoverageSource(coverage: { roots: string[]; roles: string[]; files: string[]; excludes: string[] }, floor: number = coverageBar().file): string {
  const list = (key: string, items: readonly string[]): string => {
    const one = `        ${key}: [${items.map(item => JSON.stringify(item)).join(', ')}],`;
    return one.length <= 120 ? one : [`        ${key}: [`, ...items.map(item => `            ${JSON.stringify(item)},`), '        ],'].join('\n');
  };
  const perFile = `        perFile: { lines: ${floor}, branches: ${floor}, functions: ${floor}, statements: ${floor} },`;
  return ['{', list('roots', coverage.roots), list('roles', coverage.roles), list('files', coverage.files), list('excludes', coverage.excludes), perFile, '    }'].join('\n');
}

/**
 * The Codecov `individual_components` entries of the coverage tiers (coverage-tiers.mts): one `tier-<letter>` component per tier that holds a module,
 * its paths the modules the app declares in it (the default tier the rest), its project status the tier's lines bar and its patch status the patch bar.
 */
export function tierComponentsYaml(tiers: readonly TierScope[], patch: number): string {
  return tiers.map(scope => [
    `    - component_id: ${tierComponentId(scope.tier)}`,
    `      name: ${tierComponentId(scope.tier)}`,
    '      paths:',
    ...scope.paths.map(glob => `        - ${JSON.stringify(glob)}`),
    '      statuses:',
    '        - type: project',
    `          target: ${scope.bar.lines}%`,
    '          threshold: 0%',
    '        - type: patch',
    `          target: ${patch}%`,
    '          threshold: 0%',
  ].join('\n')).join('\n');
}

/**
 * The script lines the apps add to the root package.json, each ending with a comma (the template puts them mid-object). A be
 * script runs from be/ (`cd be && ...`, the folder its tsconfig and jest configuration are relative to) or runs the built app; `dev:be`
 * runs ts-node-dev transpile-only with a 1s debounce over be/src, be/apps and each root package's dist; an
 * fe script runs the fe app's workspace (@<project>/<app>): through turbo for dev (so the packages it imports are built first) and
 * through npm `-w` for start. be: `dev:be` runs the one api app from source and restarts it on change (`dev:be:<app>` each, with
 * several), `start:<app>` runs a built api or worker app, `cli` the built ops cli app (`npm run cli -- <group> <command>`);
 * `build:<app>` builds the npm package of a client
 * cli (the import closure of its main.ts, into be/apps/<app>/dist/), which has no start script and no image. fe: `dev:fe` runs the one Next app in
 * development (`dev:fe:<app>` each, with several), `start:<app>` serves a built one. Images:
 * `docker:build:<app>` builds the image of one app (the exact command its Dockerfile header states, tag `<project>/<app>:dev`) and
 * `docker:build` builds every image, one after the other, never pushing.
 */
export function appScripts(app: ResolvedApp, source: Partial<Pick<AppSourceFacts, 'hasImage' | 'rootPackages'>> | undefined): string {
  const line = (name: string, command: string): string => `${JSON.stringify(name)}: ${JSON.stringify(command)},`;
  const be = app.sides.be.apps;
  const fe = app.sides.fe.apps;
  const apis = be.filter(entry => entry.kind === 'api');
  // Transpile only (the type check is the gate's, not the dev loop's), a 1s debounce so a merge that writes several files restarts once
  // on the whole tree, and an explicit watch list (be/src, be/apps and the dist of each root workspace package) so a file the api had not
  // loaded yet, or a rebuilt package, restarts it too; ts-node-dev alone watches only the files it already required.
  const watched = ['src', 'apps', ...libraryPackageFolders(app, source).map(folder => `../${folder}/dist`)].join(',');
  const watch = (entry: AppEntry): string => `cd be && ts-node-dev --respawn --transpile-only --debounce 1000 --watch ${watched} -r tsconfig-paths/register apps/${entry.name}/src/main.ts`;
  const built = (entry: AppEntry): string => `node be/dist/apps/${entry.name}/src/main.js`;
  const workspace = (entry: AppEntry): string => feAppPackageName(app.project, entry.name);
  // Generate before running: the fe's GraphQL wire types, and under the database types check.
  const dev = (entry: AppEntry): string => `npm run codegen --silent && turbo run dev --filter=${workspace(entry)}`;
  const images = imageEntries(app, source);
  const imageCommand = ({ side, entry }: ImageEntry): string => `docker build -f ${dockerfilePath(side, entry.name)} -t ${app.project}/${entry.name}:dev .`;
  return [
    ...(apis.length === 1 ? [line('dev:be', watch(apis[0] as AppEntry))] : apis.map(entry => line(`dev:be:${entry.name}`, watch(entry)))),
    ...(fe.length === 1 ? [line('dev:fe', dev(fe[0] as AppEntry))] : fe.map(entry => line(`dev:fe:${entry.name}`, dev(entry)))),
    ...be.flatMap(entry => {
      if (entry.kind === CLIENT_CLI_KIND) return [line(`build:${entry.name}`, `cd be && tsc -p apps/${entry.name}/tsconfig.build.json && tsc-alias -p apps/${entry.name}/tsconfig.build.json`)];
      if (entry.kind !== 'cli') return [line(`start:${entry.name}`, built(entry))];
      // The app migrates with SQL (the db:* scripts, starci app db migrate): the TypeORM `migrate` script of the ops cli is no longer rendered.
      return [line('cli', built(entry))];
    }),
    ...fe.map(entry => line(`start:${entry.name}`, `npm run start -w ${workspace(entry)}`)),
    ...(app.optionalSlots.includes('app.browser') ? [line('test:browser', 'playwright test -c browser/playwright.config.ts')] : []),
    ...(libraryWorkspaces(app, source).length ? [line('build:modules', buildModulesCommand(libraryWorkspaces(app, source)))] : []),
    line('docker:build', images.map(image => `npm run docker:build:${image.entry.name}`).join(' && ')),
    ...images.map(image => line(`docker:build:${image.entry.name}`, imageCommand(image))),
  ].join('\n    ');
}

/** The kind of a command line a user installs from npm (slot be.app.client-cli): it is built as a package, never as an image. */
const CLIENT_CLI_KIND = 'client-cli';


/** True when the fe side opts into a workspace package (repo.packages or any fe.package.* slot): the sources then include fe/packages/. */
const opensPackages = (side: AppSide): boolean => (side.optionalSlots ?? []).some(id => id === 'repo.packages' || String(id).startsWith('fe.package.'));

/** The stylesheets of the fe side the CSS canon judges, relative to fe/: every app and every workspace package (slot fe.route, fe.package.*). */
export const STYLE_GLOB = '{apps,packages}/*/src/**/*.css';

/** Required app images (every back-end app but a client cli, which ships as an npm package) plus front ends whose optional Dockerfile the source holds. */
function imageEntries(app: ResolvedApp, source: Partial<Pick<AppSourceFacts, 'hasImage'>> | undefined): ImageEntry[] {
  const frontend = app.sides.fe.apps.filter(entry => source?.hasImage?.(dockerfilePath('fe', entry.name)));
  return [...app.sides.be.apps.filter(entry => entry.kind !== CLIENT_CLI_KIND).map((entry): ImageEntry => ({ side: 'be', entry })), ...frontend.map((entry): ImageEntry => ({ side: 'fe', entry }))];
}

/** The apps images.yml builds (one matrix entry per declared app): name and Dockerfile, be then fe, then an app's db image. */
export function imageApps(app: ResolvedApp, source: Partial<Pick<AppSourceFacts, 'hasImage' | 'storageNeeded'>> | undefined, declared: readonly { app: string }[] = [], jobs: readonly string[] = []): ImageApp[] {
  // An app that has statics/ or needs object storage also ships its own MinIO image (slot app.storage.image, PROJECT-STATICS-5); so does one whose
  // deploy block names the storage image (`deploy.images.<service>: {app: storage}`), so statics/ ships through the normal release, never a hand-pinned digest.
  const named = declared.some(image => image.app === STORAGE_IMAGE_APP);
  const storage = source?.storageNeeded === true || named ? [{ name: STORAGE_IMAGE_APP, file: STORAGE_DOCKERFILE }] : [];
  const db = [{ name: DB_IMAGE_APP, file: DB_DOCKERFILE }, ...storage];
  // A job-only stack image (`images.jobs`, e.g. the migrate image a Helm Job runs) is built and published like the others and is no Swarm service.
  const jobImages = jobs.map((name): ImageApp => ({ name, file: jobImageDockerfile(name), job: true }));
  return [...imageEntries(app, source).map(image => ({ name: image.entry.name, file: dockerfilePath(image.side, image.entry.name) })), ...db, ...jobImages];
}

/** The Dockerfile of the app a deploy image names (be first, then fe, then an app's db image); an app hfs.json does not declare cannot be built by the managed workflow. */
function stackDockerfile(app: ResolvedApp, name: string, jobs: readonly string[] = []): string {
  if (jobs.includes(name)) return jobImageDockerfile(name);
  if (name === DB_IMAGE_APP) return DB_DOCKERFILE;
  if (name === STORAGE_IMAGE_APP) return STORAGE_DOCKERFILE;
  const side = (['be', 'fe'] as const).find(which => app.sides[which].apps.some(entry => entry.name === name));
  if (!side) throw new SyncError('HFS_SYNC_STACK_IMAGE', `deploy.images names the app ${name}, which hfs.json does not declare under be or fe`);
  return dockerfilePath(side, name);
}

/** The apps images.yml builds; every deploy image must name one of them (an app hfs.json does not declare cannot be built by the managed workflow). */
export function deployableApps(app: ResolvedApp, source: Partial<Pick<AppSourceFacts, 'hasImage' | 'storageNeeded'>> | undefined, stack: { images: readonly { app: string; image?: string }[]; jobImages?: readonly string[]; environments?: readonly { kind?: string }[] }): ImageApp[] {
  for (const image of stack.images) stackDockerfile(app, image.app, stack.jobImages);
  // A Helm release can own the backing image references. A mixed fleet still needs the Swarm build inputs.
  const helmOnly = Boolean(stack.environments?.length) && stack.environments?.every(unit => unit.kind === 'k3s');
  const selected = new Set(stack.images.map(entry => entry.app));
  const apps = imageApps(app, source, stack.images, stack.jobImages).filter(entry =>
    !helmOnly || (entry.file !== DB_DOCKERFILE && entry.file !== STORAGE_DOCKERFILE) || selected.has(entry.name));
  // A variant (`deploy.images.<service>.image`, a name other than its app's) is one more matrix entry: the app's Dockerfile, built with the variant's own values.
  const variants = stack.images.filter((image) => image.image !== undefined && image.image !== image.app && !apps.some((entry) => entry.name === image.image))
    .map((image): ImageApp => ({ name: image.image as string, file: stackDockerfile(app, image.app, stack.jobImages) }));
  return [...apps, ...[...new Map(variants.map((entry) => [entry.name, entry])).values()]];
}

const IMAGE_TEMPLATE: Readonly<Record<string, string>> = Object.freeze({ api: 'be/image/api', worker: 'be/image/worker', cli: 'be/image/cli', next: 'fe/image/next' });

/**
 * The Dockerfile of every declared app, [{ path, content }] (app-relative): written once by starci app scaffold from templates/<side>/image/<kind>
 * and then the app's own, judged by the docker rules (R187-R191). A Next image copies the fe packages only when the fe side opts into
 * them and the be contracts only when the fe side reads them and the back end holds them (`source.hasContracts`: a back end that emits no
 * contract has no be/contracts/, and a COPY of a missing folder fails the image build), so each COPY names a folder the app has.
 */
export function imageFiles(app: ResolvedApp, source?: Partial<Pick<AppSourceFacts, 'hasImage' | 'hasContracts' | 'hasBrandStatics'>>): { path: string; content: string }[] {
  const side = app.sides.fe;
  const contracts = (side.reads ?? []).includes('be/contracts/') && source?.hasContracts === true;
  const inputs = [...(opensPackages(side) ? ['fe/packages'] : []), ...(contracts ? ['be/contracts'] : [])];
  const copyInputs = inputs.map(folder => `COPY ${folder} ${folder}\n`).join('');
  // The folders outside be/ that the back end declares it reads (the generated database types of a back end, db/types/) are in every one of its images.
  const beFolders = (app.sides.be.reads ?? []).map(folder => folder.replace(/\/$/, ''));
  const copyBeInputs = beFolders.map(folder => `COPY ${folder} ${folder}\n`).join('');
  // hfs.json marks the repository root, the only place a package may read a shared folder from, so every image build holds it, and statics/brand when the repository
  // has it: the canon root inputs R461 (rules/image-inputs.mts) asks of every image that builds a workspace.
  const copyRootInputs = IMAGE_ROOT_INPUTS.filter(input => input === 'hfs.json' || source?.hasBrandStatics === true).map(input => `COPY ${input} ${input}\n`).join('');
  // Rendering a new file cannot depend on its existence. CI still discovers only images already on disk.
  const entries = imageEntries(app, { hasImage: () => true }).map(({ side: which, entry: item }) => ({ side: which, item }));
  return entries.map(({ side: which, item }) => {
    const template = IMAGE_TEMPLATE[item.kind];
    const vars: Record<string, string> = { project: app.project, app: item.name, nodeImage: NODE_IMAGE, port: DEFAULT_PORT, copyInputs, copyBeInputs, copyRootInputs };
    return { path: dockerfilePath(which, item.name), content: render(readBundled(`${template}/Dockerfile`), vars) };
  });
}

/** Every value a template of `scope` can name, derived from hfs.json and the presets. */
/**
 * The `packages` option of the managed be/jest.config.js (`starciJestConfig`), laid out as prettier lays it out (width 120, indent 4): the root packages whose
 * specs the unit run holds, with the files measured in them; an app without one has no such option.
 */
export function jestPackagesSource(packages: PackagesCoverage, tests: readonly string[] = []): string {
  if (packages.folders.length === 0 && tests.length === 0) return '';
  const list = (key: string, items: readonly string[]): string => {
    const one = `        ${key}: [${items.map(item => JSON.stringify(item)).join(', ')}],`;
    return one.length <= 120 ? one : [`        ${key}: [`, ...items.map(item => `            ${JSON.stringify(item)},`), '        ],'].join('\n');
  };
  return ['', '    packages: {', list('folders', packages.folders), list('files', packages.files), list('excludes', packages.excludes), ...(tests.length === 0 ? [] : [list('tests', tests)]), '    },'].join('\n');
}


/** The boot modules a back-end app declares (hfs.json sides.be.apps[].boot.module) that are not its default app module: a boot check, never part of the image build. */
function bootCheckModules(be: { apps?: readonly { name: string; boot?: unknown }[] }): string[] {
  return (be.apps ?? []).flatMap(entry => {
    const boot = entry.boot as { module?: unknown } | undefined;
    const file = typeof boot?.module === 'string' ? boot.module : null;
    return file !== null && file !== defaultBootModule(entry.name) ? [file] : [];
  });
}

/**
 * The root `eslint.config.mjs` of an app that has root workspace packages (packages/<name>): no side config
 * reaches `packages/`, so this managed file lints their source. The front-end canon and the selected Grammar family judge every `.tsx` file and the
 * slots the project declares `lint: "fe"` (ext/manifest.json packages), the back-end canon every other file, each over the package view of
 * the app root. An app without a root package has no such file; the family factory for packages is the family's `<name>GrammarPackagesConfig`.
 * It is laid out as the canon Prettier config prints it (`canonList`, `canonImport`), so the app's format check passes it as rendered.
 */
function packagesLintTargets(app: ResolvedApp, source: AppSourceFacts | undefined): RenderedTarget[] {
  if (!source?.rootPackages?.length) return [];
  // The canon of a side lints the packages' subpaths only when the project declares that side (PROJECT-1): its canon is installed with it.
  const withFe = sideDeclared(app, 'fe');
  const grammar = withFe ? grammarLintFor(app.sides.fe.grammar) : null;
  const family = grammar?.package ? { name: grammar.package, factory: grammar.factory.replace(/Config$/, 'PackagesConfig') } : null;
  const content = [
    'import { loadPackagesHfs as loadBePackages, starciBePackagesConfig } from "@starci/eslint-canon-be"',
    ...(withFe ? ['import { loadPackagesHfs as loadFePackages, starciFePackagesConfig } from "@starci/eslint-canon-fe"'] : []),
    ...(family ? [canonImport({ names: [family.factory], from: family.name })] : []),
    '',
    'const be = loadBePackages(import.meta.url)',
    ...(withFe ? ['const fe = loadFePackages(import.meta.url)'] : []),
    '',
    canonList({ head: 'export default ', items: ['...(await starciBePackagesConfig({ hfs: be }))', ...(withFe ? ['...starciFePackagesConfig({ hfs: fe })'] : []), ...(family ? [`...${family.factory}({ hfs: fe })`] : [])] }),
    '',
  ].join(LINE);
  return [{ path: PACKAGES_LINT_FILE, scope: APP_SCOPE, mode: 'file', content, hash: hashOf(content) }];
}

export function variables(app: ResolvedApp, scope: string, presets: Presets | null | undefined, sonarKey: string | null | undefined, manifest: SlotManifest = loadSlotManifest(), source: Pick<AppSourceFacts, 'files' | 'read'> & Partial<AppSourceFacts> = { files: [], read: () => '' }): Record<string, string> {
  const stack = source.stack ?? { images: [], passEnv: [] };
  const fe = app.sides.fe;
  const packages = opensPackages(fe);
  const withBe = sideDeclared(app, 'be');
  const withFe = sideDeclared(app, 'fe');
  const providers = (app.sides.be.connections ?? []).map(connection => connection.provider);
  const quality = source.quality ?? qualityServices({});
  // Every coverage number of the canon (knowledge/sonar-gate.yaml): the per-file floor, the patch bar and the tier bars.
  const bar = coverageBar();
  // The root packages are built before anything imports them (typecheck, lint, the fe build and the be
  // run), and their logic is measured by the back end's unit run like its own (packagesCoverage, BE-TEST-13).
  const rootPackages = packagesCoverage(libraryPackageFolders(app, source), (folder) => source.packageScopes?.[folder] ?? null);
  const moduleDirs = rootPackages.folders;
  // A declared nivoos package is no library package (no build:modules, Sonar source or tsconfig path: its SDK is linked), but its logic is measured by the same
  // unit run at the business bar (owner 2026-11-25, BE-TEST-13): it joins the packages of the jest coverage scope and of codecov.yml, in a component of its own.
  const businessFolders = rootPackageFolders(source).filter(folder => (app.nivoosPackages ?? []).some(entry => `packages/${entry.name}` === folder));
  const business = packagesCoverage(businessFolders, (folder) => source.packageScopes?.[folder] ?? null);
  const measuredPackages: PackagesCoverage = { folders: [...moduleDirs, ...business.folders], files: [...rootPackages.files, ...business.files], excludes: [...rootPackages.excludes, ...business.excludes] };
  // A package whose specs run unmeasured (the preset's `tests`): one with specs that is neither a library nor a business package.
  const specOnlyFolders = rootPackageFolders({ rootPackages: source.rootPackageSpecs ?? [] }).filter(folder => !measuredPackages.folders.includes(folder));
  const modulesFirst = moduleDirs.length > 0 || packages ? `${BUILD_MODULES} && ` : '';
  const grammarLint = scope === 'fe' ? grammarLintFor(fe.grammar) : null;
  return {
    header: HEADER(scope),
    // The screenshot gallery (R395): its dev port is the base port + the offset, and the Vite version its package.json pins (ruleParams.gallery).
    galleryPort: String(galleryPort(source.stack?.basePort, galleryParams(manifest)) ?? ''),
    // The gallery's words follow the app's default locale (vi and en; en when none is declared or the locale has no table, gallery.mts GALLERY_LABELS).
    ...galleryTexts(source.defaultLocale, app.project, galleryPort(source.stack?.basePort, galleryParams(manifest)) ?? ''),
    galleryVite: galleryParams(manifest).vite,
    // The gallery app is the published @starci/gallery at the version canon-pins.yaml pins (PROJECT-GALLERY-1 item 1): the managed gallery/ is a thin config over it.
    galleryPackage: bundledPins()['@starci/gallery']?.version ?? '',
    // The tunnel hosts the stack declares for the gallery (`local.tunnel.routes[]` named gallery): Vite answers 403 to any other Host.
    galleryAllowedHosts: galleryAllowedHosts(source.stack?.galleryHosts ?? []),
    // The boot-check modules hfs.json declares (sides.be.apps[].boot.module, relative to be/) other than the default app module: test-only wiring that imports
    // fixtures, so the production build (be/tsconfig.build.json) never takes one as a root.
    bootExcludes: withBe ? bootCheckModules(app.sides.be as { apps?: readonly { name: string; boot?: unknown }[] }).map(file => `, ${JSON.stringify(file)}`).join('') : '',
    readmeBadges: source.badges ?? '',
    project: app.project,
    appBinary: APP_BINARY,
    appScripts: appScripts(app, source),
    // An app's own database runs in development as one container of the image its .starcistacks/images/db/Dockerfile builds.
    dbImage: dbLocalImage(app.project),
    dbBaseImage: DB_BASE_IMAGE,
    // The managed .starcistacks/images/storage/Dockerfile (slot app.storage.image): the pinned MinIO and the StarCi mc client copied from its pinned image.
    minioImage: STORAGE_IMAGE,
    mcImage: MC_IMAGE,
    // An app's declared Redis (sides.be.backing, R212) runs in development as one container of its pinned image.
    backingScripts: (app.sides.be.backing ?? []).includes('redis') ? redisDevText(app.project) : '',
    // turbo builds every fe app workspace; ^build (turbo.json) builds the packages each app imports first, and caches both. A project without fe
    // (PROJECT-1) has no fe build and no wire codegen (scripts/codegen.mjs is rendered with fe only: managedWhenSides), and its typecheck and lint
    // generate nothing first.
    buildScripts: withFe ? [
      `"build:fe": ${JSON.stringify(`${modulesFirst}npm run codegen --silent && turbo run build --filter=./fe/apps/*`)},`,
      '"codegen": "node scripts/codegen.mjs",',
      '"codegen:graphql": "node scripts/codegen.mjs --graphql",',
    ].join('\n    ') : '',
    // The be side with its tsc; every workspace with its own typecheck script through turbo (the packages are built first: ^build).
    typecheck: `${modulesFirst}${[...(withFe ? ['npm run codegen --silent'] : []), ...(withBe ? ['tsc -p be/tsconfig.json'] : []), 'turbo run typecheck'].join(' && ')}`,
    // The typed lint reads the types the fe packages declare (their dist): modulesFirst (build:modules) builds them before the generation.
    lintPrefix: `${modulesFirst}${withFe ? 'npm run codegen --silent && ' : ''}`,
    // The unit run, the back-end build and every CI job that imports a root package find it built (build:modules precedes them); its specs run in the unit run and its shards.
    modulesFirst,
    nodeMajor: String(NODE_MAJOR),
    sonarKey: sonarKey ?? app.project,
    sonarHostLine: sonarHostLine(quality.sonar),
    sonarExclusions: sonarScope(presets).exclusions.join(','),
    sonarTestInclusions: sonarScope(presets).tests.join(','),
    nivoosSeedIgnore: scope === APP_SCOPE ? nivoosSeedIgnore(app).join(LINE) : '',
    // The desktop app (hfs.json sides.desktop): the Tauri config, the shell's Rust, the release matrix and the ignore lines; all empty without it.
    ...desktopVariables(app, HEADER(scope)),
    // The docs sites (hfs.json docs.sites): the ignore lines of what each site's build writes, and each site kept out of the formatter; empty without one.
    ...(scope === APP_SCOPE ? docsVariables(app) : { docsGitignore: '', docsIgnore: '' }),
    sonarSources: [...(withBe ? ['be/apps', 'be/src'] : []), ...(withFe ? ['fe/apps'] : []), ...(packages ? ['fe/packages'] : []), ...moduleDirs.map(dir => `${dir}/src`)].join(','),
    lcovReport: LCOV_REPORT,
    cpdExclusions: SONAR_CPD_EXCLUSIONS.join(','),
    ...ciWorkflowCommands(source, LCOV_REPORT, quality, { app, packages, rootPackages: moduleDirs.length > 0, runner: stack.runner }),
    // The coverage scope measures exactly the source the unit run measures (R212).
    jestCoverage: scope === 'be' ? jestCoverageSource(jestCoverage(manifest, providers), bar.file) : '',
    jestPackages: scope === 'be' ? jestPackagesSource(measuredPackages, specOnlyFolders) : '',
    coverageExclusions: scope === APP_SCOPE ? [...sonarCoverageExclusions(manifest, providers), ...rootPackages.excludes].join(',') : '',
    codecovExclusions: scope === APP_SCOPE ? ([...sonarCoverageExclusions(manifest, providers), ...measuredPackages.excludes] as string[]).map(glob => `  - ${JSON.stringify(glob)}`).join('\n') : '',
    codecovPaths: scope === APP_SCOPE ? ([...codecovPaths(manifest, providers), ...measuredPackages.folders.map(dir => `${dir}/src/**`)] as string[]).map(glob => `          - ${JSON.stringify(glob)}`).join('\n') : '',
    codecovComponents: scope === APP_SCOPE ? componentsYaml([...coverageComponents(manifest, { ...source, apps: app.sides.be.apps, providers }), ...packageComponents(moduleDirs)]) : '',
    // The coverage tiers (owner 2026-11-25): a component per tier at its bar; the modules are the app's declaration (sides.be.coverageTiers), the numbers the canon's.
    codecovTierComponents: scope === APP_SCOPE ? tierComponentsYaml(tierScopes({ roots: coverageScope(manifest, providers).roots, files: source.files, packageFolders: moduleDirs, businessFolders: business.folders, declaration: app.sides.be.coverageTiers, bar }), bar.patch) : '',
    codecovPatch: String(bar.patch),
    dependabotUpdates: dependabotUpdates(quality.dependabot),
    tsconfigPaths: ['be/tsconfig.json', ...fe.apps.map(entry => `fe/apps/${entry.name}/tsconfig.json`), ...(packages ? ['fe/packages/*/tsconfig.json'] : []), ...moduleDirs.map(dir => `${dir}/tsconfig.json`)].join(','),
    styleGlob: STYLE_GLOB,
    grammarLintImport: grammarLint?.package ? `import { ${grammarLint.factory} } from "${grammarLint.package}"` : '',
    grammarLintExport: grammarLint?.package ? `export default [...starciFeConfig({ hfs }), ...${grammarLint.factory}({ hfs })]` : 'export default starciFeConfig({ hfs })',
    ...stackWorkflowVariables(stack, app.project, deployableApps(app, source, stack), String(NODE_MAJOR)),
    // The managed sign-in doors of a rest back end carry their OpenAPI shape (R396); a graphql back end renders them as before.
    ...restDoorVariables(app.sides.be.apps),
  };
}

// The scripts of a package.json as one comparable text: a line per script, sorted by name (order is not drift).
const scriptsText = (scripts: Record<string, unknown>): string => Object.keys(scripts).sort(byCodeUnit)
  .map(name => `${name}: ${typeof scripts[name] === 'string' ? scripts[name] : JSON.stringify(scripts[name])}`).join('\n') + '\n';

function parseScripts(text: string): Record<string, unknown> | null {
  try {
    const { scripts } = JSON.parse(text);
    return scripts && typeof scripts === 'object' && !Array.isArray(scripts) ? scripts : null;
  } catch {
    return null;
  }
}

/**
 * The rendered targets of an app declaration. Without source facts the app counts the back-end source files its own targets
 * render (the managed sign-in glue), as a check reading the disk after the targets are written does, so a render of a declaration
 * alone is already in sync with itself.
 */
export function renderTargets(hfs: unknown, presets: Presets | null | undefined, options: {
  sonarKey?: string | null | undefined; readTemplate?: (name: string) => string; manifest?: SlotManifest; source?: AppSourceFacts | undefined;
} = {}): RenderedTarget[] {
  const first = renderOnce(hfs, presets, options);
  if (options.source !== undefined) return first;
  const settled = settleSource({ files: [], read: () => '' } as unknown as AppSourceFacts, first); // reason: the settled facts name only the rendered source files; every other fact stays absent as without source
  return settled.files.length === 0 ? first : renderOnce(hfs, presets, { ...options, source: settled });
}

/**
 * The managed content of every target of the app: [{ path, mode, content, hash, scope }], paths app-relative (a side's targets under
 * its folder); a scripts target also carries `scripts`, the parsed block. `sonarKey` is the key the be side's stack declaration
 * names; without one the key is the project.
 */
function renderOnce(hfs: unknown, presets: Presets | null | undefined, { sonarKey, readTemplate = readBundled, manifest = loadSlotManifest() as SlotManifest, source }: {
  sonarKey?: string | null | undefined; readTemplate?: (name: string) => string; manifest?: SlotManifest; source?: AppSourceFacts | undefined;
} = {}): RenderedTarget[] {
  const app = validateHfs(hfs, manifest);
  const hasTemplate = (name: string): boolean => { try { return readTemplate(name) !== undefined; } catch { return false; } };
  // The root and each side the app declares (PROJECT-1): an undeclared side has no managed file.
  return [APP_SCOPE, ...declaredAppSides(app)].flatMap(scope => {
    const vars = variables(app, scope, presets, sonarKey, manifest, source);
    const repo = scope === APP_SCOPE ? app : app.sides[scope as 'be' | 'fe'];
    const declaredTargets = targetsOf(scope, { manifest, hasTemplate, enabled: slot => declaredSlotEnabled(slot, repo), declares: side => (side === DESKTOP_SIDE ? app.desktop !== undefined : sideDeclared(app, side as ProjectSide)), needs: fact => factHolds(fact, source), feApps: app.sides.fe?.apps ?? [] });
    if (scope === APP_SCOPE && source?.badges) declaredTargets.push({ path: 'README.md', mode: 'block', markdown: true, template: 'app/readme-badges/README.md' });
    const targets = declaredTargets
      .filter(target => !(source?.workPresent === false && target.path === '.starciwork/.gitignore'))
      // The gallery serves on the base port + ruleParams.gallery.portOffset (R395): an app that declares no local.basePort has no port to render, and the rule asks for one.
      .filter(target => target.group !== 'gallery' || galleryPort(source?.stack?.basePort, galleryParams(manifest)) !== null);
    return [...(scope === APP_SCOPE ? packagesLintTargets(app, source) : []), ...targets.map((target): RenderedTarget => {
      const template = target.path === 'codecov.yml' && source?.quality?.codecov.enabled === false
        ? '{{header}}\n# Codecov is disabled in the manifest.\ncodecov:\n  require_ci_to_pass: false\n'
        : readTemplate(target.template);
      const body = trailingNewline(render(template, vars, readTemplate));
      const where = onSide(scope, target.path);
      if (target.mode === 'scripts') {
        const scripts = parseScripts(body);
        if (!scripts) throw new SyncError('HFS_SYNC_TEMPLATE_VARIABLE', `the rendered ${target.template} has no scripts object`);
        const content = scriptsText(scripts);
        return { path: where, scope, mode: 'scripts', content, hash: hashOf(content), scripts };
      }
      const markers = target.markdown ? { begin: '<!-- >>> starci app sync (managed block; do not edit) >>> -->', end: '<!-- <<< starci app sync <<< -->' } : { begin: BLOCK_BEGIN, end: BLOCK_END };
      const spacing = target.markdown ? '\n' : '';
      const managed = target.mode === 'block' ? `${markers.begin}\n${spacing}${trailingNewline(body)}${spacing}${markers.end}\n` : body;
      return { path: where, scope, mode: target.mode, markdown: target.markdown, markers, content: managed, hash: hashOf(managed), ...(target.group === undefined ? {} : { group: target.group }) };
    })];
  });
}

// The part of a file sync manages: all of it, all of it but the verb's section, the marked block, or the scripts block as text.
function managedPart(mode: string, text: string, markers: Markers = { begin: BLOCK_BEGIN, end: BLOCK_END }): string | null {
  if (mode === 'file') return text;
  if (mode === 'section') return bootstrapSection(text).head;
  if (mode === 'scripts') {
    const scripts = parseScripts(text);
    return scripts ? scriptsText(scripts) : null;
  }
  const start = text.indexOf(markers.begin);
  const end = text.indexOf(markers.end);
  if (start < 0 || end < start) return null;
  const stop = text.indexOf('\n', end);
  return text.slice(start, stop < 0 ? text.length : stop + 1);
}

function firstDifference(expected: string, actual: string): { line: number; expected: string; actual: string } | null {
  const want = expected.split('\n'), have = actual.split('\n');
  for (let index = 0; index < Math.max(want.length, have.length); index += 1) {
    if (want[index] !== have[index]) return { line: index + 1, expected: want[index] ?? '(end of file)', actual: have[index] ?? '(end of file)' };
  }
  return null;
}

/** Compare every rendered target with the disk: [{ path, status: ok | missing | drift, expectedHash, actualHash?, difference? }]. */
export function checkTargets(root: string, targets: readonly RenderedTarget[]): TargetCheck[] {
  return targets.map((target): TargetCheck => {
    const file = path.join(root, target.path);
    if (!fs.existsSync(file)) return { path: target.path, status: 'missing', expectedHash: target.hash };
    const part = managedPart(target.mode, lf(fs.readFileSync(file, 'utf8')), target.markers);
    if (part === null) return { path: target.path, status: 'missing', expectedHash: target.hash };
    const actualHash = hashOf(part);
    if (actualHash === target.hash) return { path: target.path, status: 'ok', expectedHash: target.hash, actualHash };
    return { path: target.path, status: 'drift', expectedHash: target.hash, actualHash, difference: firstDifference(target.content, part) };
  });
}

function insertAfterTitle(existing: string, content: string): string {
  const title = /^# [^\n]*(?:\n|$)/m.exec(existing);
  if (!title) return `${content}\n${existing}`;
  const end = title.index + title[0].length;
  const heading = trailingNewline(existing.slice(0, end));
  return `${heading}\n${content}${existing.slice(end)}`;
}

/** Apply exactly one target to its whole file while preserving content outside the managed block or scripts. */
export function writtenContent(target: RenderedTarget, existing: string | undefined): string {
  if (target.mode === 'scripts') {
    let pkg: Record<string, unknown> = {};
    if (existing) {
      try { pkg = JSON.parse(existing); } catch { throw new SyncError('HFS_SYNC_HFS_INVALID', `${target.path} is not valid JSON; fix it by hand before sync can set its scripts`); }
    }
    return `${JSON.stringify({ ...pkg, scripts: target.scripts }, null, 2)}\n`;
  }
  if (target.mode === 'section') return `${target.content}${bootstrapSection(existing ?? '').section ?? ''}`;
  if (target.mode === 'block' && existing) {
    const current = managedPart('block', existing, target.markers);
    if (current !== null) return existing.replace(current, () => target.content);
    if (target.markdown) return insertAfterTitle(existing, target.content);
    return `${target.content}\n${existing}`;
  }
  return target.content;
}

export function writeTargets(root: string, targets: readonly RenderedTarget[]): string[] {
  const written: string[] = [];
  for (const result of checkTargets(root, targets)) {
    if (result.status === 'ok') continue;
    const target = targets.find(candidate => candidate.path === result.path) as RenderedTarget;
    const file = path.join(root, target.path);
    const existing = fs.existsSync(file) ? lf(fs.readFileSync(file, 'utf8')) : '';
    const next = writtenContent(target, existing);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, next);
    written.push(target.path);
  }
  return written;
}

/** The hfs.json object of the app at `root` (validated), or a SyncError. */
export function loadHfs(root: string, manifest: SlotManifest = loadSlotManifest()): Record<string, any> { // reason: hfs.json parsed from disk; validateHfs judges it below
  const file = path.join(root, 'hfs.json');
  if (!fs.existsSync(file)) throw new SyncError('HFS_SYNC_HFS_INVALID', `${file} does not exist; starci app sync runs at the app root`);
  let hfs: Record<string, any>;
  try {
    hfs = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new SyncError('HFS_SYNC_HFS_INVALID', `${file} is not valid JSON: ${(error as Error).message}`);
  }
  validateHfs(hfs, manifest);
  return hfs;
}

/**
 * The source facts as they stand once the rendered back-end source files are on disk: a managed `.ts` target of the be side counts as a
 * file of the app (and reads as its render), so the CI shard count and the coverage scope that count or read the source name the same
 * files before and after the targets are written, and one sync leaves the app in sync.
 */
export function settleSource(source: AppSourceFacts, targets: readonly RenderedTarget[]): AppSourceFacts {
  const added = new Map<string, string>();
  for (const target of targets) {
    const rel = target.scope === 'be' && target.path.startsWith('be/') ? target.path.slice('be/'.length) : '';
    if (SOURCE_FILE.test(rel) && (rel.startsWith('apps/') || rel.startsWith('src/')) && !source.files.includes(rel)) added.set(rel, target.content);
  }
  if (added.size === 0) return source;
  return { ...source, files: [...source.files, ...added.keys()].sort(byCodeUnit), read: (file: string): string => added.get(file) ?? source.read(file) };
}

/** The rendered targets of the app at `root`: its hfs.json, the Sonar key the be side's stack declaration names, the presets it installs. */
export async function renderRepo(root: string, { presets, parseYaml, notices, manifest = loadSlotManifest() as SlotManifest }: {
  presets?: Presets | undefined; parseYaml?: ParseYaml | undefined; notices?: string[] | undefined; manifest?: SlotManifest;
} = {}): Promise<{ hfs: Record<string, any>; targets: RenderedTarget[] }> { // reason: hfs is the parsed hfs.json
  const hfs = loadHfs(root, manifest);
  const sonarKey = await readDeclaredSonarKey(root, { parseYaml, fail: (message: string) => { throw new SyncError('HFS_SYNC_SONAR_KEY', message); } });
  const installed = presets ?? await loadPresets(root);
  const source = appSource(root, { parseYaml, notices });
  const settled = settleSource(source, renderTargets(hfs, installed, { sonarKey, manifest, source }));
  return { hfs, targets: renderTargets(hfs, installed, { sonarKey, manifest, source: settled }) };
}

/** The folders an app's sync retires: the generated Supabase row types nothing reads any more. */
const RETIRED_DIRS = Object.freeze(['supabase/types']);
/** The files the sync of an app retires, each with the reason the dry run prints. */
const RETIRED_FILES: Readonly<Record<string, string>> = Object.freeze({
  '.github/workflows/e2e.yml': 'no workflow runs a world layer (R12): the e2e specs run only on request, on the local machine (npm run test:e2e)',
  // PROJECT-GALLERY-1: since hfs 6.13.33 the managed gallery/ is a thin config over @starci/gallery; the three files an earlier render wrote under gallery/src go.
  ...Object.fromEntries(['main.js', 'explain.js', 'style.css'].map(name => [`gallery/src/${name}`, 'the gallery app is the published @starci/gallery since hfs 6.13.33; gallery/ holds only its config (vite.config.js, package.json, index.html, README.md)'])),
});
/** The files an app's sync retires beside those above, each with the reason the dry run prints. */
const APP_RETIRED_FILES: Readonly<Record<string, string>> = Object.freeze({
  [RETIRED_DB_DOCKERFILE]: `the db image moved to ${DB_DOCKERFILE}`,
  'be/src/modules/domain/identity/persistence/entities/auth-user.entity.ts': 'the sign-in reaches accounts through the account doors (be/src/modules/domain/identity/persistence/account-doors.port.ts); the application role holds no grant on schema auth',
  'be/src/modules/domain/identity/persistence/entities/auth-identity.entity.ts': 'the sign-in reaches accounts through the account doors (be/src/modules/domain/identity/persistence/account-doors.port.ts); the application role holds no grant on schema auth',
  '.github/workflows/db-deploy.yml': 'the stack deploy migrates the database (a verified backup, the expand migrations before the services, the contract migrations after the accept)',
  ...HARNESS_CHECK_COPIES,
});
/** The managed files an app keeps only while a condition holds (a `managedWhen` slot): without it sync retires them, each with the reason the dry run prints. */
const STACK_DEPLOY_WORKFLOW = '.github/workflows/stack-deploy.yml';
const SWARM_RETIRED_REASON = 'no environment of .starcistacks/application-stacks.yaml runs docker-swarm, the one runtime stack-deploy.yml deploys (a k3s environment deploys through k3s-deploy.yml)';
const K3S_DEPLOY_WORKFLOW_PATH = '.github/workflows/k3s-deploy.yml';
const K3S_RETIRED_REASON = 'no k3s environment of .starcistacks/application-stacks.yaml declares deploy.auto, the one deploy k3s-deploy.yml runs (it is rolled by starci app stack deploy)';
/** Why a retired file goes: a retired file's own reason, else the folder's. */
const retiredReason = (file: string): string => (file === STACK_DEPLOY_WORKFLOW ? SWARM_RETIRED_REASON : file === K3S_DEPLOY_WORKFLOW_PATH ? K3S_RETIRED_REASON : RETIRED_FILES[file] ?? APP_RETIRED_FILES[file] ?? 'an app generates no Supabase database types');

/**
 * The app-relative retired files, and files of the retired folders of an app, that still exist under `root`; sync --execute deletes them, the dry run reports them.
 * `swarm` false (no docker-swarm environment declared) retires stack-deploy.yml too, and `k3sCi` false (no k3s environment with deploy.auto) k3s-deploy.yml.
 */
export function retiredFiles(root: string, { swarm = true, k3sCi = false }: { swarm?: boolean; k3sCi?: boolean } = {}): string[] {
  const found: string[] = [];
  const walk = (rel: string): void => {
    const full = path.join(root, rel);
    const stat = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) for (const name of fs.readdirSync(full).sort(byCodeUnit)) walk(`${rel}/${name}`);
    else found.push(rel);
  };
  for (const file of Object.keys(RETIRED_FILES)) walk(file);
  for (const dir of RETIRED_DIRS) walk(dir);
  for (const file of Object.keys(APP_RETIRED_FILES)) walk(file);
  if (!swarm) walk(STACK_DEPLOY_WORKFLOW);
  if (!k3sCi) walk(K3S_DEPLOY_WORKFLOW_PATH);
  return found;
}

/** The writes of `targets` and the deletions of `retired` the compile guard judges: every file sync would change, with its managed group. */
export function guardedWrites(root: string, targets: readonly RenderedTarget[], retired: readonly string[]): GuardedWrite[] {
  const changed = checkTargets(root, targets).filter(result => result.status !== 'ok' && isGuardedSource(result.path));
  const writes = changed.map((result): GuardedWrite => {
    const target = targets.find(candidate => candidate.path === result.path) as RenderedTarget;
    const file = path.join(root, target.path);
    return { path: target.path, group: target.group ?? target.path, text: writtenContent(target, fs.existsSync(file) ? lf(fs.readFileSync(file, 'utf8')) : '') };
  });
  return [...writes, ...retired.map((file): GuardedWrite => ({ path: file, group: RETIRED_GROUP, text: null }))];
}

/** The starter statics/.gitkeep: the storage image copies statics/, so an app that needs storage and has no folder gets it (PROJECT-STATICS-1). */
function staticsStarterEdits(root: string, read: (relative: string) => string | null): DeclarationEdit[] {
  if (fs.existsSync(path.join(root, 'statics'))) return [];
  const needed = storageNeed({ staticsFiles: [], packageJson: readJson(path.join(root, 'package.json')), stack: readStackDoc(root, undefined) }).needed;
  return needed && read('hfs.json') !== null ? [{ path: 'statics/.gitkeep', reason: 'the storage image copies statics/, the folder of the repo-owned media (PROJECT-STATICS-1)', content: '' }] : [];
}

/** The edits sync makes to an existing app's own declarations, one per file in order (a later edit of a file builds on the earlier), and the notices of what it left. */
export function upgradeEdits(root: string): { edits: DeclarationEdit[]; notices: string[] } {
  const edits = new Map<string, DeclarationEdit>();
  for (const edit of declaredSidesEdits(root)) edits.set(edit.path, edit);
  const read = (relative: string): string | null => {
    const pending = edits.get(relative);
    if (pending) return pending.content;
    try { return fs.readFileSync(path.join(root, relative), 'utf8'); } catch { return null; }
  };
  const services = devServicesUpgrade(root, read);
  // Each producer reads the files as the earlier ones left them (two edits of package.json build on each other).
  const producers: (() => DeclarationEdit[])[] = [() => services.edits, () => staticsStarterEdits(root, read), () => harnessCheckScriptEdits(read), () => grammarLintDependencyEdits(read)];
  for (const produce of producers) for (const edit of produce()) {
    const earlier = edits.get(edit.path);
    edits.set(edit.path, earlier ? { path: edit.path, reason: `${earlier.reason}; ${edit.reason}`, content: edit.content } : edit);
  }
  // A check the app keeps outside ext/checks/ is named with the declaration to add, never moved (harness-checks.mts looseCheckNotices).
  return { edits: [...edits.values()], notices: [...services.notices, ...looseCheckNotices(root)] };
}

/** `starci app sync [--execute] [--cwd <dir>]` at the app root: the dry run reports drift, --execute writes; returns 0 clean, 1 drift, 2 usage. */
function syncOptions(argv: readonly string[]): { write: boolean; cwdAt: number } | null {
  const write = argv.includes('--execute');
  const cwdAt = argv.indexOf('--cwd');
  const known = new Set(['--execute', '--cwd']);
  const unknown = argv.find((arg, index) => !known.has(arg) && (cwdAt < 0 || index !== cwdAt + 1));
  if (unknown !== undefined || (cwdAt >= 0 && argv[cwdAt + 1] === undefined) || argv.indexOf('--execute') !== argv.lastIndexOf('--execute')) {
    return null;
  }
  return { write, cwdAt };
}

/** The report lines for the lockfiles of managed sub-packages that no longer match their package.json (rendered content when not yet written). */
function nestedLockLines(root: string, targets: readonly RenderedTarget[]): string[] {
  const contents = new Map(targets.filter(target => target.mode === 'file').map(target => [target.path, target.content] as const));
  return nestedLockDrift(root, targets.map(target => target.path), contents).map(item => `HFS_SYNC_DRIFT ${item.lock}: does not match ${item.dir}/package.json (${item.names.join(', ')}), so npm ci in ${item.dir}/ fails; run "npx --no-install starci app sync --execute" or "${nestedLockFix(item.dir)}"`);
}

function reportSyncCheck(root: string, targets: readonly RenderedTarget[], out: (line: string) => unknown, retired: readonly string[] = []): number {
  const results = checkTargets(root, targets);
  const locks = nestedLockLines(root, targets);
  for (const line of locks) out(line);
  const bad = results.filter(item => item.status !== 'ok');
  for (const file of retired) out(`HFS_SYNC_DRIFT ${file}: retired, ${retiredReason(file)}; run "npx --no-install starci app sync --execute" to delete it`);
  for (const result of bad) {
    const found = result.actualHash ? `, found ${result.actualHash.slice(0, 12)}` : '';
    const where = result.difference ? ` (line ${result.difference.line}: expected ${JSON.stringify(result.difference.expected)}, found ${JSON.stringify(result.difference.actual)})` : '';
    out(`HFS_SYNC_DRIFT ${result.path}: ${result.status}, expected sha256 ${result.expectedHash.slice(0, 12)}${found}${where}`);
  }
  out(`starci app sync: ${results.length - bad.length} of ${results.length} in sync${bad.length ? '; run "npx --no-install starci app sync --execute"' : ''}`);
  return bad.length || retired.length || locks.length ? 1 : 0;
}

export async function runSync(argv: string[], { cwd = process.cwd(), out = (line: string): unknown => process.stdout.write(`${line}\n`), presets, parseYaml, loadTs, lock = npmResolveLock }: {
  /** Resolves the lockfile of a sub-package folder (npm by default); a test passes its own. */
  lock?: (dir: string) => NestedLockResult;
  cwd?: string; out?: (line: string) => unknown; presets?: Presets | undefined; parseYaml?: ParseYaml | undefined;
  /** The TypeScript of a side folder the compile guard compiles with; the app's own install by default. */
  loadTs?: Parameters<typeof guardWrites>[2];
} = {}): Promise<number> {
  const options = syncOptions(argv);
  if (!options) {
    out('usage: starci app sync [--execute] [--cwd <dir>]');
    return 2;
  }
  const { write, cwdAt } = options;
  const root = cwdAt >= 0 ? path.resolve(cwd, argv[cwdAt + 1] as string) : cwd;
  try {
    // An app that predates the declared sides gets them first (R399): hfs.json and the stack declaration, which the render then reads. Then
    // its dev environments get the starter's dev services and the compose ports of their base port (R389), on top of the sides edit.
    const { edits: declared, notices: upgradeNotices } = upgradeEdits(root);
    for (const notice of upgradeNotices) out(notice);
    if (write) for (const edit of declared) { fs.mkdirSync(path.dirname(path.join(root, edit.path)), { recursive: true }); fs.writeFileSync(path.join(root, edit.path), edit.content); out(`wrote ${edit.path} (${edit.reason})`); }
    else for (const edit of declared) out(`HFS_SYNC_DRIFT ${edit.path}: ${edit.reason}; run "npx --no-install starci app sync --execute"`);
    const notices: string[] = [];
    const { targets } = await renderRepo(root, { presets, parseYaml, notices });
    const stackFacts = readDeclaredStack(root, { parseYaml });
    const retired = retiredFiles(root, { swarm: stackFacts.swarm !== false, k3sCi: stackFacts.k3sCi === true });
    if (targets.some(target => target.path === 'README.md')) for (const notice of new Set(notices)) out(notice);
    if (write) {
      const { held, unchecked } = guardWrites(root, guardedWrites(root, targets, retired), loadTs);
      const holds = new Set(held.flatMap(group => group.files));
      const free = targets.filter(target => !holds.has(target.path));
      const written = writeTargets(root, free);
      const removed = retired.filter(file => !holds.has(file));
      for (const file of written) out(`wrote ${file}`);
      for (const file of removed) { fs.rmSync(path.join(root, file)); out(`removed ${file} (retired)`); }
      // The folder a retired file leaves empty goes too (gallery/src): git keeps no empty folder, and an empty one is a stray path in the tree.
      for (const dir of new Set(removed.map(file => path.posix.dirname(file)))) if (dir !== '.' && fs.existsSync(path.join(root, dir)) && !fs.readdirSync(path.join(root, dir)).length) fs.rmdirSync(path.join(root, dir));
      for (const dir of RETIRED_DIRS) if (removed.length && fs.existsSync(path.join(root, dir)) && !fs.readdirSync(path.join(root, dir)).length) fs.rmdirSync(path.join(root, dir));
      // A managed sub-package whose package.json the render changed keeps no stale lockfile: npm resolves it again (the lockfile beside it is judged, not created).
      let lockFailed = 0;
      for (const item of nestedLockDrift(root, targets.map(target => target.path))) {
        const result = lock(path.join(root, item.dir));
        if (result.ok) out(`wrote ${item.lock} (resolved again: ${NESTED_LOCK_STEP})`);
        else { lockFailed += 1; out(`HFS_SYNC_DRIFT ${item.lock}: ${item.dir}/package.json changed and npm could not resolve the lockfile (${result.detail}); run "${nestedLockFix(item.dir)}"`); }
      }
      for (const project of unchecked) out(`notice: the writes compiled by ${project} were not type-checked: its TypeScript is not installed (run npm install, then "npx --no-install starci app check")`);
      for (const group of held) for (const line of heldLines(group)) out(line);
      out(`starci app sync: ${written.length} written, ${free.length - written.length} already in sync${holds.size ? `, ${holds.size} held` : ''}`);
      return held.length || lockFailed ? 1 : 0;
    }
    return Math.max(reportSyncCheck(root, targets, out, retired), declared.length ? 1 : 0);
  } catch (error) {
    if (!(error instanceof SyncError)) throw error;
    out(error.message);
    return 1;
  }
}
