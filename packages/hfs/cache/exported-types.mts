// exported-types.mts - which files a selected type check judges besides the named ones: the dependants of a file whose exported types differ from its base,
// onward only while the exported types keep changing. A file's exported types are the declaration text the app's compiler emits for it, compared between the
// program as it stands and a program of the base contents. Whatever cannot be told counts as changed: the walk goes wider, never narrower.
import path from 'node:path';
import type * as TypeScript from 'typescript';

/** What the parent hands the compiler: the files to judge, those of them that differ from their base, and the base text (null: absent at base) of every file that differs. */
export interface Selection {
  readonly files: readonly string[];
  readonly changed?: readonly string[];
  /** Null: no base could be found, so every importer of a changed file counts, transitively. */
  readonly base?: Readonly<Record<string, string | null>> | null;
  /** Only name the dependants: another tool judges them. */
  readonly only?: 'dependants';
}

export interface Judged {
  readonly ts: typeof TypeScript;
  readonly program: TypeScript.Program;
  readonly parsed: TypeScript.ParsedCommandLine;
  readonly config: string;
  readonly key: (file: string) => string;
}

type Resolve = (specifier: string, from: string) => string | undefined;

/** The program of the base contents: unchanged files are the very source files of the current program. */
function baseProgram({ ts, program, parsed, config, key }: Judged, base: Readonly<Record<string, string | null>>): { program: TypeScript.Program; host: TypeScript.CompilerHost } {
  const overlay = new Map(Object.entries(base).map(([file, text]) => [key(file), text]));
  const host = ts.createCompilerHost(parsed.options);
  const { fileExists, readFile, getSourceFile, directoryExists } = host;
  const restored = Object.keys(base).filter(file => base[file] !== null && !ts.sys.fileExists(file));
  const folders = new Set<string>();
  for (const file of restored) for (let folder = path.dirname(file); folder !== path.dirname(folder); folder = path.dirname(folder)) folders.add(key(folder));
  host.fileExists = file => overlay.has(key(file)) ? overlay.get(key(file)) !== null : fileExists(file);
  host.readFile = file => overlay.has(key(file)) ? overlay.get(key(file)) ?? undefined : readFile(file);
  host.directoryExists = folder => folders.has(key(folder)) || (directoryExists?.(folder) ?? true);
  host.getSourceFile = (file, language, onError, fresh) => {
    if (!overlay.has(key(file))) {
      // A package installed twice is held as a redirect to one copy; TypeScript takes from a host only the file read at that path, which it keeps beside the redirect.
      const held = program.getSourceFile(file) as TypeScript.SourceFile & { redirectInfo?: { unredirected: TypeScript.SourceFile } } | undefined;
      return held?.redirectInfo?.unredirected ?? held ?? getSourceFile(file, language, onError, fresh);
    }
    const text = overlay.get(key(file));
    return text === null || text === undefined ? undefined : ts.createSourceFile(file, text, language);
  };
  const root = key(path.dirname(path.resolve(config))) + '/';
  const roots = [...parsed.fileNames.filter(file => overlay.get(key(file)) !== null),
    ...restored.filter(file => /\.[cm]?tsx?$/iu.test(file) && key(file).startsWith(root))];
  // The current program's module resolutions hold for the base only while both have the same files.
  const same = !restored.length && ![...overlay.values()].includes(null);
  return { host, program: ts.createProgram({ rootNames: roots, options: parsed.options, host,
    ...(same ? { oldProgram: program } : {}), ...(parsed.projectReferences ? { projectReferences: parsed.projectReferences } : {}) }) };
}

/** The app's own files of a program. */
function ownFiles({ program, key }: { program: TypeScript.Program; key: Judged['key'] }): Map<string, TypeScript.SourceFile> {
  return new Map(program.getSourceFiles()
    .filter(file => !program.isSourceFileDefaultLibrary(file) && !program.isSourceFileFromExternalLibrary(file))
    .map(file => [key(file.fileName), file]));
}

function resolver(ts: typeof TypeScript, options: TypeScript.CompilerOptions, host: TypeScript.ModuleResolutionHost): Resolve {
  const cache = ts.createModuleResolutionCache(process.cwd(), file => file, options);
  return (specifier, from) => ts.resolveModuleName(specifier, from, options, host, cache).resolvedModule?.resolvedFileName;
}

/** Every file the module specifiers, `import()` types and reference directives of `text` lead to. */
function references(ts: typeof TypeScript, text: string, from: string, resolve: Resolve, options: TypeScript.CompilerOptions): string[] {
  const found = ts.preProcessFile(text, true, true);
  const out: string[] = [];
  const add = (file: string | undefined): void => { if (file !== undefined) out.push(file); };
  for (const item of found.importedFiles) add(resolve(item.fileName, from));
  for (const item of found.referencedFiles) add(path.resolve(path.dirname(from), item.fileName));
  for (const item of found.typeReferenceDirectives) add(ts.resolveTypeReferenceDirective(item.fileName, from, options, ts.sys).resolvedTypeReferenceDirective?.resolvedFileName);
  return out;
}

function importers(judged: Judged, files: ReadonlyMap<string, TypeScript.SourceFile>, resolve: Resolve, into: Map<string, Set<string>>): void {
  const { ts, parsed, key } = judged;
  for (const [name, file] of files) for (const target of references(ts, file.text, file.fileName, resolve, parsed.options)) {
    const at = key(target);
    let known = into.get(at);
    if (!known) into.set(at, known = new Set());
    known.add(name);
  }
}

/** A file whose declarations reach files that never import it. */
function affectsGlobalScope(ts: typeof TypeScript, file: TypeScript.SourceFile): boolean {
  if (file.fileName.endsWith('.json')) return false;
  if (!ts.isExternalModule(file)) return true;
  return file.statements.some(item => ts.isNamespaceExportDeclaration(item)
    || (ts.isModuleDeclaration(item) && (ts.isStringLiteral(item.name) || (item.flags & ts.NodeFlags.GlobalAugmentation) !== 0)));
}

/** The exported types of `file` as text; undefined when they cannot be told. A declaration file and a JSON source are their own text. */
function declarationOf(ts: typeof TypeScript, program: TypeScript.Program, file: TypeScript.SourceFile): string | undefined {
  if (/\.json$|\.d(?:\.[^./]+)?\.[cm]?ts$/iu.test(file.fileName)) return file.text.replaceAll('\r', '');
  if (!ts.isExternalModule(file)) return undefined;
  let text: string | undefined;
  // The builder's own call: declarations only, forced, whatever `noEmit` and `declaration` say.
  const emit = program.emit as (...input: unknown[]) => TypeScript.EmitResult;
  const result = emit(file, (name: string, content: string) => { if (/\.d(?:\.[^./]+)?\.[cm]?ts$/iu.test(name)) text = content; }, undefined, true, undefined, true);
  return result.diagnostics.length ? undefined : text?.replaceAll('\r', '');
}

/**
 * The declaration of `file` told from `now` and from `before` alone, no program: the same text for both proves its exported types did not move, and that text
 * is answered. Null proves nothing (a script, a file that needs inference, a compiler without the call): the programs then decide.
 */
export function unmovedDeclaration(ts: typeof TypeScript, options: TypeScript.CompilerOptions, file: string, now: string, before: string): string | null {
  if (typeof ts.transpileDeclaration !== 'function' || !/\.[cm]?tsx?$/iu.test(file) || /\.d(?:\.[^./]+)?\.[cm]?ts$/iu.test(file)) return null;
  const emit = (text: string): string | null => {
    if (!ts.isExternalModule(ts.createSourceFile(file, text, ts.ScriptTarget.Latest))) return null;
    const out = ts.transpileDeclaration(text, { fileName: file, reportDiagnostics: true, compilerOptions: { ...options, isolatedDeclarations: true, declaration: true } });
    return out.diagnostics?.length ? null : out.outputText.replaceAll('\r', '');
  };
  const current = emit(now);
  return current !== null && current === emit(before) ? current : null;
}

/** The files to judge besides `selection.files`: the dependants the changed exported types reach, as the program names them. */
export function dependantsOf(judged: Judged, selection: Selection): string[] {
  const { ts, program, parsed, key } = judged;
  const seeds = (selection.changed ?? []).map(key);
  if (!seeds.length) return [];
  const current = ownFiles(judged);
  // A seed whose own two texts declare the same has not moved; no base program is built when every seed is such.
  const texts = new Map(Object.entries(selection.base ?? {}).map(([file, text]) => [key(file), text]));
  const unmoved = new Map<string, string>();
  for (const seed of seeds) {
    const file = current.get(seed), before = texts.get(seed);
    const declared = file && typeof before === 'string' ? unmovedDeclaration(ts, parsed.options, file.fileName, file.text, before) : null;
    if (declared !== null) unmoved.set(seed, declared);
  }
  const doubtful = seeds.filter(seed => !unmoved.has(seed));
  if (!doubtful.length) return [];
  const base = selection.base ? baseProgram(judged, selection.base) : undefined;
  const before = base ? ownFiles({ program: base.program, key }) : new Map<string, TypeScript.SourceFile>();
  const now = resolver(ts, parsed.options, ts.sys);
  const then = base ? resolver(ts, parsed.options, base.host) : now;
  const resolve: Resolve = (specifier, from) => now(specifier, from) ?? then(specifier, from);
  // Reading every import costs: only a change of exported types asks for it.
  let graph: Map<string, Set<string>> | undefined;
  const readers = (): Map<string, Set<string>> => {
    if (graph) return graph;
    graph = new Map<string, Set<string>>();
    importers(judged, current, now, graph);
    // Only the base knows who imported a file that is gone.
    if (base && seeds.some(seed => !current.has(seed))) importers(judged, before, then, graph);
    return graph;
  };

  const moved = new Set<string>();
  const reached = new Set<string>();
  const queue = doubtful.filter(seed => current.has(seed) || before.has(seed));
  // A declaration may name a file its source does not import: that file changing later has to bring the reader back.
  const namedBy = new Map<string, Set<string>>();
  const names = (name: string, text: string): string[] => {
    const named = references(ts, text, current.get(name)?.fileName ?? name, resolve, parsed.options).map(key);
    for (const target of named) {
      let known = namedBy.get(target);
      if (!known) namedBy.set(target, known = new Set());
      known.add(name);
    }
    return named;
  };
  // A seed proven unmoved by itself still moves when a file its declaration names does.
  for (const [seed, text] of unmoved) names(seed, text);
  const changed = (name: string): boolean => {
    const file = current.get(name), old = before.get(name);
    if (!base || !file || !old) return true;
    const text = declarationOf(ts, program, file);
    if (text === undefined || text !== declarationOf(ts, base.program, old)) return true;
    return names(name, text).some(target => moved.has(target));
  };
  for (let at = 0; at < queue.length; at += 1) {
    const name = queue[at] ?? '';
    if (moved.has(name) || !changed(name)) continue;
    moved.add(name);
    if (base && [current.get(name), before.get(name)].some(file => file && affectsGlobalScope(ts, file))) {
      for (const other of current.keys()) reached.add(other);
      break;
    }
    for (const reader of [...readers().get(name) ?? [], ...namedBy.get(name) ?? []]) {
      if (!current.has(reader)) continue;
      reached.add(reader);
      queue.push(reader);
    }
  }
  const named = new Set(selection.files.map(key));
  return [...reached].filter(name => !named.has(name)).map(name => path.resolve(current.get(name)?.fileName ?? name)).sort();
}
