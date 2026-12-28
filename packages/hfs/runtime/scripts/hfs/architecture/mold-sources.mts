import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ClassDeclaration, ClassExpression, CompilerOptions, Node, ParsedCommandLine, Program, SourceFile, Symbol as TsSymbol, Type, TypeChecker } from 'typescript';
import { canonical } from './config.mjs';
import type { ArchitectureConfig, TypeScriptApi } from './config.mjs';
import { relativePath } from './typescript.mjs';
import { newFilesOf, treeOf } from './required-files.mjs';
import { isLinted } from '../../lib/lint-files.mjs';
import { openPackagesHfsView } from '../view.mjs';
import { readTypeScriptProject } from '../typescript-programs.mjs';
import { globExpression } from '../../lib/glob.mjs';
import { walkFiles } from '../../lib/walk.mjs';
import type { TypeContext } from './type-context.mjs';
import { hasAnyFlag } from '../../lib/ts-ast.mjs';
import { byCodeUnit } from '../../lib/list.mjs';

/** One source file a mold check reads, with the checker of the program that holds it. */
export interface MoldSource {
  readonly rel: string;
  /** Read on demand in a selected run: ask `text` first and take the tree only when the text can name what is looked for. */
  readonly text: string;
  readonly sourceFile: SourceFile;
  /** Asking builds the type program of a selected run: ask only when the text can name what is looked for. */
  readonly checker: TypeChecker;
  readonly program: Program;
}

/** A run over named files only: what to judge, and how a tree and its program are had on demand. */
export interface MoldSelection {
  judged: readonly string[];
  source: (rel: string) => SourceFile;
  program: (rel: string) => Program;
}

/** Where a type is declared: its name, the file that declares it and the package of that file (null for the app's own). */
export interface Origin {
  name: string;
  file: string;
  module: string | null;
}

/** The packages that carry platform capabilities whole: what one declares counts as declared by `platform/<capability>`. */
const CAPABILITY_PACKAGES: ReadonlyMap<string, readonly string[]> = new Map([['@starci/jobs', ['jobs', 'queue', 'effects']]]);

/** What one run has already read, kept on its type context: the sources and paths per side root, the classes per file. */
const sourcesOfRun = new WeakMap<TypeContext, Map<string, MoldSource[]>>();
const judgedOfRun = new WeakMap<TypeContext, Map<string, MoldSource[]>>();
const pathsOfRun = new WeakMap<TypeContext, Map<string, string[]>>();
const listedOfRun = new WeakMap<TypeContext, Map<string, string[]>>();
const selections = new WeakMap<TypeContext, MoldSelection>();
const classesOfFile = new WeakMap<SourceFile, readonly (ClassDeclaration | ClassExpression)[]>();

/** The value of `key` for this run, computed once. */
function oncePerRun<T>(run: WeakMap<TypeContext, Map<string, T>>, context: TypeContext, key: string, compute: () => T): T {
  const byKey = run.get(context) ?? new Map<string, T>();
  run.set(context, byKey);
  const known = byKey.get(key);
  if (known !== undefined) return known;
  const value = compute();
  byKey.set(key, value);
  return value;
}

/** Narrow a run to named files: `moldSources` then holds those only, `allMoldSources` still reads the whole side. */
export function selectMolds(context: TypeContext, selection: MoldSelection): void {
  selections.set(context, selection);
}

const sideOf = (config: ArchitectureConfig): 'be' | 'fe' => (config.kinds.includes('backend') ? 'be' : 'fe');
/** Whether the canon of the side lints the path: what a mold judges (lib/lint-files.mts). */
const linted = (config: ArchitectureConfig, rel: string): boolean => isLinted(sideOf(config), rel);
/** What a lookup also reads of a program: a TypeScript file of the side that is nobody's build output. */
const lookable = (rel: string): boolean => !rel.startsWith('..') && /\.[cm]?tsx?$/.test(rel) && !/\.d\.[cm]?tsx?$/.test(rel) && !/(?:^|\/)(?:node_modules|dist|__generated__)\//.test(rel);

/** The tracked and the new files of the side. */
function listedFiles(config: ArchitectureConfig, context: TypeContext): string[] {
  return oncePerRun(listedOfRun, context, config.root, () => [...new Set([...treeOf(config.root).files, ...newFilesOf(config.root)])].sort(byCodeUnit));
}

const treesOfRun = new WeakMap<TypeContext, Map<string, SourceFile>>();
const treesIn = (context: TypeContext): Map<string, SourceFile> => {
  let trees = treesOfRun.get(context);
  if (!trees) treesOfRun.set(context, (trees = new Map()));
  return trees;
};

/** The tree of a file, read once: a program built later holds the very tree a check already read. */
function treeOfFile(context: TypeContext, file: string): SourceFile {
  const trees = treesIn(context);
  let tree = trees.get(path.resolve(file));
  if (!tree) {
    // A whole run has the side's programs: a root package file they import is read already. A selected run has none to ask.
    tree = (selections.has(context) ? undefined : sideTree(context, path.resolve(file).replaceAll('\\', '/')))
      ?? context.ts.createSourceFile(file, fs.readFileSync(file, 'utf8'), context.ts.ScriptTarget.Latest, true);
    trees.set(path.resolve(file), tree);
  }
  return tree;
}

/** The tree a program of the side already holds. Only a whole run asks: there the side's programs are built. */
function sideTree(context: TypeContext, name: string): SourceFile | undefined {
  for (const program of context.programs as Program[]) {
    const found = program.getSourceFile(name);
    if (found) return found;
  }
  return undefined;
}

/** A program over the run's trees: what a check already read, or a program of the side already holds, is not parsed again. */
function programOver(context: TypeContext, roots: readonly string[], options: CompilerOptions): Program {
  const trees = treesIn(context);
  const host = context.ts.createCompilerHost(options, true);
  const read = host.getSourceFile.bind(host);
  host.getSourceFile = (name, language, onError, fresh) => {
    // A tree a program of the side holds is shared, so a second program costs its own checker and no second copy of the sources.
    const known = trees.get(path.resolve(name)) ?? sideTree(context, name);
    if (known) {
      known.impliedNodeFormat ??= context.ts.getImpliedNodeFormatForFile(path.resolve(name), undefined, context.ts.sys, options);
      return known;
    }
    const found = read(name, language, onError, fresh);
    if (found) trees.set(path.resolve(name), found);
    return found;
  };
  return context.ts.createProgram(roots, options, host);
}

/**
 * The program of a file no program of the side holds: that file alone, nothing resolved. Lint gives such a file no type, so
 * its checker tells no more than the tree does.
 */
function aloneProgram(context: TypeContext, tree: SourceFile): Program {
  const options = { allowJs: true, noEmit: true, noLib: true, noResolve: true, types: [] };
  const host = context.ts.createCompilerHost(options, true);
  host.getSourceFile = (name) => (path.resolve(name) === path.resolve(tree.fileName) ? tree : undefined);
  return context.ts.createProgram([tree.fileName], options, host);
}

/** What a tsconfig names: its files and the tsconfig files it references, or null when it cannot be read. */
interface ProjectListing { files: ReadonlySet<string>; references: readonly string[]; parsed: ParsedCommandLine }
const listingsOf = new WeakMap<ArchitectureConfig, Map<string, ProjectListing | null>>();

const readersOf = new WeakMap<ArchitectureConfig, typeof readTypeScriptProject>();

/** A new request of a resident worker over a kept config: its listings are read anew, through `read`. */
export function renewProjects(config: ArchitectureConfig, read: typeof readTypeScriptProject): void {
  listingsOf.delete(config);
  readersOf.set(config, read);
}

function listingOf(config: ArchitectureConfig, ts: TypeScriptApi, file: string): ProjectListing | null {
  let listings = listingsOf.get(config);
  if (!listings) listingsOf.set(config, (listings = new Map()));
  let listing = listings.get(file);
  if (listing === undefined) {
    const { parsed } = (readersOf.get(config) ?? readTypeScriptProject)(ts, file);
    listing = parsed ? {
      files: new Set(parsed.fileNames.map((name) => path.resolve(name))),
      references: (parsed.projectReferences ?? []).map((reference) => path.resolve(ts.resolveProjectReferencePath(reference))),
      parsed,
    } : null;
    listings.set(file, listing);
  }
  return listing;
}

/** The tsconfig, this one or one it references, whose files name the path. */
function listingProject(config: ArchitectureConfig, ts: TypeScriptApi, project: string, file: string, seen = new Set<string>()): string | undefined {
  if (seen.has(project) || !fs.existsSync(project)) return undefined;
  seen.add(project);
  const listing = listingOf(config, ts, project);
  if (!listing) return undefined;
  if (listing.files.has(file)) return project;
  for (const reference of listing.references) {
    const found = listingProject(config, ts, reference, file, seen);
    if (found) return found;
  }
  return undefined;
}

/**
 * The tsconfig a file is typed under, side-relative, found as the typed lint finds it: from the file's folder upwards the first
 * `tsconfig.json`, or reference of one, that lists it; else the nearest one, which may still hold it through an import.
 */
export function moldProject(config: ArchitectureConfig, ts: TypeScriptApi, rel: string): string | undefined {
  const file = path.resolve(config.root, rel);
  const top = path.resolve(rel.startsWith('../') ? config.packageRoot : config.root);
  let nearest: string | undefined;
  for (let folder = path.dirname(file); ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, 'tsconfig.json');
    if (fs.existsSync(candidate)) {
      const listing = listingProject(config, ts, candidate, file);
      if (listing) return relativePath(config.root, listing);
      nearest ??= candidate;
    }
    if (folder === top || folder === path.dirname(folder)) break;
  }
  return nearest && relativePath(config.root, nearest);
}

const projectProgramsOfRun = new WeakMap<TypeContext, Map<string, Program>>();

/**
 * The compiler options of the tsconfig a file is typed under, read from the tsconfig alone: a path alias is followed without
 * building a program, in a selected run as in a whole one.
 */
export function moldOptions(config: ArchitectureConfig, ts: TypeScriptApi, rel: string): CompilerOptions {
  const project = (rel.startsWith('../') ? packageProject(config, rel) : moldProject(config, ts, rel)) ?? 'tsconfig.json';
  const file = path.resolve(config.root, project);
  return (fs.existsSync(file) ? listingOf(config, ts, file)?.parsed.options : undefined) ?? {};
}

/** The program of a tsconfig in a whole run: the side's own when the run built it, else built when first asked. */
function projectProgram(config: ArchitectureConfig, context: TypeContext, project: string): Program | undefined {
  const built = (context.projects as TypeContext['projects'] | undefined)?.find((entry) => entry.relative === project);
  if (built) return built.program;
  let programs = projectProgramsOfRun.get(context);
  if (!programs) projectProgramsOfRun.set(context, (programs = new Map()));
  let program = programs.get(project);
  if (!program) {
    const listing = listingOf(config, context.ts, path.resolve(config.root, project));
    if (!listing) return undefined;
    program = programOver(context, listing.parsed.fileNames, { ...listing.parsed.options, noEmit: true });
    programs.set(project, program);
  }
  return program;
}

/** The program when it holds the file. */
const heldBy = (program: Program, file: string): Program | undefined => (program.getSourceFile(file) ? program : undefined);

/** A source whose tree, program and checker are each had when first asked. */
function lazySource(context: TypeContext, rel: string, parse: () => SourceFile, held: (tree: SourceFile) => Program | undefined): MoldSource {
  let tree: SourceFile | undefined;
  let program: Program | undefined;
  return {
    rel,
    get text() { return this.sourceFile.text; },
    get sourceFile() { return (tree ??= parse()); },
    get program() { return (program ??= held(this.sourceFile) ?? aloneProgram(context, this.sourceFile)); },
    get checker() { return this.program.getTypeChecker(); },
  };
}

const fileOf = (config: ArchitectureConfig, rel: string): string => path.join(config.root, ...rel.split('/')).replaceAll('\\', '/');

function onDemand(config: ArchitectureConfig, context: TypeContext, selection: MoldSelection, rel: string): MoldSource {
  return lazySource(context, rel, () => selection.source(rel), () => heldBy(selection.program(rel), fileOf(config, rel)));
}

function parsedSource(config: ArchitectureConfig, context: TypeContext, rel: string): MoldSource {
  return lazySource(context, rel, () => treeOfFile(context, fileOf(config, rel)), () => {
    const project = moldProject(config, context.ts, rel);
    const program = project === undefined ? undefined : projectProgram(config, context, project);
    return program && heldBy(program, fileOf(config, rel));
  });
}

/**
 * Every file of the side that a lint judges, specs and test world included (the production graph leaves those out, and a mold
 * holds there too), and what else a program holds, for looking something up. A file is read once, with the checker of the program
 * of its own tsconfig (`moldProject`), else of the first one that holds it; a file no program holds is read on its tree.
 */
export function allMoldSources(config: ArchitectureConfig, context: TypeContext): MoldSource[] {
  return oncePerRun(sourcesOfRun, context, config.root, () => {
    const selection = selections.get(context);
    if (selection) return sidePaths(config, context).filter((rel) => linted(config, rel)).map((rel) => onDemand(config, context, selection, rel));
    const found = new Map<string, MoldSource>();
    const project = new Map((context.projects as TypeContext['projects'] | undefined)?.map((entry) => [entry.program, entry.relative]));
    for (const program of context.programs as Program[]) {
      const checker = program.getTypeChecker();
      for (const sourceFile of program.getSourceFiles()) {
        if (sourceFile.fileName.includes('/node_modules/')) continue;
        const rel = relativePath(config.root, canonical(sourceFile.fileName));
        if (!(lookable(rel) || linted(config, rel))) continue;
        // The side's tsconfig may list a file of an app too, without the app's aliases: the file's own tsconfig types it.
        const own = project.get(program);
        if (found.has(rel) && (own === undefined || own !== moldProject(config, context.ts, rel))) continue;
        found.set(rel, { rel, sourceFile, checker, program, text: sourceFile.text });
      }
    }
    for (const rel of listedFiles(config, context)) {
      if (!found.has(rel) && linted(config, rel)) found.set(rel, parsedSource(config, context, rel));
    }
    return [...found.values()].sort((a, b) => byCodeUnit(a.rel, b.rel));
  });
}

/** The files a mold check judges: the tracked and new files Lint judges, or in a selected run the named ones of those. A finding stands on one of these. */
export function moldSources(config: ArchitectureConfig, context: TypeContext): MoldSource[] {
  const selection = selections.get(context);
  return oncePerRun(judgedOfRun, context, config.root, () => {
    if (selection) return selection.judged.filter((rel) => linted(config, rel)).sort(byCodeUnit).map((rel) => onDemand(config, context, selection, rel));
    const listed = new Set(listedFiles(config, context));
    return allMoldSources(config, context).filter((source) => listed.has(source.rel) && linted(config, source.rel));
  });
}

/** One file of a root package: its side-relative path (`../packages/...`) and whether the nivoos profile judges it. */
export interface PackageFile {
  rel: string;
  nivoos: boolean;
}

const RUNTIME_ROOT = fileURLToPath(new URL('../../../', import.meta.url));
const packagesOfRun = new WeakMap<TypeContext, Map<string, PackageFile[]>>();
const packageSourcesOfRun = new WeakMap<TypeContext, Map<string, (MoldSource & PackageFile)[]>>();
/** What the lint of a root package never reads, per side. */
const PACKAGE_OUTPUT = {
  be: new Set(['node_modules', 'dist', 'coverage']),
  fe: new Set(['node_modules', '.next', 'dist', 'coverage', '__generated__']),
};

/** The tsconfig of the root package a path lies in, side-relative, or null when the package brings none. */
export function packageProject(config: ArchitectureConfig, rel: string): string | null {
  const found = /^(\.\.\/packages\/[^/]+)\//.exec(rel);
  const project = found && `${found[1]}/tsconfig.json`;
  return project && fs.existsSync(path.join(config.root, ...project.split('/'))) ? project : null;
}

/** Whether the lint of the side's root packages covers a file under `packages/<pkg>/src/` (contexts/lane/lint/package-slots.yaml), and by which profile. */
function packageScope(side: 'be' | 'fe', root: string): (file: string) => { nivoos: boolean } | null {
  const lint = openPackagesHfsView({ runtimeRoot: RUNTIME_ROOT, repoRoot: root, side }).packageLint;
  const matches = (globs: readonly string[], file: string): boolean => globs.some((glob) => globExpression(glob).test(file));
  const inScope = (scopes: readonly { files: string; ignores: readonly string[] }[], file: string): boolean =>
    scopes.some((scope) => matches([scope.files], file) && !matches(scope.ignores, file));
  // The front-end canon: each `.tsx` file and the files of the slots the project declares `lint: "fe"`.
  if (side === 'fe') return (file) => (file.endsWith('.tsx') || (file.endsWith('.ts') && inScope(lint?.fe ?? [], file)) ? { nivoos: false } : null);
  // The back-end canon: every script file but what a declared slot hands to the front-end canon.
  return (file) => {
    if (!/\.[cm]?[jt]s$/.test(file)) return null;
    const nivoos = matches(lint?.nivoos ?? [], file);
    return nivoos || !matches(lint?.frontEnd ?? [], file) || inScope(lint?.be ?? [], file) ? { nivoos } : null;
  };
}

/** The root package files the side's lint covers. A side that is not an app side has none. */
function packageFiles(config: ArchitectureConfig, context: TypeContext): PackageFile[] {
  return oncePerRun(packagesOfRun, context, config.root, () => {
    const root = config.packageRoot;
    const folder = root === undefined || root === config.root ? null : path.join(root, 'packages');
    if (folder === null || !fs.existsSync(folder)) return [];
    const side = sideOf(config);
    const covered = packageScope(side, root as string);
    return fs.readdirSync(folder, { withFileTypes: true }).filter((entry) => entry.isDirectory()).flatMap((entry) => {
      const src = path.join(folder, entry.name, 'src');
      return fs.existsSync(src) ? walkFiles(src, { exclude: (name) => PACKAGE_OUTPUT[side].has(name) }) : [];
    }).flatMap((file) => {
      const found = covered(relativePath(root as string, file));
      return found ? [{ rel: relativePath(config.root, file), nivoos: found.nivoos }] : [];
    }).sort((a, b) => byCodeUnit(a.rel, b.rel));
  });
}

/** The root package files a check that reads paths judges: all of them, or the named ones of a selected run. */
export function judgedPackagePaths(config: ArchitectureConfig, context: TypeContext): string[] {
  const selection = selections.get(context);
  const named = selection && new Set(selection.judged);
  return packageFiles(config, context).map((file) => file.rel).filter((rel) => !named || named.has(rel));
}

/** One program per root package over its judged files, under its tsconfig or the side's options; built when first asked. */
function packagePrograms(config: ArchitectureConfig, context: TypeContext, files: readonly PackageFile[]): (rel: string) => Program {
  const programs = new Map<string, Program>();
  return (rel) => {
    const key = rel.split('/').slice(0, 3).join('/');
    let program = programs.get(key);
    if (!program) {
      const project = packageProject(config, rel);
      const parsed = project ? readTypeScriptProject(context.ts, path.join(config.root, ...project.split('/'))).parsed : null;
      const options = parsed?.options ?? (context.programs as Program[])[0]?.getCompilerOptions() ?? {};
      const roots = files.filter((file) => file.rel.startsWith(`${key}/`)).map((file) => fileOf(config, file.rel));
      program = programOver(context, roots, { ...options, noEmit: true });
      programs.set(key, program);
    }
    return program;
  };
}

/**
 * The root package sources a mold judges, where the lint of the side covered them: all of them, or the named ones of a selected
 * run. The side's programs hold only what they import of a package, so each package is read by a program of its own. A tree is
 * read on its own, so a run that asks no type builds no program.
 */
export function packageMoldSources(config: ArchitectureConfig, context: TypeContext): (MoldSource & PackageFile)[] {
  return oncePerRun(packageSourcesOfRun, context, config.root, () => {
    const judged = new Set(judgedPackagePaths(config, context));
    const files = packageFiles(config, context).filter((file) => judged.has(file.rel));
    const selection = selections.get(context);
    const programOf = selection ? null : packagePrograms(config, context, files);
    return files.map((file) => {
      const source = selection
        ? onDemand(config, context, selection, file.rel)
        : lazySource(context, file.rel, () => treeOfFile(context, fileOf(config, file.rel)), () => heldBy(programOf!(file.rel), fileOf(config, file.rel)));
      return Object.defineProperties(source, { nivoos: { value: file.nivoos } }) as MoldSource & PackageFile;
    });
  });
}

/** Every class a file declares, declarations and expressions, in source order. The file is walked once. */
export function classesOf(context: TypeContext, source: MoldSource): readonly (ClassDeclaration | ClassExpression)[] {
  const known = classesOfFile.get(source.sourceFile);
  if (known) return known;
  const found: (ClassDeclaration | ClassExpression)[] = [];
  const visit = (node: Node): void => {
    if (context.ts.isClassDeclaration(node) || context.ts.isClassExpression(node)) found.push(node);
    context.ts.forEachChild(node, visit);
  };
  visit(source.sourceFile);
  classesOfFile.set(source.sourceFile, found);
  return found;
}

/** A spec file: the unit lane and the other test kinds. */
export const isSpecPath = (rel: string): boolean => /\.(?:spec|test)\.[cm]?[jt]sx?$|-spec\.[cm]?[jt]sx?$/.test(rel);

const slotsOf = new WeakMap<ArchitectureConfig, Map<string, string | null>>();
/** The slot of a side path, matched against the manifest once however many molds ask. */
export function slotOfPath(config: ArchitectureConfig, rel: string): string | null {
  let slots = slotsOf.get(config);
  if (!slots) slotsOf.set(config, (slots = new Map()));
  let slot = slots.get(rel);
  if (slot === undefined) slots.set(rel, (slot = config.hfs.classifyPath(rel).slot ?? null));
  return slot;
}

/** Whether a file belongs to the test world family. */
export function inTestWorld(config: ArchitectureConfig, rel: string): boolean {
  const slot = slotOfPath(config, rel);
  return slot === 'be.tests.world' || Boolean(slot?.startsWith('be.tests.world.'));
}

/** Every path the side holds, for looking up by path: the tracked tree and the program's own files (a new, unstaged file too). */
export function sidePaths(config: ArchitectureConfig, context: TypeContext): string[] {
  return oncePerRun(pathsOfRun, context, config.root, () => {
    const selection = selections.get(context);
    const own = selection ? selection.judged.filter((rel) => !rel.startsWith('..')) : allMoldSources(config, context).map((source) => source.rel);
    return [...new Set([...listedFiles(config, context), ...own])].sort(byCodeUnit);
  });
}

/** The paths a check that reads paths only judges. */
export function judgedPaths(config: ArchitectureConfig, context: TypeContext): readonly string[] {
  return selections.get(context)?.judged.filter((rel) => !rel.startsWith('..')) ?? sidePaths(config, context);
}

/** The package a declaration belongs to: an enclosing `declare module "<pkg>"`, else its `node_modules` folder, else null. */
export function packageOfDeclaration(context: TypeContext, declaration: Node): string | null {
  const { ts } = context;
  for (let node: Node | undefined = declaration.parent; node; node = node.parent) {
    if (ts.isModuleDeclaration(node) && ts.isStringLiteral(node.name)) return node.name.text;
  }
  const file = declaration.getSourceFile().fileName.replaceAll('\\', '/');
  return /\/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(file)?.[1] ?? null;
}

/** The symbol behind an import or re-export alias. */
export function resolved(context: TypeContext, checker: TypeChecker, symbol: TsSymbol | undefined): TsSymbol | undefined {
  return symbol && hasAnyFlag(symbol.flags, context.ts.SymbolFlags.Alias) ? checker.getAliasedSymbol(symbol) : symbol;
}

/** Where a type is declared, through its alias and its own symbol, each after import and re-export aliases. */
export function originsOfType(context: TypeContext, checker: TypeChecker, type: Type | undefined): Origin[] {
  const parts: readonly (Type | undefined)[] = type?.isUnion() ? type.types : [type];
  return parts.flatMap((part) => [part?.aliasSymbol, part?.getSymbol()].flatMap((symbol) => (resolved(context, checker, symbol)?.getDeclarations() ?? []).map((declaration) => {
    const name = (declaration as { name?: Node }).name;
    return { name: name && context.ts.isIdentifier(name) ? name.text : '', file: declaration.getSourceFile().fileName.replaceAll('\\', '/'), module: packageOfDeclaration(context, declaration) };
  })));
}

/** The capability (or feature) a file of the app is bound to by its slot, else the folder name of its owner. */
function ownerName(config: ArchitectureConfig, rel: string): string | null {
  const bindings: Readonly<Record<string, string | undefined>> = (config.hfs.classifyPath(rel) as { bindings?: Record<string, string> }).bindings ?? {};
  if (bindings.capability ?? bindings.feature) return (bindings.capability ?? bindings.feature) as string;
  return config.hfs.ownerOf(rel)?.root.split('/').pop() ?? null;
}

/** True for a file of the app's own `platform/<capability>` owner. */
export function isPlatformOwner(config: ArchitectureConfig, rel: string, capability: string): boolean {
  return !rel.startsWith('..') && config.hfs.tierOf(rel) === 'platform' && ownerName(config, rel) === capability;
}

/** True when an origin is `name` declared by `platform/<capability>`: the app's own owner, or the package that carries it. */
export function isOwnedOrigin(config: ArchitectureConfig, origins: readonly Origin[], name: string, capability: string): boolean {
  return origins.some((origin) => origin.name === name && (origin.module === null
    ? isPlatformOwner(config, relativePath(config.root, canonical(origin.file)), capability)
    : (CAPABILITY_PACKAGES.get(origin.module) ?? []).includes(capability)));
}
