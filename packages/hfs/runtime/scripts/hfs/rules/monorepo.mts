// monorepo.mts - every product is a monorepo, even a single app: the app root holds one package.json and lockfile whose npm
// workspaces are the fe apps and packages (turbo runs their tasks), and the back end is a Nest monorepo of be/apps/<app>.
//   HFS_MONO_WORKSPACES          the root package.json: `workspaces` exactly fe/apps/* and fe/packages/* when the project declares fe (contexts/project/shape/project.yaml), then packages/* once the app tracks a root workspace package (slot app.packages), `packageManager` npm at an
//                                exact version, turbo a root devDependency (its version is the canon pin); turbo.json is app.task-graph
//   HFS_MONO_FE_WORKSPACE        every fe app's package.json is @<project>/<app>, private, with exactly the workspace scripts; every
//                                fe package's package.json is private with build and typecheck scripts and the workspace lint
//   HFS_MONO_NEST_PROJECTS       be/nest-cli.json is `monorepo: true`, its root an api app, and one project per declared be app
//   HFS_MONO_WORKSPACE_DEP       a package an fe workspace imports is declared in that workspace's package.json (a sibling workspace
//                                package at "*"); the root package.json never declares a workspace package
// The imports are read with TypeScript's own pre-processor (import, export-from, require and import() specifiers), and a
// workspace's path aliases come from its tsconfig.json as TypeScript resolves it: no specifier is matched by a regular expression.
import fs from 'node:fs';
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadTypescript } from '../../lib/package-at.mjs';
import { found, readJson, readText } from './read.mjs';
import { byCodeUnit } from '../../lib/list.mjs';
import type { Parsed, Repo, Ts } from './rule-types.mjs';
import { sideDeclared } from '../project-sides.mjs';
import { slash } from '../../lib/path-key.mjs';

const MONO_WORKSPACES = 'HFS_MONO_WORKSPACES';
const MONO_FE_WORKSPACE = 'HFS_MONO_FE_WORKSPACE';
const MONO_NEST_PROJECTS = 'HFS_MONO_NEST_PROJECTS';
const MONO_WORKSPACE_DEP = 'HFS_MONO_WORKSPACE_DEP';

/** The npm workspaces of every app, in this order. */
export const WORKSPACES = Object.freeze(['fe/apps/*', 'fe/packages/*']);
/** The workspace of the fe library packages (slot fe.package.*); the second entry of WORKSPACES. */
export const FE_PACKAGES_WORKSPACE = 'fe/packages/*';
/** The workspace of the app's own root packages (slot app.packages: packages/<name>), added after the fe ones once one is tracked. */
export const ROOT_PACKAGES_WORKSPACE = 'packages/*';
/**
 * The workspaces that hold libraries, built before the apps that import them (their exports are dist-only): the fe packages and the root packages. The
 * managed `build:modules` script and every CI step that builds the libraries derive their turbo filters from this list, so a workspace the app admits
 * is built; an fe app workspace is no library.
 */
export const LIBRARY_WORKSPACES: readonly string[] = Object.freeze([FE_PACKAGES_WORKSPACE, ROOT_PACKAGES_WORKSPACE]);

/** The workspaces the tracked tree `files` calls for: the fe ones when the project declares fe (`repo`, contexts/project/shape/project.yaml; both app sides when absent), then `packages/*` when a root package tracks its package.json. */
export const workspacesFor = (files: readonly string[], repo?: object): readonly string[] => {
  const fe = sideDeclared(repo, 'fe') ? WORKSPACES : [];
  return files.some((file) => /^packages\/[^/]+\/package\.json$/.test(file)) ? [...fe, ROOT_PACKAGES_WORKSPACE] : fe;
};
/** The scripts of every fe app workspace, exactly: turbo runs build, dev and typecheck; start serves a build. The lint is the root's (`starci app check --gate lint`), never a workspace script. */
export const FE_APP_SCRIPTS: Readonly<Record<string, string>> = Object.freeze({ build: 'next build', dev: 'next dev', start: 'next start', typecheck: 'tsc --noEmit' });
/** The scripts every fe package workspace has (its build and typecheck commands are its own); it has no lint script. */
const FE_PACKAGE_SCRIPTS = Object.freeze(['build', 'typecheck']);
/** The package manager every app root declares (turbo reads it to parse the lockfile); the starci app scaffold writes it. */
export const PACKAGE_MANAGER = 'npm@11.6.2';
/** The npm name of an fe app workspace. */
export const feAppPackageName = (project: Parsed, app: Parsed) => `@${project}/${app}`;

const MANIFEST = 'package.json';
const NEST_CLI = 'be/nest-cli.json';
const PACKAGE_MANAGER_FORM = /^npm@\d+\.\d+\.\d+$/;
/** The sections of a package.json that declare a dependency. */
export const DEP_SECTIONS = Object.freeze(['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies']);
const SOURCE = /\.(?:[cm]?[jt]sx?)$/;
const HERE = path.dirname(fileURLToPath(import.meta.url));

const declaredIn = (pkg: Parsed) => new Set(DEP_SECTIONS.flatMap((section) => Object.keys(pkg?.[section] ?? {})));
const sameList = (a: Parsed, b: Parsed) => Array.isArray(a) && a.length === b.length && a.every((item, i) => item === b[i]);

/** The workspace folders the tracked tree holds: fe/apps/<x> and fe/packages/<x> that track a package.json. */
function workspacesOf(files: string[]) {
  const folders = new Set();
  for (const file of files) {
    const parts = file.split('/');
    if (parts.length === 4 && parts[0] === 'fe' && (parts[1] === 'apps' || parts[1] === 'packages') && parts[3] === MANIFEST) folders.add(parts.slice(0, 3).join('/'));
  }
  return [...folders].sort(byCodeUnit);
}

/** `mono-workspaces`: the root package.json declares the workspaces, the package manager and turbo. */
function rootFindings(repoRoot: string, files: string[], repo: Repo) {
  const pkg = readJson(repoRoot, MANIFEST);
  if (!pkg) return [];
  const findings = [];
  const wanted = workspacesFor(files, repo);
  if (!sameList(pkg.workspaces, wanted)) findings.push(found(MONO_WORKSPACES, MANIFEST, `${MANIFEST} declares workspaces ${JSON.stringify(pkg.workspaces ?? null)}; every app is a monorepo whose npm workspaces are exactly ${JSON.stringify(wanted)} (each fe app and package has its own package.json when the project declares fe; be has none; ${ROOT_PACKAGES_WORKSPACE} is listed when the app tracks a root package).`, { workspaces: pkg.workspaces ?? null }));
  if (!PACKAGE_MANAGER_FORM.test(String(pkg.packageManager ?? ''))) findings.push(found(MONO_WORKSPACES, MANIFEST, `${MANIFEST} declares packageManager ${JSON.stringify(pkg.packageManager ?? null)}; turbo needs \`npm@<exact version>\` there.`, { packageManager: pkg.packageManager ?? null }));
  if (typeof pkg.devDependencies?.turbo !== 'string') findings.push(found(MONO_WORKSPACES, MANIFEST, `${MANIFEST} does not declare turbo in its devDependencies; the turbo task graph (turbo.json) runs build, dev and typecheck over the workspaces.`, { missing: 'turbo' }));
  return findings;
}

/** `mono-fe-workspace`: the manifest of each fe workspace. */
function appWorkspaceScriptFindings(file: string, project: Parsed, name: string, pkg: Parsed, scripts: Parsed) {
  const findings = [];
  const expected = feAppPackageName(project, name);
  if (pkg.name !== expected) findings.push(found(MONO_FE_WORKSPACE, file, `${file} is named ${JSON.stringify(pkg.name ?? null)}; the fe app ${name} is the workspace ${expected}.`, { expected }));
  const want = Object.keys(FE_APP_SCRIPTS).sort(byCodeUnit);
  const off = [...new Set([...want, ...Object.keys(scripts)])].sort(byCodeUnit).filter((key) => scripts[key] !== FE_APP_SCRIPTS[key]);
  if (off.length) findings.push(found(MONO_FE_WORKSPACE, file, `${file} has scripts ${JSON.stringify(scripts)}; an fe app workspace has exactly ${JSON.stringify(FE_APP_SCRIPTS)} (turbo runs build, dev and typecheck; the lint is the root's, \`starci app check --gate lint\`; differs at ${off.join(', ')}).`, { scripts: off }));
  return findings;
}

function packageWorkspaceScriptFindings(file: string, scripts: Parsed) {
  const findings = [];
  const missing = FE_PACKAGE_SCRIPTS.filter((key) => typeof scripts[key] !== 'string' || !scripts[key]);
  if (missing.length) findings.push(found(MONO_FE_WORKSPACE, file, `${file} has no ${missing.join(', ')} script; an fe package workspace builds and type-checks (turbo builds it before the apps that import it).`, { scripts: missing }));
  if (scripts.lint !== undefined) findings.push(found(MONO_FE_WORKSPACE, file, `${file} has a lint script; a workspace has none, the app is linted once from the root with \`starci app check --gate lint\`.`, { scripts: ['lint'] }));
  return findings;
}

function workspaceManifestFindings(repoRoot: string, project: Parsed, workspaces: Parsed) {
  const findings = [];
  for (const folder of workspaces) {
    const file = `${folder}/${MANIFEST}`;
    const pkg = readJson(repoRoot, file);
    if (!pkg) { findings.push(found(MONO_FE_WORKSPACE, file, `${file} is not readable JSON; an fe workspace has a package.json.`)); continue; }
    const name = folder.split('/')[2];
    if (pkg.private !== true) findings.push(found(MONO_FE_WORKSPACE, file, `${file} is not \`"private": true\`; a workspace of the app is never published.`));
    const scripts = pkg.scripts ?? {};
    if (folder.startsWith('fe/apps/')) findings.push(...appWorkspaceScriptFindings(file, project, name, pkg, scripts));
    else findings.push(...packageWorkspaceScriptFindings(file, scripts));
  }
  return findings;
}

const nestProjectShape = (project: Parsed) => JSON.stringify({ type: project.type, root: project.root, sourceRoot: project.sourceRoot });

/** One finding per declared project whose type, root or sourceRoot departs from the application layout. */
function nestProjectFindings(cli: Parsed, projects: Parsed, declared: Parsed) {
  const findings = [];
  for (const name of projects.filter((project: Parsed) => declared.includes(project))) {
    const project = cli.projects[name] ?? {};
    if (project.type !== 'application' || project.root !== `apps/${name}` || project.sourceRoot !== `apps/${name}/src`) findings.push(found(MONO_NEST_PROJECTS, NEST_CLI, `${NEST_CLI} project ${name} is ${nestProjectShape(project)}; it is {"type":"application","root":"apps/${name}","sourceRoot":"apps/${name}/src"}.`, { project: name }));
  }
  return findings;
}

/** The finding when the default project of nest-cli.json is no declared api or server app, or null. */
function nestRootFinding(cli: Parsed, beApps: Parsed) {
  const apis = beApps.filter((app: Parsed) => app.kind === 'api' || app.kind === 'server').map((app: Parsed) => app.name);
  const rootApp = /^apps\/([^/]+)$/.exec(String(cli.root ?? ''))?.[1];
  if (apis.includes(rootApp) && cli.sourceRoot === `apps/${rootApp}/src`) return null;
  return found(MONO_NEST_PROJECTS, NEST_CLI, `${NEST_CLI} has root ${JSON.stringify(cli.root ?? null)} and sourceRoot ${JSON.stringify(cli.sourceRoot ?? null)}; the default project is an api or server app (${apis.join(', ') || 'none declared'}): root apps/<api>, sourceRoot apps/<api>/src.`, { root: cli.root ?? null });
}

/** `mono-nest-projects`: be/nest-cli.json is the Nest monorepo of exactly the declared be apps. */
function nestFindings(repoRoot: string, files: string[], beApps: Parsed) {
  if (!files.includes(NEST_CLI)) return [];
  const cli = readJson(repoRoot, NEST_CLI);
  if (!cli) return [found(MONO_NEST_PROJECTS, NEST_CLI, `${NEST_CLI} is not readable JSON.`)];
  const findings = [];
  if (cli.monorepo !== true) findings.push(found(MONO_NEST_PROJECTS, NEST_CLI, `${NEST_CLI} is not \`"monorepo": true\`; the back end is a Nest monorepo of be/apps/<app>, even with one service.`));
  const declared = beApps.map((app: Parsed) => app.name).sort(byCodeUnit);
  const projects = Object.keys(cli.projects ?? {}).sort(byCodeUnit);
  if (!sameList(projects, declared)) findings.push(found(MONO_NEST_PROJECTS, NEST_CLI, `${NEST_CLI} has projects ${JSON.stringify(projects)}, but hfs.json declares the be apps ${JSON.stringify(declared)}; one project per declared app, no other.`, { projects, declared }));
  findings.push(...nestProjectFindings(cli, projects, declared));
  const rootFinding = nestRootFinding(cli, beApps);
  if (rootFinding) findings.push(rootFinding);
  return findings;
}

/** The TypeScript compiler of the app (else of the runtime), or null. */
const typescriptFor = (repoRoot: string) => loadTypescript(repoRoot, HERE);

/** The path-alias patterns of a workspace (its tsconfig.json as TypeScript resolves it, `extends` included): [{ prefix, exact }]. */
function aliasesOf(ts: Ts, dir: string) {
  const file = path.join(dir, 'tsconfig.json');
  if (!fs.existsSync(file)) return [];
  const read = ts.readConfigFile(slash(file), ts.sys.readFile);
  if (read.error) return [];
  const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dir);
  return Object.keys(parsed.options.paths ?? {}).map((key) => (key.endsWith('*') ? { prefix: key.slice(0, -1), exact: false } : { prefix: key, exact: true }));
}

/** The npm package a bare module specifier names (`next/link` is next, `@scope/name/sub` is @scope/name). */
export const packageOf = (specifier: string): string => {
  const parts = specifier.split('/');
  return specifier.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0] ?? '';
};

/** Records the first importing file of every package `file` imports without the workspace declaring it. */
function collectUndeclaredImports(ts: Ts, file: string, text: string, isAlias: Parsed, pkg: Parsed, declared: Parsed, missing: Parsed) {
  for (const { fileName: specifier } of ts.preProcessFile(text, true, true).importedFiles) {
    if (specifier.startsWith('.') || specifier.startsWith('/') || isBuiltin(specifier) || isAlias(specifier)) continue;
    const name = packageOf(specifier);
    if (declared.has(name) || name === pkg.name) continue;
    if (!missing.has(name)) missing.set(name, file);
  }
}

/** The first importing file of every undeclared package a workspace's sources import, by package name. */
function undeclaredImports(repoRoot: string, files: string[], folder: string, pkg: Parsed, declared: Parsed, ts: Ts) {
  const aliases = aliasesOf(ts, path.join(repoRoot, folder));
  const isAlias = (specifier: Parsed) => aliases.some((alias) => (alias.exact ? specifier === alias.prefix : specifier.startsWith(alias.prefix)));
  const missing = new Map();
  for (const file of files) {
    if (!file.startsWith(`${folder}/`) || !SOURCE.test(file) || file.endsWith('.d.ts')) continue;
    const text = readText(repoRoot, file);
    if (text !== null) collectUndeclaredImports(ts, file, text, isAlias, pkg, declared, missing);
  }
  return missing;
}

function workspaceMissingDependencies(repoRoot: string, files: string[], folder: string, names: Parsed, ts: Ts) {
  const manifest = `${folder}/${MANIFEST}`;
  const pkg = readJson(repoRoot, manifest);
  if (!pkg) return [];
  const missing = undeclaredImports(repoRoot, files, folder, pkg, declaredIn(pkg), ts);
  const findings = [...missing].sort(byCodeUnit).map(([name, file]) => {
    const declaration = names.get(name) ? `declare the workspace package ${name} as "*"` : `declare ${name} in the dependencies of ${manifest} (one version across the workspace, \`dep-version-skew\`)`;
    return found(MONO_WORKSPACE_DEP, manifest, `${file} imports ${name}, which ${manifest} does not declare; ${declaration}.`, { dependency: name, importedBy: file });
  });
  return [...findings, ...workspaceVersionFindings(manifest, pkg, names)];
}

/** Every declaration of a sibling workspace uses npm's local workspace version, in every dependency section. */
function workspaceVersionFindings(manifest: Parsed, pkg: Parsed, names: Parsed) {
  const findings = [];
  for (const section of DEP_SECTIONS) {
    for (const [name, version] of Object.entries<Parsed>(pkg[section] ?? {})) {
      if (!names.has(name) || name === pkg.name || version === '*') continue;
      findings.push(found(MONO_WORKSPACE_DEP, manifest, `${manifest} declares sibling workspace ${name} as ${JSON.stringify(version)} in ${section}; declare the workspace package as "*".`, { dependency: name, section, version }));
    }
  }
  return findings;
}

/** `mono-workspace-dep`: what each fe workspace imports, it declares; the root declares no workspace package. */
function workspaceDepFindings(repoRoot: string, files: string[], workspaces: Parsed) {
  const findings = [];
  const names = new Map(workspaces.map((folder: string) => [readJson(repoRoot, `${folder}/${MANIFEST}`)?.name, folder]).filter(([name]: Parsed) => typeof name === 'string'));
  const root = readJson(repoRoot, MANIFEST);
  for (const name of declaredIn(root)) if (names.has(name)) findings.push(found(MONO_WORKSPACE_DEP, MANIFEST, `${MANIFEST} declares the workspace package ${name} (${names.get(name)}); the root never depends on a workspace: the fe workspace that imports it declares it.`, { dependency: name }));
  if (!workspaces.length) return findings;
  const ts = typescriptFor(repoRoot);
  if (!ts) return [...findings, found(MONO_WORKSPACE_DEP, MANIFEST, 'the fe workspaces cannot be judged: no TypeScript resolves from the app; install the app\'s dependencies.', { missing: ['typescript'] })];
  for (const folder of workspaces) findings.push(...workspaceMissingDependencies(repoRoot, files, folder, names, ts));
  return findings;
}

/** The findings of the monorepo rules over the tracked paths `files` (app-relative) of the app at `repoRoot`. */
export function monorepoFindings({ repoRoot, files, repo }: { repoRoot: string; files: string[]; repo: Repo }) {
  if (!repo?.sides) return [];
  const workspaces = workspacesOf(files);
  const beApps = repo.sides.be.apps;
  return [
    ...rootFindings(repoRoot, files, repo),
    ...workspaceManifestFindings(repoRoot, repo.project, workspaces),
    ...(sideDeclared(repo, 'be') ? nestFindings(repoRoot, files, beApps) : []),
    ...workspaceDepFindings(repoRoot, files, workspaces),
  ];
}
