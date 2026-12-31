// recorded-reads.mts - what a child of the check read (read-recorder.mts), as marks a record can carry, and the key these marks give (contexts/work/lane.md:
// a verdict stands while the code of its judge and everything it read are unchanged). A mark names one thing and never its content: the key takes the content as it is now.
//
//   package <name>          an installed package from elsewhere: every install of it as the lockfile resolves it (package-closure.mts), also one that was looked for and is not there;
//                           of a whole scope (`@types`) the names installed in it; a build for one platform stands as the package it was built for
//   installs <name>         where a @starci package or a workspace package is installed
//   install <folder>        an installed package the lockfile does not name: its version on disk
//   code <owner> <file>     a module of a @starci package that ran, without its comments
//   manifest <owner>        the manifest of a @starci package as a module loader reads it: without its version and the versions it asks for
//   declared <owner> <file> the declarations of a @starci package, read by an analysis that knows them through the compiler alone: without their comments
//   data <owner> <file>     any other file of a @starci package that was read
//   workspace-entry <owner> <name> a possible answer to a probe at the root of a workspace install
//   beside <owner> <folder> the names in a folder of a @starci package in which something was looked for
//   file <path>             a file of the app
//   unpinned <path>         an app or installed manifest read without release metadata or version ranges (runtime/scripts/lib/unpinned-manifest.mts)
//   unmeasured <path>       the stack declaration read without the memory figures the check writes into it (runtime/scripts/lib/unmeasured-stacks.mts)
//   built <folder>          a workspace package read through its build output: its tracked sources, never the output (side-key.mts)
//   names <folder>          the names in a folder of the app in which something was looked for or listed: tracked ones, and any source file git does not track
//   there <name>          whether the root of the app holds that name: the root is where everybody looks for something, so its names count one by one
//   at <folder> <name>...   what each of those names in a folder of the app is now (absent, a file, a folder): paths a strict run asked about that git neither tracks nor ignores,
//                           whatever their names end with
//   tracked <path>          the paths git tracks at or below a path, and which of them the work tree no longer holds (`git ls-files`)
//   new <path>              the files at or below a path that git neither tracks nor ignores (`git ls-files --others --exclude-standard`)
//   scope <folder>          how the manifests above a module of the app make node load it (`type`, `imports`, `exports`)
//
// The marks and what they say follow from the commit and its lockfile, never from how a worktree is laid out (contexts/work/lane.md): a resolver that finds an
// empty `node_modules` folder below the root asks for every package in it, one that finds none asks nothing, so a place where nothing is installed is counted by the name of the
// package and never by the place (`#lacking`), and what appears in such a folder is in every key (`nested`). What git ignores and no code generation wrote is no answer.
//
// `<owner>` is `hfs` for the package that runs, wherever it lies, else the install path. What cannot be named by a mark (a file outside the app and its installs, an opaque act of
// the child, a child that did not end by itself) leaves the run without reads: it is judged again every time, or kept on the key it had.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type TypeScript from 'typescript';
import { builtPackagesOf } from './built-packages.mjs';
import { git } from './git.mjs';
import { inRepository, isGeneratedOutput } from './codegen.mjs';
import { packagesIn } from './packages-in.mjs';
import { buildArtifacts } from '../runtime/scripts/hfs/program-artifacts.mjs';
import { newFilesOf } from '../runtime/scripts/hfs/architecture/required-files.mjs';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { tempRoot } from '../runtime/engine/temp-root.mjs';
import { unpinnedManifestOr } from '../runtime/scripts/lib/unpinned-manifest.mjs';
import { loadTypescript } from '../runtime/scripts/lib/package-at.mjs';
import { unmeasuredStacks } from '../runtime/scripts/lib/unmeasured-stacks.mjs';
import type { HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { OUTPUTS } from './output-folders.mjs';
import { lockEntries, lockPackageName, packageDigests, platformOwners, workspaceMemberOf } from './fingerprint.mjs';
import { combineHashes, hashFile, hashText } from './hash.mjs';
import { canonicalJson } from './jsonl.mjs';
import { installOf, sessionReadsContext, type ReadsContext } from './package-closure.mjs';
import type { ProcessReads } from './read-recorder.mjs';
import { localRecordsOf, replaceLocalRecords } from './records.mjs';
import type { CheckSession, JsonValue } from './types.mjs';

/** The folder of the @starci/hfs that runs. */
const HFS = fs.realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const PRELOAD = new URL('./read-recorder.mjs', import.meta.url);
/** The files that can answer for a module: one of them that git does not track counts among the names of its folder. */
const SOURCE = /\.(?:[cm]?[jt]sx?|json)$/u;
/** What a module loader and the compiler ask a manifest: how the package is entered. */
const ENTRY_FIELDS = ['name', 'type', 'main', 'types', 'typings', 'typesVersions', 'imports', 'exports'] as const;

/** An untraced run can use a wider key, which holds what was seen of it besides. A changed input, or an answer of git no key holds, rules out even that verdict. */
export type RunReads = { readonly marks: readonly string[] } | { readonly untraced: string; readonly unstable?: true; readonly seen?: readonly string[] };

/** What the key of a run holds besides its reads: the files that need no mark, the folders whose names need none, the commands of git, and where they ran, whose answer it already carries. */
export interface Covered {
  readonly file?: (file: string) => boolean;
  readonly names?: (at: string) => boolean;
  readonly git?: (args: readonly string[], cwd: string) => boolean;
  /** The run knows the declarations of a package through the compiler alone, and nothing it says rests on a comment in them. */
  readonly declarations?: boolean;
  /** The machine includes the parsed root declaration in its own key. */
  readonly slotDeclaration?: boolean;
  /** The run of a check that declares what it reads: a listed folder holds its new files of any name too, and a run that wrote no recording, or in which Node used the network, is never
   * kept. What another program asks of the network is not seen. */
  readonly strict?: boolean;
}

const posix = (file: string): string => file.split(path.sep).join('/');
const within = (root: string, file: string): string | null => {
  const relative = path.relative(root, file);
  return relative.startsWith('..') || path.isAbsolute(relative) ? null : posix(relative);
};
const readJson = (file: string): Record<string, unknown> | null => { try { return JSON.parse(fs.readFileSync(file, 'utf8')) as Record<string, unknown>; } catch { return null; } };
const entryFields = (manifest: Record<string, unknown> | null): string => (manifest === null ? 'absent' : JSON.stringify(ENTRY_FIELDS.map((field) => manifest[field] ?? null)));

const LISTS_TRACKED = new Set(['-z', '--cached', '--deleted', '--exclude-standard']);
const LISTS_NEW = new Set(['-z', '--others', '--exclude-standard']);
/** What a plain `git ls-files` in `cwd` lists, as paths of the app, of the tracked files or of the new ones; null when it asks something else, or of something a path does not name. */
function listedBy(root: string, args: readonly string[], cwd: string): { kind: 'tracked' | 'new'; at: string[] } | null {
  const [command, ...rest] = args, end = rest.indexOf('--');
  const flags = end < 0 ? rest : rest.slice(0, end), named = end < 0 ? [] : rest.slice(end + 1);
  // which paths below `cwd` git ignores: the ignore files, which every key holds, and which of them are tracked
  if (command === 'check-ignore' && rest.join(' ') === '--stdin -z') {
    const at = within(root, path.resolve(cwd)) ?? within(fs.realpathSync(root), path.resolve(cwd));
    return at === null ? null : { kind: 'tracked', at: [at === '' ? '.' : at] };
  }
  const fresh = flags.includes('--others') && flags.includes('--exclude-standard');
  if (command !== 'ls-files' || !flags.every((flag) => (fresh ? LISTS_NEW : LISTS_TRACKED).has(flag)) || named.some((one) => /[*?[\\]|^:/u.test(one))) return null;
  const at = (named.length === 0 ? ['.'] : named).map((one) => within(root, path.resolve(cwd, one)) ?? within(fs.realpathSync(root), path.resolve(cwd, one)));
  return at.every((one) => one !== null) ? { kind: fresh ? 'new' : 'tracked', at: at.map((one) => (one === '' ? '.' : one)) } : null;
}

/** Where the printed code of this machine is kept (`recallPrinted`), beside the machine-local records of the structure step. */
const PRINTED_FOLDER = 'check/hfs', PRINTED_STEP = 'printed-code';
/** How many printed texts are kept: several times what one check asks for. */
const PRINTED_MOST = 20_000;
/** What a text says without its comments, by the digest of the very text, its kind and the printer: read from the machine's record, and asked for in this process. */
const heldPrints = new Map<string, string>(), askedPrints = new Map<string, string>();
let printedAnew = false;

/** The printer of `ts`: the compiler and how it is asked. */
const printers = new WeakMap<typeof TypeScript, string>();
function printerOf(ts: typeof TypeScript): string {
  let printer = printers.get(ts);
  if (printer === undefined) printers.set(ts, printer = hashText(`${ts.version}\0${String(printedText)}`));
  return printer;
}

const printedText = (ts: typeof TypeScript, file: string, text: string): string => ts.createPrinter({ removeComments: true })
  .printFile(ts.createSourceFile(file, text, ts.ScriptTarget.Latest, false, /js$/u.test(file) ? ts.ScriptKind.JS : ts.ScriptKind.TS));

/** What a module or a declaration file says without its comments, as a digest; any other file by its text. The file is read each time, and a text is printed once on a machine. */
function codeText(ts: typeof TypeScript | null, file: string): string {
  const text = fs.readFileSync(file, 'utf8'), kind = /(?:\.d)?\.[cm]?[jt]s$/u.exec(file)?.[0];
  if (ts === null || !/\.[cm]?js$|\.d\.[cm]?ts$/u.test(file)) return hashText(text);
  const key = hashText(`${printerOf(ts)}\0${String(kind)}\0${text}`), known = askedPrints.get(key) ?? heldPrints.get(key);
  const digest = known ?? hashText(printedText(ts, file, text));
  if (known === undefined) printedAnew = true;
  askedPrints.set(key, digest);
  return digest;
}

const recalled = new WeakSet<object>();
/** Takes in what earlier runs of this machine printed. The answer follows from the text alone, so it holds in any tree; a record that is not what was written is none. */
function recallPrinted(session: CheckSession): void {
  if (recalled.has(session.index)) return;
  recalled.add(session.index);
  for (const { step, hash, data } of localRecordsOf(session, PRINTED_FOLDER)) {
    if (step !== PRINTED_STEP || data === undefined || hash !== hashText(canonicalJson(data))) continue;
    for (const [key, digest] of Object.entries(data as Readonly<Record<string, string>>)) heldPrints.set(key, digest);
  }
}

/** Keeps what was printed since for the next run. */
function rememberPrinted(session: CheckSession): void {
  if (!printedAnew) return;
  printedAnew = false;
  const data = Object.fromEntries([...new Map([...askedPrints, ...heldPrints])].slice(0, PRINTED_MOST));
  replaceLocalRecords(session, PRINTED_FOLDER, [...localRecordsOf(session, PRINTED_FOLDER).filter(({ step }) => step !== PRINTED_STEP), { path: '.', step: PRINTED_STEP, hash: hashText(canonicalJson(data)), findings: [], data }]);
}

/** The declarations in `file` as the compiler takes them: without their comments, but with those that lead to other files. */
function declaredText(ts: typeof TypeScript | null, file: string): string {
  if (ts === null) return hashText(fs.readFileSync(file, 'utf8'));
  const info = ts.preProcessFile(fs.readFileSync(file, 'utf8'), true, true);
  const named = (list: readonly TypeScript.FileReference[]): string[][] => list.map((one) => [one.fileName, String(one.resolutionMode ?? '')]);
  return hashText(JSON.stringify([codeText(ts, file), named(info.referencedFiles), named(info.typeReferenceDirectives), named(info.libReferenceDirectives), info.isLibFile]));
}

/** What `read` says of a file, `absent` when the file is gone: a package may ship it no more, and what read it is judged again. */
function unlessGone(read: () => string): string {
  try { return read(); } catch (error) {
    if (['ENOENT', 'ENOTDIR', 'EISDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return 'absent';
    throw error;
  }
}

/** Whether `file` was written after `since`, or is gone from a folder that changed after it. One that was not there when the run asked for it leaves its folder as it was. */
function changedSince(file: string, since: number): boolean {
  for (let at = file; ; at = path.dirname(at)) {
    const stat = fs.statSync(at, { throwIfNoEntry: false });
    // `since` is a whole millisecond, and no child has read anything within the one its recording began in.
    if (stat !== undefined) return Math.floor(stat.mtimeMs) > since;
    if (at === path.dirname(at)) return true;
  }
}

/** What lies at `file` itself, a link not followed; undefined when nothing does. */
function lstatOf(file: string): fs.Stats | undefined {
  try { return fs.lstatSync(file); } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes((error as NodeJS.ErrnoException).code ?? '')) return undefined;
    throw error;
  }
}

/** What an `at` mark says of one path. */
function kindAt(file: string): string {
  const stat = lstatOf(file);
  return stat === undefined ? 'absent' : stat.isDirectory() ? 'folder' : 'file';
}

/**
 * Whether what an `at` mark says of `file` came to be after `since`: a file that was written or moved there, a folder that was made. One that is gone is not told here (its folder
 * changes by any output beside it): a file that leaves the app is told by the list of new files, taken before and after the run (project-checks.mts).
 */
function cameSince(file: string, since: number): boolean {
  const stat = lstatOf(file);
  return stat !== undefined && Math.floor(stat.isDirectory() ? stat.birthtimeMs : Math.max(stat.mtimeMs, stat.ctimeMs)) > since;
}

/** `marks` with the `at` marks of one folder folded into one: a resolver asks for many names in a folder. */
function foldedAt(marks: ReadonlySet<string>): string[] {
  const out: string[] = [], asked = new Map<string, string[]>();
  for (const mark of marks) {
    const [kind, folder = '', name = ''] = mark.split('\t');
    if (kind !== 'at') out.push(mark);
    else {
      const names = asked.get(folder) ?? [];
      asked.set(folder, names);
      names.push(name);
    }
  }
  return [...out, ...[...asked].map(([folder, names]) => ['at', folder, ...names.sort()].join('\t'))];
}

/** What of a package no run is judged by: its notes and maps, the TypeScript its JavaScript was built from, its specs, and what is installed or kept inside it. */
const NOT_CONTENT = /(?:^|\/)(?:node_modules|\.runtime|LICENSE)(?:\/|$)|\.(?:md|map|tsbuildinfo)$|\.spec\.(?:d\.)?[cm]?[jt]s$|^(?!templates\/)(?!.*\.d\.mts$).*\.mts$/u;

/** The declaration files below a folder of an installed package, by their content. */
function declarationsBelow(folder: string): string[] {
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(folder, { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => {
    const at = path.join(folder, entry.name);
    if (entry.isDirectory()) return entry.name === 'node_modules' ? [] : declarationsBelow(at);
    return /\.d(?:\.[^.]+)?\.[cm]?ts$/u.test(entry.name) ? [`${at}\0${hashFile(at) ?? 'absent'}`] : [];
  });
}

/** Every file at or below `at` (app-relative) that lies under a `__generated__` folder. */
function generatedBelow(root: string, at: string): string[] {
  if (!at.endsWith('/')) return isGeneratedOutput(at) ? [at] : [];
  let entries: fs.Dirent[];
  try { entries = fs.readdirSync(path.join(root, at), { withFileTypes: true }); } catch { return []; }
  return entries.flatMap((entry) => (OUTPUTS.has(entry.name) ? [] : generatedBelow(root, `${at}${entry.name}${entry.isDirectory() ? '/' : ''}`)));
}

/** What of the work tree git ignores. An ignored folder is listed as one name with a slash, so git does not walk the installs to answer. */
function ignoredEntries(root: string): string[] {
  const answer = git(root, ['ls-files', '-z', '--others', '--ignored', '--exclude-standard', '--directory']);
  // no answer is not "nothing generated"; outside a repository there is nothing git could ignore
  if (!answer.ok && inRepository(root)) throw new Error('git could not list what it ignores');
  return answer.stdout.split('\0').filter((at) => at !== '');
}

/** The generated files git ignores. */
const ignoredGenerated = (root: string): string[] => ignoredEntries(root).filter((at) => !at.split('/').some((part) => OUTPUTS.has(part))).flatMap((at) => generatedBelow(root, at)).sort();

/** What a run can read that neither a lockfile nor the tracked tree says. */
export interface Unrecorded {
  /** What the installed @starci packages declare: they are ours and can change under one version. */
  readonly declared: string;
  /** The generated code git ignores, by app-relative path and content. */
  readonly generated: readonly (readonly [string, string])[];
}

export function unrecorded(root: string): Unrecorded {
  const ours = Object.keys(lockEntries(root)).filter((place) => /(?:^|\/)node_modules\/@starci\/(?!hfs$)[^/]+$/u.test(place)).sort();
  const declared = ours.flatMap((place) => declarationsBelow(path.join(root, ...place.split('/'))).map((line) => line.slice(root.length)).sort());
  return { declared: hashText(declared.join('\n')), generated: ignoredGenerated(root).map((file) => [file, hashFile(path.join(root, file)) ?? 'absent'] as const) };
}

const unrecordedOfRun = new WeakMap<CheckSession, Unrecorded>();

/**
 * `unrecorded` of the run's app as one digest, read once per run; it stands in every key that has to do without the reads of a run. The key of one side leaves out what
 * was generated inside the other: each side is judged by itself.
 */
export function unrecordedBy(session: CheckSession, side?: string): string {
  let found = unrecordedOfRun.get(session);
  if (found === undefined) unrecordedOfRun.set(session, found = unrecorded(session.root));
  const other = side === 'be' ? 'fe/' : side === 'fe' ? 'be/' : undefined;
  return combineHashes({ '#ours': found.declared, '#generated': hashText(found.generated.filter(([file]) => other === undefined || !file.startsWith(other)).map((entry) => entry.join('\0')).join('\n')) });
}

/** What the package in `folder` is: the entry fields of its manifest, its code and its declarations without comments, and its data. Neither its version nor what it says of others' versions. */
export function contentOfPackage(folder: string): string {
  const ts = loadTypescript(folder, HFS), parts: Record<string, string> = { '#entry': entryFields(readJson(path.join(folder, 'package.json'))) };
  const visit = (inside: string): void => {
    for (const entry of fs.readdirSync(path.join(folder, inside), { withFileTypes: true })) {
      const at = inside === '' ? entry.name : `${inside}/${entry.name}`;
      if (NOT_CONTENT.test(at) || at === 'package.json') continue;
      if (entry.isDirectory()) visit(at); else parts[at] = codeText(ts, path.join(folder, at));
    }
  };
  visit('');
  return combineHashes(parts);
}

/** Every installed package but @starci/hfs, whose content stands beside it, as the lockfile resolves it: one of ours by the digest of its content, another by its version and integrity. */
const installsWithoutHfs = (root: string): string => combineHashes(Object.fromEntries([...packageDigests(lockEntries(root), root)].filter(([name]) => name !== '@starci/hfs')));

/** What a session answers about the tree, worked out once. */
class Tree {
  readonly #session: CheckSession;
  readonly #real: string;
  readonly #packages: ReadsContext;
  readonly #lock: ReturnType<typeof lockEntries>;
  readonly #locked: ReadonlySet<string | null>;
  readonly #owners: ReadonlyMap<string, readonly string[]>;
  readonly #digests = new Map<string, string>();
  readonly #built: readonly { readonly dir: string }[];
  #children: Map<string, Set<string>> | undefined;
  #ignored: ReadonlySet<string> | undefined;
  #nested: string | undefined;
  #compiler: typeof TypeScript | null | undefined;

  constructor(session: CheckSession) {
    this.#session = session;
    this.#real = fs.realpathSync(session.root);
    this.#packages = sessionReadsContext(session);
    this.#lock = lockEntries(session.root);
    this.#locked = new Set(Object.keys(this.#lock).map(lockPackageName));
    this.#owners = platformOwners(this.#lock);
    this.#built = builtPackagesOf(session.root, session.index.paths);
  }

  /** The path of the app `file` names, whichever way its root was reached; null outside it. */
  #inApp(file: string): string | null { return within(this.#session.root, file) ?? within(this.#real, file); }

  /** The names git tracks in each folder that holds a tracked file. */
  #tracked(): ReadonlyMap<string, ReadonlySet<string>> {
    if (this.#children !== undefined) return this.#children;
    const children = new Map<string, Set<string>>();
    for (const file of this.#session.index.paths) for (let at = file, up = path.posix.dirname(at); ; at = up, up = path.posix.dirname(at)) {
      const known = children.get(up) ?? new Set();
      children.set(up, known);
      if (known.has(path.posix.basename(at))) break;
      known.add(path.posix.basename(at));
      if (up === '.') break;
    }
    return this.#children = children;
  }

  /** Whether git ignores a file of the work tree that no code generation wrote: a build left it, so another worktree of the commit has none. */
  #isLeftover(file: string): boolean {
    if (isGeneratedOutput(file)) return false;
    this.#ignored ??= new Set(ignoredEntries(this.#session.root));
    if (this.#ignored.has(file)) return true;
    for (let up = path.posix.dirname(file); up !== '.'; up = path.posix.dirname(up)) if (this.#ignored.has(`${up}/`)) return true;
    return false;
  }

  /** The names git tracks in `folder`, and the source files it neither tracks nor ignores. */
  #names(folder: string): string[] {
    const names = new Set(this.#tracked().get(folder));
    let entries: fs.Dirent[] = [];
    try { entries = fs.readdirSync(path.join(this.#session.root, folder), { withFileTypes: true }); } catch { /* a folder that is not there holds nothing */ }
    for (const { name } of entries.filter((entry) => !entry.isDirectory() && SOURCE.test(entry.name) && !names.has(entry.name))) if (!this.#isLeftover(path.posix.join(folder, name))) names.add(name);
    return [...names].sort();
  }

  /** The paths among `asked` that git ignores and no code generation writes, whether or not they are there now. */
  leftovers(asked: readonly string[]): ReadonlySet<string> {
    const inApp = asked.flatMap((file) => this.#inApp(file) ?? []).filter((at) => at !== '' && !at.startsWith('.git/') && !at.split('/').includes('node_modules') && this.#session.index.hashOf(at) === undefined && !this.#tracked().has(at));
    // Git takes a name for a folder by its slash: a rule for folders holds for one that is not there yet too.
    return new Set([...buildArtifacts(this.#session.root, [...new Set(inApp)].flatMap((at) => [at, `${at}/`]))].map((at) => at.replace(/\/$/u, '')));
  }

  /** The folder of the workspace package `name`, as the lockfile links it; null for a package from elsewhere. */
  #memberFolder(name: string): string | null {
    const link = Object.entries(this.#lock).find(([place, entry]) => entry.link === true && lockPackageName(place) === name);
    return workspaceMemberOf(link?.[1], this.#lock);
  }

  /**
   * What the installs below the root hold that the marks of a run need not name, for a run that found no install there may never have asked: a package no lockfile holds, the types
   * of a package that has its own, and a package the root does not have.
   */
  nested(): string {
    if (this.#nested !== undefined) return this.#nested;
    const { root } = this.#session;
    const unlocked = [...this.#tracked().keys()].filter((folder) => folder !== '.').flatMap((folder) => packagesIn(path.join(root, folder, 'node_modules')).map((name) => `${folder}/node_modules/${name}`)).filter((place) => this.#lock[place] === undefined);
    // The place alone: a run that found the package names it, and its mark holds what it is.
    const alone = Object.keys(this.#lock).filter((place) => {
      const name = lockPackageName(place);
      return name !== null && !place.startsWith('node_modules/') && (name.startsWith('@types/') || this.#lock[`node_modules/${name}`] === undefined);
    });
    return this.#nested = [...unlocked, ...alone].sort().join('\n');
  }

  /** The compiler that takes the comments out of a module: a reworded one judges nothing anew. */
  #typescript(): typeof TypeScript | null {
    if (this.#compiler === undefined) this.#compiler = loadTypescript(path.join(this.#session.root, 'be'), path.join(this.#session.root, 'fe'), this.#session.root, HFS);
    return this.#compiler;
  }

  /** Whether the file of a package that a mark names changed after `since`. */
  movedSince(mark: string, since: number): boolean {
    const [kind, owner = '', inside = ''] = mark.split('\t');
    return (kind === 'code' || kind === 'declared' || kind === 'data') && changedSince(path.join(this.#folderOf(owner), inside), since);
  }

  readonly #folderOf = (owner: string): string => (owner === 'hfs' ? HFS : path.join(this.#session.root, owner));

  #digest(mark: string): string {
    const [kind = '', first = '', second = ''] = mark.split('\t'), { root, index } = this.#session;
    switch (kind) {
      case 'package': return /^@[^/]+$/u.test(first) ? hashText([...new Set(Object.keys(this.#lock).flatMap((place) => lockPackageName(place) ?? []).filter((name) => name.startsWith(`${first}/`)))].sort().join('\n'))
        : this.#packages.packageDigest(`node_modules/${first}`);
      case 'installs': {
        const places = new Set([`node_modules/${first}`, ...Object.keys(this.#lock).filter((place) => lockPackageName(place) === first)]);
        return hashText([...places].sort().map((place) => `${place}\0${String(fs.existsSync(path.join(root, place)))}`).join('\n'));
      }
      case 'install': return this.#packages.packageDigest(first);
      case 'dependency': { const manifest = readJson(path.join(HFS, 'node_modules', first, 'package.json')); return manifest === null ? 'absent' : String(manifest['version']); }
      // A module the checker no longer has: the mark is a miss, and the entry is judged again.
      case 'code': return unlessGone(() => codeText(this.#typescript(), path.join(this.#folderOf(first), second)));
      case 'declared': return unlessGone(() => declaredText(this.#typescript(), path.join(this.#folderOf(first), second)));
      case 'data': return hashFile(path.join(this.#folderOf(first), second)) ?? 'absent';
      case 'workspace-entry': {
        // A root probe can be answered by a file beside the target (resolution may add an extension) or the target directory itself.
        // Another name created by a later build answers neither. A directory listing keeps the whole set of names in 'beside'.
        try {
          const entries = fs.readdirSync(this.#folderOf(first), { withFileTypes: true });
          const asked = second.toLowerCase(), answers = (name: string): boolean => name === asked || name.startsWith(`${asked}.`);
          const candidates = entries.filter((entry) => (entry.isDirectory() ? entry.name.toLowerCase() === asked : answers(entry.name.toLowerCase()))).map((entry) => entry.isDirectory() ? entry.name + '/' : entry.name).sort();
          return hashText(JSON.stringify([workspaceMemberOf(this.#lock[first], this.#lock), candidates]));
        } catch { return 'absent'; }
      }
      case 'beside': try { return hashText(fs.readdirSync(path.join(this.#folderOf(first), second)).filter((name) => name !== 'node_modules').sort().join('\n')); } catch { return 'absent'; }
      case 'manifest': {
        const manifest = readJson(path.join(this.#folderOf(first), 'package.json'));
        // The compiler takes two installs of one version for one package, so how many carry this version counts, not which it is.
        const twins = Object.entries(this.#lock).filter(([key, entry]) => lockPackageName(key) === manifest?.['name'] && entry.version === manifest?.['version']).length;
        return `${entryFields(manifest)}${twins > 1 ? `\0${String(twins)} installs of one version` : ''}`;
      }
      case 'file': return index.hashOf(first) ?? hashFile(path.join(root, first)) ?? 'absent';
      case 'unpinned': return hashText(JSON.stringify(unpinnedManifestOr(path.join(root, first), 'absent')));
      case 'unmeasured': try { return hashText(unmeasuredStacks(path.join(root, first))); } catch { return 'absent'; }
      case 'built': return hashText(index.paths.filter((file) => file.startsWith(`${first}/`)).map((file) => `${file}\0${index.hashOf(file) ?? 'absent'}`).join('\n'));
      case 'names': return hashText(this.#names(first).join('\n'));
      case 'tracked': return hashText(index.paths.filter((file) => first === '.' || file === first || file.startsWith(`${first}/`)).map((file) => `${file}\0${String(index.hashOf(file) === undefined)}`).join('\n'));
      case 'new': {
        // git is asked in the folder itself: one that is not there, or is a file, holds no new file
        const at = path.join(root, first), stat = fs.statSync(at, { throwIfNoEntry: false });
        return hashText(stat?.isDirectory() === true ? newFilesOf(at).sort().join('\n') : stat === undefined ? 'absent' : 'a file');
      }
      case 'there': return String(this.#names('.').includes(first));
      case 'at': return mark.split('\t').slice(2).map((name) => kindAt(path.join(root, first, name))).join(',');
      case 'scope': {
        const above: string[] = [];
        for (let at = first; ; at = path.posix.dirname(at)) { above.push(entryFields(readJson(path.join(root, at, 'package.json')))); if (at === '.') break; }
        return above.join('\0');
      }
      // A record of another version of the harness: what it read cannot be told, so it is judged again.
      default: return 'unknown';
    }
  }

  digest(mark: string): string {
    const known = this.#digests.get(mark) ?? this.#digest(mark);
    this.#digests.set(mark, known);
    return known;
  }

  /** The mark of a package from elsewhere; a build for one platform stands as the package it was built for. */
  #packageMarks(name: string): string[] { return (this.#owners.get(name) ?? [name]).map((one) => `package\t${one}`); }

  /** The marks of a package folder inside the app: a workspace package linked there stands for its sources. */
  #ofInstall(install: string, name: string, asked: 'read' | 'probe'): string[] {
    let real: string | null = null;
    try { real = within(this.#real, fs.realpathSync(path.join(this.#session.root, install))); } catch { /* it is not there */ }
    if (real !== null && installOf(real) === null) return [`built\t${real}`, `installs\t${name}`];
    return asked === 'probe' || this.#locked.has(name) ? this.#packageMarks(name) : [`install\t${install}`];
  }

  /**
   * The marks of a place below the root where `name` was looked for and is not installed. The lockfile's own name alone counts: whoever looks on finds it at the root, where a run
   * that saw no `node_modules` folder here asked first. Any other name (`zod.d.ts`, `@types/zod`) is asked only because the folder is there, and `nested` holds it.
   */
  #lacking(name: string): string[] {
    if (name.startsWith('@types/') || !this.#locked.has(name)) return [];
    return name.startsWith('@starci/') || this.#memberFolder(name) !== null ? [`installs\t${name}`] : this.#packageMarks(name);
  }

  /** The marks of one path the run read or asked about; null for one no mark can name. */
  marksOf(file: string, asked: 'module' | 'read' | 'manifest' | 'unpinned' | 'unmeasured' | 'probe' | 'list', covered: Covered, leftovers: ReadonlySet<string>): string[] | null {
    const app = this.#inApp(file);
    const install = app === null ? null : installOf(app);
    const seen = asked === 'module' || asked === 'read' || asked === 'unpinned' || asked === 'unmeasured' ? 'read' : 'probe';
    if (app !== null && install === null) {
      if (app === '.git' || app.startsWith('.git/')) return asked === 'probe' ? [] : null;
      if (path.posix.basename(app) === 'node_modules') return asked === 'list' ? null : [];
      const at = app === '' ? '.' : app;
      if (covered.file?.(at) === true || (seen === 'probe' && asked !== 'manifest' && covered.names?.(at) === true)) return [];
      // The names of a folder hold tracked names and new source files only: a strict run also says what it found at a path git does not track, whatever its name.
      const own = covered.strict === true && asked === 'probe' && at !== '.' && !leftovers.has(at) && this.#session.index.hashOf(at) === undefined && !this.#tracked().has(at)
        && covered.names?.(path.posix.dirname(at)) !== true ? [`at\t${path.posix.dirname(at)}\t${path.posix.basename(at)}`] : [];
      const built = this.#built.find((pkg) => at.startsWith(`${pkg.dir}/`));
      if (built !== undefined && this.#session.index.hashOf(at) === undefined) return [`built\t${built.dir}`, ...own];
      if ((asked === 'probe' || asked === 'list') && leftovers.has(at)) return [];
      if (asked === 'unpinned' || asked === 'unmeasured') return [`${asked}\t${at}`];
      if (asked === 'manifest') return [`scope\t${path.posix.dirname(at)}`];
      if (asked === 'list') return covered.strict === true ? [`names\t${at}`, `new\t${at}`] : [`names\t${at}`];
      if (asked === 'probe' && path.posix.dirname(at) === '.') return at === '.' ? [] : [`there\t${at}`, ...(path.posix.extname(at) === '' ? [`names\t${at}`] : []), ...own];
      if (asked === 'probe') return [`names\t${path.posix.dirname(at)}`, ...(path.posix.extname(at) === '' ? [`names\t${at}`] : []), ...own];
      return [`file\t${at}`, ...(asked === 'module' ? [`scope\t${path.posix.dirname(at)}`] : [])];
    }
    const hfs = within(HFS, file);
    if (hfs !== null && installOf(hfs) !== null) return [`dependency\t${lockPackageName(installOf(hfs) as string) ?? hfs}`];
    if (hfs === null && install === null) {
      // Outside the app: the run's own folder under the temporary root, and what a search for a module walks past on its way up. A file read there has no name on another machine.
      // Nor has one of an install elsewhere, wherever that lies: a linked node_modules leads into another tree, whose packages this app's lockfile does not describe.
      if (seen === 'read' && installOf(posix(file)) !== null) return null;
      return seen === 'probe' || within(tempRoot(), file) !== null || within(path.dirname(process.execPath), file) !== null ? [] : null;
    }
    const owner = hfs === null ? (install as string) : 'hfs';
    const inside = hfs ?? posix(path.relative(path.join(this.#session.root, owner), file));
    const name = hfs === null ? lockPackageName(owner) ?? owner : '@starci/hfs';
    if (hfs === null && owner !== `node_modules/${name}` && !fs.existsSync(path.join(this.#session.root, owner))) return this.#lacking(name);
    if (hfs === null && !/^@starci\/[^/]+$/u.test(name)) {
      if (asked === 'list' && inside === '' && owner.endsWith('/node_modules')) return null;
      return this.#ofInstall(owner, name, seen);
    }
    const installs = hfs === null ? [`installs\t${name}`] : [];
    if (asked === 'unpinned' && hfs === null && app !== null && inside === 'package.json') return [`unpinned\t${app}`, ...installs];
    if (asked === 'manifest') return [`manifest\t${owner}`, ...installs];
    if (asked === 'module') return [`code\t${owner}\t${inside}`, `manifest\t${owner}`, ...installs];
    if (seen === 'read') return [`${covered.declarations === true && /\.d\.[cm]?ts$/u.test(inside) ? 'declared' : 'data'}\t${owner}\t${inside}`, ...installs];
    const folder = asked === 'list' || inside === '' ? inside : path.posix.dirname(inside);
    if (asked === 'probe' && (folder === '.' || folder === '') && hfs === null && workspaceMemberOf(this.#lock[owner], this.#lock) !== null) return [`workspace-entry\t${owner}\t${inside || '.'}`, ...installs];
    return [`beside\t${owner}\t${folder === '' ? '.' : folder}`, ...installs];
  }
}

const trees = new WeakMap<object, Tree>();
/** The answers of a session: its index is read once a run, so what it says of the tree holds for the run. */
function treeOf(session: CheckSession): Tree {
  const known = trees.get(session.index) ?? new Tree(session);
  trees.set(session.index, known);
  return known;
}

/** The key of a run that read `marks`, by the key of what else decides it. */
export function keyOfMarks(session: CheckSession, base: string, marks: readonly string[]): string {
  const tree = treeOf(session);
  recallPrinted(session);
  const key = combineHashes({ '#base': base, '#nested': tree.nested(), ...Object.fromEntries(marks.map((mark) => [mark, tree.digest(mark)])) });
  rememberPrinted(session);
  return key;
}

let ownContent: string | undefined;
/** The content of the @starci/hfs that runs: it stands for the code a run that was not followed may have used. It cannot change while the process runs. */
const contentOfHfs = (): string => (ownContent ??= contentOfPackage(HFS));

/** The key of a run by the key of what else decides it: what it read when that is known, else what the harness is and every installed package of the lockfile. */
export function keyOfRun(session: CheckSession, base: string, marks: readonly string[] | null, side?: string): string {
  if (marks !== null) return keyOfMarks(session, base, marks);
  recallPrinted(session);
  const key = combineHashes({ key: base, '#hfs': contentOfHfs(), '#installs': installsWithoutHfs(session.root), '#unrecorded': unrecordedBy(session, side) });
  rememberPrinted(session);
  return key;
}

/** The marks a record carries in `data.marks`, or null when it carries none: a record whose run was not traced. */
export function marksOfData(data: JsonValue | undefined): readonly string[] | null {
  const marks = data !== null && typeof data === 'object' && !Array.isArray(data) ? (data as { readonly [key: string]: JsonValue })['marks'] : undefined;
  return Array.isArray(marks) && marks.every((mark) => typeof mark === 'string') ? (marks as string[]) : null;
}

/** Records the node children of one judgement. */
export class Recording {
  readonly #folder = makeTempDir('hfs-reads-');
  readonly #startedAt = Date.now();

  /** `env` with the preload that records `entry` (a program, absolute) and the node children it starts. */
  env(env: NodeJS.ProcessEnv, entry: string): NodeJS.ProcessEnv {
    const url = new URL(PRELOAD);
    url.searchParams.set('to', this.#folder);
    url.searchParams.set('entry', entry);
    return { ...env, NODE_OPTIONS: `${env['NODE_OPTIONS'] ?? ''} --import=${url.href}`.trim() };
  }

  /** `run` with every child recorded. */
  heavy(run: HeavyNodeRun | undefined): HeavyNodeRun | undefined {
    return run === undefined ? undefined : (request) => run({ ...request, env: this.env(request.env ?? process.env, path.resolve(request.cwd, request.args[0] ?? '')) });
  }

  /** What the children read. Every one of them must have come to its own end, and none may have done what the preload cannot follow. */
  reads(session: CheckSession, covered: Covered): RunReads {
    const names = fs.readdirSync(this.#folder);
    const lost = names.filter((name) => name.endsWith('.start') && !names.includes(name.replace(/\.start$/u, '.json')));
    // Nothing at all is known of such a run, so a check that declares what it reads keeps nothing of it.
    if (names.length === 0) return { untraced: 'no child wrote its reads', ...(covered.strict === true ? { unstable: true as const } : {}) };
    if (lost.length > 0) return { untraced: 'a child did not come to its own end', unstable: true };
    // A gap in the trace must not hide a known change in a different input.
    let gap: string | undefined;
    // What git was asked and no key holds: no key, however wide, holds its answer either.
    let question: string | undefined;
    const tree = treeOf(session), marks = new Set<string>();
    const processes = names.filter((one) => one.endsWith('.json')).map((name) => JSON.parse(fs.readFileSync(path.join(this.#folder, name), 'utf8')) as ProcessReads);
    const leftovers = tree.leftovers(processes.flatMap((reads) => [...reads.probes, ...reads.folders]));
    for (const reads of processes) {
      gap ??= reads.opaque[0];
      // what another side answered is in no key
      if (covered.strict === true && reads.opaque.includes('the network')) question ??= 'the network';
      for (const one of reads.git) {
        const asked = JSON.parse(one) as { args: string[]; cwd: string };
        const [cwd, args] = asked.args[0] === '-C' ? [path.resolve(asked.cwd, asked.args[1] ?? ''), asked.args.slice(2)] : [asked.cwd, asked.args];
        const listed = listedBy(session.root, args, cwd);
        if (listed === null && covered.git?.(args, cwd) !== true) question ??= `git ${one}`;
        // the names of a key are the tracked ones, so a list of new files is never covered by it
        for (const at of listed?.at ?? []) if (listed?.kind === 'new' || covered.names?.(at) !== true) marks.add(`${listed?.kind ?? 'tracked'}\t${at}`);
      }
      const files = [...reads.files];
      for (const file of reads.slotDeclarations) {
        if (covered.slotDeclaration && within(session.root, file) === 'hfs.json' && session.index.hashOf('hfs.json') !== undefined) {
          if (!session.unchanged(['hfs.json'])) return { untraced: 'changed during the run: hfs.json', unstable: true };
        } else files.push(file);
      }
      const lists = [['module', reads.modules], ['read', files], ['manifest', reads.manifests], ['unpinned', reads.unpinned], ['unmeasured', reads.unmeasured], ['probe', reads.probes], ['list', reads.folders]] as const;
      for (const [asked, paths] of lists) for (const one of paths) {
        const found = tree.marksOf(one, asked, covered, leftovers);
        if (found === null) {
          gap ??= `${asked === 'list' ? 'a folder' : 'a file'} outside the app and its packages: ${one}`;
          continue;
        }
        for (const mark of found) marks.add(mark);
      }
    }
    const held = foldedAt(marks);
    // A file git does not track was hashed by nobody before the run: one written meanwhile may not be the one that was read.
    for (const mark of held) {
      const [kind, target = '', ...names] = mark.split('\t');
      if (kind === 'at') {
        const came = names.find((name) => cameSince(path.join(session.root, target, name), this.#startedAt));
        if (came !== undefined) return { untraced: `changed during the run: ${path.posix.join(target, came)}`, unstable: true };
      }
      if (kind !== 'file' && kind !== 'unpinned' && kind !== 'unmeasured') continue;
      const known = session.index.hashOf(target);
      if (known === undefined) {
        const file = path.join(session.root, target);
        if ((kind !== 'unpinned' || fs.existsSync(file)) && !changedSince(file, this.#startedAt)) continue;
      } else if (session.unchanged([target], { [target]: known })) continue;
      return { untraced: `changed during the run: ${target}`, unstable: true };
    }
    // Nor does anybody watch the installed packages: one that was written or removed meanwhile would be recorded as it lies there now, not as it was read.
    const moved = held.find((mark) => tree.movedSince(mark, this.#startedAt));
    if (moved !== undefined) return { untraced: `changed during the run: ${moved.split('\t').slice(1).join('/')}`, unstable: true };
    if (question !== undefined) return { untraced: question, unstable: true };
    return gap === undefined ? { marks: held.sort() } : { untraced: gap, seen: held.sort() };
  }

  end(): void { fs.rmSync(this.#folder, { recursive: true, force: true }); }
}

/** Runs `work` with a recording that is gone when it ends. */
export async function withRecording<R>(work: (recording: Recording) => Promise<R>): Promise<R> {
  const recording = new Recording();
  try { return await work(recording); } finally { recording.end(); }
}
