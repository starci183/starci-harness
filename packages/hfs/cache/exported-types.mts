// exported-types.mts - which files a selected type check judges besides the named ones: the dependants of a file whose exported types differ from its base,
// onward only while the exported types keep changing. A file's exported types are the declaration text the app's compiler emits for it, compared between the
// program as it stands and a program of the base contents. A file that only gained names (grownNames) reaches those who take one of them or take the module whole.
// Whatever cannot be told counts as changed: the walk goes wider, never narrower.
import path from 'node:path';
import type * as TypeScript from 'typescript';
import { EVERY_NAME, takenNames } from './module-names.mjs';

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

/** Every name in `source`. */
function identifiersOf(ts: typeof TypeScript, source: TypeScript.SourceFile): Set<string> {
  const names = new Set<string>();
  const visit = (node: TypeScript.Node): void => { if (ts.isIdentifier(node)) names.add(node.text); ts.forEachChild(node, visit); };
  visit(source);
  return names;
}

/** The names a statement of a declaration text binds, when it is a plain declaration; null for any other. */
function declaredNames(ts: typeof TypeScript, statement: TypeScript.Statement): string[] | null {
  if (ts.isVariableStatement(statement)) {
    const names = statement.declarationList.declarations.map(({ name }) => (ts.isIdentifier(name) ? name.text : null));
    return names.includes(null) ? null : names as string[];
  }
  const plain = ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isInterfaceDeclaration(statement) || ts.isTypeAliasDeclaration(statement) || ts.isEnumDeclaration(statement);
  if (!plain || statement.name === undefined || ts.getModifiers(statement)?.some(({ kind }) => kind === ts.SyntaxKind.DefaultKeyword) === true) return null;
  return [statement.name.text];
}

/** The parts of a declaration text: what each import binds, what each `export { }` list hands on, and every other statement with the comment before it. */
function partsOf(ts: typeof TypeScript, source: TypeScript.SourceFile): { imports: Map<string, string>; handed: Map<string, string>; rest: TypeScript.Statement[]; leads: string } {
  const imports = new Map<string, string>(), handed = new Map<string, string>(), rest: TypeScript.Statement[] = [];
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) && statement.importClause !== undefined) {
      const { name, namedBindings, isTypeOnly } = statement.importClause, from = `${statement.moduleSpecifier.getText(source)} ${statement.attributes?.getText(source) ?? ''} ${String(isTypeOnly)}`;
      if (name !== undefined) imports.set(name.text, `${from} default`);
      if (namedBindings !== undefined && ts.isNamespaceImport(namedBindings)) imports.set(namedBindings.name.text, `${from} *`);
      else for (const element of namedBindings?.elements ?? []) imports.set(element.name.text, `${from} ${element.getText(source)}`);
    } else if (ts.isExportDeclaration(statement) && statement.exportClause !== undefined && ts.isNamedExports(statement.exportClause)) {
      const said = source.text.slice(statement.getFullStart(), statement.getStart(source)).trim();
      for (const element of statement.exportClause.elements) handed.set(element.name.text, `${statement.moduleSpecifier?.getText(source) ?? ''} ${String(statement.isTypeOnly)} ${said} ${element.getFullText(source).trim()}`);
    } else rest.push(statement);
  }
  const leads = JSON.stringify([source.referencedFiles, source.typeReferenceDirectives, source.libReferenceDirectives].map((list) => list.map(({ fileName }) => fileName)));
  return { imports, handed, rest, leads };
}

/**
 * The names the declaration text `now` hands out beyond those of `before`, when that is all that differs: every statement, import and handed-on name of `before` stands as it
 * stood, and no name that is new here is one `before` mentions, which it would give another meaning. Null when anything else differs or cannot be told by name.
 */
export function grownNames(ts: typeof TypeScript, before: string, now: string): Set<string> | null {
  const [old, current] = [before, now].map((text) => ts.createSourceFile('declared.d.ts', text, ts.ScriptTarget.Latest, true)) as [TypeScript.SourceFile, TypeScript.SourceFile];
  const was = partsOf(ts, old), is = partsOf(ts, current), mentioned = identifiersOf(ts, old), names = new Set<string>();
  if (was.leads !== is.leads) return null;
  for (const [name, from] of was.imports) if (is.imports.get(name) !== from) return null;
  for (const name of is.imports.keys()) if (!was.imports.has(name) && mentioned.has(name)) return null;
  for (const [name, from] of was.handed) if (is.handed.get(name) !== from) return null;
  for (const name of is.handed.keys()) if (!was.handed.has(name)) { if (mentioned.has(name)) return null; names.add(name); }
  const said = (statement: TypeScript.Statement, source: TypeScript.SourceFile): string => statement.getFullText(source).trim();
  let at = 0;
  for (const statement of is.rest) {
    const next = was.rest[at];
    if (next !== undefined && said(next, old) === said(statement, current)) { at += 1; continue; }
    const added = declaredNames(ts, statement);
    if (added === null || added.some((name) => mentioned.has(name))) return null;
    for (const name of added) names.add(name);
  }
  return at === was.rest.length ? names : null;
}

/** What moved of the exported types of a file: these names it gained, or anything (`whole`). */
type Moved = ReadonlySet<string> | 'whole';

/**
 * What of `target`, which gained the names `gained`, reaches the readers of the text `source`: `whole` when it takes one of them or the module whole, the names it passes on by a
 * bare `export *`, undefined when it takes others only. A text that leads to `target` by no name of a module (a reference directive) counts as taking it whole.
 */
function takenOf(ts: typeof TypeScript, source: TypeScript.SourceFile, gained: ReadonlySet<string>, leads: (specifier: string) => boolean): Moved | undefined {
  let text = source.text, starred = false, led = false;
  for (const statement of source.statements) {
    if (!ts.isExportDeclaration(statement) || statement.exportClause !== undefined || statement.moduleSpecifier === undefined || !ts.isStringLiteral(statement.moduleSpecifier) || !leads(statement.moduleSpecifier.text)) continue;
    starred = true;
    text = text.slice(0, statement.getStart(source)) + ' '.repeat(statement.end - statement.getStart(source)) + text.slice(statement.end);
  }
  const rest = starred ? ts.createSourceFile(source.fileName, text, source.languageVersion, true) : source;
  for (const [specifier, names] of takenNames(ts, rest, ts.preProcessFile(text, true, true).importedFiles)) {
    if (!leads(specifier)) continue;
    led = true;
    if (names.has(EVERY_NAME) || [...names].some((name) => gained.has(name))) return 'whole';
  }
  if (!led && !starred) return 'whole';
  // A star hands on every name but the default.
  const passed = new Set([...gained].filter((name) => name !== 'default'));
  return starred && passed.size > 0 ? passed : undefined;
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

  const moved = new Map<string, Moved>();
  const reached = new Set<string>();
  const queue = doubtful.filter(seed => current.has(seed) || before.has(seed));
  const leadsTo = (from: string, target: string) => (specifier: string): boolean => { const found = resolve(specifier, from); return found !== undefined && key(found) === target; };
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
  const declarations = new Map<string, { source: TypeScript.SourceFile; named: string[]; gained: Moved }>();
  for (const [seed, text] of unmoved) names(seed, text);
  /** What of the declaration of `name` itself differs from the base; undefined when it cannot be told. */
  const declared = (name: string, file: TypeScript.SourceFile, old: TypeScript.SourceFile): { source: TypeScript.SourceFile; named: string[]; gained: Moved } | undefined => {
    const known = declarations.get(name);
    if (known || !base) return known;
    const text = declarationOf(ts, program, file), was = declarationOf(ts, base.program, old);
    if (text === undefined || was === undefined) return undefined;
    let gained: Moved = new Set<string>();
    if (text !== was) {
      const grown = /\.d(?:\.[^./]+)?\.[cm]?ts$|\.json$/iu.test(file.fileName) ? null : grownNames(ts, was, text);
      // A module the base program does not hold may speak to every file.
      const earlier = new Set(references(ts, old.text, old.fileName, resolve, parsed.options).map(key));
      const held = references(ts, file.text, file.fileName, resolve, parsed.options).every(target => earlier.has(key(target)) || base.program.getSourceFile(target) !== undefined);
      gained = grown !== null && held ? grown : 'whole';
    }
    const answer = { source: ts.createSourceFile(file.fileName, text, ts.ScriptTarget.Latest, true), named: names(name, text), gained };
    declarations.set(name, answer);
    return answer;
  };
  const changed = (name: string): Moved => {
    const file = current.get(name), old = before.get(name);
    if (!base || !file || !old) return 'whole';
    const own = declared(name, file, old);
    if (own === undefined || own.gained === 'whole') return 'whole';
    const gained = new Set(own.gained);
    for (const target of new Set(own.named)) {
      const there = moved.get(target);
      if (there === undefined) continue;
      const taken = there === 'whole' ? there : takenOf(ts, own.source, there, leadsTo(file.fileName, target));
      if (taken === 'whole') return taken;
      for (const one of taken ?? []) gained.add(one);
    }
    return gained;
  };
  for (let at = 0; at < queue.length; at += 1) {
    const name = queue[at] ?? '', known = moved.get(name);
    if (known === 'whole') continue;
    const now = changed(name);
    if (now !== 'whole' && [...now].every(one => known?.has(one) === true)) continue;
    moved.set(name, now);
    if (base && [current.get(name), before.get(name)].some(file => file && affectsGlobalScope(ts, file))) {
      for (const other of current.keys()) reached.add(other);
      break;
    }
    for (const reader of new Set([...readers().get(name) ?? [], ...namedBy.get(name) ?? []])) {
      const file = current.get(reader);
      if (!file) continue;
      if (now !== 'whole') {
        const said = namedBy.get(name)?.has(reader) ? declarations.get(reader)?.source ?? file : undefined;
        const asking = [...(readers().get(name)?.has(reader) ? [file] : []), ...(said ? [said] : [])];
        if (!asking.some(source => takenOf(ts, source, now, leadsTo(file.fileName, name)) !== undefined)) continue;
      }
      reached.add(reader);
      queue.push(reader);
    }
  }
  const named = new Set(selection.files.map(key));
  return [...reached].filter(name => !named.has(name)).map(name => path.resolve(current.get(name)?.fileName ?? name)).sort();
}
