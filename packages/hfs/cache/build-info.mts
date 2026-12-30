// build-info.mts - when a program's `.tsbuildinfo` may be handed back to `tsc`, and how a new checkout takes one over. TypeScript replays the diagnostics a build info
// holds for every file it does not judge again, and TypeScript 5.9 does not always see that it must: after a changed `module`, `moduleDetection`, `isolatedModules`
// or `isolatedDeclarations`, and after a file that declared something global stops doing so (`declare global` removed, a script turned module), it replays "no
// errors" where a run from nothing finds some (cache/check-cache-types-build-info.heavy.spec.mts plays each). So a build info is kept only while
//   - the program's effective settings are those it was made under (the resolved compiler options, the content of the TypeScript install and the files the program takes), and
//   - every file it names as affecting the global scope still has the content, and the `package.json` type, it had then.
// Anything that cannot be read discards it: a run from nothing is always right.
import { installedContent } from './package-content.mjs';
import { isEmptyInstall } from './packages-in.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import type * as TypeScript from 'typescript';
import { hashText } from './hash.mjs';
import { canonicalJson } from './jsonl.mjs';
import { slash } from '../runtime/scripts/lib/path-key.mjs';
import type { JsonValue } from './types.mjs';

/** What a program's settings come to: one digest, the files the program takes (absolute) and the TypeScript they were read with. */
export interface ProgramSettings {
  readonly digest: string;
  /** The parsed config before TypeScript expands it. An invalid config keeps its original text in the program key. */
  readonly configDigest?: string;
  /** Whether the compiler can consume this app-relative file as a source or config. Without proof keep every byte. */
  readonly needsContent?: (file: string, generated?: boolean) => boolean;
  readonly files: readonly string[];
  readonly typescript: typeof TypeScript;
}

/** How the program's folder resolves its compiler: its own TypeScript, else the one beside this package. */
function compilerFrom(folder: string): NodeJS.Require {
  const own = createRequire(path.join(folder, 'package.json'));
  try {
    own.resolve('typescript');
    return own;
  } catch {
    return createRequire(import.meta.url);
  }
}

/** The TypeScript the program's folder resolves, else the one beside this package. */
export function typescriptFrom(folder: string): typeof TypeScript {
  return compilerFrom(folder)('typescript') as typeof TypeScript;
}

const folded = (value: string): string => (process.platform === 'win32' ? value.toLowerCase() : value);

/** `value` with every path under the app written from `<app>`, so two checkouts of one commit say the same. */
function fromApp(value: unknown, appRoot: string): JsonValue {
  if (typeof value === 'string') {
    const text = slash(value);
    const root = slash(path.resolve(appRoot));
    return folded(text) === folded(root) || folded(text).startsWith(`${folded(root)}/`) ? `<app>${text.slice(root.length)}` : value;
  }
  if (Array.isArray(value)) return value.map((item) => fromApp(item, appRoot));
  if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, fromApp(item, appRoot)]));
  return (value ?? null) as JsonValue;
}

/**
 * The effective settings of the program of `tsconfig` (absolute): what `extends` resolves to, not the text of any file in the chain, so a raised shared config that
 * changes no setting changes nothing here. `tracked` says which of the program's files are the repository's (the untracked ones are in the program's key by hash).
 * Null when the config cannot be read.
 */
/**
 * Where the `node_modules` from the program's folder up to the app really are, each written from the app. A linked one is another folder of packages: tsc records
 * the files by where they are, so a build info must not pass between two installs, and the guard over the recorded global files would look at the other one. A folder that
 * holds no package is none (contexts/lane/cache/install-layout.yaml).
 */
function installsOf(app: string, folder: string): string[] {
  const found: string[] = [];
  const root = fs.realpathSync(app);
  for (let at = path.resolve(folder); ; at = path.dirname(at)) {
    const modules = path.join(at, 'node_modules');
    if (fs.existsSync(modules) && !isEmptyInstall(modules)) found.push(`${slash(path.relative(app, at))} ${slash(path.relative(root, fs.realpathSync(modules)))}`);
    if (at === app || path.dirname(at) === at) return found;
  }
}

/** Ignore comments and spacing, keeping every token in order, even a duplicate option the parsed object would hide. */
export function configTokens(ts: typeof TypeScript, text: string): string {
  const scanner = ts.createScanner(ts.ScriptTarget.Latest, true, ts.LanguageVariant.Standard, text);
  const tokens: string[] = [];
  while (scanner.scan() !== ts.SyntaxKind.EndOfFileToken) tokens.push(scanner.getTokenText());
  return hashText(JSON.stringify(tokens));
}

/** Resolve one program with its own compiler and retain the config tokens when the settings are valid. */
export function programSettings(appRoot: string, tsconfig: string, tracked: (file: string) => boolean): ProgramSettings | null {
  try {
    const ts = typescriptFrom(path.dirname(tsconfig));
    const text = ts.sys.readFile(slash(tsconfig));
    if (text === undefined) return null;
    const read = ts.parseConfigFileTextToJson(slash(tsconfig), text);
    if (read.error !== undefined) return null;
    const configDigest = configTokens(ts, text);
    const app = path.resolve(appRoot);
    const local = (name: string): string => folded(slash(path.relative(app, name)));
    const named = new Set([local(tsconfig)]);
    const host: TypeScript.ParseConfigHost = {
      ...ts.sys,
      readFile: (name) => { named.add(local(name)); return ts.sys.readFile(name); },
    };
    const parsed = ts.parseJsonConfigFileContent(read.config, host, path.dirname(tsconfig), undefined, tsconfig);
    const { configFilePath: _own, ...options } = parsed.options;
    for (const name of parsed.fileNames) named.add(local(name));
    // TypeScript resolves an arbitrary extension through its declaration (e.g. style.d.css.ts).
    // Keep every extension the installed compiler supports, every explicit input and every config read.
    const extensions = new Set<string>(Object.values(ts.Extension));
    const needsContent = (file: string, generated = false): boolean => {
      const extension = path.posix.extname(file).toLowerCase();
      if (named.has(folded(file))) return true;
      // Project dependency pins separately. A manifest imported as JSON still appears in --listFiles.
      if (!generated && path.posix.basename(file) === 'package.json') return false;
      if (!generated) return extension === '' || extensions.has(extension);
      // An excluded generated source can still be imported. The family records these from --listFiles.
      // Keep metadata the compiler reads without listing it, and fall back for aliased paths and unknown outputs.
      if (options.preserveSymlinks || extension === ts.Extension.Json || extension === ts.Extension.TsBuildInfo) return true;
      const marker = extension === '' && path.posix.basename(file).startsWith('.');
      return !marker && !extensions.has(extension);
    };
    const settings = {
      // The compiler by what its install holds: a number says neither that its code moved nor that it did not.
      typescript: installedContent(path.dirname(path.dirname(compilerFrom(path.dirname(tsconfig)).resolve('typescript')))) ?? 'unread',
      options: fromApp(options, app),
      references: fromApp((parsed.projectReferences ?? []).map((reference) => reference.path), app),
      files: parsed.fileNames.map((file) => slash(path.relative(app, file))).filter((file) => tracked(file)).sort(),
      modules: installsOf(app, path.dirname(tsconfig)),
      errors: parsed.errors.map((error) => error.code).sort((a, b) => a - b),
    };
    return {
      digest: hashText(canonicalJson(settings as unknown as JsonValue)),
      ...(parsed.errors.length === 0 ? { configDigest } : {}),
      ...(parsed.errors.length === 0 && !parsed.projectReferences?.length && extensions.size > 0 ? { needsContent } : {}),
      files: parsed.fileNames, typescript: ts,
    };
  } catch {
    return null;
  }
}

/** The part of a build info this reads. */
interface BuildInfoText {
  fileNames?: string[];
  fileInfos?: Array<string | { version?: string; affectsGlobalScope?: boolean }>;
  options?: unknown;
}

const readBuildInfo = (file: string): BuildInfoText | null => {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8')) as BuildInfoText;
    return Array.isArray(parsed.fileNames) && Array.isArray(parsed.fileInfos) && parsed.fileInfos.length <= parsed.fileNames.length ? parsed : null;
  } catch {
    return null;
  }
};

/** The `type` the nearest `package.json` above `file` declares: it decides whether a file of a `nodenext` program is a module, without its content changing. */
function packageType(file: string): string {
  for (let at = path.dirname(file); ; at = path.dirname(at)) {
    try {
      return String((JSON.parse(fs.readFileSync(path.join(at, 'package.json'), 'utf8')) as { type?: unknown }).type ?? '');
    } catch { /* none here, or unreadable: look higher */ }
    if (path.dirname(at) === at) return '';
  }
}

/** The files a build info names as affecting the global scope: path, the version recorded, and the package type now. Null when the build info cannot be read. */
function globalFiles(buildInfo: string): Array<{ file: string; version: string }> | null {
  const read = readBuildInfo(buildInfo);
  if (read === null) return null;
  const out: Array<{ file: string; version: string }> = [];
  for (const [at, info] of (read.fileInfos ?? []).entries()) {
    if (typeof info === 'string' || info.affectsGlobalScope !== true) continue;
    out.push({ file: path.resolve(path.dirname(buildInfo), (read.fileNames as string[])[at] as string), version: info.version ?? '' });
  }
  return out;
}

/** The file beside a build info that says what it was made under. */
export const guardPath = (buildInfo: string): string => `${buildInfo}.guard.json`;

interface Guard { readonly settings: string; readonly types: string }

/** The package types of the global files, in the build info's order, so two checkouts of one tree say the same. */
const typesOf = (files: ReadonlyArray<{ file: string }>): string => hashText(files.map(({ file }) => packageType(file)).join('|'));

/** Whether the build info beside its guard was made under `settings` and every file of the global scope is as it was. */
function usable(buildInfo: string, settings: ProgramSettings): boolean {
  let guard: Guard;
  try { guard = JSON.parse(fs.readFileSync(guardPath(buildInfo), 'utf8')) as Guard; } catch { return false; }
  if (guard.settings !== settings.digest) return false;
  const globals = globalFiles(buildInfo);
  if (globals === null) return false;
  const { sys } = settings.typescript;
  if (sys.createHash === undefined) return false;
  const hash = sys.createHash.bind(sys);
  for (const { file, version } of globals) {
    const text = sys.readFile(file);
    if (text === undefined || hash(text) !== version) return false;
  }
  return guard.types === typesOf(globals);
}

const remove = (buildInfo: string): void => {
  fs.rmSync(buildInfo, { force: true });
  fs.rmSync(guardPath(buildInfo), { force: true });
};

/**
 * Before a run: the build info stays only when it may be trusted, and its guard goes, so a run that does not finish leaves a build info nothing trusts.
 * `fresh` discards it whatever it says.
 */
export function prepareBuildInfo(buildInfo: string, settings: ProgramSettings | null, fresh: boolean): 'kept' | 'none' {
  const kept = !fresh && settings !== null && fs.existsSync(buildInfo) && usable(buildInfo, settings);
  if (!kept) remove(buildInfo);
  else fs.rmSync(guardPath(buildInfo), { force: true });
  return kept ? 'kept' : 'none';
}

/** After a run that completed: writes the guard of the build info the run left. */
export function sealBuildInfo(buildInfo: string, settings: ProgramSettings | null): void {
  const globals = settings === null ? null : globalFiles(buildInfo);
  if (settings === null || globals === null) return;
  fs.writeFileSync(guardPath(buildInfo), JSON.stringify({ settings: settings.digest, types: typesOf(globals) } satisfies Guard));
}

// ---- one build info for every checkout of the same content ------------------------------------------------------------------------------------------------

/** How many shared build infos one program name keeps on a machine. */
export const SHARED_KEPT = 16;

interface Shared { readonly root: string; readonly dir: string; readonly buildInfo: BuildInfoText; readonly guard: Guard }

const sharedPrefix = (program: string): string => `${program.replaceAll('/', '__')}.`;
const sharedFile = (folder: string, program: string, key: string): string => path.join(folder, `${sharedPrefix(program)}${key.slice(0, 32)}.json`);

/** Offers the sealed build info of a clean run to every checkout whose program has the same key. A disk error is no failure of the run. */
export function shareBuildInfo({ folder, program, key, buildInfo, appRoot }: { folder: string; program: string; key: string; buildInfo: string; appRoot: string }): void {
  try {
    const read = readBuildInfo(buildInfo);
    if (read === null) return;
    const guard = JSON.parse(fs.readFileSync(guardPath(buildInfo), 'utf8')) as Guard;
    const file = sharedFile(folder, program, key);
    fs.mkdirSync(folder, { recursive: true });
    const temp = `${file}.tmp-${String(process.pid)}`;
    fs.writeFileSync(temp, JSON.stringify({ root: path.resolve(appRoot), dir: path.dirname(path.resolve(buildInfo)), buildInfo: read, guard } satisfies Shared));
    fs.renameSync(temp, file);
    const held = fs.readdirSync(folder).filter((name) => name.startsWith(sharedPrefix(program)) && name.endsWith('.json'))
      .map((name) => ({ name, at: fs.statSync(path.join(folder, name)).mtimeMs })).sort((a, b) => b.at - a.at);
    for (const { name } of held.slice(SHARED_KEPT)) fs.rmSync(path.join(folder, name), { force: true });
  } catch { /* host state only */ }
}

/**
 * Gives a checkout with no build info of its own the one another checkout made for the same key, its paths moved to this checkout. `tsc` still compares the content of
 * every file it names, and `prepareBuildInfo` still judges it. A path left wrong makes `tsc` see a changed program and judge it again.
 */
export function adoptBuildInfo({ folder, program, key, buildInfo, appRoot }: { folder: string; program: string; key: string; buildInfo: string; appRoot: string }): boolean {
  if (fs.existsSync(buildInfo)) return false;
  try {
    const shared = JSON.parse(fs.readFileSync(sharedFile(folder, program, key), 'utf8')) as Shared;
    const to = path.resolve(appRoot);
    const from = slash(shared.root);
    const into = path.dirname(path.resolve(buildInfo));
    const moved = (value: string): string => {
      const absolute = slash(path.resolve(shared.dir, value));
      const there = folded(absolute).startsWith(`${folded(from)}/`) ? path.join(to, absolute.slice(from.length + 1)) : absolute;
      const relative = slash(path.relative(into, there));
      if (path.isAbsolute(relative)) return slash(there);
      return relative.startsWith('.') ? relative : `./${relative}`;
    };
    const paths = (value: unknown): unknown => {
      if (typeof value === 'string') return /^(?:\.{1,2}\/|\/|[a-z]:\/)/iu.test(value) ? moved(value) : value;
      if (Array.isArray(value)) return value.map(paths);
      if (typeof value === 'object' && value !== null) return Object.fromEntries(Object.entries(value).map(([name, item]) => [name, paths(item)]));
      return value;
    };
    const info: BuildInfoText = { ...shared.buildInfo, fileNames: (shared.buildInfo.fileNames ?? []).map((name) => (/^lib\..*\.d\.ts$/u.test(name) ? name : moved(name))), ...(shared.buildInfo.options === undefined ? {} : { options: paths(shared.buildInfo.options) }) };
    fs.mkdirSync(into, { recursive: true });
    fs.writeFileSync(buildInfo, JSON.stringify(info));
    fs.writeFileSync(guardPath(buildInfo), JSON.stringify(shared.guard));
    return true;
  } catch {
    remove(buildInfo);
    return false;
  }
}
