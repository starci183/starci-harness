// built-packages.mts - the workspace packages a type program resolves through a build output (contexts/lane/cache/what-is-reused.yaml, the `prepare` step).
// A package that exports what it built (`exports`, `main`, `module` or `types` pointing into a folder git does not track, `dist/`) has no declarations in a fresh tree, so a
// program that imports it reports hundreds of unresolved imports that are no code defect. The `prepare` step (prepare.mts) therefore builds these packages first, each by the app's own `build`
// script of the package, dependencies first. A build is skipped while its stamp (the tracked sources of the package, those of the built packages it depends on and the
// lockfile) is unchanged and every output is present; the stamp is host state in the untracked tool cache and is never committed. A program's cache key reads the folders of
// the built packages it depends on, so a source change in one re-keys exactly the programs that read it (programsWithBuiltReads).
// A fresh worktree takes the outputs over from the machine store when everything the build reads is the same (built-store.mts). For a package built by one `tsc` that key is
// also its stamp, so a config outside the package rebuilds it.
import fs from 'node:fs';
import path from 'node:path';
import { workspaceOutputs } from '../runtime/scripts/lib/workspace-outputs.mjs';
import { runsManualGate } from '../runtime/scripts/hfs/architecture/automatic-gates.mjs';
import { childrenInTurn } from '../runtime/scripts/api/node/run-node.mjs';
import { installElsewhere } from './install-record.mjs';
import { buildIdentity, changedOutside, holdsNoOutput, installedState, keepBuild, packageSnapshot, takeBuild } from './built-store.mjs';
import { combineHashes } from './hash.mjs';
import type { MachineStore } from './machine-store.mjs';
import type { CommandRun } from './steps.mjs';
import type { CheckSession } from './types.mjs';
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

/**
 * The programs with the folders of the built packages they depend on added to what they read, so the key of a program that resolves a package through its build output
 * changes when that package's tracked sources do (the build output itself is untracked and no key part). A program keeps its first `reads` entry first.
 */
export function programsWithBuiltReads(programs: readonly TypesProgram[], built: readonly BuiltPackage[], root: string): TypesProgram[] {
  if (built.length === 0) return [...programs];
  return programs.map((program) => {
    const dir = path.posix.dirname(program.tsconfig);
    const extra = reachedBy(root, dir, built).map((pkg) => pkg.dir).filter((folder) => !(program.reads ?? [dir]).includes(folder));
    return extra.length === 0 ? program : { ...program, reads: [...(program.reads ?? [dir]), ...extra] };
  });
}

/** The programs that depend on a package of `names` (as `programsWithBuiltReads` reads them). */
export function programsDependingOn(programs: readonly TypesProgram[], built: readonly BuiltPackage[], names: ReadonlySet<string>, root: string): string[] {
  return programs.filter((program) => reachedBy(root, path.posix.dirname(program.tsconfig), built).some((pkg) => names.has(pkg.name))).map((program) => program.name);
}

/** What the builds of one prepare step came to. */
export interface PackageBuildResult {
  readonly built: readonly string[];
  readonly skipped: readonly string[];
  /** The packages whose build failed (or could not be run), with the last lines the build printed. */
  readonly failed: readonly { readonly pkg: BuiltPackage; readonly message: string }[];
}

const tailOf = (text: string): string => text.split('\n').map((line) => line.trim()).filter(Boolean).slice(-5).join(' | ').slice(0, 600);
const stampFile = (toolCacheDir: string, pkg: BuiltPackage): string => path.join(path.resolve(toolCacheDir), 'built-packages', `${pkg.name.replace(/^@/u, '').replaceAll('/', '__')}.json`);

function stampKey(session: CheckSession, pkg: BuiltPackage, built: readonly BuiltPackage[], keys: ReadonlyMap<string, string>, installed: string | null): string {
  // what npm says is installed, so a build made before `npm ci` is made again after it; the lockfile stands in only where npm left no record
  const parts: Record<string, string> = { '#installed': installed ?? `lock:${session.index.hashOf('package-lock.json') ?? 'none'}` };
  for (const file of session.index.paths) if (file.startsWith(`${pkg.dir}/`)) parts[`tracked:${file}`] = session.index.hashOf(file) ?? 'absent';
  for (const need of pkg.needs) parts[`need:${need}`] = keys.get(need) ?? built.find((other) => other.name === need)?.dir ?? 'none';
  return combineHashes(parts);
}

/**
 * Builds every built package in dependency order, each by `npm run build` in its own folder, as a step of the check's plan. A package whose
 * stamp is unchanged and whose outputs are all present is skipped; one whose dependency failed is not run (its failure would be the dependency's). A failed build stores no
 * stamp. Every package builds in turn: the step runs alone and a build is one `tsc`.
 */
export async function buildPackages(options: { readonly session: CheckSession; readonly repoRoot: string; readonly built: readonly BuiltPackage[]; readonly toolCacheDir: string; readonly env: NodeJS.ProcessEnv; readonly run: CommandRun; readonly store?: MachineStore | undefined; readonly fresh?: boolean | undefined }): Promise<PackageBuildResult> {
  const { session, repoRoot, built, toolCacheDir, env, run, store } = options;
  const keys = new Map<string, string>();
  const identities = new Map<string, string>();
  // on another tree's install (install-record.mts) what was built from cannot be told: no stamp is read or kept, and nothing is shared
  const elsewhere = installElsewhere(repoRoot) !== null;
  const done: string[] = [];
  const skipped: string[] = [];
  const failed: { pkg: BuiltPackage; message: string }[] = [];
  const failedNames = new Set<string>();
  const rawScripts = readJson(repoRoot, 'package.json')?.['scripts'];
  const scripts = rawScripts && typeof rawScripts === 'object' ? rawScripts as Json : {};
  const children = childrenInTurn();
  for (const pkg of built) {
    const identity = buildIdentity(session, repoRoot, pkg, identities, env);
    const key = identity?.tsc === true ? identity.key : stampKey(session, pkg, built, keys, installedState(repoRoot, null));
    keys.set(pkg.name, key);
    identities.set(pkg.name, identity?.key ?? key);
    const blocker = pkg.needs.find((need) => failedNames.has(need));
    if (blocker !== undefined) { failedNames.add(pkg.name); continue; }
    if (pkg.buildable && runsManualGate(['npm', '--prefix', pkg.dir, 'run', 'build'], scripts, repoRoot)) {
      failedNames.add(pkg.name);
      failed.push({ pkg, message: `HFS_E2E_IN_AUTOMATIC_GATE: ${pkg.dir}/package.json must keep manual suites out of workspace preparation. Check build, prebuild, postbuild and their script targets.` });
      continue;
    }
    const stamp = stampFile(toolCacheDir, pkg);
    let held: unknown;
    try { held = (JSON.parse(fs.readFileSync(stamp, 'utf8')) as Json)['key']; } catch { held = undefined; }
    const present = (): boolean => pkg.outputs.every((output) => fs.existsSync(path.join(repoRoot, output)));
    const stampIt = (): void => { if (elsewhere) return; fs.mkdirSync(path.dirname(stamp), { recursive: true }); fs.writeFileSync(stamp, `${JSON.stringify({ key })}\n`); };
    if (!elsewhere && held === key && present()) { skipped.push(pkg.name); continue; }
    if (identity !== null && store !== undefined && options.fresh !== true && takeBuild(store, identity.key, repoRoot, pkg) && present()) { stampIt(); skipped.push(pkg.name); continue; }
    if (!pkg.buildable) { failedNames.add(pkg.name); failed.push({ pkg, message: `${pkg.dir}/package.json exports a build output (${pkg.outputs.join(', ')}) but has no \`build\` script, so nothing can produce it` }); continue; }
    // What is stored is what one build wrote into a package that held no output; a tree-wide key also asks that it wrote nowhere else git sees.
    const keep = identity !== null && store !== undefined && holdsNoOutput(repoRoot, pkg) ? { before: packageSnapshot(repoRoot, pkg), outside: identity.tsc ? '' : changedOutside(repoRoot, pkg) } : null;
    const result = await children.of(() => run({ kind: 'build', label: `app check types build ${pkg.name}`, cwd: path.join(repoRoot, pkg.dir), argv: ['npm', 'run', 'build'], env }));
    if (result === undefined) { failedNames.add(pkg.name); continue; }
    const missing = pkg.outputs.filter((output) => !fs.existsSync(path.join(repoRoot, output)));
    if (result.status !== 0 || result.error !== undefined || missing.length > 0) {
      failedNames.add(pkg.name);
      const why = result.status !== 0 || result.error !== undefined ? `\`npm run build\` of ${pkg.name} failed (exit ${String(result.status)}): ${result.error?.message ?? tailOf(`${result.stdout}\n${result.stderr}`)}` : `\`npm run build\` of ${pkg.name} left ${missing.join(', ')} missing`;
      failed.push({ pkg, message: why });
      continue;
    }
    stampIt();
    done.push(pkg.name);
    if (keep !== null && (identity?.tsc === true || (keep.outside !== null && changedOutside(repoRoot, pkg) === keep.outside)) && buildIdentity(session, repoRoot, pkg, identities, env)?.key === identity?.key) keepBuild(store as MachineStore, identity?.key as string, repoRoot, pkg, keep.before);
  }
  children.end();
  return { built: done, skipped, failed };
}
