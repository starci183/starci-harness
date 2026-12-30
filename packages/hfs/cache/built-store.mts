// built-store.mts - the build outputs of workspace packages that another worktree of the same content takes over (contexts/lane/cache/machine-local.yaml). An entry of the
// machine store holds the files one build wrote into its package, under a key that holds everything the build read:
//   - a package built only by `tsc` commands (`tsc`, `tsc -p <config>`) whose config writes and includes inside the package: the files of its program, found the way the compiler
//     finds them (the config's files, then what they import, wherever in the app it lies), the config chain, every manifest and tsconfig of the app, and what npm says
//     it installed of the packages that program names and of what they depend on (installedState: never the lockfile, which says what an install should bring);
//   - any other build script reads what it likes, so its key holds every file of the app git tracks or would add, and everything npm says it installed.
// Neither holds a file git ignores outside the program, the environment beyond NODE_ENV, or anything fetched from the network. A build is kept only when its package held no
// output before it, so what is stored is what this build wrote.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type TypeScript from 'typescript';
import { git } from './git.mjs';
import { combineHashes, hashFile } from './hash.mjs';
import { referencesOf } from './import-graph.mjs';
import { packageOf } from './rule-digest.mjs';
import { installElsewhere } from './install-record.mjs';
import { installedEntries } from './installed-state.mjs';
import { installOf } from './package-closure.mjs';
import type { MachineStore } from './machine-store.mjs';
import { typescriptOf } from './app-typescript.mjs';
import { inCacheDir } from './content-index.mjs';
import type { BuiltPackage } from './built-packages.mjs';
import type { CheckSession } from './types.mjs';

export const BUILT_STORE = 'built';
const SINGLE_TSC = /^tsc(?:\s+(?:-p|--project)\s+[\w./-]+)?$/u;
type Ts = typeof TypeScript;

const posix = (file: string): string => file.split(path.sep).join('/');
const relativeIn = (root: string, absolute: string): string | null => {
  const relative = posix(path.relative(root, absolute));
  return relative === '' || relative.startsWith('../') || path.isAbsolute(relative) || relative.split('/').includes('node_modules') ? null : relative;
};
const under = (file: string, folder: string): boolean => file === folder || file.startsWith(`${folder}/`);
const hashNow = (session: CheckSession, root: string, file: string): string => session.index.hashOf(file) ?? hashFile(path.join(root, file)) ?? 'absent';
/** The folders a package's manifest points its outputs into (a file at the package's own root stands for itself). */
const outputFolders = (pkg: BuiltPackage): string[] => [...new Set(pkg.outputs.map((output) => (path.posix.dirname(output) === pkg.dir ? output : path.posix.dirname(output))))];

function compiler(root: string, pkg: BuiltPackage): Ts | null {
  const found = typescriptOf(root, pkg.dir);
  if (found !== null) return found;
  try { return createRequire(import.meta.url)('typescript') as Ts; } catch { return null; }
}

interface Installed { readonly version?: string; readonly integrity?: string; readonly link?: boolean; readonly resolved?: string; readonly dependencies?: Record<string, string>; readonly peerDependencies?: Record<string, string>; readonly optionalDependencies?: Record<string, string> }

/**
 * What npm says it installed under `root` (version and integrity of each place) of the packages `names` and of what they depend on; of every package when `names` is
 * null. Null when npm left no record: then nobody can tell what a build loads.
 */
export function installedState(root: string, names: Iterable<string> | null): string | null {
  const held = installedEntries(root) as Readonly<Record<string, Installed>> | undefined;
  if (held === undefined) return null;
  const places = new Map<string, string[]>();
  for (const place of Object.keys(held)) {
    const name = /(?:^|\/)node_modules\/((?:@[^/]+\/)?[^/]+)$/u.exec(place)?.[1];
    if (name !== undefined) places.set(name, [...(places.get(name) ?? []), place]);
  }
  const queue = [...(names ?? places.keys())];
  const seen = new Set<string>();
  const parts: Record<string, string> = {};
  for (let name = queue.pop(); name !== undefined; name = queue.pop()) {
    if (seen.has(name)) continue;
    seen.add(name);
    for (const place of places.get(name) ?? []) {
      const entry = held[place] as Installed;
      parts[place] = [entry.version, entry.integrity, entry.link === true ? entry.resolved : undefined].map((part) => part ?? '').join(' ');
      queue.push(...Object.keys({ ...entry.dependencies, ...entry.peerDependencies, ...entry.optionalDependencies }));
    }
  }
  return combineHashes(parts);
}

/** The files the program of `tsc` reads inside the app, the config chain among them, and the packages it names; null when the config cannot be read, or reaches out of the package with its includes or its outputs. */
function programFiles(root: string, pkg: BuiltPackage, script: string): { files: string[]; loads: Set<string> } | null {
  const ts = compiler(root, pkg);
  if (ts === null) return null;
  const folder = path.join(root, pkg.dir);
  const named = /(?:-p|--project)\s+(\S+)/u.exec(script)?.[1] ?? '.';
  let config = path.resolve(folder, named);
  if (fs.statSync(config, { throwIfNoEntry: false })?.isDirectory() === true) config = path.join(config, 'tsconfig.json');
  const chain = new Set<string>();
  const host: TypeScript.ParseConfigFileHost = {
    ...ts.sys,
    readFile: (file) => { chain.add(path.resolve(file)); return ts.sys.readFile(file); },
    onUnRecoverableConfigFileDiagnostic: () => undefined,
  };
  const parsed = ts.getParsedCommandLineOfConfigFile(config.split('\\').join('/'), {}, host);
  if (parsed === undefined || (parsed.projectReferences?.length ?? 0) > 0) return null;
  const inside = (file: string | undefined): boolean => file === undefined || !posix(path.relative(folder, file)).startsWith('..');
  const options = parsed.options;
  if (!Object.keys(parsed.wildcardDirectories ?? {}).every(inside) || ![options.outDir, options.declarationDir, options.tsBuildInfoFile, options.outFile].every(inside)) return null;
  const outputs = outputFolders(pkg);
  // the compiler itself, the ambient types it takes in unasked, and what its options bring without an import
  const loads = new Set<string>(['typescript', ...(options.types ?? []).map((name) => packageOf(name)), ...(options.jsx === undefined ? [] : [packageOf(options.jsxImportSource ?? 'react')]), ...(options.importHelpers === true ? ['tslib'] : [])]);
  for (const place of Object.keys(installedEntries(root) ?? {})) { const types = /(?:^|\/)node_modules\/(@types\/[^/]+)$/u.exec(place)?.[1]; if (types !== undefined) loads.add(types); }
  for (const file of chain) { const install = installOf(posix(path.relative(root, file))); if (install !== null) loads.add(packageOf(install.slice(install.lastIndexOf('node_modules/') + 'node_modules/'.length))); }
  const seen = new Set<string>();
  const queue = parsed.fileNames.map((file) => path.resolve(file)).filter((file) => !outputs.some((out) => under(posix(path.relative(root, file)), out)));
  for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
    if (seen.has(file)) continue;
    seen.add(file);
    const text = ts.sys.readFile(file);
    if (text === undefined || file.endsWith('.json')) continue;
    const { specifiers, paths } = referencesOf(ts, text);
    for (const specifier of specifiers) if (!/^[./]|^node:/u.test(specifier)) loads.add(packageOf(specifier));
    const found = [
      ...specifiers.map((specifier) => ts.resolveModuleName(specifier, file.split('\\').join('/'), options, ts.sys).resolvedModule?.resolvedFileName),
      ...paths.map((reference) => path.resolve(path.dirname(file), reference)),
    ];
    for (const next of found) if (next !== undefined && relativeIn(root, path.resolve(next)) !== null) queue.push(path.resolve(next));
  }
  return { files: [...seen, ...chain].flatMap((file) => relativeIn(root, file) ?? []), loads };
}

/** A command chain is narrow only when every invocation is a compiler with known inputs. */
function compilerInputs(root: string, pkg: BuiltPackage, script: string): ReturnType<typeof programFiles> {
  const files = new Set<string>();
  const loads = new Set<string>();
  for (const part of script.split('&&')) {
    const command = part.trim();
    if (!SINGLE_TSC.test(command)) return null;
    const program = programFiles(root, pkg, command);
    if (program === null) return null;
    for (const file of program.files) files.add(file);
    for (const name of program.loads) loads.add(name);
  }
  return { files: [...files], loads };
}

/** The files git tracks or would add: what a build of any kind can be said to have read. */
function treeFiles(root: string): string[] | null {
  const listed = git(root, ['ls-files', '-z', '--cached', '--others', '--exclude-standard']);
  return listed.ok ? listed.stdout.split('\0').filter((file) => file !== '' && !inCacheDir(file)) : null;
}

export interface BuildIdentity {
  /** The key of everything the build reads. */
  readonly key: string;
  /** Whether the build is only `tsc` commands with known inputs. */
  readonly tsc: boolean;
}

/** What the build of `pkg` is made from, or null when it cannot be told (then it is neither stored nor taken over). */
export function buildIdentity(session: CheckSession, root: string, pkg: BuiltPackage, needs: ReadonlyMap<string, string>, env: NodeJS.ProcessEnv): BuildIdentity | null {
  let scripts: Record<string, unknown> | undefined;
  try { scripts = (JSON.parse(fs.readFileSync(path.join(root, pkg.dir, 'package.json'), 'utf8')) as { scripts?: Record<string, unknown> }).scripts; } catch { return null; }
  const script = scripts?.['build'];
  if (typeof script !== 'string' || installElsewhere(root) !== null) return null;
  const program = scripts?.['prebuild'] || scripts?.['postbuild'] ? null : compilerInputs(root, pkg, script);
  const outputs = outputFolders(pkg);
  const files = program === null ? treeFiles(root) : [...program.files, ...session.index.paths.filter((file) => /(?:^|\/)(?:package|tsconfig[^/]*)\.json$/u.test(file))];
  const installed = installedState(root, program === null ? null : program.loads);
  if (files === null || installed === null) return null;
  const parts: Record<string, string> = {
    '#package': pkg.dir, '#script': script, '#kind': program === null ? 'tree' : 'tsc', '#node': process.versions.node.split('.')[0] ?? '', '#platform': `${process.platform}-${process.arch}`,
    '#env': env['NODE_ENV'] ?? '', '#installed': installed,
  };
  for (const need of pkg.needs) parts[`need:${need}`] = needs.get(need) ?? 'none';
  for (const file of files) if (!outputs.some((out) => under(file, out))) parts[`file:${file}`] = hashNow(session, root, file);
  return { key: combineHashes(parts), tsc: program !== null };
}

/** The files of the package's folder, each with its size and time, the installs left out. */
export function packageSnapshot(root: string, pkg: BuiltPackage): Map<string, string> {
  const found = new Map<string, string>();
  const walk = (at: string): void => {
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(root, at), { withFileTypes: true }); } catch { return; }
    for (const entry of entries) {
      const file = `${at}/${entry.name}`;
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') walk(file); }
      else if (entry.isFile()) { const stat = fs.statSync(path.join(root, file)); found.set(file, `${String(stat.size)}:${String(stat.mtimeMs)}`); }
    }
  };
  walk(pkg.dir);
  return found;
}

/** Whether the package holds none of its outputs, so whatever a build leaves is that build's own. */
export const holdsNoOutput = (root: string, pkg: BuiltPackage): boolean =>
  outputFolders(pkg).every((out) => !fs.existsSync(path.join(root, out))) && ![...packageSnapshot(root, pkg).keys()].some((file) => file.endsWith('.tsbuildinfo'));

/** What git says changed outside the package: a build that leaves it otherwise wrote where no entry holds it. */
export function changedOutside(root: string, pkg: BuiltPackage): string | null {
  const status = git(root, ['status', '--porcelain', '-z']);
  if (!status.ok) return null;
  return status.stdout.split('\0').filter((line) => line !== '' && !under(line.slice(3), pkg.dir) && !inCacheDir(line.slice(3))).join('\n');
}

/** Stores what the build of `pkg` wrote (the files new or changed since `before`) under `key`. */
export function keepBuild(store: MachineStore, key: string, root: string, pkg: BuiltPackage, before: ReadonlyMap<string, string>): void {
  const written = [...packageSnapshot(root, pkg)].filter(([file, stamp]) => before.get(file) !== stamp).map(([file]) => file);
  if (written.length === 0) return;
  const entry = path.join(store.folder(BUILT_STORE), key);
  const temp = `${entry}.tmp-${String(process.pid)}`;
  try {
    for (const file of written) {
      const to = path.join(temp, 'tree', file);
      fs.mkdirSync(path.dirname(to), { recursive: true });
      fs.copyFileSync(path.join(root, file), to);
    }
    fs.writeFileSync(path.join(temp, 'files.json'), `${JSON.stringify(written)}\n`);
    fs.rmSync(entry, { recursive: true, force: true });
    fs.renameSync(temp, entry);
    store.trim(BUILT_STORE);
  } catch { fs.rmSync(temp, { recursive: true, force: true }); }
}

/** Writes the outputs stored under `key` into the app; false when there are none, or they could not all be written. */
export function takeBuild(store: MachineStore, key: string, root: string, pkg: BuiltPackage): boolean {
  const entry = path.join(store.folder(BUILT_STORE), key);
  try {
    const files = JSON.parse(fs.readFileSync(path.join(entry, 'files.json'), 'utf8')) as string[];
    for (const file of files) {
      if (!under(file, pkg.dir)) return false;
      fs.mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
      fs.copyFileSync(path.join(entry, 'tree', file), path.join(root, file));
    }
    const now = new Date();
    fs.utimesSync(entry, now, now);
    return true;
  } catch {
    return false;
  }
}
