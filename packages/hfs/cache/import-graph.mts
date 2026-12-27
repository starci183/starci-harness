// import-graph.mts - the resolved local import graph of one lint side, and the dirty set a change in it implies (contexts/lane/cache/edit-reach.yaml).
//
// A type-aware rule's result on a file depends on the files whose types it reads, so ESLint's own per-file cache cannot be trusted. The cache records
// for every file of a side its content hash and the local files it imports (TypeScript `preProcessFile` and `resolveModuleName` under the side's
// tsconfig: static, type-only and dynamic imports, re-exports, `require`, triple-slash references, JSON). The dirty set of a change is every changed,
// added or removed file and every file that reaches one through imports, in the new graph and in the recorded one. Everything here is pure over
// its inputs (the compiler, a file reader, the hashes), so a spec drives it with fixtures and the cache itself stays in lint-family.mts.
import path from 'node:path';
import type TypeScript from 'typescript';
import { DECLARATION, SCRIPT, TYPESCRIPT, declarationSurface } from '../runtime/scripts/lib/declaration-surface.mjs';
import { combineHashes, hashText } from './hash.mjs';
import { EVERY_NAME, NAME, takenNames } from './module-names.mjs';
import { slash } from '../runtime/scripts/lib/path-key.mjs';

type Ts = typeof TypeScript;

/** What a file says to those who import it: `api`, `open` and `refs` of `ImportNode`. */
export interface Surface { api: string | undefined; open: boolean; refs: string[] | undefined }

/**
 * One file of the graph: its content hash, the side-relative posix paths of the local files it imports, and whether it declares globals.
 *
 * `api` is the digest of the file's type surface, the text of TypeScript's isolated declaration emit (a source that is not TypeScript, or a
 * declaration file, stands for itself: its content hash). `open` says the surface is inferred: the emit reported a diagnostic (a type the compiler
 * has to infer from the bodies and the files they use), so it can change while the emit text does not. `refs` is the local files the emit names (a
 * type imported from them, a re-export): an explicit surface is its emit text plus the surfaces of those files, nothing else. An absent `api`,
 * `open` or `refs` (a record from before they existed) is read as "changed", "inferred" and "unknown". `packages` is the installed packages the file imports
 * (by the name of the module, whether anything is installed for it or not), whose types a type-aware rule reads too; absent on a record from before it existed, read as "unknown".
 * `hidden` is the private members its classes declare, which the emitted types leave without a type, `inside` the surface of the file with those types in it (a file that hides
 * nothing has none), and `named` the members it reads by a string (`box['go']`, the one way past `private`), ANY_NAME for a name that is no literal.
 */
export interface ImportNode { hash: string; imports: string[]; declaresGlobals: boolean; hidden?: string[] | undefined; inside?: Surface | undefined; named?: string[] | undefined; api?: string | undefined; open?: boolean | undefined; refs?: string[] | undefined; packages?: string[] | undefined }
/** The graph of a side: side-relative posix path to node. Leaves (a JSON file, a declaration file out of the lint scope) are nodes with no imports. */
export type ImportGraph = ReadonlyMap<string, ImportNode>;

/** What the graph builder reads of the world: the compiler of the app, file text and existence, and the content hash of a path. */
export interface GraphHost {
  ts: Ts;
  /** The absolute folder of the side. */
  sideRoot: string;
  /** The text of an absolute file, or null when it cannot be read. */
  readText: (file: string) => string | null;
  fileExists: (file: string) => boolean;
  directoryExists?: (directory: string) => boolean;
  /** The content hash of a side-relative path the graph reaches (the scope's files and any resolved leaf), or null when it is not a file. */
  hashOf: (relative: string) => string | null;
  /** The side-relative folder whose installs a side-relative file finds first, undefined when these are the side's own. */
  installsOf?: (relative: string) => string | undefined;
}

/** Stands in `named` for a member whose name only the types know. */
export const ANY_NAME = '*';

export const posix = (file: string): string => file.replace(/\\/g, '/').replace(/^\.\//, '');

/** The compiler options of the side's own tsconfig (the file the typed ESLint run reads), or the permissive defaults when the side holds none. */
export function compilerOptionsOf(ts: Ts, sideRoot: string, readText: (file: string) => string | null, fileExists: (file: string) => boolean): TypeScript.CompilerOptions {
  return projectOptions(readProject(ts, path.join(sideRoot, 'tsconfig.json'), readText, fileExists));
}

const projectOptions = (parsed: TypeScript.ParsedCommandLine | undefined): TypeScript.CompilerOptions =>
  parsed === undefined ? { allowJs: true, resolveJsonModule: true } : { ...parsed.options, resolveJsonModule: true };

function readProject(ts: Ts, configPath: string, readText: GraphHost['readText'], fileExists: GraphHost['fileExists']): TypeScript.ParsedCommandLine | undefined {
  if (!fileExists(configPath)) return undefined;
  const read = ts.readConfigFile(slash(configPath), (file) => readText(file) ?? undefined);
  if (read.error || read.config === undefined) return undefined;
  const host: TypeScript.ParseConfigHost = {
    useCaseSensitiveFileNames: true,
    readDirectory: () => [],
    fileExists,
    readFile: (file) => readText(file) ?? undefined,
  };
  return ts.parseJsonConfigFileContent(read.config, host, path.dirname(configPath), undefined, configPath);
}

/**
 * Whether a source file declares globals: a script (a file with no import or export that has statements), a `declare global` block, or a module
 * augmentation (`declare module 'x'` inside a module), or a module that names itself a global (`export as namespace X`). A change to such a file can alter the types of any file of the side.
 */
export function declaresGlobals(ts: Ts, fileName: string, text: string): boolean {
  const source = ts.createSourceFile(fileName, text, ts.ScriptTarget.Latest, false);
  let isModule = false;
  let declaring = false;
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement) || ts.isExportAssignment(statement)) isModule = true;
    else if (ts.isImportEqualsDeclaration(statement) && ts.isExternalModuleReference(statement.moduleReference)) isModule = true;
    else if (ts.canHaveModifiers(statement) && ts.getModifiers(statement)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword)) isModule = true;
    else if (ts.isNamespaceExportDeclaration(statement)) return true; // `export as namespace X`: a global for whoever imports nothing
    else if (ts.isModuleDeclaration(statement) && (statement.flags & ts.NodeFlags.GlobalAugmentation) !== 0) declaring = true;
    else if (ts.isModuleDeclaration(statement) && ts.isStringLiteral(statement.name)) declaring = true;
  }
  if (isModule) {
    // inside a module a `declare module 'x'` or `declare global` augments; a plain exported declaration does not
    return source.statements.some((statement) => ts.isModuleDeclaration(statement) && ((statement.flags & ts.NodeFlags.GlobalAugmentation) !== 0 || ts.isStringLiteral(statement.name)));
  }
  return declaring || source.statements.length > 0;
}

/**
 * The module specifiers and path references a file's text names: static, type-only and dynamic imports, re-exports, `require`, import types and
 * triple-slash paths. TypeScript's preprocessor finds most of them without a full parse; the syntax tree adds the forms it misses (a dynamic
 * import of a plain template literal, an `import('x').T` type), so the graph holds every edge the compiler's program would.
 */
export function referencesOf(ts: Ts, text: string): { specifiers: string[]; paths: string[]; hidden: string[]; named: string[]; /** By module, the names taken of it. */ taken: Map<string, Set<string>> } {
  const info = ts.preProcessFile(text, true, true);
  const found = new Set<string>([...info.importedFiles.map((imported) => imported.fileName), ...info.typeReferenceDirectives.map((directive) => directive.fileName)]);
  const source = ts.createSourceFile('references.ts', text, ts.ScriptTarget.Latest, false);
  const taken = takenNames(ts, source, [...info.importedFiles, ...info.typeReferenceDirectives.map((directive) => ({ ...directive, pos: -1 }))]);
  const hidden = new Set<string>(), named = new Set<string>();
  const literal = (node: TypeScript.Node | undefined): string | null => (node !== undefined && ts.isStringLiteralLike(node) ? node.text : null);
  const visit = (node: TypeScript.Node): void => {
    if (ts.isCallExpression(node) && (node.expression.kind === ts.SyntaxKind.ImportKeyword || (ts.isIdentifier(node.expression) && node.expression.text === 'require'))) {
      const name = literal(node.arguments[0]);
      if (name !== null) { found.add(name); taken.set(name, new Set([EVERY_NAME])); }
    } else if (ts.isImportTypeNode(node) && ts.isLiteralTypeNode(node.argument)) {
      const name = literal(node.argument.literal);
      if (name !== null) { found.add(name); taken.set(name, new Set([EVERY_NAME])); }
    } else if (ts.isElementAccessExpression(node)) {
      if (!ts.isNumericLiteral(node.argumentExpression) && !(ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'env')) named.add(literal(node.argumentExpression) ?? ANY_NAME);
    } else if ((ts.isClassElement(node) || ts.isParameter(node)) && node.name !== undefined && ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.PrivateKeyword) === true) {
      hidden.add(ts.isIdentifier(node.name) ? node.name.text : literal(node.name) ?? ANY_NAME);
    }
    ts.forEachChild(node, visit);
  };
  visit(source);
  // the forms only the syntax tree finds take the module whole
  for (const specifier of found) if (!taken.has(specifier)) taken.set(specifier, new Set([EVERY_NAME]));
  return { taken, specifiers: [...found], paths: info.referencedFiles.map((reference) => reference.fileName), hidden: [...hidden].sort(), named: [...named].sort() };
}

/** The posix path of an absolute file, relative to the side (`../packages/x.ts` for one beside it), or null for an installed package or another drive. */
function localPath(sideRoot: string, absolute: string): string | null {
  const relative = posix(path.relative(sideRoot, absolute));
  if (relative === '' || relative === '..' || path.isAbsolute(relative)) return null;
  return relative.split('/').includes('node_modules') ? null : relative;
}

/** The resolution cache of one compiler-options object: a side's thousands of files share the directory lookups of their (mostly package) imports. */
const resolutionCaches = new WeakMap<object, TypeScript.ModuleResolutionCache>();
const resolutionCacheOf = (ts: Ts, sideRoot: string, options: TypeScript.CompilerOptions): TypeScript.ModuleResolutionCache => {
  let cache = resolutionCaches.get(options);
  if (cache === undefined) {
    cache = ts.createModuleResolutionCache(sideRoot, (name) => name, options);
    resolutionCaches.set(options, cache);
  }
  return cache;
};

/** What a module name in `file` (side-relative) resolves to with the side's compiler options, undefined when to nothing. */
function resolvedModule(host: Omit<GraphHost, 'hashOf'>, options: TypeScript.CompilerOptions, file: string, specifier: string): TypeScript.ResolvedModuleFull | undefined {
  const { ts, sideRoot } = host;
  const moduleHost: TypeScript.ModuleResolutionHost = {
    fileExists: host.fileExists,
    readFile: (name) => host.readText(name) ?? undefined,
    directoryExists: host.directoryExists ?? (() => true),
    getCurrentDirectory: () => sideRoot,
  };
  return ts.resolveModuleName(specifier, path.join(sideRoot, file), options, moduleHost, resolutionCacheOf(ts, sideRoot, options)).resolvedModule;
}

/** The app's own file a module name in `file` stands for (both side-relative), or null: a package or nothing. */
export function localTarget(host: Omit<GraphHost, 'hashOf'>, options: TypeScript.CompilerOptions, file: string, specifier: string): string | null {
  const resolved = resolvedModule(host, options, file, specifier);
  return resolved === undefined || resolved.isExternalLibraryImport === true ? null : localPath(host.sideRoot, resolved.resolvedFileName);
}

/** The local files `file` (side-relative) imports, resolved with the side's compiler options, and the modules of packages it names, installed or not. */
export function resolveReferences(host: GraphHost, options: TypeScript.CompilerOptions, file: string, text: string): { imports: string[]; packages: string[]; hidden: string[]; named: string[] } {
  const { ts, sideRoot } = host;
  const absolute = path.join(sideRoot, file);
  const { specifiers, paths, hidden, named, taken } = referencesOf(ts, text);
  const found = new Set<string>();
  const packages = new Set<string>();
  // the compiler imports the JSX runtime by itself
  if (/x$/u.test(file) && (options.jsx === ts.JsxEmit.ReactJSX || options.jsx === ts.JsxEmit.ReactJSXDev)) packages.add(`${options.jsxImportSource ?? 'react'}/jsx-runtime`);
  for (const pragma of text.matchAll(/@jsxImportSource\s+(\S+)/gu)) packages.add(`${pragma[1] as string}/jsx-runtime`);
  for (const specifier of specifiers) {
    const resolved = resolvedModule(host, options, file, specifier);
    if (resolved === undefined || resolved.isExternalLibraryImport === true) {
      // a module nothing is found for is named too, for its package may come; one of Node's own is declared by a package every file rests on
      if (!/^(?:\.|#|\/|node:)/u.test(specifier)) for (const name of taken.has(specifier) && taken.get(specifier)?.has(EVERY_NAME) !== true ? taken.get(specifier) ?? [] : ['']) packages.add(name === '' ? specifier : `${specifier}${NAME}${name}`);
      else if (resolved !== undefined) packages.add(`${path.posix.dirname(file)}>${specifier}`);
      continue;
    }
    const local = localPath(sideRoot, resolved.resolvedFileName);
    if (local !== null && local !== file) found.add(local);
  }
  for (const reference of paths) {
    const local = localPath(sideRoot, path.resolve(path.dirname(absolute), reference));
    if (local !== null && host.fileExists(path.join(sideRoot, local))) found.add(local);
  }
  // where another folder than the side's own decides which install a name finds, the name carries that folder
  const from = host.installsOf?.(file);
  return { imports: [...found].sort(), packages: [...packages].map((name) => (from === undefined || name.includes('>') ? name : `${from}>${name}`)).sort(), hidden, named };
}

/** The local files `file` (side-relative) imports (`resolveReferences` without the packages). */
export function resolveImports(host: GraphHost, options: TypeScript.CompilerOptions, file: string, text: string): string[] {
  return resolveReferences(host, options, file, text).imports;
}

/**
 * The type surface of one source file: the digest of its isolated declaration emit (`ts.transpileDeclaration`, TypeScript 5.5 and later, which reads the
 * file alone) and whether it is open. A body-only edit leaves the emit, and so the digest, as it was; a changed signature, export list or doc comment
 * (`@deprecated` is read by lint rules) changes it. A compiler without `transpileDeclaration` gives no digest, which every reader takes as changed.
 * `open` is true when the emit reported a diagnostic (the compiler must infer a type); `refs` is the local files the emit names.
 */
export function surfaceOf(host: GraphHost, options: TypeScript.CompilerOptions, file: string, text: string): Surface {
  const { ts } = host;
  if (DECLARATION.test(file) || SCRIPT.test(file)) return { api: hashText(text), open: true, refs: undefined };
  if (!TYPESCRIPT.test(file)) return { api: hashText(text), open: false, refs: [] };
  try {
    const surface = declarationSurface(ts, file, text, options.module);
    if (surface === null) return { api: undefined, open: true, refs: undefined };
    // the classifier is the one the explicit-export-surface rule of the canons reports with: a file is open when it has a problem, and when it states a type its emit does not show
    return { api: hashText(surface.outputText), open: surface.problems.length > 0 || surface.stated, refs: resolveImports(host, options, file, surface.outputText) };
  } catch {
    return { api: undefined, open: true, refs: undefined };
  }
}

/** The surface of a source that hides members, with the types of these: `private` stands in the way of the emit, so each is read as a public one. A digest of its own, never compared with the other. */
function insideOf(host: GraphHost, options: TypeScript.CompilerOptions, file: string, text: string): Surface {
  const { ts } = host, places: number[] = [];
  const visit = (node: TypeScript.Node): void => {
    if (node.kind === ts.SyntaxKind.PrivateKeyword) places.push(node.end);
    ts.forEachChild(node, visit);
  };
  visit(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false));
  let shown = text;
  for (const end of places) shown = `${shown.slice(0, end - 'private'.length)}public ${shown.slice(end)}`;
  return surfaceOf(host, options, file, shown);
}

/** What a build reports of its work. */
export interface GraphBuild { graph: Map<string, ImportNode>; reused: number; scanned: number; resolvedAgain: boolean }

/**
 * The import graph of `files` (the side's lint scope, side-relative posix) and the leaves they reach.
 *
 * A file whose recorded hash equals its hash now reuses its recorded imports, unless a path of the side was added or removed since the record:
 * a new file can change where an unchanged import resolves, so every file is then resolved again. `pathsChanged` lets the caller report a change in
 * the side's paths the scope does not list (a JSON file, a generated declaration).
 */
export function buildImportGraph(host: GraphHost, files: readonly string[], recorded: ImportGraph | null, options: { pathsChanged?: boolean } = {}): GraphBuild {
  // A side may resolve a workspace to its installed declarations while a project reads the sources.
  // An inner project can exclude the caller, so keep each enclosing project's edges, including the side.
  // A solution's referenced projects can supply their own paths. Visit each configuration once, even in a cycle.
  const configurations = new Map<string, { options: TypeScript.CompilerOptions; references: string[] }>();
  const choicesOf = (directory: string): TypeScript.CompilerOptions[] => {
    const choices = new Map<string, TypeScript.CompilerOptions>();
    const waiting = [path.join(directory, 'tsconfig.json')];
    for (let file = waiting.pop(); file !== undefined; file = waiting.pop()) {
      const key = path.resolve(file);
      if (choices.has(key)) continue;
      let known = configurations.get(key);
      if (known === undefined) {
        const parsed = readProject(host.ts, key, host.readText, host.fileExists);
        known = { options: projectOptions(parsed), references: (parsed?.projectReferences ?? []).map((ref) => host.ts.resolveProjectReferencePath(ref)) };
        configurations.set(key, known);
      }
      choices.set(key, known.options);
      waiting.push(...known.references);
    }
    return [...choices.values()];
  };
  const side = choicesOf(host.sideRoot);
  const projects = new Map<string, TypeScript.CompilerOptions[]>();
  const optionsAt = (folder: string): TypeScript.CompilerOptions[] => {
    const parent = path.posix.dirname(folder);
    if (folder === '..' || parent === folder || path.isAbsolute(folder) || folder.startsWith('../')) return side;
    const known = projects.get(folder);
    if (known !== undefined) return known;
    const above = optionsAt(parent);
    const directory = path.join(host.sideRoot, folder);
    const choices = host.fileExists(path.join(directory, 'tsconfig.json'))
      ? [...new Set([...above, ...choicesOf(directory)])] : above;
    projects.set(folder, choices);
    return choices;
  };
  const known = new Set(files);
  const pathsChanged = options.pathsChanged === true || recorded === null || recorded.size === 0
    || files.some((file) => !recorded.has(file))
    || [...recorded.keys()].some((file) => !known.has(file) && host.hashOf(file) === null);
  const graph = new Map<string, ImportNode>();
  let reused = 0, scanned = 0;
  const visit = (file: string): void => {
    if (graph.has(file)) return;
    const hash = host.hashOf(file);
    if (hash === null) return;
    const before = recorded?.get(file);
    // a record from before a surface was kept has none: the file is read once more to give it one
    if (!pathsChanged && before !== undefined && before.hash === hash && ((before.api !== undefined && before.packages !== undefined && ((before.hidden ?? []).length === 0 || before.inside !== undefined)) || !/\.(?:[cm]?[jt]sx?)$/.test(file))) {
      graph.set(file, before);
      reused += 1;
    } else if (/\.(?:[cm]?[jt]sx?)$/.test(file)) {
      const text = host.readText(path.join(host.sideRoot, file));
      scanned += 1;
      if (text === null) graph.set(file, { hash, imports: [], declaresGlobals: false, api: undefined, open: true, refs: undefined });
      else {
        const choices = optionsAt(path.posix.dirname(file));
        const edges = choices.map((compiler) => resolveReferences(host, compiler, file, text));
        const { hidden, named } = edges[0] as ReturnType<typeof resolveReferences>;
        const imports = [...new Set(edges.flatMap((entry) => entry.imports))].sort();
        const packages = [...new Set(edges.flatMap((entry) => entry.packages))].sort();
        const surface = (read: typeof surfaceOf): Surface => {
          const views = choices.map((compiler) => read(host, compiler, file, text));
          const api = views[0]?.api;
          if (views.some((view) => view.api !== api || view.refs === undefined)) return { api, open: true, refs: undefined };
          return { api, open: views.some((view) => view.open), refs: [...new Set(views.flatMap((view) => view.refs ?? []))].sort() };
        };
        graph.set(file, { hash, imports, packages, hidden, named, declaresGlobals: declaresGlobals(host.ts, file, text), ...surface(surfaceOf), ...(hidden.length === 0 ? {} : { inside: surface(insideOf) }) });
      }
    } else graph.set(file, { hash, imports: [], declaresGlobals: false, api: hash, open: false, refs: [] });
    for (const next of graph.get(file)?.imports ?? []) visit(next);
  };
  for (const file of files) visit(file);
  return { graph, reused, scanned, resolvedAgain: pathsChanged };
}

/** Every path whose node differs between two graphs: added, removed, or with another hash. */
export function changedPaths(previous: ImportGraph | null, next: ImportGraph): Set<string> {
  const changed = new Set<string>();
  for (const [file, node] of next) if (previous?.get(file)?.hash !== node.hash) changed.add(file);
  for (const file of previous?.keys() ?? []) if (!next.has(file)) changed.add(file);
  return changed;
}

/** The files that reach any of `seeds` through imports in `graph` (the seeds themselves are not added unless a cycle reaches them). */
export function dependentsOf(graph: ImportGraph, seeds: Iterable<string>): Set<string> {
  const importers = new Map<string, string[]>();
  for (const [file, node] of graph) for (const target of node.imports) importers.set(target, [...(importers.get(target) ?? []), file]);
  const reached = new Set<string>();
  const queue = [...seeds];
  while (queue.length) {
    for (const importer of importers.get(queue.pop() as string) ?? []) {
      if (reached.has(importer)) continue;
      reached.add(importer);
      queue.push(importer);
    }
  }
  return reached;
}

/** The dirty set of a side: what must be linted again, or the whole side with the reason. */
export interface DirtySet { dirty: Set<string>; wholeSide: string | null; changed: Set<string> }

/**
 * The files to lint again after a change from `previous` (the recorded graph, null when none) to `next`.
 *
 * A file is dirty when it changed, was added or removed, resolves its imports to other files than recorded, imports an installed package whose
 * install changed (`changedPackages`; its surface counts as changed, since it may re-export the package's types), or imports a file whose type surface
 * changed, in the new graph or the recorded one (a file that stopped importing such a file still holds a result from the old types). A dirty file's
 * surface changed when it was added or removed, gained an import, its surface digest differs from the record (or either is unknown), its surface
 * is inferred (`open`: whatever dirtied it can have changed the inferred type), or its explicit surface names a file (`refs`) whose surface changed.
 * An explicit surface is its emit text and the surfaces of the files it names, so a body-only edit of such a file dirties that file alone, a
 * changed signature its direct importers, and a type it re-exports or names carries on through the files that name it. A changed file that
 * declares globals, now or before, dirties the whole side.
 */
export function dirtySetOf(previous: ImportGraph | null, next: ImportGraph, changedPackages: ReadonlySet<string> = new Set()): DirtySet {
  const changed = changedPaths(previous, next);
  if (previous === null) return { dirty: new Set(next.keys()), wholeSide: 'no recorded import graph', changed };
  for (const file of changed) {
    if (next.get(file)?.declaresGlobals === true || previous.get(file)?.declaresGlobals === true) {
      return { dirty: new Set(next.keys()), wholeSide: `${file} declares globals`, changed };
    }
  }
  if (changedPackages.has('*')) return { dirty: new Set(next.keys()), wholeSide: 'a package that declares globals or adds to the types of others changed', changed };
  // a file whose imports resolve elsewhere now (a new file shadows a module, a missing one appeared) reads other types than before
  const rewired = new Set([...next].filter(([file, node]) => {
    const before = previous.get(file);
    return before !== undefined && before.hash === node.hash && JSON.stringify(before.imports) !== JSON.stringify(node.imports);
  }).map(([file]) => file));
  const importers = new Map<string, Set<string>>();
  for (const graph of [next, previous]) for (const [file, node] of graph) for (const target of node.imports) {
    const known = importers.get(target) ?? new Set<string>();
    known.add(file);
    importers.set(target, known);
  }
  // a file that imports a package whose install changed reads other types than before, and so may say other types to its importers
  const repackaged = new Set([...next].filter(([, node]) => changedPackages.size > 0 && (node.packages === undefined || node.packages.some((name) => changedPackages.has(name)))).map(([file]) => file));
  const dirty = new Set<string>([...changed, ...rewired, ...repackaged]);
  const surface = new Set<string>();
  const surfaceChanged = (file: string): boolean => {
    const after = next.get(file), before = previous.get(file);
    if (after === undefined || before === undefined || repackaged.has(file)) return true;
    // a new edge can resolve a name the emit already used to a file that was not there, so what the importers read of this file may differ
    if (rewired.has(file) && after.imports.some((target) => !before.imports.includes(target))) return true;
    if (after.hash !== before.hash && (after.api === undefined || before.api === undefined || after.api !== before.api)) return true;
    if (after.open !== false || before.open !== false || after.refs === undefined || before.refs === undefined) return true;
    return [...after.refs, ...before.refs].some((target) => surface.has(target));
  };
  const queue = [...dirty];
  while (queue.length > 0) {
    const file = queue.pop() as string;
    if (surface.has(file) || !surfaceChanged(file)) continue;
    surface.add(file);
    for (const importer of importers.get(file) ?? []) {
      // a file already judged to keep its surface is looked at again: the file that just changed may be one its surface names
      if (!dirty.has(importer)) dirty.add(importer);
      queue.push(importer);
    }
  }
  return { dirty, wholeSide: null, changed };
}

/**
 * By file, the digest of what its typed rules read through its imports: the type surfaces of the files it imports, the installs of the packages it imports and every
 * file that declares globals, with what that file refers to. A record keeps it, so a record that was judged beside other neighbours than the tree holds now (two branches whose records git joined) is
 * no verdict on this tree, though its own file never changed.
 *
 * The surface of a file is its emitted types (its content when it has none), the files these name (every import, when a type is inferred) with their surfaces, and the installs
 * of its packages: the reach of `dirtySetOf`, so an edit judges no more than there. The files of an import cycle share one surface.
 *
 * A file that reads a member by its name in a string, where the app hides a member of that name, rests on the surfaces that say what is hidden too (`inside`), of every file it
 * reaches: the emitted types leave these types out, and only these. A file that hides members and has no such surface stands by its content.
 *
 * By `content` the digest holds the whole text of every file reached through imports, however far: what a rule rests on that follows a use to its declaration and
 * reads the code there.
 */
export function readsOf(graph: ImportGraph, installed: ReadonlyMap<string, string>, by: 'types' | 'inside' | 'content' = 'types'): Map<string, string> {
  const everyInstall = combineHashes(Object.fromEntries(installed));
  const installs = (node: ImportNode): string => (node.packages === undefined ? everyInstall : hashText(['*', ...[...node.packages].sort()].map((name) => `${name}\0${installed.get(name) ?? 'absent'}`).join('\n')));
  const told = (node: ImportNode): { api?: string | undefined; open?: boolean | undefined; refs?: readonly string[] | undefined } => (by === 'content' || (by === 'inside' && (node.hidden ?? []).length > 0 && node.inside === undefined) ? {} : by === 'inside' ? node.inside ?? node : node);
  const named = (node: ImportNode): readonly string[] => { const { open, refs } = told(node); return open !== false || refs === undefined ? node.imports : refs; };
  const hidden = new Set([...graph.values()].flatMap((node) => node.hidden ?? []));
  const past = (node: ImportNode): boolean => by === 'types' && hidden.size > 0 && (node.named ?? []).some((name) => name === ANY_NAME || hidden.has(ANY_NAME) || hidden.has(name));
  const insides = [...graph.values()].some(past) ? readsOf(graph, installed, 'inside') : new Map<string, string>();
  const surfaces = new Map<string, string>();
  // Tarjan's components without recursion: a chain of imports can be deeper than the stack
  const order = new Map<string, number>(), low = new Map<string, number>(), waiting: string[] = [], onStack = new Set<string>();
  for (const root of graph.keys()) {
    if (order.has(root)) continue;
    const work: { file: string; next: number }[] = [{ file: root, next: 0 }];
    while (work.length > 0) {
      const step = work.at(-1) as { file: string; next: number }, { file } = step, node = graph.get(file) as ImportNode;
      if (step.next === 0) { order.set(file, order.size); low.set(file, order.get(file) as number); waiting.push(file); onStack.add(file); }
      const targets = named(node).filter((target) => graph.has(target));
      const target = targets[step.next];
      if (target !== undefined) {
        step.next += 1;
        if (!order.has(target)) work.push({ file: target, next: 0 });
        else if (onStack.has(target)) low.set(file, Math.min(low.get(file) as number, order.get(target) as number));
        continue;
      }
      work.pop();
      const parent = work.at(-1)?.file;
      if (parent !== undefined) low.set(parent, Math.min(low.get(parent) as number, low.get(file) as number));
      if (low.get(file) !== order.get(file)) continue;
      const members: string[] = [];
      for (let member = waiting.pop(); member !== undefined; member = waiting.pop()) { onStack.delete(member); members.push(member); if (member === file) break; }
      const own = new Set(members);
      const lines = members.sort().flatMap((member) => {
        const at = graph.get(member) as ImportNode, { api, open } = told(at);
        return [`${member}\0${open !== false ? at.hash : api ?? at.hash}\0${installs(at)}\0${at.open !== false && past(at) ? insides.get(member) ?? '' : ''}`, ...[...named(at)].sort().filter((name) => !own.has(name)).map((name) => `${member}>${name}\0${surfaces.get(name) ?? 'absent'}`)];
      });
      const surface = hashText(lines.join('\n'));
      for (const member of members) surfaces.set(member, surface);
    }
  }
  // what a file declares for the whole side speaks to every file, and so does each type it takes from another file for it
  const globals = hashText([...graph].filter(([, node]) => node.declaresGlobals).map(([file, node]) => `${file}\0${node.hash}\0${surfaces.get(file) ?? 'absent'}`).sort().join('\n'));
  return new Map([...graph].map(([file, node]) => [file, hashText([globals, installs(node), past(node) ? insides.get(file) ?? '' : '', ...[...node.imports].sort().map((target) => `${target}\0${surfaces.get(target) ?? 'absent'}`)].join('\n')).slice(0, 16)]));
}
