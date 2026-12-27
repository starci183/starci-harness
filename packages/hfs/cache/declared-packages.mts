// declared-packages.mts - what the installed packages say to the types of a side (contexts/lane/cache/edit-reach.yaml).
//
// A typed rule reads the declarations behind an import and never the JavaScript or the styles of a package. So an import stands here by the declaration files it
// leads to: the file the compiler resolves it to and every file that one names, however far, through this package and others, found by the compiler's own resolver.
// A raise that moves none of them moves no verdict. An import that takes names stands by these alone: each is followed through the modules that pass it on to the file that
// declares it, which counts with all it leads to; what cannot be followed by its name stands by the whole module. Some declaration files also speak to files that never name them: they declare globals, whole modules
// (`declare module 'node:fs'`) or add to the types of another package. Of all the files the side loads, these stand, with what they lead to, under one name,
// AMBIENT, which every file rests on.
import fs from 'node:fs';
import path from 'node:path';
import type TypeScript from 'typescript';
import { hashText } from './hash.mjs';
import { declaresGlobals, posix } from './import-graph.mjs';
import { EVERY_NAME, NAME, calledModules, shapeOf, takenNames, type ModuleShape } from './module-names.mjs';

type Ts = typeof TypeScript;
/** The name under which the files stand that speak to every file. No module can be called so. */
export const AMBIENT = '*';
/** Between the folder an import is resolved from and the module it names, where that folder is not the side itself. */
export const FROM = '>';

const SOURCE = /\.[cm]?tsx?$/u;
/** The texts that may declare globals or modules, comments included: the compiler's own reading decides. */
const MAY_SPEAK_TO_ALL = /\bas\s+namespace\b|\bglobal\b|\bmodule\s+["']/u;
const COMMENTS = /\/\*[\s\S]*?\*\//gu;
/** An import or export that opens a line of code: the file is a module, so what it declares is its own. */
const IS_MODULE = /^(?:import|export)\b/mu;

/** One declaration file: what its text and its place say, the files it leads to, and whether it speaks to all. */
interface Declaration { readonly said: string; readonly leads: readonly string[]; readonly speaks: boolean }
/** What stands behind a name or a file: files taken whole, and what was said on the way to them. */
interface Behind { readonly files: ReadonlySet<string>; readonly said: ReadonlySet<string> }

/** A doc comment alone on its lines and without a tag: no rule and no compiler reads it. */
const REMARK = /^[ \t]*\/\*\*(?:(?!\*\/)[^@])*\*\/[ \t]*\r?$/gmu;
/** A text without its remarks. One that holds a backtick besides them stays as it is, for a type may quote what looks like a remark. */
const withoutRemarks = (text: string): string => { const bare = text.replace(REMARK, ''); return bare.includes('`') ? text : bare; };

/** Reads the declaration files a side loads from its installed packages, each once. */
export class DeclaredPackages {
  readonly #ts: Ts;
  readonly #root: string;
  readonly #side: string;
  readonly #options: TypeScript.CompilerOptions;
  readonly #cache: TypeScript.ModuleResolutionCache;
  readonly #read = new Map<string, Declaration>();
  readonly #shapes = new Map<string, ModuleShape>();
  readonly #next = new Map<string, Behind>();
  readonly #digests = new Map<string, string>();
  /** The names of the last `typesOf` that nobody could follow alone, so they stand by the whole module, and how many names there were. */
  followed: { readonly names: number; readonly whole: readonly string[] } = { names: 0, whole: [] };
  readonly #manifests = new Map<string, string>();
  readonly #known = new Map<string, boolean>();
  readonly #host: TypeScript.ModuleResolutionHost;

  constructor({ ts, root, sideRoot, options }: { ts: Ts; root: string; sideRoot: string; options: TypeScript.CompilerOptions }) {
    this.#ts = ts;
    // the compiler answers with real paths
    try { this.#root = fs.realpathSync(root); } catch { this.#root = root; }
    this.#side = sideRoot;
    this.#options = options;
    this.#cache = ts.createModuleResolutionCache(sideRoot, (name) => name, options);
    const remembered = (ask: (at: string) => boolean, kind: string) => (at: string): boolean => {
      const key = `${kind}${at}`;
      let answer = this.#known.get(key);
      if (answer === undefined) { answer = ask(at); this.#known.set(key, answer); }
      return answer;
    };
    this.#host = {
      fileExists: remembered((at) => ts.sys.fileExists(at), 'f'), directoryExists: remembered((at) => ts.sys.directoryExists(at), 'd'),
      readFile: (at) => ts.sys.readFile(at), realpath: (at) => ts.sys.realpath?.(at) ?? at, getDirectories: (at) => ts.sys.getDirectories(at), getCurrentDirectory: () => sideRoot,
    };
  }

  #label(file: string): string { return posix(path.relative(this.#root, file)); }

  /**
   * The files `name` leads to from `from`, by an import and by a require (a package can declare the two apart), or a line that says it leads nowhere, which moves the
   * day its package comes.
   */
  #resolve(name: string, from: string): string[] {
    const ts = this.#ts, relative = name.startsWith('.');
    const modes = relative ? [undefined] : [ts.ModuleKind.ESNext, ts.ModuleKind.CommonJS] as const;
    const found = modes.flatMap((mode) => ts.resolveModuleName(name, from, this.#options, this.#host, this.#cache, undefined, mode as TypeScript.ResolutionMode).resolvedModule?.resolvedFileName ?? []);
    return found.length > 0 ? [...new Set(found)] : [`?${name}`];
  }
  #resolveTypes(name: string, from: string): string[] {
    const found = this.#ts.resolveTypeReferenceDirective(name, from, this.#options, this.#host).resolvedTypeReferenceDirective?.resolvedFileName;
    return [found ?? `?${name}`];
  }

  /** What the package around a file says of all its files: how its modules are read, and which install it is, for two installs of one version are one to the compiler. */
  #manifestOf(file: string): string {
    const folder = path.dirname(file);
    const known = this.#manifests.get(folder);
    if (known !== undefined) return known;
    let said: string;
    const at = path.join(folder, 'package.json');
    if (this.#host.fileExists(at)) {
      let manifest: { name?: unknown; version?: unknown; type?: unknown } = {};
      try { manifest = JSON.parse(fs.readFileSync(at, 'utf8')) as typeof manifest; } catch { /* a manifest nobody can read says nothing */ }
      const nested = (this.#label(folder).match(/node_modules\//gu) ?? []).length > 1;
      said = JSON.stringify([manifest.type ?? null, nested ? [manifest.name ?? null, manifest.version ?? null] : null]);
    } else said = folder === path.dirname(folder) ? '' : this.#manifestOf(folder);
    this.#manifests.set(folder, said);
    return said;
  }

  #declaration(file: string): Declaration {
    let known = this.#read.get(file);
    if (known !== undefined) return known;
    if (file.startsWith('?')) known = { said: `${file}\0absent`, leads: [], speaks: false };
    else {
      const text = this.#host.readFile(file) ?? '', label = this.#label(file);
      const said = `${label}\0${this.#manifestOf(file)}\0${hashText(withoutRemarks(text.replaceAll('\r\n', '\n')))}`;
      // the compiler does not look into the JavaScript of a package
      if (!SOURCE.test(file)) known = { said, leads: [], speaks: false };
      else {
        const info = this.#ts.preProcessFile(text, true, true), leads = new Set<string>();
        for (const name of new Set([...info.importedFiles.map((imported) => imported.fileName), ...calledModules(text)])) for (const lead of this.#resolve(name, file)) leads.add(lead);
        for (const { fileName } of info.typeReferenceDirectives) for (const lead of this.#resolveTypes(fileName, file)) leads.add(lead);
        for (const { fileName } of info.referencedFiles) leads.add(path.resolve(path.dirname(file), fileName).replaceAll('\\', '/'));
        const speaks = (MAY_SPEAK_TO_ALL.test(text) || !IS_MODULE.test(text.replace(COMMENTS, ''))) && declaresGlobals(this.#ts, file, text);
        known = { said, leads: [...leads], speaks };
      }
    }
    this.#read.set(file, known);
    return known;
  }

  #reach(files: Iterable<string>): Set<string> {
    const reached = new Set<string>(), queue = [...files];
    for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
      if (reached.has(file)) continue;
      reached.add(file);
      queue.push(...this.#declaration(file).leads);
    }
    return reached;
  }

  #digestOf(files: Iterable<string>): string {
    return hashText([...this.#reach(files)].map((file) => this.#declaration(file).said).sort().join('\n')).slice(0, 16);
  }

  #source(file: string): TypeScript.SourceFile { return this.#ts.createSourceFile(file, this.#host.readFile(file) ?? '', this.#ts.ScriptTarget.Latest, false); }
  #shape(file: string): ModuleShape {
    let shape = this.#shapes.get(file);
    if (shape === undefined) { shape = shapeOf(this.#ts, this.#source(file)); this.#shapes.set(file, shape); }
    return shape;
  }

  /** What `name` of the module `file` leads to; null when the module surely has no such name. `seen` holds the way, for modules that pass each other on. */
  #behind(file: string, name: string, seen: ReadonlySet<string>): Behind | null {
    const whole: Behind = { files: new Set([file]), said: new Set() }, way = `${file}\0${name}`;
    if (name === EVERY_NAME || !SOURCE.test(file) || this.#declaration(file).speaks) return whole;
    if (seen.has(way)) return null;
    const shape = this.#shape(file), further = new Set([...seen, way]);
    if (shape.unsure || shape.own.has(name)) return whole;
    const asked = shape.passed.get(name);
    if (asked !== undefined) {
      const found = this.#resolve(asked.specifier, file).map((target) => this.#behind(target, asked.name, further) ?? { files: new Set([target]), said: new Set<string>() });
      return { files: new Set(found.flatMap((one) => [...one.files])), said: new Set([`${this.#label(file)}>${name}>${asked.name}>${asked.said}`, ...found.flatMap((one) => [...one.said])]) };
    }
    // a star never passes the default on
    const found = name === 'default' ? [] : shape.stars.flatMap((star) => this.#resolve(star, file)).flatMap((target) => { const one = this.#behind(target, name, further); return one === null ? [] : [one]; });
    return found.length === 0 ? null : { files: new Set(found.flatMap((one) => [...one.files])), said: new Set(found.flatMap((one) => [...one.said])) };
  }
  /** What `name` of the module `file` leads to; the whole module when it has no such name, for one that comes there may stand anywhere in it. */
  #taken(file: string, name: string): Behind { return this.#behind(file, name, new Set()) ?? { files: new Set([file]), said: new Set([`?${name}`]) }; }

  /** What a file taken whole leads to: of each module it names what it takes. */
  #after(file: string): Behind {
    let next = this.#next.get(file);
    if (next !== undefined) return next;
    const { leads } = this.#declaration(file);
    if (leads.length === 0) next = { files: new Set(), said: new Set() };
    else {
      const files = new Set<string>(), said = new Set<string>(), byName = new Set<string>();
      const info = this.#ts.preProcessFile(this.#host.readFile(file) ?? '', true, true);
      for (const [specifier, names] of takenNames(this.#ts, this.#source(file), info.importedFiles)) for (const target of this.#resolve(specifier, file)) {
        byName.add(target);
        for (const name of names) { const one = this.#taken(target, name); for (const at of one.files) files.add(at); for (const word of one.said) said.add(word); }
      }
      // what it names by a path or a type reference is no module
      for (const lead of leads) if (!byName.has(lead)) files.add(lead);
      for (const { fileName } of info.typeReferenceDirectives) for (const lead of this.#resolveTypes(fileName, file)) files.add(lead);
      next = { files, said };
    }
    this.#next.set(file, next);
    return next;
  }

  #digestBehind(starts: readonly Behind[]): string {
    const first = [...new Set(starts.flatMap((start) => [...start.files]))].sort(), way = [...new Set(starts.flatMap((start) => [...start.said]))].sort(), key = first.join('\0');
    let reached = this.#digests.get(key);
    if (reached === undefined) {
      const files = new Set<string>(), said = new Set<string>(), queue = [...first];
      for (let file = queue.pop(); file !== undefined; file = queue.pop()) {
        if (files.has(file)) continue;
        files.add(file);
        said.add(this.#declaration(file).said);
        const next = this.#after(file);
        for (const word of next.said) said.add(word);
        queue.push(...next.files);
      }
      reached = hashText([...said].sort().join('\n'));
      this.#digests.set(key, reached);
    }
    return hashText([reached, ...way].join('\n')).slice(0, 16);
  }

  /**
   * One digest per module of `imported` (a module by the name the side imports it by, after `<folder>>` when it is resolved from another folder than the side, and with a
   * name after it when the side takes that name of it) and
   * one for AMBIENT. `automatic` is what the compiler takes in unasked: the packages a config names, and every `@types` package.
   */
  typesOf(imported: Iterable<string>, automatic: Iterable<string>): Map<string, string> {
    const entries = new Map<string, { readonly files: string[]; readonly taken: string }>();
    for (const name of [...new Set(imported)].sort()) {
      if (name === AMBIENT) continue;
      const at = name.indexOf(FROM), folder = at < 0 ? this.#side : path.join(this.#side, name.slice(0, at));
      const asked = name.slice(at + 1), cut = asked.indexOf(NAME);
      entries.set(name, { files: this.#resolve(cut < 0 ? asked : asked.slice(0, cut), path.join(folder, '__import__.ts')), taken: cut < 0 ? EVERY_NAME : asked.slice(cut + 1) });
    }
    const unasked = [...new Set(automatic)].sort().flatMap((name) => this.#resolveTypes(name, path.join(this.#side, '__types__.ts')));
    const speaking = [...this.#reach([...unasked, ...[...entries.values()].flatMap((entry) => entry.files)])].filter((file) => this.#declaration(file).speaks);
    const named = [...entries].filter(([, { taken }]) => taken !== EVERY_NAME);
    this.followed = { names: named.length, whole: named.filter(([, { files, taken }]) => files.some((file) => !file.startsWith('?') && this.#taken(file, taken).files.has(file) && !(SOURCE.test(file) && this.#shape(file).own.has(taken)))).map(([name]) => name) };
    return new Map([[AMBIENT, this.#digestOf(speaking)], ...[...entries].map(([name, { files, taken }]) => [name, this.#digestBehind(files.map((file) => this.#taken(file, taken)))] as const)]);
  }
}
