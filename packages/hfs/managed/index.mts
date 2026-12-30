// The managed files of an app: the files it cannot `extends`, rendered from their templates and compared with the app. `starci app check` prints what differs
// (managed.mts) and the agent edits; only `starci app scaffold` and `starci app add` write from here, the files that are not there yet.
//
// An app is one repository: its root holds the one package.json (all dependencies, all scripts), the lockfile, the hfs.json of
// kind app, CI, the hooks, the formatter and Sonar configuration and .starcistacks; its sides be/ and fe/ hold each side's tool
// configuration. The managed set is read from the slot manifest (contexts/hfs/slot): every slot that names `managedBy`
// lists, in its `path`, the whole files rendered here, and `managedBy` names the template directory they are rendered from:
// templates/<scope or common>/<managedBy>/<file path with each leading dot dropped>, with dotted skeleton paths tried when no
// undotted template exists. The scope is app for a root slot and the
// side (be, fe) for a side slot, whose files land under that side's folder. Two targets are not whole files of a managedBy slot
// and are listed in this module: the marked blocks of the root .gitignore and README.md. Every file is rendered with the app's hfs.json (both sides and their apps) and, for the Sonar
// exclusions, the jest preset the app installs for its be side and the one coverage scope derived from the slot manifest
// (scripts/hfs/coverage-scope.mts: the be/jest.config.js scope, sonar.coverage.exclusions and the codecov.yml paths, components and exclusions). `.gitignore` and README.md are shared files: only the marked
// block is managed and the app's own lines around it are left alone. The root package.json is managed by its `scripts` block
// only (mode scripts, compared as parsed JSON): the rest of the file (dependencies, the npm workspaces fe/apps/* and fe/packages/*,
// HFS_MONO_WORKSPACES) is the app's. The fe side runs through turbo (turbo.json, app.task-graph): each fe app and package is a workspace.
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import type { ManagedIndex } from './hygiene.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { braceVariants } from '../runtime/scripts/lib/glob.mjs';
import { coverageBar } from '../runtime/scripts/gates/sonar-gate.mjs';
import { tierComponentId, tierScopes, type TierScope } from '../runtime/scripts/hfs/coverage-tiers.mjs';
import { codecovPaths, coverageComponents, coverageScope, declaredPackageScopes, jestCoverage, packageComponents, packagesCoverage, sonarCoverageExclusions, type PackagesCoverage } from '../runtime/scripts/hfs/coverage-scope.mjs';
import { restDoorVariables } from './rest-doors.mjs';
import { signUpFactHolds, signUpOf } from '../runtime/scripts/hfs/sign-up.mjs';
import { APP_SCOPE, SIDES, declaredAppSides, isHttpApp, loadSlotManifest, presenceOf, resolveAppDeclaration, sideDeclared, type ProjectSide, type RepoView } from '../runtime/scripts/hfs/slots.mjs';
import type { AppRepo } from '../runtime/scripts/hfs/slot-app-view.mjs';
import type { Slot, SlotManifest } from '../runtime/scripts/hfs/manifest-shape.mjs';
import { declaredSlotEnabled } from '../runtime/scripts/hfs/declaration-slots.mjs';
import { DESKTOP_SIDE } from '../runtime/scripts/hfs/desktop-side.mjs';
import { desktopVariables } from './desktop.mjs';
import { docsVariables } from './docs-sites.mjs';
import { FE_PACKAGES_WORKSPACE, LIBRARY_WORKSPACES, ROOT_PACKAGES_WORKSPACE, feAppPackageName } from '../runtime/scripts/hfs/rules/monorepo.mjs';
import { bundledPins, type CanonPins } from '../runtime/scripts/hfs/canon-pins.mjs';
import { declaredDefaultLocale, galleryAllowedHosts, galleryHostFlags, galleryParams, galleryPort, galleryTexts } from '../runtime/scripts/hfs/gallery.mjs';
import { DEFAULT_PORT, NODE_IMAGE, dockerfilePath } from '../runtime/scripts/hfs/rules/docker.mjs';
import { IMAGE_ROOT_INPUTS } from '../runtime/scripts/hfs/rules/image-inputs.mjs';
import { isFile } from '../runtime/scripts/lib/fs-kind.mjs';
import { readDeclaredSonarKey } from './sonar-key.mjs';
import { differenceOf } from './difference.mjs';
import { readDeclaredStack, stackWorkflowVariables } from './stack-images.mjs';
import type { ImageApp } from './stack-images.mjs';
import { jobImageDockerfile, MC_IMAGE, STORAGE_IMAGE } from '../db/image.mjs';
import { byCodeUnit } from '../lint/order.mjs';
import { isRuntimeExampleApp } from '../runtime/scripts/lib/runtime-example.mjs';
import { BUILD_MODULES, ciWorkflowCommands } from './ci-commands.mjs';
import { canonImport, canonList } from './canon-layout.mjs';
import { dependabotUpdates, readDeclaredQuality, readDeclaredBadges, sonarHostLine } from './quality-services.mjs';
import { qualityServices } from '../runtime/scripts/hfs/ci-declaration.mjs';
import { grammarLintFor } from '../runtime/scripts/lib/grammar-lint.mjs';
import { LIST } from '../runtime/scripts/lib/loosening-config.mjs';
import { README_BLOCK_BEGIN, README_BLOCK_END } from '../runtime/scripts/lib/secret-patterns.mjs';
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
const BLOCK_BEGIN = '# >>> starci managed block >>>';
const BLOCK_END = '# <<< starci managed block <<<';
const HEADER = '# Managed by @starci/hfs: starci app check compares this file with its template.';

export class ManagedError extends Error {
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
/** A slot of the slot manifest (contexts/hfs/slot). */
type ManifestSlot = Slot;
export type { SlotManifest };
/** A managed file, before it is rendered: its path (relative to its scope), template and mode. */
export interface Target { path: string; template: string; mode: string; slot?: string; group?: string; markdown?: boolean }
/** The markers around a managed block. */
export interface Markers { begin: string; end: string }
/** A rendered target: its path (app-relative), scope, mode, content and hash, with the parsed scripts of a scripts target. */
export interface RenderedTarget {
  path: string; scope: string; mode: string; content: string; hash: string; scripts?: Record<string, unknown>; markdown?: boolean | undefined; markers?: Markers;
}
/** What comparing a rendered target with the disk answers. */
export interface TargetCheck {
  path: string; status: 'ok' | 'missing' | 'drift';
  /** What the agent applies by hand: the diff to the template (difference.mts), or the whole expected text of what is missing. */
  difference?: string;
}
/** What the render reads from the jest preset: the Sonar exclusions. */
export interface Presets { sonarExclusions: string }
// reason: the stack declaration (YAML) is parsed from disk; the render reads only the fields it names and the readers check them
type ParseYaml = (text: string) => any;
/** The app's source facts the templates are rendered from (appSource). */
export interface AppSourceFacts {
  runtimeExample: boolean; files: string[]; read: (file: string) => string; hasImage: (file: string) => boolean;
  /** True when the app has a gallery site: fe/gallery/ holds its gallery.config.ts or package.json. */
  gallerySite?: boolean;
  /** True when the root gallery/ still keeps a screen (`gallery/pages/<area>/<screen>/` with screen.yaml or explain.md). */
  screenGallery?: boolean;
  hasBrandStatics: boolean; // the repository holds statics/brand/, the shared brand a package bakes into its seed (package.static.from: ../../statics/brand/<name>)
  hasContracts: boolean; // the back end holds be/contracts/ (a back end that emits no contract has none)
  /** True when the repository holds a root `db/` folder (migrations and bootstrap SQL). */
  hasDb?: boolean;
  /** True when the repository holds `.starcistacks/application-stacks.yaml`. */
  hasStackManifest?: boolean;
  /** Tracked seed folders under `.starcistacks/` (`.starcistacks/seeds` and `.starcistacks/<level>/<stack>/seeds`), sorted. */
  cliSeedPaths?: readonly string[];
  /** The root workspace packages of the app: the names of the folders of packages/ that hold a package.json and a src/, sorted. */
  rootPackages?: readonly string[];
  /** The root packages whose `src/` holds a `*.spec.ts`, a subset of rootPackages: their specs run in the unit run, measured or not. */
  rootPackageSpecs?: readonly string[];
  /** The unmeasured globs of each root package the project declares sound slots for (ext/manifest.json packages, contexts/lane/lint/package-slots.yaml), by app-relative folder. */
  packageScopes?: Readonly<Record<string, readonly string[]>>;
  /** The default locale the app declares in its i18n routing source (the gallery's UI language, ruleParams.gallery); absent when none is declared. */
  defaultLocale?: string | null;
  stack: any; quality: any; badges: string; // reason: stack and quality come from the YAML-parsed declaration
}

/**
 * The condition a slot's `managedWhen` names: `swarm` (some environment of the stack declaration runs
 * docker-swarm, the one runtime stack-deploy.yml deploys) or `k3s-ci` (some k3s environment declares deploy.auto, which k3s-deploy.yml deploys). Without source facts (a render of the declaration alone, a scaffold) the starter's facts hold: its
 * prod/app is a Swarm unit. `screen-gallery` holds for an app whose root gallery/ still keeps a screen (contexts/media/gallery/old-screens),
 * `gallery-site` for one whose fe/gallery/ holds a gallery site (contexts/media/gallery/app).
 */
const factHolds = (fact: string, source: AppSourceFacts | undefined): boolean => {
  // A stack the declaration does not decide (no declaration file, a hand-built stub) keeps the starter's Swarm workflow.
  if (fact === 'swarm') return source?.stack?.swarm !== false;
  // k3s-ci: some k3s environment declares deploy.auto (the one condition under which k3s-deploy.yml is rendered); the starter declares none.
  if (fact === 'screen-gallery') return source?.screenGallery === true;
  if (fact === 'gallery-site') return source?.gallerySite === true;
  return fact === 'k3s-ci' && source?.stack?.k3sCi === true;
};

// mode: file = whole file, block = the marked block inside a file the app also writes to, scripts = the `scripts` block of
// package.json, section = the whole file but the one marked section a database verb owns (db/bootstrap.sql, whose squash section
// `starci app db baseline --squash` writes). A template that can hold a comment opens with {{header}}; a file whose exact content is
// specified (JSON, the eslint one-liner) has no header.
const MODE_OF_GROUP: Readonly<Record<string, string>> = Object.freeze({ 'package-scripts': 'scripts', 'db-bootstrap': 'section' });
const GLOB_CHARACTERS = new Set('*?<>{}[]');
const literalFile = (file: string): boolean => file.length >= 2 && !file.endsWith('/') && ![...file].some(character => GLOB_CHARACTERS.has(character));

/** The targets no managedBy slot lists as a whole file (see the header of this module); it belongs to the app root. */
const UNLISTED_TARGETS: readonly Readonly<Target>[] = Object.freeze([
  { path: '.gitignore', template: 'app/gitignore', mode: 'block' },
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
  throw new ManagedError('HFS_MANAGED_SIGN_IN_APP_AMBIGUOUS', `the fe side declares several next apps (${next.map(entry => entry.name).join(', ')}) and none is marked signIn: add "signIn": true to the one app that serves sign-in in hfs.json sides.fe.apps`);
}

/** The managed files of a slot that serve the way to sign up the app does not declare (`managedFilesWhen`, hfs.json sides.be.signUp). */
const unusedBySignUp = (slot: ManifestSlot, app: Pick<ResolvedApp, 'sides'>): readonly string[] =>
  Object.entries(slot.managedFilesWhen ?? {}).flatMap(([fact, files]) => (signUpFactHolds(fact, app.sides.be) ? [] : files));

/** The manifest an app renders from: its slots name only the managed files of the way to sign up the app declares, so a file it never has shows in no configuration either. */
function manifestOf(app: Pick<ResolvedApp, 'sides'>, manifest: SlotManifest): SlotManifest {
  const slots = manifest.slots.map((slot) => {
    const unused = new Set(unusedBySignUp(slot, app));
    return unused.size === 0 ? slot : { ...slot, path: `{${(braceVariants(slot.path) as string[]).filter(file => !unused.has(file)).join(',')}}` };
  });
  return { ...manifest, slots };
}

function slotTargets(slot: ManifestSlot, scope: string, hasTemplate: (name: string) => boolean, enabled: (slot: ManifestSlot) => boolean, declares: (side: string) => boolean, needs: (fact: string) => boolean, feApps: readonly { name: string; kind: string; signIn?: boolean }[]): Target[] {
  if (!slot.profiles.includes(scope)) return [];
  // A slot whose managed files serve a side renders them only for a project that declares it (managedWhenSides, contexts/project/shape/missing-side.yaml).
  if ((slot.managedWhenSides ?? []).some(side => !declares(side))) return [];
  // A slot whose managed files serve a condition (managedWhen: swarm, k3s-ci) renders them only for a project where it holds.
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
    if (!literalFile(file)) throw new ManagedError('HFS_MANAGED_MANIFEST_MANAGED', `slot ${slot.id} names managedBy but its path ${slot.path} is not a list of literal files (${file})`);
    const template = managedTemplate(scope, group, file, hasTemplate);
    if (!template) throw new ManagedError('HFS_MANAGED_TEMPLATE_MISSING', `slot ${slot.id} manages ${file} for ${scope}, but templates/{${scope},common}/${group} has no template for it`);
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

export const lf = (text: string): string => text.replace(/\r\n/g, '\n');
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
    throw new ManagedError('HFS_MANAGED_HFS_INVALID', `hfs.json is not a valid app declaration for manifest ${manifest.version}: ${(error as Error).message}`);
  }
}

function readBundled(name: string): string {
  return lf(fs.readFileSync(path.join(TEMPLATES_DIR, name), 'utf8'));
}

const BLOCK = /^[ \t]*(?:\/\/ )?\{\{#([A-Za-z]\w*)\}\}[ \t]*\n([\s\S]*?)^[ \t]*(?:\/\/ )?\{\{\/\1\}\}[ \t]*(?:\n|$)/gm;

function presentBlocks(text: string, vars: Record<string, string>): string {
  const present = text.replace(BLOCK, (_: string, key: string, body: string) => {
    if (!Object.hasOwn(vars, key)) throw new ManagedError('HFS_MANAGED_TEMPLATE_VARIABLE', `template opens the block {{#${key}}}, which the render does not provide`);
    return vars[key] === '' ? '' : body;
  });
  const left = /\{\{[#/]([A-Za-z]\w*)\}\}/.exec(present);
  if (left) throw new ManagedError('HFS_MANAGED_TEMPLATE_VARIABLE', `template opens or closes the block ${left[1]} without its other half, or inside another block`);
  return present;
}

/**
 * Fill `{{name}}` from vars and expand `{{> partial}}` lines. A partial line may be written as a line comment (`// {{> partial}}`)
 * so a JavaScript template stays valid source before rendering. Variable-only lines may also use a line comment;
 * empty variable-only lines disappear and an unknown name is an error. The lines between `{{#name}}` and `{{/name}}`, each on a line of
 * its own (a line comment too), stay while the variable has a value and go while it is empty.
 */
export function render(text: string, vars: Record<string, string>, readTemplate: (name: string) => string = readBundled): string {
  const withPartials = text.replace(/^(?:\/\/ )?\{\{> ([\w./-]+)\}\}\n/gm, (_: string, name: string) => trailingNewline(render(readTemplate(name), vars, readTemplate)));
  const presentLines = presentBlocks(withPartials, vars).replace(/^[ \t]*(?:\/\/ )?\{\{([A-Za-z]\w*)\}\}[ \t]*(?:\n|$)/gm,
    (line: string, key: string) => vars[key] === '' ? '' : line.replace(/^(\s*)\/\/ /, '$1'));
  return presentLines.replace(/\{\{([A-Za-z]\w*)\}\}/g, (_: string, key: string) => {
    if (!Object.hasOwn(vars, key)) throw new ManagedError('HFS_MANAGED_TEMPLATE_VARIABLE', `template names {{${key}}}, which the render does not provide`);
    return vars[key] as string;
  });
}

export function trailingNewline(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '\n') end -= 1;
  return text.slice(0, end) + '\n';
}

/**
 * The digest-pinned StarCi PostgreSQL image (contexts/package/stack/pins.yaml images postgresql), which already holds pgvector, pgmq and the contrib set.
 */
export { DB_BASE_IMAGE };
/**
 * The digest-pinned image of an app's declared Redis, in every environment that runs it (`starciwork-forbidden`): the Docker Official redis as is (contexts/package/stack/pins.yaml
 * images redis); the app's stack runs it with `--appendonly yes`.
 */
export const REDIS_IMAGE = 'redis:7.4.11@sha256:c6eabf748fc7a61dbb5a705c78bcf3d6377b1127a97d0ce965c11c44ba46896f';

const redisDevText = (project: string): string => render(readBundled('app/package-scripts/redis-dev.json'), { project, redisImage: REDIS_IMAGE });

/** The development scripts of an app's declared Redis (create once, then start and stop it), as a scripts object. */
export const redisDevScripts = (project: string): Record<string, string> => JSON.parse(`{${redisDevText(project).trim().replace(/,$/, '')}}`);

/** What the app's sync reads from the jest preset it installs for its be side: the Sonar exclusions ({ sonarExclusions }); every app installs it (`starciwork-forbidden`). */
export async function loadPresets(root: string): Promise<Presets> {
  const name = '@starci/jest-preset';
  const require = createRequire(path.join(root, 'package.json'));
  let resolved: string;
  try {
    resolved = require.resolve(name);
  } catch {
    throw new ManagedError('HFS_MANAGED_PRESET_MISSING', `${name} is not installed under ${root}; set it to the exact version in knowledge/hfs/canon-pins.yaml and reinstall`);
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
    throw new ManagedError('HFS_MANAGED_PRESET_MISSING', '@starci/hfs ships no runtime/packages/jest-preset/sonar-exclusions.cjs; reinstall @starci/hfs at its published version');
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

/** Disk and staged renders walk the same paths and apply the same filters. */
type SourceRoot = string | ManagedIndex;
function entriesOf(root: SourceRoot, dir: string): { name: string; isDirectory(): boolean }[] {
  if (typeof root !== 'string') return root.list(dir);
  try { return fs.readdirSync(path.join(root, dir), { withFileTypes: true }); } catch { return []; }
}

function optionalText(root: SourceRoot, file: string): string | null {
  if (typeof root !== 'string') return root.get(file) ?? null;
  try { return fs.readFileSync(path.join(root, file), 'utf8'); } catch { return null; }
}

const contains = (root: SourceRoot, file: string): boolean => typeof root === 'string' ? fs.existsSync(path.join(root, file)) : root.has(file) || root.list(file).length > 0;
const regular = (root: SourceRoot, file: string): boolean => typeof root === 'string' ? isFile(path.join(root, file), { followLinks: false }) : root.has(file);

/** The root workspace packages of the app have both a manifest and a source folder. */
function rootPackagesOf(root: SourceRoot): string[] {
  return entriesOf(root, 'packages')
    .filter(entry => entry.isDirectory() && regular(root, `packages/${entry.name}/package.json`) && contains(root, `packages/${entry.name}/src`))
    .map(entry => entry.name).sort(byCodeUnit);
}

/** Only packages with a spec in their sources contribute a spec project. */
function rootPackageSpecsOf(root: SourceRoot, names: readonly string[]): string[] {
  const holdsSpec = (dir: string): boolean => entriesOf(root, dir).some(entry =>
    entry.isDirectory() ? !SOURCE_SKIPPED.has(entry.name) && holdsSpec(dir + '/' + entry.name) : entry.name.endsWith('.spec.ts'));
  return names.filter(name => holdsSpec(`packages/${name}/src`));
}

/** The app-relative folders of the root packages, whose logic the back end's unit run measures. */
export const rootPackageFolders = (source: Partial<Pick<AppSourceFacts, 'rootPackages'>> | undefined): string[] =>
  (source?.rootPackages ?? []).map(name => `packages/${name}`);

/**
 * The root packages the back end measures and builds as libraries: the root workspace packages less the nivoos packages the project declares. A declared
 * nivoos package is SDK-authored business content that `nivoos package check` proves (contexts/project/business-repo/package-gate.yaml): it has no unit specs, no dist and no `build`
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

/** The i18n routing files an app declares its languages in: the product i18n package of an app, then each web app's i18n module (contexts/code/fe/i18n/stack-owner.yaml). */
function routingFiles(root: SourceRoot): string[] {
  const names = (dir: string): string[] => entriesOf(root, dir).filter(entry => entry.isDirectory()).map(entry => entry.name).sort(byCodeUnit);
  return [
    ...names('fe/packages').filter(name => name.endsWith('-i18n')).map(name => `fe/packages/${name}/src/routing.ts`),
    ...names('fe/apps').map(name => `fe/apps/${name}/src/modules/i18n/routing.ts`),
  ];
}

/** The default locale of the app at `root` (its routing source's `DEFAULT_LOCALE`), or null when it declares none. */
export function appDefaultLocale(root: SourceRoot): string | null {
  for (const file of routingFiles(root)) {
    const text = optionalText(root, file);
    if (text === null) continue;
    const declared = declaredDefaultLocale(text);
    if (declared !== null) return declared;
  }
  return null;
}

/** Whether the root gallery/ still keeps a screen (contexts/media/gallery/old-screens). */
function screenGalleryOf(root: SourceRoot): boolean {
  return entriesOf(root, 'gallery/pages').some(area => area.isDirectory() && entriesOf(root, `gallery/pages/${area.name}`)
    .some(screen => screen.isDirectory() && ['screen.yaml', 'explain.md'].some(file => regular(root, `gallery/pages/${area.name}/${screen.name}/${file}`))));
}

/** Tracked seed folders under `.starcistacks/` (shared `.starcistacks/seeds` and unit-scoped `.starcistacks/<level>/<stack>/seeds`), sorted. */
function cliSeedPathsOf(root: SourceRoot): string[] {
  const found: string[] = [];
  if (contains(root, '.starcistacks/seeds')) found.push('.starcistacks/seeds');
  for (const level of entriesOf(root, '.starcistacks')) {
    if (!level.isDirectory() || level.name === 'seeds' || level.name === 'images') continue;
    for (const stack of entriesOf(root, `.starcistacks/${level.name}`)) {
      const folder = `.starcistacks/${level.name}/${stack.name}/seeds`;
      if (stack.isDirectory() && contains(root, folder)) found.push(folder);
    }
  }
  return found.sort(byCodeUnit);
}

/** Build the source inventory from one tree. In staged mode only the installed preset and verified matching declarations come from disk. */
export function appSource(root: string, { parseYaml, index }: { parseYaml?: ParseYaml | undefined; index?: ManagedIndex | undefined } = {}): AppSourceFacts {
  const tree = index ?? root;
  const files: string[] = [];
  const walk = (dir: string): void => {
    for (const entry of entriesOf(tree, 'be/' + dir)) {
      const rel = `${dir}/${entry.name}`;
      if (entry.isDirectory()) { if (!SOURCE_SKIPPED.has(entry.name)) walk(rel); } else if (SOURCE_FILE.test(entry.name)) files.push(rel);
    }
  };
  for (const dir of ['apps', 'src']) walk(dir);
  const read = (file: string): string => {
    if (!index) return fs.readFileSync(path.join(root, 'be', file), 'utf8');
    const text = index.get(path.posix.join('be', file));
    if (text === undefined) throw new Error(`be/${file} is missing in the index`);
    return text;
  };
  const rootPackages = rootPackagesOf(tree);
  const scopes = declaredPackageScopes(file => optionalText(tree, file));
  return { runtimeExample: isRuntimeExampleApp(root), files: files.sort(byCodeUnit), read,
    rootPackages, rootPackageSpecs: rootPackageSpecsOf(tree, rootPackages),
    packageScopes: Object.fromEntries(rootPackageFolders({ rootPackages }).flatMap((folder) => {
      const scope = scopes(folder);
      return scope === null ? [] : [[folder, scope]];
    })),
    screenGallery: screenGalleryOf(tree), gallerySite: ['gallery.config.ts', 'package.json'].some(file => regular(tree, `fe/gallery/${file}`)), hasContracts: contains(tree, 'be/contracts'), hasBrandStatics: contains(tree, 'statics/brand'), hasDb: contains(tree, 'db'),
    hasStackManifest: regular(tree, '.starcistacks/application-stacks.yaml'), cliSeedPaths: cliSeedPathsOf(tree), hasImage: (file: string) => regular(tree, file),
    stack: readDeclaredStack(root, { parseYaml }), quality: readDeclaredQuality(root, { parseYaml }),
    badges: readDeclaredBadges(root, { parseYaml }),
    defaultLocale: appDefaultLocale(tree),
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
 * every measured file, knowledge/sonar-gate.yaml overall.coverage.minPercent), laid out exactly as prettier lays it out (width 120, indent 4).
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
  const apis = be.filter(isHttpApp);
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

/** The apps images.yml builds (one matrix entry per declared app or job image): name and Dockerfile, be then fe, then job images. */
export function imageApps(app: ResolvedApp, source: Partial<Pick<AppSourceFacts, 'hasImage'>> | undefined, jobs: readonly string[] = []): ImageApp[] {
  // A job-only stack image (`images.jobs`, e.g. migrate or static-assets) is built and published like the others and is no Swarm service.
  const jobImages = jobs.map((name): ImageApp => ({ name, file: jobImageDockerfile(name), job: true }));
  return [...imageEntries(app, source).map(image => ({ name: image.entry.name, file: dockerfilePath(image.side, image.entry.name) })), ...jobImages];
}

/** The Dockerfile of the app a deploy image names (job images first, then be and fe); an app hfs.json does not declare cannot be built by the managed workflow. */
function stackDockerfile(app: ResolvedApp, name: string, jobs: readonly string[] = []): string {
  if (jobs.includes(name)) return jobImageDockerfile(name);
  const side = (['be', 'fe'] as const).find(which => app.sides[which].apps.some(entry => entry.name === name));
  if (!side) throw new ManagedError('HFS_MANAGED_STACK_IMAGE', `deploy.images names the app ${name}, which hfs.json does not declare under be or fe`);
  return dockerfilePath(side, name);
}

/** The apps images.yml builds; every deploy image must name one of them (an app hfs.json does not declare cannot be built by the managed workflow). */
export function deployableApps(app: ResolvedApp, source: Partial<Pick<AppSourceFacts, 'hasImage'>> | undefined, stack: { images: readonly { app: string; image?: string }[]; jobImages?: readonly string[] }): ImageApp[] {
  for (const image of stack.images) stackDockerfile(app, image.app, stack.jobImages);
  const apps = imageApps(app, source, stack.jobImages);
  // A variant (`deploy.images.<service>.image`, a name other than its app's) is one more matrix entry: the app's Dockerfile, built with the variant's own values.
  const variants = stack.images.filter((image) => image.image !== undefined && image.image !== image.app && !apps.some((entry) => entry.name === image.image))
    .map((image): ImageApp => ({ name: image.image as string, file: stackDockerfile(app, image.app, stack.jobImages) }));
  return [...apps, ...[...new Map(variants.map((entry) => [entry.name, entry])).values()]];
}

const IMAGE_TEMPLATE: Readonly<Record<string, string>> = Object.freeze({ api: 'be/image/api', worker: 'be/image/worker', server: 'be/image/server', cli: 'be/image/cli', next: 'fe/image/next' });

/**
 * The Dockerfile of every declared app, [{ path, content }] (app-relative): written once by starci app scaffold from templates/<side>/image/<kind>
 * and then the app's own, judged by the docker rules (`docker-build-context`, `docker-stages`, `docker-entry`, `docker-base-pin`, `docker-secrets`). A Next image copies the fe packages only when the fe side opts into
 * them and the be contracts only when the fe side reads them and the back end holds them (`source.hasContracts`: a back end that emits no
 * contract has no be/contracts/, and a COPY of a missing folder fails the image build), so each COPY names a folder the app has.
 */
export function imageFiles(app: ResolvedApp, source?: Partial<Pick<AppSourceFacts, 'hasImage' | 'hasContracts' | 'hasBrandStatics' | 'hasDb' | 'hasStackManifest' | 'cliSeedPaths'>>): { path: string; content: string }[] {
  const side = app.sides.fe;
  const contracts = (side.reads ?? []).includes('be/contracts/') && source?.hasContracts === true;
  const inputs = [...(opensPackages(side) ? ['fe/packages'] : []), ...(contracts ? ['be/contracts'] : [])];
  const copyInputs = inputs.map(folder => `COPY ${folder} ${folder}\n`).join('');
  // The folders outside be/ that the back end declares it reads (the generated database types of a back end, db/types/) are in every one of its images.
  const beFolders = (app.sides.be.reads ?? []).map(folder => folder.replace(/\/$/, ''));
  const copyBeInputs = beFolders.map(folder => `COPY ${folder} ${folder}\n`).join('');
  // hfs.json marks the repository root, the only place a package may read a shared folder from, so every image build holds it, and statics/brand when the repository
  // has it: the canon root inputs `image-input-missing` (rules/image-inputs.mts) asks of every image that builds a workspace.
  const copyRootInputs = IMAGE_ROOT_INPUTS.filter(input => input === 'hfs.json' || source?.hasBrandStatics === true).map(input => `COPY ${input} ${input}\n`).join('');
  // Runtime inputs for the cli image: stack manifest, db migrations/bootstrap, and tracked SQL seed folders present on disk.
  const cliRuntimeInputs = [
    ...(source?.hasStackManifest === true ? ['.starcistacks/application-stacks.yaml'] : []),
    ...(source?.hasDb === true ? ['db'] : []),
    ...(source?.cliSeedPaths ?? []),
  ];
  const copyCliRuntimeInputs = cliRuntimeInputs.map(input => `COPY --chown=node:node ${input} ${input}`).join('\n');
  // Rendering a new file cannot depend on its existence. CI still discovers only images already on disk.
  const entries = imageEntries(app, { hasImage: () => true }).map(({ side: which, entry: item }) => ({ side: which, item }));
  return entries.map(({ side: which, item }) => {
    const template = IMAGE_TEMPLATE[item.kind];
    const vars: Record<string, string> = { project: app.project, app: item.name, nodeImage: NODE_IMAGE, port: DEFAULT_PORT, copyInputs, copyBeInputs, copyRootInputs, copyCliRuntimeInputs };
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
 * the app root. An app without a root package has no such file; the family factory for packages is the lint's `grammarPackagesConfig`.
 * It is laid out as the canon Prettier config prints it (`canonList`, `canonImport`), so the app's format check passes it as rendered.
 */
function packagesLintTargets(app: ResolvedApp, source: AppSourceFacts | undefined): RenderedTarget[] {
  if (!source?.rootPackages?.length) return [];
  // The canon of a side lints the packages' subpaths only when the project declares that side (contexts/project/shape/missing-side.yaml): its canon is installed with it.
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

export function variables(app: ResolvedApp, scope: string, presets: Presets | null | undefined, sonarKey: string | null | undefined, manifest: SlotManifest = loadSlotManifest(), source: Pick<AppSourceFacts, 'files' | 'read'> & Partial<AppSourceFacts> = { files: [], read: () => '' }, pins?: CanonPins): Record<string, string> {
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
  // run), and their logic is measured by the back end's unit run like its own (packagesCoverage, contexts/code/be/test/coverage.yaml).
  const rootPackages = packagesCoverage(libraryPackageFolders(app, source), (folder) => source.packageScopes?.[folder] ?? null);
  const moduleDirs = rootPackages.folders;
  // A declared nivoos package is no library package (no build:modules, Sonar source or tsconfig path: its SDK is linked), but its logic is measured by the same
  // unit run at the business bar (contexts/code/be/test/coverage.yaml): it joins the packages of the jest coverage scope and of codecov.yml, in a component of its own.
  const businessFolders = rootPackageFolders(source).filter(folder => (app.nivoosPackages ?? []).some(entry => `packages/${entry.name}` === folder));
  const business = packagesCoverage(businessFolders, (folder) => source.packageScopes?.[folder] ?? null);
  const measuredPackages: PackagesCoverage = { folders: [...moduleDirs, ...business.folders], files: [...rootPackages.files, ...business.files], excludes: [...rootPackages.excludes, ...business.excludes] };
  // A package whose specs run unmeasured (the preset's `tests`): one with specs that is neither a library nor a business package.
  const specOnlyFolders = rootPackageFolders({ rootPackages: source.rootPackageSpecs ?? [] }).filter(folder => !measuredPackages.folders.includes(folder));
  const modulesFirst = moduleDirs.length > 0 || packages ? `${BUILD_MODULES} && ` : '';
  const grammarLint = scope === 'fe' ? grammarLintFor(fe.grammar) : null;
  return {
    header: HEADER,
    // The screenshot gallery of an app that keeps one: its dev port is the base port + the offset, and the Vite version its package.json pins (ruleParams.gallery).
    galleryPort: String(galleryPort(source.stack?.basePort, galleryParams(manifest)) ?? ''),
    // The gallery's words follow the app's default locale (vi and en; en when none is declared or the locale has no table, gallery.mts GALLERY_LABELS).
    ...galleryTexts(source.defaultLocale, app.project, galleryPort(source.stack?.basePort, galleryParams(manifest)) ?? ''),
    galleryVite: galleryParams(manifest).vite,
    // The gallery app is the published @starci/gallery at the version canon-pins.yaml pins (contexts/media/gallery/app.yaml): the managed gallery/ is a thin config over it.
    // Read when a template names it, so a render without a gallery rests on no pin.
    get galleryPackage() { return (pins ?? bundledPins())['@starci/gallery']?.version ?? ''; },
    // The tunnel hosts the stack declares for the gallery (`local.tunnel.routes[]` named gallery): Vite answers 403 to any other Host.
    galleryAllowedHosts: galleryAllowedHosts(source.stack?.galleryHosts ?? []),
    // The same hosts as the flags of `starci test gallery dev` of the site (fe/gallery/package.json); `live` binds the loopback and takes none.
    galleryHostFlags: galleryHostFlags(source.stack?.galleryHosts ?? []),
    // The boot-check modules hfs.json declares (sides.be.apps[].boot.module, relative to be/) other than the default app module: test-only wiring that imports
    // fixtures, so the production build (be/tsconfig.build.json) never takes one as a root.
    bootExcludes: withBe ? bootCheckModules(app.sides.be as { apps?: readonly { name: string; boot?: unknown }[] }).map(file => `, ${JSON.stringify(file)}`).join('') : '',
    readmeBadges: source.badges ?? '',
    project: app.project,
    appBinary: APP_BINARY,
    appScripts: appScripts(app, source),
    // Backing service images run directly from their digest-pinned StarCi builds.
    dbBaseImage: DB_BASE_IMAGE,
    minioImage: STORAGE_IMAGE,
    mcImage: MC_IMAGE,
    // An app's declared Redis (sides.be.backing, `starciwork-forbidden`) runs in development as one container of its pinned image.
    backingScripts: (app.sides.be.backing ?? []).includes('redis') ? redisDevText(app.project) : '',
    // turbo builds every fe app workspace; ^build (turbo.json) builds the packages each app imports first, and caches both. A project without fe
    // (contexts/project/shape/missing-side.yaml) has no fe build and no wire codegen (scripts/codegen.mts is rendered with fe only: managedWhenSides), and its typecheck and lint
    // generate nothing first.
    buildScripts: withFe ? [
      `"build:fe": ${JSON.stringify(`${modulesFirst}npm run codegen --silent && turbo run build --filter=./fe/apps/*`)},`,
      '"codegen": "node scripts/codegen.mts",',
      '"codegen:graphql": "node scripts/codegen.mts --graphql",',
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
    ...desktopVariables(app, HEADER),
    // The docs sites (hfs.json docs.sites): the ignore lines of what each site's build writes, and each site kept out of the formatter; empty without one.
    ...(scope === APP_SCOPE ? docsVariables(app) : { docsGitignore: '', docsIgnore: '' }),
    sonarSources: [...(withBe ? ['be/apps', 'be/src'] : []), ...(withFe ? ['fe/apps'] : []), ...(packages ? ['fe/packages'] : []), ...moduleDirs.map(dir => `${dir}/src`)].join(','),
    lcovReport: LCOV_REPORT,
    cpdExclusions: SONAR_CPD_EXCLUSIONS.join(','),
    ...ciWorkflowCommands(source, LCOV_REPORT, quality, { app, packages, rootPackages: moduleDirs.length > 0, runner: stack.runner }),
    // The coverage scope measures exactly the source the unit run measures (`starciwork-forbidden`).
    jestCoverage: scope === 'be' ? jestCoverageSource(jestCoverage(manifest, providers), bar.file) : '',
    jestPackages: scope === 'be' ? jestPackagesSource(measuredPackages, specOnlyFolders) : '',
    coverageExclusions: scope === APP_SCOPE ? [...sonarCoverageExclusions(manifest, providers), ...rootPackages.excludes].join(',') : '',
    codecovExclusions: scope === APP_SCOPE ? ([...sonarCoverageExclusions(manifest, providers), ...measuredPackages.excludes] as string[]).map(glob => `  - ${JSON.stringify(glob)}`).join('\n') : '',
    codecovPaths: scope === APP_SCOPE ? ([...codecovPaths(manifest, providers), ...measuredPackages.folders.map(dir => `${dir}/src/**`)] as string[]).map(glob => `          - ${JSON.stringify(glob)}`).join('\n') : '',
    codecovComponents: scope === APP_SCOPE ? componentsYaml([...coverageComponents(manifest, { ...source, apps: app.sides.be.apps, providers }), ...packageComponents(moduleDirs)]) : '',
    // The coverage tiers: a component per tier at its bar; the modules are the app's declaration (sides.be.coverageTiers), the numbers the canon's.
    codecovTierComponents: scope === APP_SCOPE ? tierComponentsYaml(tierScopes({ roots: coverageScope(manifest, providers).roots, files: source.files, packageFolders: moduleDirs, businessFolders: business.folders, declaration: app.sides.be.coverageTiers, bar }), bar.patch) : '',
    codecovPatch: String(bar.patch),
    dependabotUpdates: dependabotUpdates(quality.dependabot),
    tsconfigPaths: ['be/tsconfig.json', ...fe.apps.map(entry => `fe/apps/${entry.name}/tsconfig.json`), ...(packages ? ['fe/packages/*/tsconfig.json'] : []), ...moduleDirs.map(dir => `${dir}/tsconfig.json`)].join(','),
    styleGlob: STYLE_GLOB,
    grammarLintImport: grammarLint?.package ? `import { ${grammarLint.factory} } from "${grammarLint.package}"` : '',
    grammarLintExport: grammarLint?.package ? `export default [...starciFeConfig({ hfs }), ...${grammarLint.factory}({ hfs })]` : 'export default starciFeConfig({ hfs })',
    ...stackWorkflowVariables(stack, app.project, deployableApps(app, source, stack), String(NODE_MAJOR)),
    // The managed sign-in doors of a rest back end carry their OpenAPI shape (`be-rest-operation-id`); a graphql back end renders them as before.
    ...restDoorVariables(app.sides.be.apps, signUpOf(app.sides.be)),
    ...identityVariables(app),
    // How a person signs up (hfs.json sides.be.signUp): one of the two has a value, and the managed sign-in keeps the lines of that way.
    signUpMail: signUpOf(app.sides.be) === 'mail' ? 'mail' : '',
    signUpDirect: signUpOf(app.sides.be) === 'direct' ? 'direct' : '',
  };
}

/**
 * Where the managed sign-in keeps its tables: the declared database `identity`, else `core`. The entities state the schema that database declares in
 * hfs.json (contexts/code/be/database/names.yaml), so an app whose identity service has its own schema reads its own tables; a declaration without databases is one on `public`.
 */
function identityVariables(app: ResolvedApp): { identityConnection: string; identityEntityManagerToken: string; identitySchema: string } {
  const declared = (name: string) => app.databases?.find(database => database.name === name);
  const own = declared('identity');
  return {
    identityConnection: own ? 'identity' : 'core',
    identityEntityManagerToken: own ? 'IDENTITY_ENTITY_MANAGER' : 'CORE_ENTITY_MANAGER',
    identitySchema: (own ?? declared('core'))?.schema ?? 'public',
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
 * alone is already in sync with itself. `pins` is the table a rendered manifest takes its versions from, the canon's when absent.
 */
export function renderTargets(hfs: unknown, presets: Presets | null | undefined, options: {
  sonarKey?: string | null | undefined; readTemplate?: (name: string) => string; manifest?: SlotManifest; source?: AppSourceFacts | undefined; pins?: CanonPins | undefined;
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
function renderOnce(hfs: unknown, presets: Presets | null | undefined, { sonarKey, readTemplate = readBundled, manifest: whole = loadSlotManifest() as SlotManifest, source, pins }: {
  sonarKey?: string | null | undefined; readTemplate?: (name: string) => string; manifest?: SlotManifest; source?: AppSourceFacts | undefined; pins?: CanonPins | undefined;
} = {}): RenderedTarget[] {
  const app = validateHfs(hfs, whole);
  const manifest = manifestOf(app, whole);
  const hasTemplate = (name: string): boolean => { try { return readTemplate(name) !== undefined; } catch { return false; } };
  // The root and each side the app declares (contexts/project/shape/missing-side.yaml): an undeclared side has no managed file.
  return [APP_SCOPE, ...declaredAppSides(app)].flatMap(scope => {
    const vars = variables(app, scope, presets, sonarKey, manifest, source, pins);
    const repo = scope === APP_SCOPE ? app : app.sides[scope as 'be' | 'fe'];
    const declaredTargets = targetsOf(scope, { manifest, hasTemplate, enabled: slot => declaredSlotEnabled(slot, repo), declares: side => (side === DESKTOP_SIDE ? app.desktop !== undefined : sideDeclared(app, side as ProjectSide)), needs: fact => factHolds(fact, source), feApps: app.sides.fe?.apps ?? [] });
    if (scope === APP_SCOPE && source?.badges) declaredTargets.push({ path: 'README.md', mode: 'block', markdown: true, template: 'app/readme-badges/README.md' });
    const targets = declaredTargets
      // The gallery serves on the base port + ruleParams.gallery.portOffset: an app that declares no local.basePort has no port to render.
      .filter(target => target.group !== 'gallery' || galleryPort(source?.stack?.basePort, galleryParams(manifest)) !== null);
    return [...(scope === APP_SCOPE ? packagesLintTargets(app, source) : []), ...targets.map((target): RenderedTarget => {
      const template = target.path === 'codecov.yml' && source?.quality?.codecov.enabled === false
        ? '{{header}}\n# Codecov is disabled in the manifest.\ncodecov:\n  require_ci_to_pass: false\n'
        : readTemplate(target.template);
      const body = trailingNewline(render(template, vars, readTemplate));
      const where = onSide(scope, target.path);
      if (target.mode === 'scripts') {
        const scripts = parseScripts(body);
        if (!scripts) throw new ManagedError('HFS_MANAGED_TEMPLATE_VARIABLE', `the rendered ${target.template} has no scripts object`);
        const content = scriptsText(scripts);
        return { path: where, scope, mode: 'scripts', content, hash: hashOf(content), scripts };
      }
      const markers = target.markdown ? { begin: README_BLOCK_BEGIN, end: README_BLOCK_END } : { begin: BLOCK_BEGIN, end: BLOCK_END };
      const spacing = target.markdown ? '\n' : '';
      const managed = target.mode === 'block' ? `${markers.begin}\n${spacing}${trailingNewline(body)}${spacing}${markers.end}\n` : body;
      return { path: where, scope, mode: target.mode, markdown: target.markdown, markers, content: managed, hash: hashOf(managed) };
    })];
  });
}

// The managed part of a file: all of it, all of it but the verb's section, the marked block, or the scripts block as text.
export function managedPart(mode: string, text: string, markers: Markers = { begin: BLOCK_BEGIN, end: BLOCK_END }): string | null {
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

/** Compare every rendered target with disk or the supplied Git index: [{ path, status: ok | missing | drift, difference? }]; `difference` is what an agent applies by hand. */
export function checkTargets(root: string, targets: readonly RenderedTarget[], index?: ManagedIndex): TargetCheck[] {
  return targets.map((target): TargetCheck => {
    const file = path.join(root, target.path);
    const raw = index ? index.get(target.path) : fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : undefined;
    if (raw === undefined) return { path: target.path, status: 'missing', difference: target.content };
    const text = lf(raw);
    const part = managedPart(target.mode, text, target.markers);
    if (part === null) return { path: target.path, status: 'missing', difference: target.content };
    if (hashOf(part) === target.hash) return { path: target.path, status: 'ok' };
    const startLine = target.mode === 'block' ? text.slice(0, text.indexOf(part)).split('\n').length : 1;
    return { path: target.path, status: 'drift', difference: differenceOf(target.path, part, target.content, startLine) };
  });
}

/** The hfs.json object of the app at `root` (validated), or a ManagedError. */
export function loadHfs(root: string, manifest: SlotManifest = loadSlotManifest()): Record<string, any> { // reason: hfs.json parsed from disk; validateHfs judges it below
  const file = path.join(root, 'hfs.json');
  if (!fs.existsSync(file)) throw new ManagedError('HFS_MANAGED_HFS_INVALID', `${file} does not exist; starci app check runs at the app root`);
  let hfs: Record<string, any>;
  try {
    hfs = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (error) {
    throw new ManagedError('HFS_MANAGED_HFS_INVALID', `${file} is not valid JSON: ${(error as Error).message}`);
  }
  validateHfs(hfs, manifest);
  return hfs;
}

/**
 * The source facts as they stand once the rendered back-end source files are on disk: a managed `.ts` target of the be side counts as a
 * file of the app (and reads as its render), so the CI shard count and the coverage scope that count or read the source name the same
 * files before and after the targets are written.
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
export async function renderRepo(root: string, { presets, parseYaml, index, manifest = loadSlotManifest() as SlotManifest, pins }: {
  presets?: Presets | undefined; parseYaml?: ParseYaml | undefined; index?: ManagedIndex | undefined; manifest?: SlotManifest; pins?: CanonPins | undefined;
} = {}): Promise<{ hfs: Record<string, any>; targets: RenderedTarget[] }> { // reason: hfs is the parsed hfs.json
  const hfs = loadHfs(root, manifest);
  const sonarKey = await readDeclaredSonarKey(root, { parseYaml, fail: (message: string) => { throw new ManagedError('HFS_MANAGED_SONAR_KEY', message); } });
  const installed = presets ?? await loadPresets(root);
  const source = appSource(root, { parseYaml, index });
  const settled = settleSource(source, renderTargets(hfs, installed, { sonarKey, manifest, source, pins }));
  return { hfs, targets: renderTargets(hfs, installed, { sonarKey, manifest, source: settled, pins }) };
}

/** The app-relative managed files of the other way to sign up: an app that keeps one is asked to delete it. */
export const signUpRetiredFiles = (app: Pick<ResolvedApp, 'sides'>, manifest: SlotManifest = loadSlotManifest()): string[] => manifest.slots.flatMap(slot => unusedBySignUp(slot, app)).map(file => onSide('be', file));

/** The managed files an app keeps only while a condition holds (a `managedWhen` slot): without it the check asks for their deletion, each with its reason. */
const STACK_DEPLOY_WORKFLOW = '.github/workflows/stack-deploy.yml';
const SWARM_RETIRED_REASON = 'no environment of .starcistacks/application-stacks.yaml runs docker-swarm, the one runtime stack-deploy.yml deploys (a k3s environment deploys through k3s-deploy.yml)';
const K3S_DEPLOY_WORKFLOW_PATH = '.github/workflows/k3s-deploy.yml';
const K3S_RETIRED_REASON = 'no k3s environment of .starcistacks/application-stacks.yaml declares deploy.auto, the one deploy k3s-deploy.yml runs (it is rolled by starci app stack deploy)';
/** The commit hook an app no longer has (contexts/lane/check/levels.yaml): the push and the lane gate judge what it judged. */
const COMMIT_HOOK = '.husky/pre-commit';
const COMMIT_HOOK_REASON = 'an app has no commit hook, the pre-push hook and the lane gate judge what it judged, with the records of the check cache';
const RETIRED_REASONS: Readonly<Record<string, string>> = { [STACK_DEPLOY_WORKFLOW]: SWARM_RETIRED_REASON, [K3S_DEPLOY_WORKFLOW_PATH]: K3S_RETIRED_REASON, [COMMIT_HOOK]: COMMIT_HOOK_REASON };
/** Why a retired managed file goes: the commit hook always, a conditional file when its `managedWhen` condition no longer holds. */
export const retiredReason = (file: string): string => RETIRED_REASONS[file] ?? K3S_RETIRED_REASON;

/**
 * The app-relative managed files that still exist under `root` and serve nothing: the commit hook, and a conditional file whose `managedWhen` condition
 * no longer holds; the check asks for their deletion. `swarm` false retires stack-deploy.yml, and `k3sCi` false retires k3s-deploy.yml.
 */
export function retiredFiles(root: string, { swarm = true, k3sCi = false, index }: { swarm?: boolean; k3sCi?: boolean; index?: ManagedIndex | undefined } = {}): string[] {
  const found: string[] = [];
  const walk = (rel: string): void => {
    if (index) {
      for (const file of index.files) if (file === rel || file.startsWith(rel + '/')) found.push(file);
      return;
    }
    const full = path.join(root, rel);
    const stat = fs.lstatSync(full, { throwIfNoEntry: false });
    if (!stat) return;
    if (stat.isDirectory()) for (const name of fs.readdirSync(full).sort(byCodeUnit)) walk(`${rel}/${name}`);
    else found.push(rel);
  };
  walk(COMMIT_HOOK);
  if (!swarm) walk(STACK_DEPLOY_WORKFLOW);
  if (!k3sCi) walk(K3S_DEPLOY_WORKFLOW_PATH);
  return found;
}
