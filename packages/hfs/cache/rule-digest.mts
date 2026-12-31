// rule-digest.mts - what a piece of the harness is made of, as one digest read from the JavaScript that is INSTALLED (contexts/work/lane.md): the top-level statements it
// reaches through identifiers and imports across the @starci packages, printed without comments, the packages from elsewhere it reaches at their installed version with
// everything they depend on, and the data files of @starci/hfs it names. A raise that leaves all of that alone leaves the digest alone.
import fs from 'node:fs';
import path from 'node:path';
import type TypeScript from 'typescript';
import { combineHashes, hashText } from './hash.mjs';

type Ts = typeof TypeScript;

const STARCI = /^@starci\//u;
/** This package. Its manifest would be asked for its name alone, so it is not opened, and what is digested here does not rest on a file every release moves. */
export const OWN_PACKAGE = { name: '@starci/hfs', folder: path.resolve(import.meta.dirname, '..') } as const;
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

/** The digest of a tool that is judged by as a whole (the stylesheet judge): the code of every module its entry reaches, the data these name, and its packages from elsewhere. */
export function toolDigest({ ts, entry, sideRoot, tools }: { ts: Ts; entry: string; sideRoot: string; tools: readonly string[] }): string {
  const installed = new Installed(ts), outside = new Map<string, string>(), lines = new Set<string>();
  const hfs = packageFolder(entry, '@starci/hfs');
  const data = hfs === null ? (): string => '' : dataFiles(path.join(hfs, 'runtime'));
  for (const module of installed.files(entry)) {
    lines.add(`${installed.label(module.file)}\0${module.statements.map((statement) => statement.text).join()}`);
    for (const statement of module.statements) for (const name of statement.data) lines.add(data(name));
    for (const target of [...module.imports.values(), ...module.bare]) if (target.file === null) lines.add(`${target.spec}\0${outsideDigest(module.file, target.spec, outside)}`);
  }
  for (const tool of tools) lines.add(`${tool}\0${outsideDigest(path.join(sideRoot, 'package.json'), tool, outside)}`);
  return hashText([...lines].sort().join('\n')).slice(0, 16);
}
