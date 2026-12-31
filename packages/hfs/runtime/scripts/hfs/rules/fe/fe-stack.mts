// fe-stack.mts - FE_STACK_FORBIDDEN: a front end depends only on the canonical library of each front-end concern
// (one front end for every app). packages/hfs/catalog/stack/fe.yaml, bundled by the build of @starci/hfs, lists, per concern, the canonical packages and the alternatives
// it `forbids`; a manifest that declares a forbidden package is a finding naming the concern and its canonical packages.
//   - the fe side: every package.json of the side (the apps' and the packages' manifests), every dependency section;
//   - a `forbiddenImports` library is declared and never imported by an app file: the tree rule of fe-owners.mts judges that import;
//   - the app root: the one package.json carries both sides, so a forbidden package there is a finding unless the back end owns it
//     (a key of the be `infraOwners` rule parameter with an owner, e.g. graphql-ws or moment for platform/realtime and
//     platform/clock): a back-end library is not a front-end dependency.
import fs from 'node:fs';
import { parseYaml } from '../../../../engine/yaml.mjs';
import { found, readJson } from '../read.mjs';
import { galleryParams } from '../../gallery/gallery.mjs';
import { DEPENDENCY_SECTIONS } from '../test/fe-no-tests.mjs';
import { globExpression } from '../../../lib/glob.mjs';
import type { Parsed, Repo } from '../rule-types.mjs';

export const FE_STACK_FORBIDDEN = 'FE_STACK_FORBIDDEN';
export const FE_STACK_UNLISTED = 'FE_STACK_UNLISTED';
export const FE_STACK_CORE_MISSING = 'FE_STACK_CORE_MISSING';
const CATALOG_FILE = new URL('../../../../knowledge/hfs/fe-stack.yaml', import.meta.url);
const PACKAGE_JSON = /(?:^|\/)package\.json$/;
const APP_ROOT_MANIFEST = 'package.json';

/** The manifest of the gallery site below the fe side: a side tool outside the workspaces, with its own managed package.json (slot fe.gallery), not a front end of the catalog. */
const gallerySiteManifest = (): string => `${galleryParams().site.replace(/^fe\//u, '')}/package.json`;

let catalogued: { forbidden: Parsed[]; imports: Parsed[]; built: Parsed[] } | null = null;

/** The name patterns of the three lists of the catalog with their concern and its canonical packages, read once. */
function stackPatterns() {
  if (catalogued) return catalogued;
  const catalog = parseYaml(fs.readFileSync(CATALOG_FILE, 'utf8'));
  if (catalog?.schema !== 'starci/fe-stack' || !Array.isArray(catalog.concerns)) throw new Error('knowledge/hfs/fe-stack.yaml is not a starci/fe-stack catalog');
  const of = (list: string) => catalog.concerns.flatMap((concern: Parsed) => (concern[list] ?? []).map((name: string) => ({ matches: globExpression(name), concern: concern.id, canonical: concern.packages ?? [] })));
  catalogued = { forbidden: of('forbids'), imports: of('forbiddenImports'), built: of('builtBy') };
  return catalogued;
}

/** A forbidden package or npm scope is judged before the closed dependency catalog. */
export function forbiddingPackage(name: string) {
  return stackPatterns().forbidden.find((entry: Parsed) => entry.matches.test(name));
}

/** The concern that lets a manifest declare `name` and no app file import it. */
export function forbiddingImport(name: string) {
  return stackPatterns().imports.find((entry: Parsed) => entry.matches.test(name));
}

/** The concern whose @starci package builds what the subpath `specifier` exports. */
export function buildingConcern(specifier: string) {
  return stackPatterns().built.find((entry: Parsed) => entry.matches.test(specifier));
}

/**
 * The packages the back end owns (be infraOwners with at least one owner): a root dependency of the back end.
 */
function backendOwned(manifest: Parsed) {
  const be = manifest?.ruleParams?.be;
  if (!be) return new Set();
  const owners = be.infraOwners ?? {};
  return new Set(Object.keys(owners).filter((name) => Array.isArray(owners[name]) && owners[name].length > 0));
}

function manifestFindings(repoRoot: string, rel: string, skip: Parsed) {
  const pkg = readJson(repoRoot, rel);
  if (!pkg || typeof pkg !== 'object') return [];
  const findings = [];
  for (const section of DEPENDENCY_SECTIONS) {
    for (const name of Object.keys(pkg[section] ?? {})) {
      const entry = forbiddingPackage(name);
      if (!entry || skip.has(name)) continue;
      const canonical = entry.canonical.length ? entry.canonical.join(', ') : 'the canonical library of the concern';
      findings.push(found(FE_STACK_FORBIDDEN, rel, `${rel} ${section} declares ${name}, which the front-end stack forbids for the ${entry.concern} concern of @starci/hfs; use ${canonical} and delete ${name}.`, { section, dependency: name, concern: entry.concern }));
    }
  }
  return findings;
}

/**
 * FE_STACK_FORBIDDEN over the tracked paths `files` of one scope: every package.json of the fe side, or the app root's one
 * package.json minus what the back end owns. A be side has no front-end manifest and answers [].
 */
export function feStackFindings({ repoRoot, files, repo, manifest }: { repoRoot: string; files: string[]; repo: Repo; manifest: Parsed }) {
  if (repo.profile === 'be') return [];
  const atRoot = repo.profile !== 'fe';
  const skip = atRoot ? backendOwned(manifest) : new Set();
  const manifests = files.filter((file: string) => !file.includes('node_modules/') && (atRoot ? file === APP_ROOT_MANIFEST : PACKAGE_JSON.test(file) && file !== gallerySiteManifest()));
  return manifests.flatMap((rel: string) => manifestFindings(repoRoot, rel, skip));
}

/** `fe-stack-unlisted` uses the same catalog as the scaffold, including tools installed once at the app root. */
export function stackCatalog() {
  const catalog = parseYaml(fs.readFileSync(CATALOG_FILE, 'utf8'));
  const allowed = new Set();
  const core = new Map();
  const companions = new Map<string, string>();
  for (const concern of catalog.concerns) {
    if (concern.id === 'data') {
      const canonical = concern.packages.find((name: string) => name.startsWith('@starci/'));
      if (canonical) for (const name of concern.packages) if (name !== canonical) companions.set(name, canonical);
    }
    const rootTool = ['codegen', 'lint'].includes(concern.id);
    for (const name of concern.packages ?? []) {
      allowed.add(name);
      if (concern.tier === 'core') core.set(name, { concern: concern.id, rootTool: rootTool || ['typescript', 'tailwindcss'].includes(name) });
    }
  }
  return { allowed, core, companions };
}

const dependenciesOf = (pkg: Parsed) => new Set(DEPENDENCY_SECTIONS.flatMap(section => Object.keys(pkg?.[section] ?? {})));

function extraPackages(declaration: Parsed) {
  const entries = declaration?.sides?.fe?.extraPackages ?? declaration?.extraPackages ?? declaration?.fe?.extraPackages ?? [];
  return new Set((Array.isArray(entries) ? entries : []).filter(entry => typeof entry?.name === 'string'
    && typeof entry.reason === 'string' && entry.reason.trim()).map(entry => entry.name));
}

function unlistedFindings(rel: string, pkg: Parsed, allowed: Parsed, extras: Parsed, workspaces: Parsed) {
  const findings = [];
  for (const section of DEPENDENCY_SECTIONS) for (const name of Object.keys(pkg?.[section] ?? {})) {
    if (allowed.has(name) || extras.has(name) || workspaces.has(name) || forbiddingPackage(name)) continue;
    findings.push(found(FE_STACK_UNLISTED, rel, `${rel} ${section} declares ${name}, absent from packages/hfs/catalog/stack/fe.yaml; add a canonical concern or declare sides.fe.extraPackages with its name and a nonempty reason in hfs.json`, { section, dependency: name }));
  }
  return findings;
}

/** Closed FE catalog and core presence over the front-end side (the mixed root also holds BE tools). */
export function feStackAllowlistFindings({ repoRoot, files, all = files, repo, inScope = () => true }: { repoRoot: string; files: string[]; all?: string[]; repo: Repo; inScope?: (file: string) => boolean }) {
  if (repo.profile !== 'fe' || repo.kind === 'runtime') return [];
  const declaration = readJson(repoRoot, '../hfs.json') ?? repo;
  const manifests = all.filter((file: string) => PACKAGE_JSON.test(file) && !file.includes('node_modules/') && file !== gallerySiteManifest());
  const packages = new Map(manifests.map((file: string) => [file, readJson(repoRoot, file)]));
  const workspaces = new Set([...packages].filter(([file]) => file.startsWith('packages/')).map(([, pkg]) => pkg?.name).filter(Boolean));
  const { allowed, core } = stackCatalog();
  const extras = extraPackages(declaration);
  const findings = [...packages].filter(([file]) => inScope(file)).flatMap(([file, pkg]) => unlistedFindings(file, pkg, allowed, extras, workspaces));
  const rootManifest = readJson(repoRoot, '../package.json');
  const rootTools = dependenciesOf(rootManifest);
  for (const app of repo.apps ?? []) {
    if (app.kind !== 'next' || app.name === 'landing') continue;
    const rel = `apps/${app.name}/package.json`;
    const installed = dependenciesOf(packages.get(rel));
    for (const [name, entry] of core) {
      if (installed.has(name) || (entry.rootTool && rootTools.has(name))) continue;
      findings.push(found(FE_STACK_CORE_MISSING, rel, `${rel} lacks core package ${name} for ${entry.concern} in packages/hfs/catalog/stack/fe.yaml; declare it ${entry.rootTool ? 'in the app root devDependencies or this workspace' : 'in this product workspace'}`, { dependency: name, concern: entry.concern }));
    }
  }
  return findings;
}

/** `next-intl` is a dependency of an fe workspace manifest (an fe app or a shared fe package); the workspace that imports it declares it. */
export function intlDependencyFindings({ repoRoot, files }: { repoRoot: string; files: string[] }) {
  const declares = (file: string) => dependenciesOf(readJson(repoRoot, file)).has('next-intl');
  const workspaces = files.filter((file: string) => /^fe\/(?:apps|packages)\/[^/]+\/package\.json$/.test(file));
  return workspaces.some(declares) ? [] : [found(FE_STACK_CORE_MISSING, 'package.json', 'no fe workspace depends on next-intl (an fe app or a shared fe package declares it); every fe app uses next-intl with the [locale] segment')];
}
