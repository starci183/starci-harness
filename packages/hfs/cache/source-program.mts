import fs from 'node:fs';
import path from 'node:path';
import type * as TypeScript from 'typescript';
import { dependantsOf, type Selection } from './exported-types.mjs';

export const comparable = (file: string): string => {
  const resolved = path.resolve(file).split(path.sep).join('/');
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
};

// What a resident worker knows a file by between two requests: a file whose stamp is the one of the last read is not read
// again. The stamp is taken before the read, so an edit made between the two shows at the next request.
export function fileStamp(file: string): string | undefined {
  const stat = fs.statSync(file, { bigint: true, throwIfNoEntry: false });
  return stat && [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs].join('/');
}

interface Kept {
  program: TypeScript.Program;
  sources: Map<string, TypeScript.SourceFile>;
  stamps: Map<string, string | undefined>;
  settings: string;
  lookups: Lookups;
}

// What the resolutions of a program rest on beside its sources: the package.json files read, the folders listed, and the
// names looked for and not found, each under the nearest folder that exists (a new name has to appear in that folder).
export interface Lookups {
  read: Map<string, string | undefined>;
  absent: Map<string, { stamp: string | undefined; file: Set<string>; directory: Set<string> }>;
  raced: boolean;
}
export const noLookups = (): Lookups => ({ read: new Map(), absent: new Map(), raced: false });

// TypeScript can try the same name as a file and a directory. Only the kind it missed changes that resolution.
function present(name: string, kind: 'file' | 'directory'): boolean {
  const stat = fs.statSync(name, { throwIfNoEntry: false });
  return (kind === 'file' ? stat?.isFile() : stat?.isDirectory()) === true;
}

export function watchLookups(host: TypeScript.CompilerHost, lookups: () => Lookups): void {
  const marked = (file: string): void => {
    const { read } = lookups();
    if (!read.has(file)) read.set(file, fileStamp(file));
  };
  const missed = (name: string, kind: 'file' | 'directory'): void => {
    const full = path.resolve(name);
    let folder = path.dirname(full);
    while (folder !== path.dirname(folder) && !fs.existsSync(folder)) folder = path.dirname(folder);
    const found = lookups().absent.get(folder);
    if (found) { found[kind].add(full); return; }
    const entry = { stamp: fileStamp(folder), file: new Set<string>(), directory: new Set<string>() };
    entry[kind].add(full);
    lookups().absent.set(folder, entry);
    // Looked again after the mark: a name made in between is in no later change of the folder.
    if (present(full, kind)) lookups().raced = true;
  };
  const { fileExists, directoryExists, readFile, getDirectories } = host;
  host.fileExists = file => {
    const there = fileExists.call(host, file);
    if (!there) missed(file, 'file');
    return there;
  };
  if (directoryExists) host.directoryExists = folder => {
    const there = directoryExists.call(host, folder);
    if (!there) missed(folder, 'directory');
    return there;
  };
  if (getDirectories) host.getDirectories = folder => {
    marked(path.resolve(folder));
    return getDirectories.call(host, folder);
  };
  host.readFile = file => {
    if (path.basename(file) === "package.json") marked(path.resolve(file));
    return readFile.call(host, file);
  };
}

// A package.json or a listed folder that moved, or a name that was absent and is there now.
export function lookupsHold(lookups: Lookups, stampOf: (file: string) => string | undefined): boolean {
  if (lookups.raced || [...lookups.read].some(([file, stamp]) => stampOf(file) !== stamp)) return false;
  for (const [folder, found] of lookups.absent) {
    const stamp = stampOf(folder);
    if (stamp === found.stamp) continue;
    for (const kind of ['file', 'directory'] as const) {
      for (const name of found[kind]) if (present(name, kind)) return false;
    }
    found.stamp = stamp;
  }
  return true;
}

// The one kept program: a resident worker renews it from the last one and reparses only a file whose text changed. A caller
// may supply a tree it has already parsed, walk it, and ask the checker later. `seen` holds the stamps of this request: what
// the caller has stamped is not stat again.
const programs = new WeakMap<typeof TypeScript, Map<string, Kept>>();

export function keptProgram(ts: typeof TypeScript, config: string, options: TypeScript.CompilerOptions, resident: boolean, seen = new Map<string, string | undefined>()) {
  const kept = programs.get(ts) ?? new Map<string, Kept>();
  programs.set(ts, kept);
  const key = path.resolve(config);
  const previous = resident ? kept.get(key) : undefined;
  const host = ts.createCompilerHost(options, true);
  const read = host.getSourceFile;
  const sources = new Map<string, TypeScript.SourceFile>();
  const stamps = new Map<string, string | undefined>();
  const stampOf = (file: string, name = comparable(file)): string | undefined => {
    if (!seen.has(name)) seen.set(name, fileStamp(file));
    return seen.get(name);
  };
  // The kept tree of a file that is still the one on disk. Only a file whose stamp moved is read, and then its text decides.
  const unchanged = (file: string, name: string): TypeScript.SourceFile | undefined => {
    const old = previous?.sources.get(name);
    if (!old) return undefined;
    const stamp = stampOf(file, name);
    return stamp !== undefined && (stamp === previous?.stamps.get(name) || old.text === host.readFile(file)) ? old : undefined;
  };
  let lookups = noLookups();
  if (resident) watchLookups(host, () => lookups);
  const hold = (file: string, name: string, tree: TypeScript.SourceFile): TypeScript.SourceFile => {
    sources.set(name, tree);
    if (resident) stamps.set(name, stampOf(file, name));
    return tree;
  };
  // Save only files returned by this host. The Program may substitute package redirects internally.
  host.getSourceFile = (file, language, onError, fresh) => {
    const name = comparable(file);
    const supplied = sources.get(name);
    if (supplied && !fresh) return supplied;
    const old = fresh ? undefined : unchanged(file, name);
    if (old) return hold(file, name, old);
    if (resident) stampOf(file, name);
    const current = read(file, language, onError, fresh);
    return current && hold(file, name, current);
  };
  return {
    // A tree the caller already holds is the one the program will hold; once the program holds one, that one is handed back.
    supply: (file: string, tree: TypeScript.SourceFile): TypeScript.SourceFile => {
      const name = comparable(file);
      const held = sources.get(name);
      if (held) return held;
      const old = previous?.sources.get(name);
      if (old?.text === tree.text) return hold(file, name, old);
      tree.impliedNodeFormat ??= ts.getImpliedNodeFormatForFile(path.resolve(file), undefined, ts.sys, options);
      return hold(file, name, tree);
    },
    build: (parsed: TypeScript.ParsedCommandLine): TypeScript.Program => {
      // A changed tsconfig, a file that is new, deleted or renamed, or a lookup that would now answer otherwise can change
      // what an import means: then the resolutions of the last program are dropped. The unchanged trees are kept all the same.
      const settings = JSON.stringify([parsed.options, parsed.fileNames]);
      const renewed = previous?.settings === settings && [...previous.sources.values()].every(tree => stampOf(tree.fileName) !== undefined)
        && lookupsHold(previous.lookups, file => stampOf(file));
      if (previous && renewed) lookups = previous.lookups;
      const program = ts.createProgram({ ...parsed, rootNames: parsed.fileNames, configFileParsingDiagnostics: parsed.errors, host, ...(previous && renewed ? { oldProgram: previous.program } : {}) });
      if (resident) kept.set(key, { program, sources, stamps, settings, lookups });
      return program;
    },
  };
}

// Preserve ambient declarations, path mappings and references. Only request diagnostics for selected sources and the dependants their exported types reach
// (exported-types.mts); the added ones are written to `judged.json` beside the selection. Without a selection file the whole program is judged.
export function checkSources(ts: typeof TypeScript, system: TypeScript.System, config: string, selection: string, resident = false) {
  const selected = fs.existsSync(selection) ? JSON.parse(fs.readFileSync(selection, 'utf8')) as Selection : undefined;
  const options = ts.getParsedCommandLineOfConfigFile(path.resolve(config), { noEmit: true }, {
    ...system, onUnRecoverableConfigFileDiagnostic: item => { throw new Error(ts.flattenDiagnosticMessageText(item.messageText, '\n')); },
  });
  if (!options) throw new Error('Cannot parse ' + config);
  const program = keptProgram(ts, config, options.options, resident).build(options);
  const diagnostics = [...options.errors, ...program.getOptionsDiagnostics(), ...program.getGlobalDiagnostics()];
  const added = selected ? dependantsOf({ ts, program, parsed: options, config, key: comparable }, selected) : [];
  if (selected) fs.writeFileSync(path.join(path.dirname(selection), 'judged.json'), JSON.stringify(added));
  if (selected?.only === 'dependants') return { stdout: '', status: 0 };
  const names = selected && new Set([...selected.files, ...added].map(comparable));
  const loaded: string[] = [];
  for (const source of program.getSourceFiles()) {
    loaded.push(path.resolve(source.fileName));
    if (names && !names.has(comparable(source.fileName))) continue;
    diagnostics.push(...program.getSyntacticDiagnostics(source), ...program.getSemanticDiagnostics(source));
    if (options.options.declaration || options.options.composite) diagnostics.push(...program.getDeclarationDiagnostics(source));
  }
  const report = ts.formatDiagnostics(ts.sortAndDeduplicateDiagnostics(diagnostics), {
    getCanonicalFileName: file => system.useCaseSensitiveFileNames ? file : file.toLowerCase(),
    getCurrentDirectory: system.getCurrentDirectory, getNewLine: () => '\n',
  });
  return { stdout: report + loaded.join('\n') + '\n', status: diagnostics.some(item => item.category === ts.DiagnosticCategory.Error) ? 1 : 0 };
}
