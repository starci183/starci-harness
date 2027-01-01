// built-packages.mts - the workspace packages a type program resolves through a build output (contexts/work/lane.md, the `prepare` step).
// A package that exports what it built (`exports`, `main`, `module` or `types` pointing into a folder git does not track, `dist/`) has no declarations in a fresh tree, so a
// program that imports it reports hundreds of unresolved imports that are no code defect. The `prepare` step (prepare.mts) therefore builds these packages first, each by the app's own `build`
// script of the package, on every run that reads them: a package starts once those it depends on are built, side by side with the others.
import fs from 'node:fs';
import path from 'node:path';
import { workspaceOutputs } from '../runtime/scripts/lib/workspace-outputs.mjs';
import { runsManualGate } from '../runtime/scripts/hfs/architecture/automatic-gates.mjs';
import { allChildren, childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import type { CommandRun } from './steps.mjs';
import type { TypesProgram } from './types-family.mjs';

/** The failure code of a package build that fails. */
export const TYPES_PACKAGE_BUILD_FAILED = 'TYPES_PACKAGE_BUILD_FAILED';

/** One workspace package that exports a build output. */
export interface BuiltPackage {
  readonly name: string;
  /** App-relative posix folder. */
  readonly dir: string;
  /** The output paths its manifest points at, app-relative posix; a pattern target (`./dist/*`) stands for its folder prefix. */
  readonly outputs: readonly string[];
  /** The names of the other built packages it declares as dependencies. */
  readonly needs: readonly string[];
  /** Whether the manifest has a `build` script (without one the package cannot be built here). */
  readonly buildable: boolean;
}

type Json = Record<string, unknown>;

const DEPENDENCY_FIELDS = ['dependencies', 'devDependencies', 'peerDependencies', 'optionalDependencies'] as const;

function readJson(root: string, file: string): Json | undefined {
  try {
    const parsed: unknown = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
    return parsed !== null && typeof parsed === 'object' && !Array.isArray(parsed) ? (parsed as Json) : undefined;
  } catch {
    return undefined;
  }
}

/** The folders the root manifest's `workspaces` name, as the package folders among `tracked` (a package is a tracked `<folder>/package.json`). Only `*` and `**` globs are read. */
export function workspaceDirs(rootManifest: Json | undefined, tracked: readonly string[]): string[] {
  const field = rootManifest?.['workspaces'];
  const globs = Array.isArray(field) ? field : (field !== null && typeof field === 'object' && Array.isArray((field as Json)['packages']) ? ((field as Json)['packages'] as unknown[]) : []);
  const toRegex = (glob: string): RegExp => new RegExp(`^${glob.replace(/^\.\//u, '').replace(/\/$/u, '').split('/').map((part) => (part === '**' ? '.*' : part.replace(/[.+^${}()|[\]\\]/gu, '\\$&').replaceAll('*', '[^/]+'))).join('/')}$`, 'u');
  const include = globs.filter((glob): glob is string => typeof glob === 'string' && !glob.startsWith('!')).map(toRegex);
  const exclude = globs.filter((glob): glob is string => typeof glob === 'string' && glob.startsWith('!')).map((glob) => toRegex(glob.slice(1)));
  const dirs = tracked.filter((file) => file.endsWith('/package.json') && !file.includes('node_modules/')).map((file) => file.slice(0, -'/package.json'.length));
  return dirs.filter((dir) => include.some((pattern) => pattern.test(dir)) && !exclude.some((pattern) => pattern.test(dir))).sort();
}

/**
 * The workspace packages of the app whose manifest points into a build output: a target that is no tracked file (nor a folder holding tracked files). Sorted so a package
 * comes after the built packages it depends on.
 */
export function builtPackagesOf(root: string, tracked: readonly string[]): BuiltPackage[] {
  const trackedSet = new Set(tracked);
  const found: Omit<BuiltPackage, 'needs'>[] = [];
  const manifests = new Map<string, Json>();
  for (const dir of workspaceDirs(readJson(root, 'package.json'), tracked)) {
    const manifest = readJson(root, `${dir}/package.json`);
    if (manifest === undefined || typeof manifest['name'] !== 'string') continue;
    const outputs = workspaceOutputs(manifest, dir, tracked, trackedSet);
    if (outputs.length === 0) continue;
    const scripts = manifest['scripts'];
    manifests.set(manifest['name'], manifest);
    found.push({ name: manifest['name'], dir, outputs, buildable: scripts !== null && typeof scripts === 'object' && typeof (scripts as Json)['build'] === 'string' });
  }
  const names = new Set(found.map((pkg) => pkg.name));
  const withNeeds: BuiltPackage[] = found.map((pkg) => ({ ...pkg, needs: DEPENDENCY_FIELDS.flatMap((field) => Object.keys((manifests.get(pkg.name)?.[field] ?? {}) as Json)).filter((name) => names.has(name) && name !== pkg.name) }));
  // Dependencies first (a cycle keeps the order of the folders).
  const ordered: BuiltPackage[] = [];
  const visit = (pkg: BuiltPackage, trail: ReadonlySet<string>): void => {
    if (ordered.includes(pkg) || trail.has(pkg.name)) return;
    for (const need of pkg.needs) { const next = withNeeds.find((other) => other.name === need); if (next !== undefined) visit(next, new Set([...trail, pkg.name])); }
    ordered.push(pkg);
  };
  for (const pkg of withNeeds) visit(pkg, new Set());
  return ordered;
}

/** The built packages `dir`'s own manifest depends on, with the built packages those need in turn. */
function reachedBy(root: string, dir: string, built: readonly BuiltPackage[]): BuiltPackage[] {
  const manifest = readJson(root, `${dir}/package.json`);
  const reached = new Map<string, BuiltPackage>();
  const add = (name: string): void => {
    const pkg = built.find((candidate) => candidate.name === name);
    if (pkg === undefined || reached.has(name)) return;
    reached.set(name, pkg);
    pkg.needs.forEach(add);
  };
  for (const field of DEPENDENCY_FIELDS) Object.keys((manifest?.[field] ?? {}) as Json).forEach(add);
  return [...reached.values()];
}

/** The folders of the workspaces the manifest of `dir` depends on, those they need in turn included: what a program of `dir` reads, by its source or by what it built. */
export function workspacesReadBy(root: string, tracked: readonly string[], dir: string): string[] {
  const dirs = new Map(workspaceDirs(readJson(root, 'package.json'), tracked).map((folder) => [readJson(root, `${folder}/package.json`)?.['name'], folder] as const));
  const reached = new Set<string>();
  const add = (folder: string): void => {
    const manifest = readJson(root, `${folder}/package.json`);
    for (const name of DEPENDENCY_FIELDS.flatMap((field) => Object.keys((manifest?.[field] ?? {}) as Json))) {
      const need = dirs.get(name);
      if (need === undefined || need === dir || reached.has(need)) continue;
      reached.add(need);
      add(need);
    }
  };
  add(dir);
  return [...reached];
}

/**
 * The packages of `built` a run over one side (`be`, `fe` or `packages`) reads. A package that lies in the folder of the other side is left out, unless a manifest outside that
 * folder needs it; one that lies in neither may be read by both and stays.
 */
export function builtPackagesOfSide(root: string, tracked: readonly string[], built: readonly BuiltPackage[], side: string): BuiltPackage[] {
  const others = ['be/', 'fe/'].filter((prefix) => prefix !== `${side}/`);
  const foreign = (at: string): boolean => others.some((prefix) => at.startsWith(prefix));
  const readers = ['.', ...workspaceDirs(readJson(root, 'package.json'), tracked).filter((dir) => !foreign(`${dir}/`)), ...(tracked.includes(`${side}/package.json`) ? [side] : [])];
  const needed = new Set(readers.flatMap((dir) => reachedBy(root, dir, built)).map((pkg) => pkg.name));
  return built.filter((pkg) => !foreign(`${pkg.dir}/`) || needed.has(pkg.name));
}

/** The programs that depend on a package of `names`. */
export function programsDependingOn(programs: readonly TypesProgram[], built: readonly BuiltPackage[], names: ReadonlySet<string>, root: string): string[] {
  return programs.filter((program) => reachedBy(root, path.posix.dirname(program.tsconfig), built).some((pkg) => names.has(pkg.name))).map((program) => program.name);
}

/** What the builds of one prepare step came to. */
export interface PackageBuildResult {
  readonly built: readonly string[];
  /** The packages whose build failed (or could not be run), with the last lines the build printed. */
  readonly failed: readonly { readonly pkg: BuiltPackage; readonly message: string }[];
}

/** npm closes a failed script with lines of its own, which say where it ran and not why. */
const NPM_CLOSING = /^npm (?:error|ERR!|warn|notice)/u;

/** The last lines a build printed: those of the build itself, and npm's only when there is nothing else. */
const tailOf = (text: string): string => {
  const lines = text.split('\n').map((line) => line.trim()).filter(Boolean);
  const own = lines.filter((line) => !NPM_CLOSING.test(line) && !line.startsWith('> '));
  return (own.length > 0 ? own : lines).slice(-5).join(' | ').slice(0, 600);
};

/**
 * Builds every built package by `npm run build` in its own folder, as steps of the check's plan: each once the packages it needs are built, side by side with the
 * others (the CLI's pool admits them by memory). One whose dependency failed is not run (its failure would be the dependency's). `built` holds dependencies first.
 */
export async function buildPackages({ repoRoot, built, env, run }: { readonly repoRoot: string; readonly built: readonly BuiltPackage[]; readonly env: NodeJS.ProcessEnv; readonly run: CommandRun }): Promise<PackageBuildResult> {
  const rawScripts = readJson(repoRoot, 'package.json')?.['scripts'];
  const scripts = rawScripts && typeof rawScripts === 'object' ? rawScripts as Json : {};
  const children = childrenInTurn();
  /** Null when the package was built, a message when it failed, undefined when it was not run or only measured. */
  const buildOne = async (pkg: BuiltPackage): Promise<string | null | undefined> => {
    if (pkg.buildable && runsManualGate(['npm', '--prefix', pkg.dir, 'run', 'build'], scripts, repoRoot)) return `HFS_E2E_IN_AUTOMATIC_GATE: ${pkg.dir}/package.json must keep manual suites out of workspace preparation. Check build, prebuild, postbuild and their script targets.`;
    if (!pkg.buildable) return `${pkg.dir}/package.json exports a build output (${pkg.outputs.join(', ')}) but has no \`build\` script, so nothing can produce it`;
    const result = await children.of(() => run({ kind: 'build', label: `app check types build ${pkg.name}`, cwd: path.join(repoRoot, pkg.dir), argv: ['npm', 'run', 'build'], env }));
    if (result === undefined) return undefined;
    if (result.status !== 0 || result.error !== undefined) return `\`npm run build\` of ${pkg.name} failed (exit ${String(result.status)}): ${result.error?.message ?? tailOf(`${result.stdout}\n${result.stderr}`)}`;
    const missing = pkg.outputs.filter((output) => !fs.existsSync(path.join(repoRoot, output)));
    return missing.length === 0 ? null : `\`npm run build\` of ${pkg.name} left ${missing.join(', ')} missing`;
  };
  const answers = new Map<string, Promise<string | null | undefined>>();
  for (const pkg of built) {
    // Those that stand before it alone: two packages that need each other keep the order of the list.
    const needs = pkg.needs.flatMap((need) => answers.get(need) ?? []);
    answers.set(pkg.name, Promise.all(needs).then((made) => (made.every((answer) => answer === null) ? buildOne(pkg) : undefined)));
  }
  const ended = await allChildren(built.map((pkg) => () => answers.get(pkg.name) as Promise<string | null | undefined>));
  children.end();
  return {
    built: built.filter((_, at) => ended[at] === null).map((pkg) => pkg.name),
    failed: built.flatMap((pkg, at) => { const message = ended[at]; return typeof message === 'string' ? [{ pkg, message }] : []; }),
  };
}
