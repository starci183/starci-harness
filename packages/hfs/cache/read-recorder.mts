// read-recorder.mts - the preload that writes down what a child of the check reads (contexts/work/lane.md), so its verdict can be keyed on that and on
// nothing else (recorded-reads.mts). It notes every module node resolves, every file the process opens to read, every path it asks about, every folder it lists and every
// child it starts. A recursive listing stands as a listing of every folder it walks, and node's glob reads through the patched calls. What it cannot follow (another program,
// a worker thread, the network as node opens it (a connection, a name asked, a datagram), a file read and then written, a tree listed for a callback) it names as opaque: such a run has no
// reads. What another program asks of the network is not seen.
// Environment, clock and host facts are not reads of a file and are not noted: a check whose verdict hangs on them must not be keyed on its reads.
// It is loaded by `--import=<this file>?to=<folder>&entry=<program>` in NODE_OPTIONS. The programs in between (npm, the governor's own launcher) load it too and are left
// alone: it records the process whose program is `entry` and the node children that process starts.
import cp from 'node:child_process';
import dgram from 'node:dgram';
import dns from 'node:dns';
import fs from 'node:fs';
import module from 'node:module';
import net from 'node:net';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import threads from 'node:worker_threads';

/** What one process read, as absolute paths. A path inside an installed package that is not a @starci one stands as the folder of its package. */
export interface ProcessReads {
  /** The modules node resolved, the program among them. */
  readonly modules: readonly string[];
  readonly files: readonly string[];
  /** Files consumed directly by the slot declaration parser. An independent byte read still enters files. */
  readonly slotDeclarations: readonly string[];
  /** The manifests the compiler read to resolve a module: it asks them how a package is entered, never which version they pin. */
  readonly manifests: readonly string[];
  /** The manifests it read without the versions they pin (runtime/scripts/lib/unpinned-manifest.mts). */
  readonly unpinned: readonly string[];
  /** The stack declarations it read without the memory figures the check writes there (runtime/scripts/lib/unmeasured-stacks.mts). */
  readonly unmeasured: readonly string[];
  /** The paths it asked about without reading them, whether or not they were there. */
  readonly probes: readonly string[];
  readonly folders: readonly string[];
  /** The commands of git it ran. */
  readonly git: readonly string[];
  /** What could not be followed, by name. */
  readonly opaque: readonly string[];
}

/** Marks the children of a recorded process as recorded. */
const RECORDED = 'STARCI_READS_RECORDED';
type Loose = Record<string, unknown>;
type Call = (this: unknown, ...args: unknown[]) => unknown;

const READS = ['readFile', 'readFileSync', 'createReadStream', 'openAsBlob'];
const PROBES = ['exists', 'existsSync', 'stat', 'statSync', 'lstat', 'lstatSync', 'access', 'accessSync', 'realpath', 'realpathSync', 'readlink', 'readlinkSync', 'statfs', 'statfsSync'];
const FOLDERS = ['readdir', 'readdirSync', 'opendir', 'opendirSync'];
const WRITES = ['writeFile', 'writeFileSync', 'createWriteStream', 'truncate', 'truncateSync'];
const CHANGES = ['appendFile', 'appendFileSync'];
const COPIES = ['copyFile', 'copyFileSync', 'cp', 'cpSync'];
const MOVES = ['rename', 'renameSync', 'link', 'linkSync', 'symlink', 'symlinkSync'];
const UNFOLLOWED = ['watch', 'watchFile'];
/** Node's glob takes the calls of `fs` as they stand when it is first loaded: one loaded before this file is reached by no patch. */
const GLOBS = ['glob', 'globSync'], GLOB_MODULE = 'NativeModule internal/fs/glob';
/** The compiler's own reader of a manifest, by the names of its functions. */
const RESOLVES = /PackageJsonInfo[^\n]*[\\/]typescript[\\/]lib[\\/]/u;
/** Where the @starci packages lie: the installed ones, and the one this file belongs to. */
const STARCI = `${path.sep}node_modules${path.sep}@starci${path.sep}`;
const HERE = path.dirname(path.dirname(fileURLToPath(new URL(import.meta.url.replace(/\?.*$/u, '')))));
/** The one reader of a manifest that gives its caller no version. */
const UNPINNED = /unpinnedManifest.*unpinned-manifest\.mjs/u;
/** The one reader of the stack declaration that gives its caller no memory figure. */
const UNMEASURED = /unmeasuredStacks.*unmeasured-stacks\.mjs/u;
const SLOT_READER = 'at readRepoDeclaration (' + new URL('../runtime/scripts/hfs/slots.mjs', import.meta.url).href + ':';
const GIT = /^git(?:\.exe)?$/iu;

function record(to: string): void {
  const modules = new Set<string>(), files = new Set<string>(), manifests = new Set<string>(), unpinned = new Set<string>(), unmeasured = new Set<string>(), probes = new Set<string>(), folders = new Set<string>(), git = new Set<string>(), opaque = new Set<string>();
  const slotDeclarations = new Set<string>();
  const written = new Set<string>(), made: string[] = [];
  const own = { mkdirSync: fs.mkdirSync, writeFileSync: fs.writeFileSync, existsSync: fs.existsSync, readFileSync: fs.readFileSync, readdirSync: fs.readdirSync, realpathSync: fs.realpathSync, statSync: fs.statSync };
  const unfollowed = (process as unknown as { moduleLoadList: readonly string[] }).moduleLoadList.includes(GLOB_MODULE) ? [...UNFOLLOWED, ...GLOBS] : UNFOLLOWED;
  const absolute = (value: unknown): string | null => {
    if (value instanceof URL) return value.protocol === 'file:' ? fileURLToPath(value) : null;
    if (typeof value === 'string') return path.resolve(value);
    return Buffer.isBuffer(value) ? path.resolve(value.toString('utf8')) : null;
  };
  /** The package folder of a path inside an installed package from elsewhere; the path itself otherwise. */
  const folded = (file: string): string => {
    const parts = file.split(path.sep), at = parts.lastIndexOf('node_modules'), name = parts[at + 1];
    if (at < 0 || name === undefined || name === '@starci' || name.startsWith('.')) return file;
    return parts.slice(0, at + (name.startsWith('@') ? 3 : 2)).join(path.sep);
  };
  /** Whether the process made the path itself: what it reads there is its own output. */
  const isOwn = (file: string): boolean => written.has(file) || made.some((folder) => file === folder || file.startsWith(folder + path.sep));
  const into = (set: Set<string>) => (value: unknown): void => { const file = absolute(value); if (file !== null && !isOwn(file)) set.add(folded(file)); };
  const ask = into(probes), list = into(folders), readFile = into(files), readManifest = into(manifests), readUnpinned = into(unpinned), readUnmeasured = into(unmeasured);
  const readSlots = into(slotDeclarations);
  /** Lists every folder a recursive listing walks: node's walk goes into a link to a folder too, and not round a loop of them. */
  const listBelow = (folder: string, above: ReadonlySet<string> = new Set()): void => {
    let real: string, entries: fs.Dirent[];
    try {
      real = own.realpathSync(folder);
      entries = own.readdirSync(folder, { withFileTypes: true });
    } catch { return; /* the call itself says what is wrong with it */ }
    if (above.has(real)) return;
    list(folder);
    const within = new Set([...above, real]);
    for (const entry of entries) {
      const at = path.join(folder, entry.name);
      if (entry.isDirectory() || (entry.isSymbolicLink() && own.statSync(at, { throwIfNoEntry: false })?.isDirectory() === true)) listBelow(at, within);
    }
  };
  const callers = (keepFs = false): string[] => {
    const limit = Error.stackTraceLimit;
    Error.stackTraceLimit = 20;
    const stack = String(new Error('reads').stack);
    Error.stackTraceLimit = limit;
    return stack.split('\n').slice(1).filter((line) => !line.includes('read-recorder') && (keepFs || !/node:fs|node:internal\/fs/u.test(line)));
  };
  /** Node's own loader walks the path of every module it resolved: only what the program asks about a @starci package counts. */
  const probe = (value: unknown): void => {
    const file = absolute(value);
    if (file !== null && (file.includes(STARCI) || file.startsWith(HERE)) && /node:internal\/modules/u.test(callers()[0] ?? '')) return;
    ask(value);
  };
  const read = (value: unknown): void => {
    const file = absolute(value);
    // Node's own loader reading a module it resolved: the module is noted already, and by its code.
    if (file !== null && modules.has(file) && /node:internal\/modules/u.test(callers()[0] ?? '')) return;
    if (file !== null && path.basename(file) === 'hfs.json' && callers()[0]?.trim().startsWith(SLOT_READER)) return readSlots(value);
    if (file !== null && path.basename(file) === 'application-stacks.yaml' && UNMEASURED.test(callers()[0] ?? '')) return readUnmeasured(value);
    const from = file?.endsWith('package.json') === true ? callers() : [];
    (from.some((line) => RESOLVES.test(line)) ? readManifest : UNPINNED.test(from[0] ?? '') ? readUnpinned : readFile)(value);
  };
  const write = (value: unknown): void => {
    const file = absolute(value);
    if (file === null || isOwn(file)) return;
    if (files.has(file) || slotDeclarations.has(file) || unmeasured.has(file)) opaque.add(`read and then written: ${file}`);
    written.add(file);
  };
  const change = (value: unknown): void => { read(value); write(value); };
  let reading: unknown;
  const wrap = (target: Loose, name: string, before: (args: unknown[]) => void, after?: (result: unknown) => void): void => {
    const real = target[name];
    if (typeof real !== 'function') return;
    const patched: Call = function (...args) {
      before(args);
      if (name === 'readFileSync') {
        const previous = reading;
        reading = args[0];
        try { return (real as Call).apply(this, args); }
        finally { reading = previous; }
      }
      const result = (real as Call).apply(this, args);
      if (after !== undefined) after(result);
      return result;
    };
    for (const key of Reflect.ownKeys(real)) if (!['length', 'name', 'prototype', 'arguments', 'caller'].includes(String(key))) Object.defineProperty(patched, key, Object.getOwnPropertyDescriptor(real, key) as PropertyDescriptor);
    target[name] = patched;
  };
  const opened = (args: unknown[]): void => {
    const flags = args[1];
    const value = typeof flags === 'object' && flags !== null ? undefined : flags;
    if (typeof value === 'string' && /[wax+]/u.test(value)) (value.includes('w') ? write : change)(args[0]);
    else if (typeof value === 'number' && (value & 3) !== 0) ((value & fs.constants.O_TRUNC) === 0 ? change : write)(args[0]);
    // Node's readFileSync calls openSync on the same path. The outer call already recorded the original caller, before any intervening wrapper.
    else if (reading === undefined || reading !== args[0] || !/readFileSync \(node:fs:/u.test(callers(true)[0] ?? '')) read(args[0]);
  };
  const makes = (result: unknown): void => { if (typeof result === 'string') made.push(path.resolve(result)); else if (result instanceof Promise) void result.then(makes, () => undefined); };
  for (const target of [fs as unknown as Loose, fs.promises as unknown as Loose]) {
    for (const name of READS) wrap(target, name, (args) => { read(args[0]); });
    for (const name of PROBES) wrap(target, name, (args) => { probe(args[0]); });
    for (const name of FOLDERS) wrap(target, name, (args) => {
      list(args[0]);
      if ((args[1] as { recursive?: unknown } | null | undefined)?.recursive !== true) return;
      const folder = absolute(args[0]);
      // The callback form answers after the call, when the tree may be another: it is not followed.
      if (folder === null || (target === (fs as unknown as Loose) && !name.endsWith('Sync'))) opaque.add(`a whole tree listed: ${String(args[0])}`);
      else listBelow(folder);
    });
    for (const name of WRITES) wrap(target, name, (args) => { write(args[0]); });
    for (const name of CHANGES) wrap(target, name, (args) => { change(args[0]); });
    for (const name of COPIES) wrap(target, name, (args) => { if (name.startsWith('cp')) opaque.add(`a tree copied: ${String(args[0])}`); read(args[0]); write(args[1]); });
    for (const name of MOVES) wrap(target, name, (args) => { if (name.startsWith('rename')) read(args[0]); write(args[1]); });
    for (const name of ['open', 'openSync']) wrap(target, name, opened);
    for (const name of unfollowed) wrap(target, name, () => { opaque.add(`fs.${name}`); });
  }
  // The name a temporary folder gets is random: only its answer says which folder the process made.
  wrap(fs as unknown as Loose, 'mkdtempSync', () => undefined, makes);
  wrap(fs.promises as unknown as Loose, 'mkdtemp', () => undefined, makes);
  const mkdtemp = fs.mkdtemp as unknown as Call;
  (fs as unknown as Loose)['mkdtemp'] = function (this: unknown, ...args: unknown[]) {
    const done = args.pop() as (error: unknown, folder?: string) => void;
    return mkdtemp.apply(this, [...args, (error: unknown, folder?: string) => { if (folder !== undefined) made.push(path.resolve(folder)); done(error, folder); }]);
  };
  for (const name of ['mkdir', 'mkdirSync']) for (const target of [fs as unknown as Loose, fs.promises as unknown as Loose]) wrap(target, name, (args) => { const folder = absolute(args[0]); if (folder !== null && !own.existsSync(folder)) made.push(folder); });

  /** A child: node carries this preload on through NODE_OPTIONS and writes its own reads; git is named by its command; anything else is not followed. */
  const child = (command: unknown, rest: readonly unknown[]): void => {
    const args = Array.isArray(rest[0]) ? (rest[0] as unknown[]).map(String) : [];
    const options = rest.find((part) => part !== null && typeof part === 'object' && !Array.isArray(part)) as { env?: NodeJS.ProcessEnv; shell?: unknown; cwd?: unknown } | undefined;
    const program = path.basename(String(command)), env = options?.env ?? process.env;
    if (options?.shell !== undefined && options.shell !== false) opaque.add(`a shell: ${String(command)}`);
    else if (path.resolve(String(command)) === path.resolve(process.execPath)) { if (env[RECORDED] === undefined || !(env['NODE_OPTIONS'] ?? '').includes('read-recorder')) opaque.add(`a node child without its reads: ${args.slice(0, 2).join(' ')}`); }
    else if (GIT.test(program)) git.add(JSON.stringify({ cwd: typeof options?.cwd === 'string' ? path.resolve(options.cwd) : process.cwd(), args }));
    else opaque.add(`a program: ${program}`);
  };
  for (const name of ['spawn', 'spawnSync', 'execFile', 'execFileSync']) wrap(cp as unknown as Loose, name, ([command, ...rest]) => { child(command, rest); });
  wrap(cp as unknown as Loose, 'fork', ([, ...rest]) => { child(process.execPath, rest); });
  for (const name of ['exec', 'execSync']) wrap(cp as unknown as Loose, name, ([command]) => { opaque.add(`a shell: ${String(command)}`); });
  const network = (): void => { opaque.add('the network'); };
  wrap(net.Socket.prototype as unknown as Loose, 'connect', network);
  for (const name of ['connect', 'send']) wrap(dgram.Socket.prototype as unknown as Loose, name, network);
  for (const target of [dns, dns.promises, dns.Resolver.prototype, dns.promises.Resolver.prototype] as unknown as Loose[]) {
    for (const name of Object.getOwnPropertyNames(target).filter((one) => /^(?:lookup|resolve|reverse)/u.test(one))) wrap(target, name, network);
  }
  const RealWorker = threads.Worker;
  (threads as unknown as Loose)['Worker'] = class extends RealWorker { constructor(...args: ConstructorParameters<typeof RealWorker>) { opaque.add('a worker thread'); super(...args); } };

  // A missing package entry can start working when an output appears. A failed require does not always
  // give the target URL. In that case follow all matching export conditions without guessing which won.
  const packageEntry = (from: string, specifier: string, failed: boolean, error?: unknown): void => {
    const [, name, ...rest] = specifier.split('/');
    const requested = ['.', ...rest].join('/');
    for (let at = from; ; at = path.dirname(at)) {
      const folder = path.join(at, 'node_modules', '@starci', name ?? '');
      if (failed) list(folder);
      if (rest.length > 0) {
        const entry = path.join(folder, ...rest);
        ask(entry);
        if (failed) list(entry);
      }
      if (own.existsSync(folder)) {
        if (!failed) return;
        const manifest = path.join(folder, 'package.json');
        readManifest(manifest);
        const target = (error as { url?: unknown } | null)?.url;
        if (typeof target === 'string' && target.startsWith('file:')) ask(new URL(target));
        if (!own.existsSync(manifest)) return;
        try {
          const metadata = JSON.parse(own.readFileSync(manifest, 'utf8')) as Loose;
          const main = metadata['main'];
          if (rest.length === 0 && typeof main === 'string') {
            ask(path.resolve(folder, main));
            list(path.resolve(folder, main));
          }
          const candidates = (value: unknown, capture = ''): void => {
            if (typeof value === 'string' && value.startsWith('./')) {
              ask(path.resolve(folder, decodeURIComponent(value.split('*').join(capture))));
            } else if (value !== null && typeof value === 'object') {
              for (const [key, child] of Object.entries(value)) {
                if (!key.startsWith('.') || key === requested) candidates(child, capture);
                else if (key.includes('*')) {
                  const [start = '', end = ''] = key.split('*');
                  if (requested.startsWith(start) && requested.endsWith(end)) candidates(child, requested.slice(start.length, requested.length - end.length));
                }
              }
            }
          };
          candidates(metadata['exports']);
        } catch { opaque.add('unreadable entry manifest'); }
        return;
      }
      if (path.dirname(at) === at) return;
    }
  };
  module.registerHooks({
    resolve(specifier, context, next) {
      const from = context.parentURL?.startsWith('file:') === true ? path.dirname(fileURLToPath(context.parentURL)) : process.cwd();
      const asked = /^\.{0,2}\//u.test(specifier) || path.isAbsolute(specifier) ? path.resolve(from, specifier) : null;
      try {
        const answer = next(specifier, context);
        if (answer.url.startsWith('file:')) {
          const file = fileURLToPath(answer.url);
          modules.add(folded(file));
          // An import that leaves the extension or the index to node: a file that appears beside it could answer first.
          if (asked !== null && asked !== file) probe(asked);
          // A bare CommonJS subpath can also select a file before a directory index.
          if (specifier.startsWith('@starci/') && context.conditions.includes('require') && specifier.split('/').length > 2 && path.extname(specifier) === '') packageEntry(from, specifier, false);
        }
        return answer;
      } catch (error) {
        if (asked !== null) probe(asked);
        else if (specifier.startsWith('@starci/')) packageEntry(from, specifier, true, error);
        else if (!specifier.startsWith('node:') && !specifier.startsWith('#')) {
          // Node looked in the `node_modules` of every folder on the way up: the root's is the one that names what is missing.
          const name = specifier.split('/').slice(0, specifier.startsWith('@') ? 2 : 1);
          for (let at = from; ; at = path.dirname(at)) { probe(path.join(at, 'node_modules', ...name)); if (path.dirname(at) === at) break; }
        }
        throw error;
      }
    },
  });
  module.syncBuiltinESMExports();

  modules.add(fileURLToPath(new URL(import.meta.url.replace(/\?.*$/u, ''))));
  if (process.argv[1] !== undefined) modules.add(folded(path.resolve(process.argv[1])));
  const name = path.join(to, `${String(process.pid)}-${String(threads.threadId)}-${String(process.hrtime.bigint())}`);
  own.mkdirSync(to, { recursive: true });
  own.writeFileSync(`${name}.start`, '');
  process.on('exit', () => {
    const reads: ProcessReads = { modules: [...modules], files: [...files], slotDeclarations: [...slotDeclarations], manifests: [...manifests], unpinned: [...unpinned], unmeasured: [...unmeasured], probes: [...probes], folders: [...folders], git: [...git], opaque: [...opaque] };
    own.writeFileSync(`${name}.json`, JSON.stringify(reads));
  });
}

const asked = new URL(import.meta.url).searchParams;
const to = asked.get('to'), entry = asked.get('entry');
if (to !== null && entry !== null && (process.env[RECORDED] === to || (process.argv[1] !== undefined && path.resolve(process.argv[1]) === path.resolve(entry)))) {
  process.env[RECORDED] = to;
  record(to);
}
