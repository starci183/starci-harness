// rule-digest.mts - what a tool of the harness is made of, as one digest read from the JavaScript that is INSTALLED (contexts/work/lane.md): every module its entry
// reaches through imports across the @starci packages, printed without comments, the packages from elsewhere it reaches at their installed version with
// everything they depend on, and the data files of @starci/hfs it names. A raise that leaves all of that alone leaves the digest alone.
import fs from 'node:fs';
import path from 'node:path';
import type TypeScript from 'typescript';
import { hashText } from './hash.mjs';

type Ts = typeof TypeScript;

const STARCI = /^@starci\//u;
/** This package. Its manifest would be asked for its name alone, so it is not opened, and what is digested here does not rest on a file every release moves. */
export const OWN_PACKAGE = { name: '@starci/hfs', folder: path.resolve(import.meta.dirname, '..') } as const;
const DATA_FILE = /(?:^|\/)([\w.-]+\.(?:ya?ml|json))$/u;

interface Target { readonly file: string | null; readonly spec: string }
interface Statement { readonly text: string; readonly data: readonly string[] }
interface Module {
  readonly file: string;
  readonly statements: readonly Statement[];
  /** The modules it imports, by name or for their effect. */
  readonly imports: readonly Target[];
  /** The modules whose names it passes on. */
  readonly exports: readonly Target[];
}
/** What the text of a module says by itself, before any import of it is looked up. */
interface Parsed {
  readonly text: string;
  readonly statements: readonly Statement[];
  readonly imports: readonly string[];
  readonly exports: readonly string[];
}
/** The parsed modules of a process, by compiler and file: a run asks for a dozen digests over the same code. One is used only while the file, read again each time, holds the very text it was parsed from. */
const parsedModules = new WeakMap<Ts, Map<string, Parsed>>();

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

/** The package name of a bare specifier (`@s/y/sub` is `@s/y`, `x/sub` is `x`). */
const packageOf = (spec: string): string => spec.split('/').slice(0, spec.startsWith('@') ? 2 : 1).join('/');

/** The installed packages as the modules they hold. */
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

  module(file: string): Module {
    const known = this.#modules.get(file);
    if (known !== undefined) return known;
    const { statements, imports, exports } = this.#parse(file, fs.readFileSync(file, 'utf8'));
    const targets = (specs: readonly string[]): Target[] => specs.map((spec) => ({ file: this.resolve(file, spec), spec }));
    const module: Module = { file, statements, imports: targets(imports), exports: targets(exports) };
    this.#modules.set(file, module);
    return module;
  }

  #parse(file: string, text: string): Parsed {
    const known = this.#parsed.get(file);
    if (known?.text === text) return known;
    const ts = this.#ts;
    const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true, ts.ScriptKind.JS);
    const statements: Statement[] = [], imports = new Set<string>(), exports = new Set<string>();
    for (const node of source.statements) {
      if (ts.isImportDeclaration(node)) imports.add((node.moduleSpecifier as TypeScript.StringLiteral).text);
      else if (!ts.isExportDeclaration(node)) statements.push({ text: hashText(this.#printer.printNode(ts.EmitHint.Unspecified, node, source)), data: this.#data(node) });
      else if (node.moduleSpecifier !== undefined) exports.add((node.moduleSpecifier as TypeScript.StringLiteral).text);
    }
    const parsed: Parsed = { text, statements, imports: [...imports], exports: [...exports] };
    this.#parsed.set(file, parsed);
    return parsed;
  }

  /** The names of the data files a statement holds as text. */
  #data(statement: TypeScript.Node): string[] {
    const ts = this.#ts, data: string[] = [];
    const visit = (node: TypeScript.Node): void => {
      if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) { const named = DATA_FILE.exec(node.text)?.[1]; if (named !== undefined) data.push(named); }
      ts.forEachChild(node, visit);
    };
    visit(statement);
    return data;
  }

  /** Every module of the @starci packages that `entry` imports, itself among them. */
  files(entry: string): Module[] {
    const found = new Map<string, Module>(), queue = [entry];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (found.has(file)) continue;
      const module = this.module(file);
      found.set(file, module);
      for (const target of [...module.imports, ...module.exports]) if (target.file !== null) queue.push(target.file);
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

/** The digest of a tool that is judged by as a whole: the code of every module its entry reaches, the data these name, and its packages from elsewhere. */
export function toolDigest({ ts, entry, sideRoot, tools }: { ts: Ts; entry: string; sideRoot: string; tools: readonly string[] }): string {
  const installed = new Installed(ts), outside = new Map<string, string>(), lines = new Set<string>();
  const hfs = packageFolder(entry, '@starci/hfs');
  const data = hfs === null ? (): string => '' : dataFiles(path.join(hfs, 'runtime'));
  for (const module of installed.files(entry)) {
    lines.add(`${installed.label(module.file)}\0${module.statements.map((statement) => statement.text).join()}`);
    for (const statement of module.statements) for (const name of statement.data) lines.add(data(name));
    for (const target of module.imports) if (target.file === null) lines.add(`${target.spec}\0${outsideDigest(module.file, target.spec, outside)}`);
  }
  for (const tool of tools) lines.add(`${tool}\0${outsideDigest(path.join(sideRoot, 'package.json'), tool, outside)}`);
  return hashText([...lines].sort().join('\n')).slice(0, 16);
}
