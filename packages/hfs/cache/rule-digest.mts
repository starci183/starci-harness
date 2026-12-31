// rule-digest.mts - what each lint rule of a side is made of, as one digest per rule, read from the JavaScript that is INSTALLED (contexts/lane/cache/invalidated-by.yaml).
//
// A raised lint canon, Grammar lint or @starci/hfs changes a few rules out of hundreds. The lint family keeps the table of the run that judged a file and judges
// the file again only for the rules whose digest moved. The table is made at run time, because no package can know at its build which others lie beside it.
//
// A rule's digest holds:
//   - every top-level statement its definition reaches through identifiers and imports, across the @starci packages, printed without comments. A statement that
//     declares nothing (a call, an assignment) belongs to every rule that reaches its module; a name counts wherever it stands, shadowed or not. Both only add;
//   - what the canon's entry does to the rules it publishes (a wrapper, an assignment), and each statement of the canon that acts on another module's value;
//   - the packages from elsewhere it reaches, at their installed version with everything they depend on;
//   - the data files of @starci/hfs it names;
//   - its setting: the blocks of the loaded config it stands in, in order, and its declared cross-file inputs;
//   - for a rule that reads `settings`, the slot view: the code that answers it and the value of the manifest and the declaration it was opened with.
// A rule whose code cannot be followed (evaluated text, a module named at run time, a published rule no law module declares) takes the content of all these packages:
// it moves with each of them and is named in `unfollowed`.
import { HFS_EDITOR_RULES } from '../runtime/scripts/hfs/architecture/surface.mjs';
import fs from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import type TypeScript from 'typescript';
import { canonicalJson } from './jsonl.mjs';
import { combineHashes, hashText } from './hash.mjs';

type Ts = typeof TypeScript;

/** One installed lint package: its entry file and the module as loaded in this process. */
export interface LintPackage { readonly name: string; readonly entry: string; readonly loaded: { readonly default?: unknown; readonly crossFileInputs?: unknown } }

/** One block of a loaded flat config, as far as the table reads it. */
export interface ConfigBlock { readonly plugins?: Readonly<Record<string, { readonly rules?: Readonly<Record<string, unknown>> }>>; readonly rules?: Readonly<Record<string, unknown>>; readonly settings?: Readonly<Record<string, unknown>>; readonly [key: string]: unknown }

/** What the rules of one side are made of. */
export interface RuleTable {
  /** What every verdict rests on besides the rules: parser, linter options, settings, the linter and its plugins. A moved frame judges the side whole. */
  readonly frame: string;
  /** The digest of each configured rule, by its full name. */
  readonly rules: Readonly<Record<string, string>>;
  /** Optional evidence that a moved rule differs only in literal message text. An absent entry proves nothing. */
  readonly behavior?: Readonly<Record<string, string>>;
  /** The rules that report the findings of the project graph: the graph itself is compared per file, the digest holds only how they report. */
  readonly graph: readonly string[];
  /** The rules that may read the code of a declaration in another file, not only its type: their verdict rests on the content of every file reached through imports. */
  readonly deep: readonly string[];
  /** The rules that go to code in another file only through the door of their canon, which notes every file it hands out: their verdict rests on the files noted. */
  readonly noted: readonly string[];
  /** The rules of other plugins that may read the disk, which nobody declares: their verdict rests on every manifest of the app. */
  readonly disk: readonly string[];
  /** Those of them whose code knows of the `scripts` of a manifest. */
  readonly scripts: readonly string[];
  /** Those of them whose code knows of the declaration of the app (`hfs.json`). */
  readonly declaration: readonly string[];
  /** The rules that read every source of the typed program: their verdict on a file rests on the whole side. */
  readonly program: readonly string[];
  /** The rules that read neither types nor scopes: they judge a file by its text and tree, so they need no TypeScript program. */
  readonly untyped: readonly string[];
  /** The rules whose code could not be followed. */
  readonly unfollowed: readonly string[];
}

/** The short name of a table: what a record carries to say which rules judged it. */
export const stampOf = (table: RuleTable): string => hashText(canonicalJson(table as unknown as Parameters<typeof canonicalJson>[0])).replace(/^[a-z0-9]+[:-]/u, '').slice(0, 16);

const STARCI = /^@starci\//u;
/** This package. Its manifest would be asked for its name alone, so it is not opened, and what is digested here does not rest on a file every release moves. */
export const OWN_PACKAGE = { name: '@starci/hfs', folder: path.resolve(import.meta.dirname, '..') } as const;
/** The identifier by which a rule asks the typed program for every source of the side. */
const PROGRAM_SOURCES = 'getSourceFiles';
/** The names by which a rule asks for types, for the scopes the parser builds with the program's libraries, or for the parser's own options. A name reached is a name asked. */
const NEEDS_PROGRAM = ['parserServices', 'getParserServices', 'services', 'program', 'getTypeChecker', 'checker', 'esTreeNodeToTSNodeMap', 'tsNodeToESTreeNodeMap', 'getTypeAtLocation', 'getSymbolAtLocation',
  'getScope', 'scopeManager', 'getDeclaredVariables', 'isGlobalReference', 'markVariableAsUsed', 'globalScope', 'references', 'resolved', 'through', 'defs', 'acquire',
  'languageOptions', 'parserOptions', 'parser', 'visitorKeys', 'Reflect'];
/** The names by which a rule goes from a use to the code that declares it, which may stand in another file. */
const TO_DECLARATION = ['getDeclarations', 'getDeclaration', 'declarations', 'valueDeclaration', 'declaration', 'getSourceFile', 'resolveModuleName', 'getAliasedSymbol'];
/** The module of a canon that hands a rule code of another file and notes which file it was. */
const DOOR = /[\\/](?:lib|shared)[\\/]foreign\.js$/u;
/** The names by which a rule would go past that door. */
const PAST_DOOR = ['getDeclarations', 'getDeclaration', 'valueDeclaration', 'getSourceFile', 'getSourceFiles', 'resolveModuleName'];
/** The names by which code reads more of a declaration than the emitted types of its file hold: a body, a value, a decorator, the text. */
const BEYOND_TYPES = ['body', 'initializer', 'getDecorators', 'decorators', 'modifiers', 'statements', 'forEachChild', 'getChildren', 'getText', 'getFullText', 'text', 'members', 'parent'];
/** The modules by which a rule opens a file itself. */
const READS_DISK = /^(?:node:)?(?:fs|fs\/promises|child_process)$/u;
/** What the code of a plugin from elsewhere spells when it can reach types, the disk or every source of the program. */
const OUTSIDE_DOORS = { deep: /parserServices/u, disk: /["'](?:node:)?(?:fs|fs\/promises|child_process|module)["']|\bts\.sys\b/u, program: /getSourceFiles/u, scripts: /\bscripts\b/u, declaration: /\bhfs\.json\b/u } as const;
/** The functions of the runtime that build the project graph: the graph is compared by its findings, so a rule's digest ends in front of them. */
const GRAPH_BUILDERS: ReadonlySet<string> = new Set(['projectGraph', 'buildProjectGraph', 'buildGraph']);
/** What answers a question of the slot view, by module of the hfs runtime; what opened it is in the table by value. */
const VIEW_CODE: Readonly<Record<string, readonly string[]>> = { 'view.mjs': ['hfsView'], 'slots.mjs': ['createSlotResolver', 'ruleParams'] };
/** The plugin of the app's own lint rules (project-ext.mts): their code is a part of the fingerprint, what they read of a manifest nobody declares. */
const OWN_RULES = 'project-ext/';
const DATA_FILE = /(?:^|\/)([\w.-]+\.(?:ya?ml|json))$/u;

interface Target { readonly file: string | null; readonly name: string; readonly spec: string }
interface Statement { readonly node: TypeScript.Statement; readonly text: string; readonly ids: ReadonlySet<string>; readonly data: readonly string[]; readonly acts: boolean; readonly opaque: boolean }
interface Module {
  readonly file: string;
  readonly source: TypeScript.SourceFile;
  readonly statements: Statement[];
  readonly names: Map<string, number>;
  readonly imports: Map<string, Target>;
  readonly exports: Map<string, { readonly local: string } | Target>;
  readonly stars: Target[];
  readonly bare: Target[];
}
/** What the text of a module says by itself, before any import of it is looked up. */
interface Parsed {
  readonly text: string;
  readonly source: TypeScript.SourceFile;
  readonly statements: Statement[];
  readonly names: Map<string, number>;
  readonly imports: readonly (readonly [local: string, spec: string, name: string])[];
  readonly exports: readonly (readonly [name: string, from: { readonly local: string } | { readonly spec: string; readonly name: string }])[];
  readonly stars: readonly string[];
  readonly bare: readonly string[];
}
/** The parsed modules of a process, by compiler and file: a run asks for a dozen digests over the same code. One is used only while the file, read again each time, holds the very text it was parsed from. */
const parsedModules = new WeakMap<Ts, Map<string, Parsed>>();
/** What a walk over the statements found. */
interface Reach { readonly bindings: ReadonlySet<string>; readonly statements: ReadonlyMap<string, { readonly module: Module; readonly at: number }>; readonly outside: ReadonlySet<string>; readonly opaque: boolean }

const isFile = (file: string): boolean => fs.statSync(file, { throwIfNoEntry: false })?.isFile() === true;
/** Whether `folder` is that of a package: asked by presence, which no release moves, where a stat rests on the size of the manifest too. */
const isPackage = (folder: string): boolean => fs.existsSync(path.join(folder, 'package.json'));

/** The folder of package `name` as node finds it from `from`, or null. */
function packageFolder(from: string, name: string): string | null {
  for (let folder = path.dirname(from); ; folder = path.dirname(folder)) {
    const candidate = path.join(folder, 'node_modules', name);
    if (isPackage(candidate)) return fs.realpathSync(candidate);
    if (path.dirname(folder) === folder) return null;
  }
}

/** The folder of the package that owns `file`. */
function ownFolder(file: string): string {
  let folder = path.dirname(file);
  while (!isPackage(folder) && path.dirname(folder) !== folder) folder = path.dirname(folder);
  return folder;
}

const manifests = new Map<string, Record<string, unknown>>();
function manifestOf(folder: string): Record<string, unknown> {
  let known = manifests.get(folder);
  if (known === undefined) { known = JSON.parse(fs.readFileSync(path.join(folder, 'package.json'), 'utf8')) as Record<string, unknown>; manifests.set(folder, known); }
  return known;
}

/** The name of the package in `folder`. */
const nameOf = (folder: string): string => (folder === OWN_PACKAGE.folder ? OWN_PACKAGE.name : String(manifestOf(folder)['name']));

/** The file an `exports` or `imports` map answers for `key`, for an ES module import. */
function mapped(map: unknown, key: string): string | null {
  if (map === null || typeof map !== 'object') return typeof map === 'string' && key === '.' ? map : null;
  const pick = (value: unknown): string | null => {
    if (typeof value === 'string') return value;
    if (value === null || typeof value !== 'object') return null;
    for (const [condition, inner] of Object.entries(value)) if (['import', 'node', 'module', 'default'].includes(condition)) { const found = pick(inner); if (found !== null) return found; }
    return null;
  };
  const table = map as Record<string, unknown>;
  if (key in table) return pick(table[key]);
  const patterns = Object.keys(table).filter((entry) => entry.includes('*')).sort((a, b) => b.length - a.length);
  for (const pattern of patterns) {
    const [head = '', tail = ''] = pattern.split('*');
    if (key.startsWith(head) && key.endsWith(tail) && key.length >= head.length + tail.length) return pick(table[pattern])?.replaceAll('*', key.slice(head.length, key.length - tail.length)) ?? null;
  }
  return key === '.' && !Object.keys(table).some((entry) => entry.startsWith('.')) ? pick(table) : null;
}

/** The name of the package a bare specifier asks for. */
/** The package name of a bare specifier (`@s/y/sub` is `@s/y`, `x/sub` is `x`). */
export const packageOf = (spec: string): string => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');

/** The installed packages as a graph of top-level statements. */
class Installed {
  readonly #ts: Ts;
  readonly #printer: TypeScript.Printer;
  readonly #modules = new Map<string, Module>();
  readonly #labels = new Map<string, string>();
  readonly #parsed: Map<string, Parsed>;

  constructor(ts: Ts) {
    this.#ts = ts;
    this.#printer = ts.createPrinter({ removeComments: true });
    this.#parsed = parsedModules.get(ts) ?? new Map<string, Parsed>();
    parsedModules.set(ts, this.#parsed);
  }

  /** The file `spec` stands for when `from` imports it, null when it lies outside the @starci packages. A @starci import that leads nowhere is an error. */
  resolve(from: string, spec: string): string | null {
    let file: string | null = null;
    if (spec.startsWith('.')) file = path.resolve(path.dirname(from), spec);
    else if (spec.startsWith('#')) { const own = ownFolder(from), to = mapped(manifestOf(own)['imports'], spec); file = to === null ? null : path.join(own, to); }
    else if (STARCI.test(spec)) {
      const name = packageOf(spec), folder = packageFolder(from, name);
      if (folder !== null) { const manifest = manifestOf(folder), key = `.${spec.slice(name.length)}`; const to = manifest['exports'] === undefined ? (key === '.' ? String(manifest['main'] ?? 'index.js') : key) : mapped(manifest['exports'], key); file = to === null ? null : path.join(folder, to); }
    } else return null;
    if (file === null || !isFile(file)) throw new Error(`${this.label(from)} imports ${spec}, which is not installed`);
    return file;
  }

  /** A file named by its package, so the digest is the same on every machine. */
  label(file: string): string {
    let label = this.#labels.get(file);
    if (label === undefined) {
      const own = ownFolder(file);
      label = `${nameOf(own)}/${path.relative(own, file).replaceAll('\\', '/')}`;
      this.#labels.set(file, label);
    }
    return label;
  }

  isBinding(node: TypeScript.Statement): boolean {
    return this.#ts.isImportDeclaration(node) || this.#ts.isExportDeclaration(node);
  }

  text(node: TypeScript.Node, source: TypeScript.SourceFile): string {
    return this.#printer.printNode(this.#ts.EmitHint.Unspecified, node, source);
  }

  module(file: string): Module {
    const known = this.#modules.get(file);
    if (known !== undefined) return known;
    const { source, statements, names, imports, exports, stars, bare } = this.#parse(file, fs.readFileSync(file, 'utf8'));
    const module: Module = { file, source, statements, names, imports: new Map(), exports: new Map(), stars: [], bare: [] };
    this.#modules.set(file, module);
    const found = new Map<string, string | null>();
    const target = (spec: string, name: string): Target => {
      if (!found.has(spec)) found.set(spec, this.resolve(file, spec));
      return { file: found.get(spec) ?? null, name, spec };
    };
    for (const spec of bare) module.bare.push(target(spec, '*'));
    for (const [local, spec, name] of imports) module.imports.set(local, target(spec, name));
    for (const spec of stars) module.stars.push(target(spec, '*'));
    for (const [name, from] of exports) module.exports.set(name, 'local' in from ? from : target(from.spec, from.name));
    return module;
  }

  #parse(file: string, text: string): Parsed {
    const known = this.#parsed.get(file);
    if (known?.text === text) return known;
    const ts = this.#ts;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const statements: Statement[] = [], names = new Map<string, number>(), imports: [string, string, string][] = [], exports: [string, { local: string } | { spec: string; name: string }][] = [], stars: string[] = [], bare: string[] = [];
    for (const node of source.statements) {
      if (ts.isImportDeclaration(node)) {
        const spec = (node.moduleSpecifier as TypeScript.StringLiteral).text, clause = node.importClause;
        if (clause === undefined) { bare.push(spec); continue; }
        if (clause.name !== undefined) imports.push([clause.name.text, spec, 'default']);
        const bindings = clause.namedBindings;
        if (bindings !== undefined && ts.isNamespaceImport(bindings)) imports.push([bindings.name.text, spec, '*']);
        else if (bindings !== undefined) for (const element of (bindings as TypeScript.NamedImports).elements) imports.push([element.name.text, spec, (element.propertyName ?? element.name).text]);
        continue;
      }
      if (ts.isExportDeclaration(node)) {
        const spec = node.moduleSpecifier === undefined ? undefined : (node.moduleSpecifier as TypeScript.StringLiteral).text, clause = node.exportClause;
        if (clause === undefined) stars.push(spec as string);
        else if (ts.isNamespaceExport(clause)) exports.push([clause.name.text, { spec: spec as string, name: '*' }]);
        else for (const element of clause.elements) { const from = (element.propertyName ?? element.name).text; exports.push([element.name.text, spec === undefined ? { local: from } : { spec, name: from }]); }
        continue;
      }
      const declared = this.#declared(node);
      const at = statements.length;
      statements.push(this.#statement(node, source, declared.length === 0));
      const exported = ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.ExportKeyword) === true;
      const isDefault = ts.canHaveModifiers(node) && ts.getModifiers(node)?.some((modifier) => modifier.kind === ts.SyntaxKind.DefaultKeyword) === true;
      for (const name of declared) { names.set(name, at); if (exported || name === 'default') exports.push([name, { local: name }]); }
      if (isDefault) { names.set('default', at); exports.push(['default', { local: 'default' }]); }
    }
    const parsed: Parsed = { text, source, statements, names, imports, exports, stars, bare };
    this.#parsed.set(file, parsed);
    return parsed;
  }

  #declared(node: TypeScript.Statement): string[] {
    const ts = this.#ts, names: string[] = [];
    const bind = (name: TypeScript.BindingName): void => { if (ts.isIdentifier(name)) names.push(name.text); else for (const element of name.elements) if (!ts.isOmittedExpression(element)) bind(element.name); };
    if (ts.isExportAssignment(node)) return ['default'];
    if (ts.isVariableStatement(node)) for (const declaration of node.declarationList.declarations) bind(declaration.name);
    else if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node))) names.push(node.name?.text ?? 'default');
    return names;
  }

  /** The registration of a law in a canon's entry (`{ law: "<law>", rules, recommended }`): the rules it brings are digested one by one. */
  #registration(node: TypeScript.Node): boolean {
    const ts = this.#ts;
    return ts.isObjectLiteralExpression(node) && node.properties.some((property) => ts.isPropertyAssignment(property) && ts.isIdentifier(property.name) && property.name.text === 'law' && ts.isStringLiteral(property.initializer));
  }

  #statement(node: TypeScript.Statement, source: TypeScript.SourceFile, acts: boolean): Statement {
    const read = this.read(node);
    let text = this.text(node, source);
    for (const dropped of read.dropped) text = text.replace(this.text(dropped, source), '');
    return { node, text: hashText(text), ids: read.ids, data: read.data, acts, opaque: read.opaque };
  }

  /** The identifiers and data-file names of a node, and whether it runs code that no reader can follow. */
  read(node: TypeScript.Node): { ids: Set<string>; data: string[]; opaque: boolean; dropped: TypeScript.Node[] } {
    const ts = this.#ts, ids = new Set<string>(), data: string[] = [], dropped: TypeScript.Node[] = [];
    let opaque = false;
    const visit = (current: TypeScript.Node): void => {
      if (this.#registration(current)) { dropped.push(current); return; }
      if (ts.isIdentifier(current)) ids.add(current.text);
      else if (ts.isStringLiteral(current) || ts.isNoSubstitutionTemplateLiteral(current)) { const named = DATA_FILE.exec(current.text)?.[1]; if (named !== undefined) data.push(named); }
      else if (ts.isCallExpression(current)) {
        const callee = current.expression, first = current.arguments[0];
        if (callee.kind === ts.SyntaxKind.ImportKeyword) opaque = true;
        if (ts.isIdentifier(callee) && (callee.text === 'eval' || callee.text === 'Function' || (callee.text === 'require' && !(first !== undefined && ts.isStringLiteral(first))))) opaque = true;
      } else if (ts.isNewExpression(current) && ts.isIdentifier(current.expression) && current.expression.text === 'Function') opaque = true;
      ts.forEachChild(current, visit);
    };
    visit(node);
    return { ids, data, opaque, dropped };
  }

  /** Every statement the start nodes lead to. `stop` names an import the walk does not follow. */
  reach(starts: readonly { readonly module: Module; readonly ids: Iterable<string> }[], stop: (name: string, target: Target) => boolean = () => false): Reach {
    const statements = new Map<string, { module: Module; at: number }>(), outside = new Set<string>(), entered = new Set<Module>();
    const bindings = new Set<string>();
    const bind = (module: Module, name: string, target: Target | { local: string }): void => {
      const origin = 'local' in target ? ['local', target.local] : [target.spec, target.name];
      bindings.add(JSON.stringify([this.label(module.file), name, ...origin]));
    };
    const queue: { module: Module; ids: Iterable<string> }[] = [...starts];
    let opaque = false;
    const add = (module: Module, at: number): void => {
      const key = `${module.file}#${String(at)}`, statement = module.statements[at];
      if (statement === undefined || statements.has(key)) return;
      statements.set(key, { module, at });
      if (statement.opaque) opaque = true;
      enter(module);
      queue.push({ module, ids: statement.ids });
    };
    const enter = (module: Module): void => {
      if (entered.has(module)) return;
      entered.add(module);
      module.statements.forEach((statement, at) => { if (statement.acts) add(module, at); });
      for (const bare of module.bare) follow(bare);
    };
    const follow = (target: Target, seen = new Set<string>()): boolean => {
      if (target.file === null) { outside.add(target.spec); return true; }
      const key = `${target.file}\0${target.name}`;
      if (seen.has(key)) return false;
      seen.add(key);
      const module = this.module(target.file);
      enter(module);
      if (target.name === '*') {
        module.statements.forEach((_, at) => { add(module, at); });
        for (const star of module.stars) follow(star, seen);
        for (const [name, entry] of module.exports) {
          bind(module, name, entry);
          if ('local' in entry) local(module, entry.local, seen);
          else follow(entry, seen);
        }
        return true;
      }
      const own = module.exports.get(target.name);
      if (own !== undefined) { bind(module, target.name, own); if ('local' in own) local(module, own.local, seen); else follow(own, seen); return true; }
      return module.stars.map((star) => follow({ ...star, name: target.name }, seen)).some(Boolean);
    };
    const local = (module: Module, name: string, seen?: Set<string>): void => {
      const at = module.names.get(name), imported = module.imports.get(name);
      if (at !== undefined) add(module, at);
      else if (imported !== undefined && !stop(name, imported)) { bind(module, name, imported); follow(imported, seen); }
    };
    for (const start of starts) enter(start.module);
    for (let next = queue.pop(); next !== undefined; next = queue.pop()) for (const id of next.ids) local(next.module, id);
    return { bindings, statements, outside, opaque };
  }

  /** Every module of the @starci packages that `entry` imports, itself among them. */
  files(entry: string, stop: (file: string) => boolean = () => false): Module[] {
    const found = new Map<string, Module>(), queue = [entry];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (found.has(file) || stop(file)) continue;
      const module = this.module(file);
      found.set(file, module);
      for (const target of [...module.imports.values(), ...module.exports.values(), ...module.stars, ...module.bare]) if (!('local' in target) && target.file !== null) queue.push(target.file);
    }
    return [...found.values()];
  }
}

/** Every outside package `spec` brings, at its installed version with all it depends on. */
function outsideDigest(from: string, spec: string, known: Map<string, string>): string {
  if (spec.startsWith('node:')) return spec;
  const name = packageOf(spec), folder = packageFolder(from, name);
  if (folder === null) return `${name}@absent`;
  const kept = known.get(folder);
  if (kept !== undefined) return kept;
  const seen = new Map<string, string>(), queue = [folder];
  for (let at = queue.pop(); at !== undefined; at = queue.pop()) {
    if (seen.has(at)) continue;
    const manifest = manifestOf(at);
    seen.set(at, `${String(manifest['name'])}@${String(manifest['version'])}`);
    for (const section of ['dependencies', 'optionalDependencies', 'peerDependencies']) for (const need of Object.keys((manifest[section] ?? {}) as object)) { const next = packageFolder(path.join(at, 'package.json'), need); if (next !== null) queue.push(next); }
  }
  const digest = hashText([...new Set(seen.values())].sort().join('\n'));
  known.set(folder, digest);
  return digest;
}

/** A config value as text that is the same on every machine: the folder of the app is cut from paths, a function is its code, an object with a name and version (a parser) is these. */
export function portable(value: unknown, root: string): string {
  const roots = [root, root.replaceAll('\\', '/'), root.replaceAll('/', '\\')];
  const walk = (current: unknown, open: readonly unknown[]): unknown => {
    if (typeof current === 'string') return roots.reduce((text, part) => text.replaceAll(part, '<root>'), current).replaceAll('\\', '/');
    if (typeof current === 'function') return `function ${current.toString()}`;
    if (typeof current === 'bigint' || typeof current === 'symbol') return String(current);
    if (current === undefined || current === null || typeof current !== 'object') return current ?? null;
    if (open.includes(current)) return '<cycle>';
    const inside = [...open, current];
    if (current instanceof RegExp) return String(current);
    if (current instanceof Map) return walk([...current], inside);
    if (current instanceof Set) return walk([...current], inside);
    if (Array.isArray(current)) return current.map((entry) => walk(entry, inside));
    const meta = (current as { meta?: { name?: unknown; version?: unknown } }).meta;
    if (meta !== undefined && typeof meta === 'object' && typeof meta.name === 'string') return `${meta.name}@${String(meta.version ?? '')}`;
    return Object.fromEntries(Object.keys(current).sort().map((key) => [key, walk((current as Record<string, unknown>)[key], inside)]));
  };
  return JSON.stringify(walk(value, []));
}

/** The frame of a config: every block without its rules and without the slot view, in order. A block that brings rules alone is no part of it. */
function frameOf(config: readonly ConfigBlock[], root: string): string {
  const blocks = config.flatMap((block) => {
    const rest = Object.fromEntries(Object.entries(block).filter(([key]) => !['rules', 'plugins', 'settings', 'name'].includes(key)));
    const starci = block.settings?.['starci'];
    const settings = block.settings === undefined ? undefined : { ...block.settings, ...(starci !== null && typeof starci === 'object' ? { starci: Object.fromEntries(Object.entries(starci).filter(([key]) => key !== 'hfs')) } : {}) };
    const bringsRulesAlone = block.rules !== undefined && Object.keys(rest).every((key) => key === 'files' || key === 'ignores') && settings === undefined;
    return bringsRulesAlone ? [] : [{ ...rest, ...(settings === undefined ? {} : { settings }) }];
  });
  return portable(blocks, root);
}

/** A manifest as text without what a release alone moves: its number, the digest of its source, and the pins of the packages released with it. */
function manifestCode(text: string): string {
  const manifest = JSON.parse(text) as Record<string, unknown>;
  const said = Object.entries(manifest).filter(([key]) => key !== 'version' && !key.startsWith('starciSource')).map(([key, value]) => [key, /ependencies$/u.test(key) && value !== null && typeof value === 'object'
    ? Object.fromEntries(Object.entries(value).map(([name, range]) => [name, STARCI.test(name) ? '' : range as unknown])) : value]);
  return JSON.stringify(Object.fromEntries(said));
}

/** The digest of what one package holds: its JavaScript and its data. */
function packageContent(folder: string): string {
  const lines: string[] = [];
  const visit = (at: string): void => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1))) {
      const file = path.join(at, entry.name);
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') visit(file); }
      else if (/\.(?:[cm]?js|ya?ml|json)$/u.test(entry.name)) lines.push(`${path.relative(folder, file).replaceAll('\\', '/')}\0${hashText(at === folder && entry.name === 'package.json' ? manifestCode(fs.readFileSync(file, 'utf8')) : fs.readFileSync(file, 'utf8'))}`);
    }
  };
  visit(folder);
  return hashText(lines.join('\n'));
}

/** The data files of an hfs runtime by base name, each as the digest of its content. */
function dataFiles(runtime: string): (name: string) => string {
  const byName = new Map<string, string[]>(), digests = new Map<string, string>();
  const visit = (at: string): void => {
    for (const entry of fs.readdirSync(at, { withFileTypes: true })) {
      if (entry.isDirectory()) { if (entry.name !== 'node_modules') visit(path.join(at, entry.name)); }
      else if (/\.(?:ya?ml|json)$/u.test(entry.name) && entry.name !== 'package.json') byName.set(entry.name, [...(byName.get(entry.name) ?? []), path.join(at, entry.name)]);
    }
  };
  if (fs.existsSync(runtime)) visit(runtime);
  return (name) => {
    let known = digests.get(name);
    if (known === undefined) { known = hashText((byName.get(name) ?? []).sort().map((file) => fs.readFileSync(file, 'utf8')).join('\0')); digests.set(name, known); }
    return byName.has(name) ? `${name}=${known}` : '';
  };
}

/** A registration may attach code to a rule, or let another helper observe its metadata.
 * Reject named, computed and destructured reads before considering any member of this canon.
 * Walk the actual statements, including registration nodes the ordinary digest treats per rule. */
function readsRegistration(ts: Ts, shared: Reach): boolean {
  if (shared.outside.size !== 0) return true;
  const inspects = (module: Module, node: TypeScript.Node): boolean => {
    if (ts.isCallExpression(node) && !ts.isPropertyAccessExpression(node.expression)) {
      if (!ts.isIdentifier(node.expression)) return true;
      const at = module.names.get(node.expression.text), call = at === undefined ? undefined : module.statements[at]?.node;
      if (!call || !ts.isVariableStatement(call) || call.declarationList.declarations.length !== 1) return true;
      const fn = call.declarationList.declarations[0]?.initializer;
      if (!fn || !ts.isArrowFunction(fn) || fn.parameters.length !== 1 || !ts.isIdentifier(fn.body)) return true;
      const arg = fn.parameters[0];
      if (!arg || !ts.isIdentifier(arg.name) || arg.initializer || fn.body.text !== arg.name.text) return true;
    }
    // A registrar is a table assembly. An arbitrary method can save the metadata for the visitor.
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) &&
      !['keys', 'entries', 'fromEntries', 'assign', 'push', 'map', 'flatMap'].includes(node.expression.name.text)) return true;
    if (ts.isElementAccessExpression(node) || ts.isObjectBindingPattern(node) || ts.isSpreadAssignment(node)) return true;
    if (ts.isPropertyAccessExpression(node) && ['meta', 'messages', 'values', 'getOwnPropertyDescriptors', 'getOwnPropertyDescriptor', 'stringify'].includes(node.name.text)) return true;
    if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression) && node.expression.name.text === 'entries') {
      const target = node.arguments[0];
      if (!target || !ts.isPropertyAccessExpression(target) || !['rules', 'recommended'].includes(target.name.text)) return true;
    }
    if (ts.isIdentifier(node) && ['Reflect', 'Proxy', 'globalThis', 'eval', 'Function', 'require', 'createRequire', 'constructor', 'process'].includes(node.text)) return true;
    return ts.forEachChild(node, (child) => inspects(module, child) || undefined) === true;
  };
  return [...shared.statements.values()].some(({ module, at }) => inspects(module, (module.statements[at] as Statement).node));
}

/** An alternative statement hash is only evidence about files where this rule reported nothing.
 * Accept one plain rule object, registered by name, with a literal message map and its original method.
 * Its binding and the rules table must not be read back by the law (including its helpers). A wrapper,
 * alias, dynamic definition, use of the receiver, or a path back into this module gets no shortcut.
 * Slice AST positions, not string matches: the very same text may also occur in a predicate. */
function messageBehavior(ts: Ts, owner: Module, binding: TypeScript.Identifier, rule: unknown, reach: Reach, index: Module, modules: readonly Module[]): { statement: Statement; text: string } | undefined {
  // A third-party helper, filesystem access or a path back through the public plugin can
  // inspect the changed text. Only the compiler's node predicates and flag constants are local.
  if ([...reach.outside].some((spec) => spec !== 'typescript')) return undefined;
  for (const module of modules) {
    for (const target of [...module.imports.values(), ...module.stars, ...module.bare, ...module.exports.values()]) {
      if (!('local' in target) && target.file === owner.file &&
        (module !== index || !['rules', 'recommended'].includes(target.name))) return undefined;
    }
  }
  // A declaration outside the published registration can still run at module load and read the rule table.
  for (const [name, target] of index.imports) {
    if (target.file === owner.file && target.name === 'rules' && index.statements.some((s) => s.ids.has(name))) return undefined;
  }
  const at = owner.names.get(binding.text), table = owner.names.get('rules');
  const statement = at === undefined ? undefined : owner.statements[at];
  if (statement === undefined || table === undefined || !ts.isVariableStatement(statement.node)) return undefined;
  const list = statement.node.declarationList, declaration = list.declarations[0];
  if ((list.flags & ts.NodeFlags.Const) === 0 || list.declarations.length !== 1 || !declaration || !ts.isIdentifier(declaration.name)) return undefined;
  const object = declaration.initializer;
  if (!object || !ts.isObjectLiteralExpression(object) || object.properties.length !== 2) return undefined;
  const create = object.properties.find((p) => ts.isMethodDeclaration(p) && ts.isIdentifier(p.name) && p.name.text === 'create');
  const meta = object.properties.find((p) => ts.isPropertyAssignment(p) && ts.isIdentifier(p.name) && p.name.text === 'meta');
  if (!create || !meta || !ts.isPropertyAssignment(meta) || !ts.isObjectLiteralExpression(meta.initializer)) return undefined;
  if (rule === null || typeof rule !== 'object' || Object.getPrototypeOf(rule) !== Object.prototype) return undefined;
  const method: unknown = Object.getOwnPropertyDescriptor(rule, 'create')?.value;
  if (typeof method !== 'function' || Function.prototype.toString.call(method) !== create.getText(owner.source)) return undefined;

  const literal = (node: TypeScript.ObjectLiteralExpression): Map<string, TypeScript.Expression> | undefined => {
    const fields = new Map<string, TypeScript.Expression>();
    for (const p of node.properties) {
      if (!ts.isPropertyAssignment(p) || !(ts.isIdentifier(p.name) || ts.isStringLiteral(p.name)) || p.name.text === '__proto__' || fields.has(p.name.text)) return undefined;
      fields.set(p.name.text, p.initializer);
    }
    return fields;
  };
  const messages = literal(meta.initializer)?.get('messages');
  const fields = messages && ts.isObjectLiteralExpression(messages) ? literal(messages) : undefined;
  if (fields === undefined || fields.size === 0) return undefined;
  const roster = owner.statements[table]?.node;
  if (!roster || !ts.isVariableStatement(roster)) return undefined;
  const rosterName = roster.declarationList.declarations[0]?.name;
  if (roster.declarationList.declarations.length !== 1 || !rosterName || !ts.isIdentifier(rosterName) || rosterName.text !== 'rules') return undefined;
  const escapes = (node: TypeScript.Node): boolean => {
    if (node === binding || node === declaration.name || node === rosterName) return false;
    if (ts.isIdentifier(node) && (node.text === binding.text || node.text === 'rules')) return true;
    if (ts.isIdentifier(node) && ['process', 'globalThis', 'Reflect', 'Proxy', 'require', 'eval', 'Function'].includes(node.text)) return true;
    if (node.kind === ts.SyntaxKind.ThisKeyword || node.kind === ts.SyntaxKind.SuperKeyword || ts.isMetaProperty(node)) return true;
    return ts.forEachChild(node, (child) => escapes(child) || undefined) === true;
  };
  if (escapes(owner.source) || [...owner.imports.values()].some((to) => to.file === owner.file)) return undefined;
  for (const { module, at: offset } of reach.statements.values()) {
    const item = module.statements[offset];
    if (!item || item.opaque || module === index || [...module.imports.values()].some((to) => to.file === index.file)) return undefined;
    const unsafe = (node: TypeScript.Node): boolean => {
      if (ts.isIdentifier(node) && ['require', 'globalThis', 'Reflect', 'Proxy', 'process', 'Function', 'eval', 'createRequire', 'constructor'].includes(node.text)) return true;
      if (ts.isIdentifier(node) && module.imports.get(node.text)?.spec === 'typescript') {
        const parent = node.parent;
        if (!ts.isPropertyAccessExpression(parent) || parent.expression !== node || !/^(?:is[A-Z]\w*|TypeFlags)$/u.test(parent.name.text)) return true;
      }
      if (ts.isPropertyAssignment(node) && ts.isIdentifier(node.name) && node.name.text === 'law' && ts.isStringLiteral(node.initializer)) return true;
      if (ts.isMetaProperty(node) || node.kind === ts.SyntaxKind.ThisKeyword || node.kind === ts.SyntaxKind.SuperKeyword) return true;
      return ts.forEachChild(node, (child) => unsafe(child) || undefined) === true;
    };
    if (unsafe(item.node)) return undefined;
    if (item !== statement && (item.ids.has('messages') || item.ids.has('rules'))) return undefined;
  }
  const metadata: unknown = Object.getOwnPropertyDescriptor(rule, 'meta')?.value;
  if (metadata === null || typeof metadata !== 'object') return undefined;
  const live: unknown = Object.getOwnPropertyDescriptor(metadata, 'messages')?.value;
  if (live === null || typeof live !== 'object' || Object.keys(live).length !== fields.size) return undefined;
  const parts: string[] = [];
  let start = statement.node.getStart(owner.source);
  for (const [key, value] of fields) {
    if (!ts.isStringLiteral(value) || value.text.trim() === '' || Object.getOwnPropertyDescriptor(live, key)?.value !== value.text) return undefined;
    parts.push(owner.source.text.slice(start, value.getStart(owner.source)), JSON.stringify(value.text.match(/\{\{[^{}]*\}\}/gu) ?? []));
    start = value.end;
  }
  parts.push(owner.source.text.slice(start, statement.node.end));
  return { statement, text: hashText(canonicalJson(parts)) };
}

/** The digest of what a reach holds: its statements, the data files these name and the packages from elsewhere. */
function reachDigest(installed: Installed, data: (name: string) => string, outside: Map<string, string>): (reach: Reach, from: string, copy?: { statement: Statement; text: string }) => string {
  return (reach, from, copy) => {
    const lines = new Set<string>(reach.bindings);
    // Swapping two imported aliases can change a predicate without changing the set of
    // declarations it reaches. Message-only reuse also requires identical bindings.
    if (copy) {
      for (const module of new Set([...reach.statements.values()].map((entry) => entry.module))) {
        for (const node of module.source.statements) {
          if (installed.isBinding(node)) lines.add(`${installed.label(module.file)}\0${installed.text(node, module.source)}`);
        }
      }
    }
    // the statements that act keep their order in their module; a declaration is found by name, so its place says nothing
    const acting = new Map<Module, number[]>();
    for (const { module, at } of reach.statements.values()) {
      const statement = module.statements[at] as Statement;
      if (statement.acts) acting.set(module, [...(acting.get(module) ?? []), at]);
      else lines.add(`${installed.label(module.file)}\0${copy?.statement === statement ? copy.text : statement.text}`);
      for (const name of statement.data) lines.add(data(name));
    }
    for (const [module, places] of acting) lines.add(`${installed.label(module.file)}\0${places.sort((a, b) => a - b).map((at) => (module.statements[at] as Statement).text).join()}`);
    for (const spec of reach.outside) lines.add(`${spec}\0${outsideDigest(from, spec, outside)}`);
    return hashText([...lines].sort().join('\n'));
  };
}

/**
 * The digest of the code of @starci/hfs that does a job, by statement: what `starts` reaches from the names it exports, and the whole text of the files it runs by their path
 * (`runs`: no import names them). A module it loads by a computed name is a package of the app, and what that says is held by whoever keeps a record of it.
 */
export function codeDigest({ ts, hfs, starts, runs }: { ts: Ts; hfs: string; starts: Readonly<Record<string, readonly string[]>>; runs: readonly string[] }): string {
  const installed = new Installed(ts), inHfs = (file: string): string => path.join(hfs, ...file.split('/'));
  const from = Object.entries(starts).map(([file, ids]) => {
    const module = installed.module(inHfs(file));
    for (const id of ids) if (!module.names.has(id)) throw new Error(`${file} of @starci/hfs has no ${id}`);
    return { module, ids };
  });
  const digest = reachDigest(installed, dataFiles(path.join(hfs, 'runtime')), new Map());
  return combineHashes({ reach: digest(installed.reach(from), path.join(hfs, 'package.json')), ...Object.fromEntries(runs.map((file) => [file, hashText(installed.module(inHfs(file)).statements.map((statement) => statement.text).join())])) });
}

/** Only a module imported for one literal FileRule can lend it a private implementation.
 * A second reader, a re-export, a computed registration or an opaque call leaves the code shared. */
function fileRuleOwners(ts: Ts, installed: Installed, entry: string, modules: readonly Module[]): Map<Module, string> {
  const owners = new Map<Module, string>();
  const check = installed.module(entry);
  const declaration = check.statements.find(({ node }) => ts.isFunctionDeclaration(node) && node.name?.text === 'perFileRules');
  if (!declaration || !ts.isFunctionDeclaration(declaration.node) || check.statements.some((s) => s.opaque)) return owners;
  const body = declaration.node.body;
  const first = body?.statements[0];
  if (!first || body?.statements.length !== 1 || !ts.isReturnStatement(first) || !first.expression || !ts.isArrayLiteralExpression(first.expression)) return owners;
  const ids = new Set<string>(), imports = new Map<string, Set<string>>();
  for (const item of first.expression.elements) {
    if (!ts.isObjectLiteralExpression(item)) return owners;
    const fields = new Set<string>();
    for (const property of item.properties) {
      if (!ts.isPropertyAssignment(property) || !ts.isIdentifier(property.name) || fields.has(property.name.text) ||
        !['id', 'run', 'readsContent', 'deps'].includes(property.name.text)) return owners;
      fields.add(property.name.text);
    }
    if (!fields.has('run') || installed.read(item).dropped.length > 0) return owners;
    const id = item.properties.filter(ts.isPropertyAssignment).find((prop) => ts.isIdentifier(prop.name) && prop.name.text === 'id')?.initializer;
    if (!id || !ts.isStringLiteral(id) || ids.has(id.text)) return owners;
    ids.add(id.text);
    for (const name of installed.read(item).ids) {
      const target = check.imports.get(name);
      if (!target?.file) continue;
      const names = imports.get(target.file) ?? new Set<string>();
      names.add(id.text);
      imports.set(target.file, names);
    }
  }
  const shared = new Set<string>();
  // A local module can also be opened through import() or require(), outside the static graph.
  // Computed imports and requires in active code have no provable target. A bare external package is unrelated.
  const reached = installed.reach([{ module: check, ids: check.names.keys() }]).statements;
  // These calls resolve an installed package manifest or the app's own boot source.
  // Require both the local loader and the origin of its argument in the same block.
  // A free require, a parameter or an unknown initializer cannot prove that boundary.
  const outside = (call: TypeScript.CallExpression, arg: TypeScript.Expression): boolean => {
    if (!ts.isIdentifier(arg)) return false;
    let block: TypeScript.Node | undefined = call.parent;
    while (block && !ts.isBlock(block)) {
      if (ts.isFunctionLike(block)) return false;
      block = block.parent;
    }
    if (!block) return false;
    const values = new Map<string, TypeScript.Expression>();
    for (const line of block.statements) {
      if (!ts.isVariableStatement(line) || !(line.declarationList.flags & ts.NodeFlags.Const)) continue;
      for (const item of line.declarationList.declarations) {
        if (ts.isIdentifier(item.name) && item.initializer) values.set(item.name.text, item.initializer);
      }
    }
    const loader = values.get('require'), input = values.get(arg.text);
    if (!loader || !ts.isCallExpression(loader) || !ts.isIdentifier(loader.expression) || !input) return false;
    const root = loader.arguments[0];
    if (!root || !ts.isIdentifier(root)) return false;
    if (loader.expression.text === 'createRequire' && root.text === arg.text) {
      return ts.isCallExpression(input) && ts.isIdentifier(input.expression) && input.expression.text === 'packageAt'
        && ts.isPropertyAccessExpression(call.parent) && call.parent.name.text === 'version';
    }
    const file = ts.isConditionalExpression(input) && input.whenFalse.kind === ts.SyntaxKind.NullKeyword ? input.whenTrue : input;
    if (loader.expression.text !== 'sourceLoader' || !ts.isCallExpression(file) || !ts.isPropertyAccessExpression(file.expression)) return false;
    const base = file.arguments[0];
    return file.expression.name.text === 'join' && ts.isIdentifier(file.expression.expression) && file.expression.expression.text === 'path'
      && base !== undefined && ts.isIdentifier(base) && base.text === root.text && loader.arguments.some((a) => ts.isIdentifier(a) && a.text === arg.text);
  };
  const loadsLocal = (node: TypeScript.Node, active: boolean): boolean => {
    if (ts.isCallExpression(node)) {
      const dynamic = node.expression.kind === ts.SyntaxKind.ImportKeyword;
      if (dynamic || (ts.isIdentifier(node.expression) && node.expression.text === 'require')) {
        const spec = node.arguments[0];
        if (!spec || !ts.isStringLiteralLike(spec)) return active && (dynamic || !spec || !outside(node, spec));
        if (/^(?:[.#/]|file:|@starci\/)/u.test(spec.text)) return true;
      }
    }
    return ts.forEachChild(node, (child) => loadsLocal(child, active) || undefined) === true;
  };
  for (const module of modules) {
    if (module.statements.some((s, at) => (s.opaque || s.ids.has('require')) && loadsLocal(s.node, reached.has(`${module.file}#${String(at)}`)))) return owners;
    for (const target of [...module.exports.values(), ...module.bare, ...module.stars]) {
      if ('local' in target) {
        const file = module.imports.get(target.local)?.file;
        if (file) shared.add(file);
      } else if (target.file) shared.add(target.file);
    }
    for (const [name, target] of module.imports) {
      if (!target.file || !imports.has(target.file)) continue;
      if (module !== check || target.name === '*' || check.statements.some((s) => s !== declaration && s.ids.has(name))) shared.add(target.file);
    }
  }
  for (const module of modules) {
    const names = imports.get(module.file);
    if (names?.size !== 1 || shared.has(module.file) || module.statements.some((s) => s.opaque || s.acts || s.ids.has('require') || s.ids.has('createRequire'))) continue;
    // Initializers that call or capture a local function make that function part of the shared initialization too.
    const locals = new Set([...module.names].flatMap(([name, at]) => deferred(ts, (module.statements[at] as Statement).node) ? [name] : []));
    if (module.statements.some((s) => !deferred(ts, s.node) && [...s.ids].some((id) => locals.has(id)))) continue;
    for (const name of names) owners.set(module, name);
  }
  return owners;
}

/** Keep the top-level code, dependency edges and all data in the common judge. Only function declarations and deferred initializers are private. */
function deferred(ts: Ts, node: TypeScript.Statement): boolean {
  return ts.isFunctionDeclaration(node) || (ts.isVariableStatement(node) && node.declarationList.declarations.every(({ name, initializer }) =>
    ts.isIdentifier(name) && initializer !== undefined && (ts.isArrowFunction(initializer) || ts.isFunctionExpression(initializer))));
}

/** The digest of a tool that is judged by as a whole (the stylesheet judge): the code of every module its entry reaches, the data these name, and its packages from elsewhere. */
export function toolDigest({ ts, entry, sideRoot, tools, fileRules }: { ts: Ts; entry: string; sideRoot: string; tools: readonly string[]; fileRules?: Map<string, string> }): string {
  const installed = new Installed(ts), outside = new Map<string, string>(), lines = new Set<string>();
  const hfs = packageFolder(entry, '@starci/hfs');
  // The content rules (the run that asks `fileRules`) never call the architecture machine, whose verdicts have records of their own: a changed mold judges no file again.
  const machine = fileRules === undefined ? null : path.join(path.dirname(entry), 'architecture', 'index.mjs');
  const modules = installed.files(entry, (file) => machine !== null && path.resolve(file) === path.resolve(machine));
  const data = hfs === null ? (): string => '' : dataFiles(path.join(hfs, 'runtime'));
  const owners = fileRules ? fileRuleOwners(ts, installed, entry, modules) : undefined;
  const privateCode = new Map<string, string[]>();
  for (const module of modules) {
    const owner = owners?.get(module);
    const common = owner === undefined ? module.statements : module.statements.filter((s) => !deferred(ts, s.node));
    const label = installed.label(module.file);
    lines.add(`${label}\0${common.map((statement) => statement.text).join()}`);
    if (fileRules) {
      // Import and export bindings carry meaning even when they reach the very same files.
      for (const node of module.source.statements) if (installed.isBinding(node)) lines.add(`${label}\0${installed.text(node, module.source)}`);
    }
    if (owner !== undefined) {
      const functions = module.statements.filter((s) => deferred(ts, s.node)).map((s) => installed.text(s.node, module.source));
      privateCode.set(owner, [...(privateCode.get(owner) ?? []), `${label}\0${functions.join('\n')}`]);
    }
    for (const statement of module.statements) for (const name of statement.data) lines.add(data(name));
    for (const target of [...module.imports.values(), ...module.bare]) if (target.file === null) lines.add(`${target.spec}\0${outsideDigest(module.file, target.spec, outside)}`);
  }
  for (const [id, code] of privateCode) fileRules?.set(id, hashText(code.sort().join('\n')));
  for (const tool of tools) lines.add(`${tool}\0${outsideDigest(path.join(sideRoot, 'package.json'), tool, outside)}`);
  return hashText([...lines].sort().join('\n')).slice(0, 16);
}

/** What the slot view of a side is opened with: the manifest shipped beside the canon, and the app's declaration read through it. */
async function openedView(hfs: string, sideRoot: string): Promise<unknown> {
  const { openHfs } = await import(pathToFileURL(path.join(hfs, 'runtime', 'scripts', 'hfs', 'slots.mjs')).href) as { openHfs?: (input: { root: string; repoRoot: string }) => { manifest: unknown; repo: unknown } };
  if (openHfs === undefined) throw new Error('the slot manifest of @starci/hfs has no openHfs');
  const { manifest, repo } = openHfs({ root: path.join(hfs, 'runtime'), repoRoot: sideRoot });
  return { manifest, repo };
}

/** What a side's rules are made of. Throws when a package cannot be read; the caller then judges the side whole. */
export async function ruleTable({ ts, packages, config, sideRoot, appRoot, manifests, view, lawModules = (file) => import(pathToFileURL(file).href) as Promise<{ rules?: Record<string, unknown> }> }: {
  ts: Ts;
  /** The lint packages of the side: the canon and, for the front end, the Grammar lint. */
  packages: readonly LintPackage[];
  /** The config as ESLint loads it for the side. */
  config: readonly ConfigBlock[];
  sideRoot: string;
  appRoot: string;
  /** The digest of every manifest of the app: the app's own rules may read them. */
  manifests: string;
  /** What the slot view is opened with, when the caller opened it. */
  view?: unknown;
  /** Loads a module of a lint package in this process: the very instance the package itself runs. */
  lawModules?: (file: string) => Promise<{ readonly rules?: Readonly<Record<string, unknown>> }>;
}): Promise<RuleTable> {
  const installed = new Installed(ts);
  const outside = new Map<string, string>();
  const behavior: Record<string, string> = {};
  const rules: Record<string, string> = {}, graph: string[] = [], program: string[] = [], deep: string[] = [], noted: string[] = [], disk: string[] = [], scripts: string[] = [], declaration: string[] = [], untyped: string[] = [], unfollowed: string[] = [];
  const settingsOf = (rule: string): string => portable(config.flatMap((block) => (block.rules !== undefined && rule in block.rules ? [{ files: block['files'], ignores: block['ignores'], entry: block.rules[rule] }] : [])), appRoot);
  const configured = [...new Set(config.flatMap((block) => Object.keys(block.rules ?? {})))].filter(rule => !HFS_EDITOR_RULES.has(rule)).sort();
  const first = packages[0];
  if (first === undefined) throw new Error('no lint package is installed');
  const hfs = packageFolder(first.entry, '@starci/hfs');
  if (hfs === null) throw new Error('@starci/hfs is not installed beside the lint canon');
  const data = dataFiles(path.join(hfs, 'runtime'));
  const everything = hashText([...new Set([hfs, ...packages.map((entry) => ownFolder(entry.entry)), ...packages.flatMap((entry) => installed.files(entry.entry).map((module) => ownFolder(module.file)))])].map((folder) => `${nameOf(folder)}\0${packageContent(folder)}`).sort().join('\n'));

  const digestOf = reachDigest(installed, data, outside);
  // what the door does is told by its notes, not by its names
  const reads = (reach: Reach, name: string): boolean => [...reach.statements.values()].some(({ module, at }) => !DOOR.test(module.file) && (module.statements[at] as Statement).ids.has(name));

  // the slot view: the code that answers, and the value it answers from
  const viewStarts = Object.entries(VIEW_CODE).flatMap(([file, names]) => {
    const module = installed.module(path.join(hfs, 'runtime', 'scripts', 'hfs', file));
    return names.map((name) => { if (!module.names.has(name)) throw new Error(`the slot view of @starci/hfs has no ${name}`); return { module, ids: [name] }; });
  });
  const viewDigest = combineHashes({ code: digestOf(installed.reach(viewStarts), first.entry), value: hashText(portable(view ?? await openedView(hfs, sideRoot), appRoot)) });

  for (const { entry, loaded } of packages) {
    const plugin = loaded.default as { rules?: Readonly<Record<string, unknown>> } | undefined;
    const prefix = config.flatMap((block) => Object.entries(block.plugins ?? {})).find(([, candidate]) => candidate === plugin)?.[0];
    if (plugin?.rules === undefined || prefix === undefined) throw new Error(`the config of the side does not lint with the plugin of ${path.basename(ownFolder(entry))}`);
    const modules = installed.files(entry).filter((module) => ownFolder(module.file) !== hfs);
    const index = installed.module(entry);
    const isTable = (_name: string, target: Target): boolean => target.name === 'rules' || target.name === 'recommended';
    // what the entry does to the rules it publishes, and what any module of the package does to a value of another one
    const alters = modules.flatMap((module) => module.statements.filter((statement) => statement.acts && [...statement.ids].some((id) => module.imports.has(id))).map((statement) => ({ module, ids: statement.ids })));
    const shared = installed.reach([{ module: index, ids: ['default'] }, ...alters], isTable);
    const registrationSafe = !readsRegistration(ts, shared);
    const sharedDigest = combineHashes({ reach: digestOf(shared, entry), acts: hashText(alters.map(({ module, ids }) => `${installed.label(module.file)}\0${[...ids].sort().join()}`).sort().join('\n')) });

    // where each published rule is declared: the law module whose `rules` holds the very object the plugin runs
    const declaredIn = new Map<string, { module: Module; ids: Iterable<string>; text: string; binding?: TypeScript.Identifier | undefined }[]>();
    for (const module of modules) {
      const at = module.names.get('rules');
      if (at === undefined || module === index || !module.exports.has('rules')) continue;
      const statement = module.statements[at] as Statement;
      const table = (await lawModules(module.file)).rules ?? {};
      const own = propertiesOf(ts, statement.node);
      for (const [name, rule] of Object.entries(table)) {
        if (plugin.rules[name] !== rule) continue;
        const node = own?.get(name);
        const start = node === undefined ? { module, ids: ['rules'], text: '' } : { module, ids: installed.read(node).ids, text: installed.text(node, module.source), binding: ts.isIdentifier(node) ? node : undefined };
        declaredIn.set(name, [...(declaredIn.get(name) ?? []), start]);
      }
    }
    const inputs = Array.isArray(loaded.crossFileInputs) ? loaded.crossFileInputs as { rule?: unknown }[] : [];
    for (const name of Object.keys(plugin.rules).sort()) {
      const full = `${prefix}/${name}`;
      if (!configured.includes(full)) continue;
      const starts = declaredIn.get(name);
      const setting = { setting: hashText(settingsOf(full)), inputs: hashText(portable(inputs.filter((input) => input.rule === full || input.rule === name), appRoot)) };
      let isGraph = false;
      const reach = starts === undefined ? null : installed.reach(starts, (imported, target) => { const cut = GRAPH_BUILDERS.has(imported) || GRAPH_BUILDERS.has(target.name); if (cut) isGraph = true; return cut; });
      if (starts === undefined || reach === null || reach.opaque || shared.opaque) {
        rules[full] = combineHashes({ ...setting, everything });
        unfollowed.push(full);
        // A rule nobody can follow may read source bodies, manifests and the app declaration directly.
        program.push(full);
        deep.push(full);
        disk.push(full);
        scripts.push(full);
        declaration.push(full);
        continue;
      }
      const names = (list: readonly string[]): boolean => list.some((name) => reads(reach, name) || reads(shared, name) || starts.some((start) => [...start.ids].includes(name)));
      if (isGraph) graph.push(full);
      else {
        if (names([PROGRAM_SOURCES])) program.push(full);
        const opens = [...reach.statements.values()].some(({ module }) => DOOR.test(module.file));
        const door = modules.some((module) => DOOR.test(module.file)) && !names(PAST_DOOR), throughDoor = door && opens;
        // beside the door a rule also goes past, its notes do not say all it read: they are asked as well, never instead
        if (!door && opens) noted.push(full);
        if (!names(NEEDS_PROGRAM) && !throughDoor) untyped.push(full);
        else if (door) { if (throughDoor) noted.push(full); }
        else if (names(TO_DECLARATION) && names(BEYOND_TYPES)) deep.push(full);
        // it can open a file by itself: of an imported one the typed record holds no content, and a manifest it reads may be declared nowhere
        if ([...reach.outside, ...shared.outside].some((spec) => READS_DISK.test(spec))) {
          disk.push(full);
          if (!deep.includes(full)) deep.push(full);
          if (names(['scripts'])) scripts.push(full);
          if ([...reach.statements.values(), ...shared.statements.values()].some(({ module, at }) => (module.statements[at] as Statement).data.includes('hfs.json'))) declaration.push(full);
        }
      }
      const inputsOfRule = { ...setting, shared: sharedDigest, own: hashText(starts.map((start) => start.text).join('\0')), ...(reads(reach, 'settings') || reads(shared, 'settings') ? { view: viewDigest } : {}) };
      rules[full] = combineHashes({ ...inputsOfRule, reach: digestOf(reach, entry) });
      const start = starts.length === 1 ? starts[0] : undefined;
      if (!isGraph && start?.binding && registrationSafe) {
        const copy = messageBehavior(ts, start.module, start.binding, plugin.rules[name], reach, index, modules);
        if (copy !== undefined) behavior[full] = combineHashes({ ...inputsOfRule, reach: digestOf(reach, entry, copy) });
      }
    }
  }
  // a rule of anyone else's plugin: its code is in the frame, by the version of its package; what it can reach is told by the files it loads
  const doorsOf = outsideDoors(config, first.entry);
  for (const rule of configured) {
    if (rule in rules) continue;
    rules[rule] = rule.startsWith(OWN_RULES) ? combineHashes({ setting: hashText(settingsOf(rule)), manifests }) : hashText(settingsOf(rule));
    if (!rule.includes('/')) continue;
    const doors = doorsOf(rule);
    if (doors.program) program.push(rule);
    if (doors.deep) deep.push(rule);
    if (doors.disk) disk.push(rule);
    if (doors.disk && doors.scripts) scripts.push(rule);
    if (doors.disk && doors.declaration) declaration.push(rule);
  }

  const toolchain = [...new Set(['eslint', 'typescript', ...packages.flatMap((entry) => installed.files(entry.entry).filter((module) => ownFolder(module.file) !== hfs).flatMap((module) => [...module.imports.values()].flatMap((target) => (target.file === null ? [target.spec] : []))))])].sort();
  const frame = combineHashes({ config: hashText(frameOf(config, appRoot)), tools: hashText(toolchain.map((spec) => `${spec}\0${outsideDigest(spec === 'eslint' || spec === 'typescript' ? path.join(sideRoot, 'package.json') : first.entry, spec, outside)}`).join('\n')) });
  return { frame, ...(Object.keys(behavior).length === 0 ? {} : { behavior }), rules: Object.fromEntries(Object.entries(rules).sort(([a], [b]) => (a < b ? -1 : 1)).map(([rule, digest]) => [rule, digest.slice(0, 16)])), graph: graph.sort(), program: program.sort(), deep: deep.sort(), noted: noted.sort(), disk: disk.sort(), scripts: scripts.sort(), declaration: declaration.sort(), untyped: untyped.sort(), unfollowed: unfollowed.sort() };
}

type Doors = Readonly<Record<keyof typeof OUTSIDE_DOORS, boolean>>;
interface LoadedModule { readonly filename: string; readonly exports: unknown; readonly children: readonly LoadedModule[] }

/**
 * What a rule of a plugin from elsewhere can reach, by the code of the files its module loads. A rule whose module is not found (a plugin that is no CommonJS, one that wraps
 * its rules) is answered by every file of its package; a plugin that names no package, and the app's own rules, may reach everything.
 */
function outsideDoors(config: readonly ConfigBlock[], from: string): (rule: string) => Doors {
  const every: Doors = { deep: true, disk: true, program: true, scripts: true, declaration: true }, names = Object.keys(OUTSIDE_DOORS) as (keyof Doors)[];
  const plugins = new Map(config.flatMap((block) => Object.entries(block.plugins ?? {})));
  const texts = new Map<string, Doors>(), packages = new Map<string, Doors>();
  const doorsIn = (file: string): Doors => {
    let doors = texts.get(file);
    if (doors === undefined) { const text = fs.readFileSync(file, 'utf8'); doors = Object.fromEntries(names.map((name) => [name, OUTSIDE_DOORS[name].test(text)])) as Doors; texts.set(file, doors); }
    return doors;
  };
  const all = (files: Iterable<string>): Doors => { const found = [...files].map(doorsIn); return Object.fromEntries(names.map((name) => [name, found.some((doors) => doors[name])])) as Doors; };
  const isRule = (value: unknown): boolean => value !== null && typeof value === 'object' && typeof (value as { create?: unknown }).create === 'function';
  const declaredBy = new Map<unknown, LoadedModule>();
  for (const loaded of Object.values(createRequire(from).cache) as (LoadedModule | undefined)[]) {
    const exported = loaded?.exports;
    if (loaded === undefined || exported === null || typeof exported !== 'object' || !/[\\/]node_modules[\\/]/u.test(loaded.filename)) continue;
    const own = isRule(exported) ? [exported] : [(exported as { default?: unknown }).default, (exported as { rule?: unknown }).rule].filter(isRule);
    for (const rule of own) if (!declaredBy.has(rule)) declaredBy.set(rule, loaded);
  }
  const filesOf = (start: LoadedModule): Set<string> => {
    const seen = new Set<LoadedModule>(), waiting = [start];
    for (let next = waiting.pop(); next !== undefined; next = waiting.pop()) {
      if (seen.has(next) || !/\.[cm]?js$/u.test(next.filename) || /[\\/]node_modules[\\/](?:typescript|eslint)[\\/]/u.test(next.filename)) continue;
      seen.add(next);
      waiting.push(...next.children);
    }
    return new Set([...seen].map((loaded) => loaded.filename));
  };
  const packageDoors = (name: string): Doors => {
    const known = packages.get(name);
    if (known !== undefined) return known;
    const folder = packageFolder(from, name);
    const files = folder === null ? [] : (fs.readdirSync(folder, { recursive: true }) as string[]).filter((file) => /\.[cm]?js$/u.test(file) && !/(?:^|[\\/])node_modules[\\/]/u.test(file)).map((file) => path.join(folder, file));
    const doors = files.length === 0 ? every : all(files);
    packages.set(name, doors);
    return doors;
  };
  return (rule) => {
    const at = rule.lastIndexOf('/'), plugin = plugins.get(rule.slice(0, at)) as { rules?: Readonly<Record<string, unknown>>; meta?: { name?: unknown } } | undefined;
    const declared = declaredBy.get(plugin?.rules?.[rule.slice(at + 1)]);
    if (rule.startsWith(OWN_RULES) || plugin === undefined) return every;
    if (declared !== undefined) return all(filesOf(declared));
    return typeof plugin.meta?.name === 'string' ? packageDoors(plugin.meta.name) : every;
  };
}

/** The entries of `export const rules = { "<name>": <expression>, ... }`, or null for a table made any other way. */
function propertiesOf(ts: Ts, statement: TypeScript.Statement): Map<string, TypeScript.Node> | null {
  if (!ts.isVariableStatement(statement)) return null;
  const value = statement.declarationList.declarations.find((declaration) => ts.isIdentifier(declaration.name) && declaration.name.text === 'rules')?.initializer;
  if (value === undefined || !ts.isObjectLiteralExpression(value)) return null;
  const own = new Map<string, TypeScript.Node>();
  for (const property of value.properties) {
    if (ts.isPropertyAssignment(property) && (ts.isStringLiteral(property.name) || ts.isIdentifier(property.name))) own.set(property.name.text, property.initializer);
    else if (ts.isShorthandPropertyAssignment(property)) own.set(property.name.text, property.name);
    else return null;
  }
  return own;
}

/** What a file judged under `before` still owes under `now`: null when the whole file is owed, else the rules to judge again and the rules whose findings go. */
export function owedRules(before: RuleTable | undefined, now: RuleTable): { readonly moved: readonly string[]; readonly removed: readonly string[] } | null {
  if (before === undefined || before.frame !== now.frame) return null;
  return {
    moved: Object.keys(now.rules).filter((rule) => before.rules[rule] !== now.rules[rule]),
    removed: Object.keys(before.rules).filter((rule) => !(rule in now.rules)),
  };
}

/** The table a record holds, or undefined when it is not one or not the one its stamp names. */
export function readTable(data: unknown, stamp: string): RuleTable | undefined {
  if (data === null || typeof data !== 'object' || Array.isArray(data)) return undefined;
  const { frame, rules, behavior, graph, program, deep, noted, disk, scripts, declaration, untyped, unfollowed } = data as Partial<Record<keyof RuleTable, unknown>>;
  const names = (value: unknown): value is string[] => Array.isArray(value) && value.every((entry) => typeof entry === 'string');
  if (typeof frame !== 'string' || rules === null || typeof rules !== 'object' || !Object.values(rules as object).every((entry) => typeof entry === 'string') || !names(graph) || !names(program) || !names(deep) || !names(noted) || !names(disk) || !names(scripts) || !names(declaration) || !names(untyped) || !names(unfollowed)) return undefined;
  if (behavior !== undefined && (behavior === null || typeof behavior !== 'object' || Array.isArray(behavior) ||
    !Object.entries(behavior).every(([rule, digest]) => Object.hasOwn(rules, rule) && typeof digest === 'string' && /^[a-f0-9]{64}$/u.test(digest)))) return undefined;
  const table: RuleTable = { frame, rules: rules as Record<string, string>, ...(behavior === undefined ? {} : { behavior: behavior as Record<string, string> }), graph, program, deep, noted, disk, scripts, declaration, untyped, unfollowed };
  return stampOf(table) === stamp ? table : undefined;
}
