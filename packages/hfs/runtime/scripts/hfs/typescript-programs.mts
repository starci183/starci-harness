import { AsyncLocalStorage } from 'node:async_hooks';
import fs from 'node:fs';
import path from 'node:path';
import type * as TypeScript from 'typescript';
import { byCodeUnit } from '../lib/list.mjs';
import { withoutBuildArtifacts } from './program-artifacts.mjs';
import { slash } from '../lib/path-key.mjs';

// One TypeScript program per (compiler, root names, compiler options, project references) inside a program run, and
// one value per (kind, compiler, input) for what callers derive from those programs (the architecture context).
// A caller (canon-scan's architecture machine, a script checker) opens one run around its work and releases it after,
// so nothing built here outlives the run that built it. Outside a run every call
// builds afresh.
/** The caller's TypeScript compiler module. */
export type TsApi = typeof import('typescript');

const runs = new AsyncLocalStorage<Map<TsApi, Map<string, unknown>>>();

const libraries = new AsyncLocalStorage<Map<string, TypeScript.SourceFile>>();

/**
 * Keep the parsed files of the compiler's own library folder while `run` lasts, across every program run inside it, and nothing else: for a
 * process that judges many small apps one after another (the specs). The check of one app opens its program run alone and asks for no such thing.
 */
export function withKeptCompilerLibraries<T>(run: () => T): T {
  return libraries.getStore() ? run() : libraries.run(new Map<string, TypeScript.SourceFile>(), run);
}

/** Share compiler inputs only until this check finishes; nested callers join the same run. */
export function withTypeScriptProgramRun<T>(run: () => T): T {
  return runs.getStore() ? run() : runs.run(new Map<TsApi, Map<string, unknown>>(), run);
}


function keyOf(value: unknown): string | null {
  if (value === undefined) return 'u';
  if (value === null || typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') return JSON.stringify(value);
  if (Array.isArray(value)) {
    const items = value.map(keyOf);
    return items.includes(null) ? null : `[${items.join(',')}]`;
  }
  if (typeof value !== 'object' || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) return null;
  const entries: string[] = [];
  for (const name of Object.keys(value).sort(byCodeUnit)) {
    const item = keyOf((value as Record<string, unknown>)[name]);
    if (item === null) return null;
    entries.push(`${JSON.stringify(name)}:${item}`);
  }
  return `{${entries.join(',')}}`;
}

/**
 * build(), shared inside a program run by every caller that asks for the same kind, compiler and input. An input that
 * is not plain data (a function, a class instance) is never shared.
 */
export function sharedInProgramRun<T>(kind: string, ts: TsApi, input: unknown, build: () => T): T {
  const values = runs.getStore();
  const key = values ? keyOf(input) : null;
  if (key === null || !values) return build();
  let byKey = values.get(ts);
  if (!byKey) {
    byKey = new Map();
    values.set(ts, byKey);
  }
  const id = `${kind}\0${key}`;
  if (!byKey.has(id)) byKey.set(id, build());
  return byKey.get(id) as T;
}

/** ts.createProgram, shared inside a program run. */
export function createTypeScriptProgram(ts: TsApi, { rootNames, options, projectReferences }: { rootNames: readonly string[]; options: TypeScript.CompilerOptions; projectReferences?: readonly TypeScript.ProjectReference[] | undefined }): TypeScript.Program {
  return sharedInProgramRun('program', ts, { rootNames, options, projectReferences },
    () => ts.createProgram({ rootNames, options, projectReferences, host: sharedSourceHost(ts, options) } as TypeScript.CreateProgramOptions)); // exactOptionalPropertyTypes: the optional host and references are passed through as undefined, as before
}

function sharedSourceHost(ts: TsApi, options: TypeScript.CompilerOptions): TypeScript.CompilerHost | undefined {
  const kept = libraries.getStore();
  const inRun = runs.getStore() !== undefined;
  if (!inRun && !kept) return undefined;
  const host = ts.createCompilerHost(options);
  const readSource = host.getSourceFile;
  if (inRun) {
    const registry = sharedInProgramRun('documents', ts, null,
      () => ts.createDocumentRegistry(ts.sys.useCaseSensitiveFileNames, ts.sys.getCurrentDirectory()));
    // TypeScript's registry separates parse-affecting settings and Node module formats. Sharing syntax trees leaves
    // module resolution and symbol/type caches with each program, including projects with different path aliases.
    host.getSourceFile = (file, sourceOptions, onError, fresh) => {
      if (fresh) return readSource(file, sourceOptions, onError, fresh);
      let text: string | undefined;
      try { text = host.readFile(file); } catch (error) {
        onError?.(String((error as { message?: unknown }).message ?? error));
        text = '';
      }
      if (text === undefined) return undefined;
      return registry.acquireDocument(file, options, ts.ScriptSnapshot.fromString(text), '0', undefined, sourceOptions);
    };
  }
  if (kept) keepLibraries(ts, options, host, readSource, kept);
  return host;
}

/** A file of the compiler's library folder is parsed the first time a program asks for it and handed to every later one. */
function keepLibraries(ts: TsApi, options: TypeScript.CompilerOptions, host: TypeScript.CompilerHost, readSource: TypeScript.CompilerHost['getSourceFile'], kept: Map<string, TypeScript.SourceFile>): void {
  const folder = `${slash(path.dirname(ts.getDefaultLibFilePath(options)))}/`;
  const otherSource = host.getSourceFile;
  host.getSourceFile = (file, sourceOptions, onError, fresh) => {
    if (fresh || !slash(file).startsWith(folder)) return otherSource(file, sourceOptions, onError, fresh);
    const key = `${file}\0${JSON.stringify(sourceOptions)}`;
    const source = kept.get(key) ?? readSource(file, sourceOptions, onError);
    if (source) kept.set(key, source);
    return source;
  };
}

/** A tsconfig read by readTypeScriptProject: the parsed project, or null with the read error. */
export type ProjectRead =
  | { read: { config?: unknown; error: TypeScript.Diagnostic }; parsed: null }
  | { read: { config?: unknown; error?: undefined }; parsed: TypeScript.ParsedCommandLine };

/** Read and expand a tsconfig with the caller's TypeScript compiler, an optional tracked file reader and an optional test of which files it names are source. */
export function readTypeScriptProject(ts: TsApi, configFile: string, readFile: (file: string) => string | undefined = ts.sys.readFile, sourceOf: (folder: string, files: readonly string[]) => string[] = withoutBuildArtifacts): ProjectRead {
  const read = ts.readConfigFile(slash(configFile), readFile);
  if (read.error) return { read: read as typeof read & { error: TypeScript.Diagnostic }, parsed: null };
  const host = readFile === ts.sys.readFile ? ts.sys : { ...ts.sys, readFile };
  const parsed = ts.parseJsonConfigFileContent(read.config, host, path.dirname(configFile), undefined, configFile);
  // A build artifact the include globs reach (git ignores it, it is no generated code) is no root of the program: every checkout of one commit builds the same one.
  const fileNames = sourceOf(path.dirname(configFile), parsed.fileNames);
  return { read: read as typeof read & { error?: undefined }, parsed: fileNames.length === parsed.fileNames.length ? parsed : { ...parsed, fileNames } };
}

interface KeptProject { read: ProjectRead; marks: ReadonlyMap<string, string | undefined> }
const keptProjects = new WeakMap<TsApi, Map<string, KeptProject>>();

/** What changes when a file is edited, or when a folder gains, loses or renames an entry. */
function mark(file: string): string | undefined {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat && [stat.ino, stat.size, stat.mtimeNs].join('/');
}

/** Every folder an include of the config walks, and every folder of a file it names. */
function includeFolders(parsed: TypeScript.ParsedCommandLine, found: (folder: string) => void): void {
  for (const name of parsed.fileNames) found(path.dirname(path.resolve(name)));
  const walk = (folder: string): void => {
    found(folder);
    if (!fs.existsSync(folder)) return;
    for (const entry of fs.readdirSync(folder, { withFileTypes: true })) {
      if (entry.isDirectory() && entry.name !== 'node_modules' && entry.name !== '.git') walk(path.join(folder, entry.name));
    }
  };
  for (const [folder, flag] of Object.entries(parsed.wildcardDirectories ?? {})) {
    if (flag === 1) walk(path.resolve(folder));
    else found(path.resolve(folder));
  }
}

/**
 * `readTypeScriptProject` for a resident worker: the last answer while the config files it read and the folders it walked
 * are unchanged, so an edit of a source walks nothing.
 */
export function keptTypeScriptProject(ts: TsApi, configFile: string): ProjectRead {
  const kept = keptProjects.get(ts) ?? new Map<string, KeptProject>();
  keptProjects.set(ts, kept);
  const old = kept.get(configFile);
  if (old && [...old.marks].every(([file, known]) => mark(file) === known)) return old.read;
  const marks = new Map<string, string | undefined>();
  const stamp = (file: string): void => { if (!marks.has(file)) marks.set(file, mark(file)); };
  const reading = (): ProjectRead => readTypeScriptProject(ts, configFile, (file) => { stamp(path.resolve(file)); return ts.sys.readFile(file); });
  const first = reading();
  if (!first.parsed) return first;
  includeFolders(first.parsed, stamp);
  // A folder is marked before it is walked, and the config is read once more after the marks: the answer is kept only when
  // both readings agree, so a change made while reading is read again and a later one moves a mark.
  const read = reading();
  const answer = (of: ProjectRead): string => JSON.stringify(of.parsed && [of.parsed.options, of.parsed.fileNames]);
  if (answer(read) === answer(first)) kept.set(configFile, { read, marks });
  else kept.delete(configFile);
  return read;
}

/** Resolve a project reference with the compiler's API, including older compiler fallback. */
export function typeScriptProjectReferencePath(ts: TsApi, reference: TypeScript.ProjectReference): string {
  if (typeof ts.resolveProjectReferencePath === 'function') return ts.resolveProjectReferencePath(reference);
  return path.extname(reference.path) ? reference.path : path.join(reference.path, 'tsconfig.json');
}

/** Resolve an import using the selected project's compiler options. */
export function resolveTypeScriptModule(ts: TsApi, specifier: string, from: string, options: TypeScript.CompilerOptions, host?: TypeScript.ModuleResolutionHost, cache?: TypeScript.ModuleResolutionCache): string | undefined {
  const resolverHost = host === undefined ? ts.sys : host;
  return ts.resolveModuleName(specifier, from, options, resolverHost, cache).resolvedModule?.resolvedFileName;
}
