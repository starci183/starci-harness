// image-inputs.mts - `image-input-missing` HFS_IMAGE_INPUT_MISSING: the COPY set of every image covers what its build reads. The source key of an image (check/image-inputs.mts,
// `starci app artifact key`) is made of the files its Dockerfile copies, so a tight COPY list keeps the key still across unrelated commits; this rule is the
// other half: it proves that the tight list still holds everything the build needs, so a file left out is a finding here and never a failed build or a broken
// container later. The COPY set is the one `contextReads` derives for the key (globs, folders and the .dockerignore applied); what the build needs is derived from
// the repository, never listed by hand:
//   - the install: a RUN that runs `npm ci` or `npm install` at the context root reads the root package.json and package-lock.json, and the manifest of every
//     workspace dependency of a workspace whose package.json is copied;
//   - the workspaces the image builds: one whose sources (any file besides its package.json) are copied, one a turbo `--filter` names (a `turbo run` without a
//     filter builds them all), one a copied source file imports by its package name; each with every workspace it depends on (package.json, every dependency
//     section, transitively) needs all of its tracked files;
//   - the commands: `turbo` reads turbo.json; `npm run <script>` runs the root's (or `-w <workspace>`'s) script, read the same way, `pre<script>` and
//     `post<script>` included, and turbo runs the task's script of every workspace it builds; `tsc -p <config>` and `tsc-alias -p <config>` read the config, `node <file>`
//     reads the file (relative to the folder a `cd` moved to);
//   - the sources: every relative import of a copied source file, and every import a copied tsconfig's `paths` maps, resolves to a copied file when the repository
//     tracks it (an untracked target is generated during the build); a copied tsconfig's relative `extends` and `references` are copied. Test files (`*.spec.*`,
//     `*.test.*`, a `tests`, `test` or `__tests__` folder) are no part of an image build and are not read;
//   - the canon root inputs: an image that builds a workspace copies hfs.json (the root a package reads a shared folder from) and statics/brand when the repository
//     holds it (`docker-build-context`; the scaffold writes both into every image, managed/index.mts `imageFiles`).
// Every tracked Dockerfile is judged with the app root as its build context, as the images workflow builds it. The imports are read with TypeScript's own
// pre-processor and a tsconfig as TypeScript resolves it (monorepo.mts does the same), never by a regular expression.
import { isBuiltin } from 'node:module';
import path from 'node:path';
import { contextReads, globToRegExp, ImageInputsError, type ContextCuts, type ContextReads } from '../../../../../check/image-inputs.mjs';
import { parseDockerfile, shellCommands } from '../../../lib/dockerfile.mjs';
import { byCodeUnit } from '../../../lib/list.mjs';
import { commandsOf } from './docker.mjs';
import { DEP_SECTIONS, packageOf } from '../app/monorepo.mjs';
import { found, readJson, readText } from '../read.mjs';
import type { Finding, Parsed, Ts } from '../rule-types.mjs';
import { slash } from '../../../lib/path-key.mjs';

const IMAGE_INPUT_MISSING = 'HFS_IMAGE_INPUT_MISSING';
/** The canon root inputs of an image that builds a workspace (`docker-build-context`): the repository root marker and the shared brand, when the repository holds them. */
export const IMAGE_ROOT_INPUTS: readonly string[] = Object.freeze(['hfs.json', 'statics/brand']);
const MANIFEST = 'package.json';
const LOCKFILE = 'package-lock.json';
const TURBO_CONFIG = 'turbo.json';
const SOURCE = /\.(?:[cm]?[jt]sx?)$/u;
const TEST_FILE = /(?:^|\/)(?:tests?|__tests__)\/|\.(?:spec|test)\.[cm]?[jt]sx?$/u;
const TSCONFIG = /(?:^|\/)(?:tsconfig[^/]*|jsconfig)\.json$/u;
const RESOLVE_EXTENSIONS = ['.ts', '.tsx', '.mts', '.cts', '.d.ts', '.js', '.jsx', '.mjs', '.cjs', '.json'];
const JS_TO_TS: Readonly<Record<string, readonly string[]>> = Object.freeze({ '.js': ['.ts', '.tsx'], '.jsx': ['.tsx'], '.mjs': ['.mts'], '.cjs': ['.cts'] });
/** How deep `npm run` scripts are followed into one another (a script that runs itself is followed once). */
const SCRIPT_DEPTH = 8;

/** One npm workspace of the repository: its folder, its package name and the workspace names it depends on. */
interface Workspace { dir: string; name: string; deps: string[]; scripts: Record<string, string> }
/** One input the build of an image needs: the path (a file, or a workspace folder ending in `/`), the files it stands for and why the build reads it. */
interface Need { input: string; files: string[]; why: string }

/** Whether a tracked path is a Dockerfile: `Dockerfile`, `Dockerfile.<x>` or `<x>.Dockerfile` (never its .dockerignore). */
export const isDockerfile = (file: string): boolean => {
  const base = path.posix.basename(file);
  if (base.endsWith('.dockerignore')) return false;
  return base === 'Dockerfile' || base.startsWith('Dockerfile.') || base.endsWith('.Dockerfile');
};

/** The npm workspaces the root package.json declares, read from their manifests. */
function workspacesOf(repoRoot: string, files: readonly string[]): Workspace[] {
  const root = readJson(repoRoot, MANIFEST);
  const patterns: Parsed[] = Array.isArray(root?.workspaces) ? root.workspaces : Array.isArray(root?.workspaces?.packages) ? root.workspaces.packages : [];
  const globs = patterns.filter((item): item is string => typeof item === 'string').map((item) => globToRegExp(path.posix.normalize(item).replace(/\/+$/u, '')));
  const manifests = files.filter((file) => file.endsWith(`/${MANIFEST}`) && globs.some((glob) => glob.test(path.posix.dirname(file))));
  const workspaces: Workspace[] = [];
  for (const manifest of manifests) {
    const pkg = readJson(repoRoot, manifest);
    if (typeof pkg?.name !== 'string') continue;
    const deps = [...new Set(DEP_SECTIONS.flatMap((section) => Object.keys(pkg[section] ?? {})))];
    const scripts = Object.fromEntries(Object.entries<Parsed>(pkg.scripts ?? {}).filter(([, value]) => typeof value === 'string'));
    workspaces.push({ dir: path.posix.dirname(manifest), name: pkg.name, deps, scripts });
  }
  return workspaces.sort((a, b) => byCodeUnit(a.dir, b.dir));
}

/** The facts of the repository every image is judged against, read once per check. */
interface RepoFacts {
  repoRoot: string;
  files: readonly string[];
  tracked: ReadonlySet<string>;
  workspaces: Workspace[];
  byName: ReadonlyMap<string, Workspace>;
  rootScripts: Record<string, string>;
  ts: Ts | null;
  aliases: Map<string, Alias[]>;
  imports: Map<string, string[]>;
  /** The tracked files a module path can mean, in TypeScript's order: the images of an app copy the same sources, so each path is looked up once. */
  modules: Map<string, string[]>;
  /** The tracked files below a folder, for the folders asked for. */
  folders: Map<string, string[]>;
}

/** One `paths` entry of a tsconfig: the pattern, and the folder-relative targets it maps to. */
interface Alias { prefix: string; exact: boolean; targets: string[] }

/** The workspace that holds `file`, if any. */
const workspaceOf = (facts: RepoFacts, file: string): Workspace | undefined => facts.workspaces.find((entry) => file.startsWith(`${entry.dir}/`));

/** The tracked files under `folder` (repository-relative, no trailing slash). */
const filesUnder = (facts: RepoFacts, folder: string): string[] => {
  let known = facts.folders.get(folder);
  if (known === undefined) facts.folders.set(folder, known = facts.files.filter((file) => file.startsWith(`${folder}/`)));
  return known;
};

/** The files of `copied` in each workspace, by its folder. */
const copiedByWorkspace = (facts: RepoFacts, copied: readonly string[]): ReadonlyMap<string, string[]> => {
  const held = new Map(facts.workspaces.map(({ dir }): [string, string[]] => [dir, []]));
  for (const file of copied) for (let at = file.lastIndexOf('/'); at > 0; at = file.lastIndexOf('/', at - 1)) held.get(file.slice(0, at))?.push(file);
  return held;
};

/** Everything the build of one image needs, gathered while its Dockerfile, its scripts and its sources are read. */
class NeedSet {
  readonly needs = new Map<string, Need>();
  readonly built = new Map<string, string>();
  private readonly facts: RepoFacts;
  /** Whether a file is outside the build context (the .dockerignore leaves it out): such a file is one the image says it never reads. */
  readonly outside: (file: string) => boolean;

  constructor(facts: RepoFacts, outside: (file: string) => boolean) {
    this.facts = facts;
    this.outside = outside;
  }

  /** The build reads `file`, when the repository tracks it. */
  file(file: string, why: string): void {
    const rel = path.posix.normalize(file);
    if (rel.startsWith('../') || !this.facts.tracked.has(rel) || this.needs.has(rel)) return;
    this.needs.set(rel, { input: rel, files: [rel], why });
  }

  /** The build reads the folder `folder` whole: every tracked file under it that the .dockerignore keeps in the build context. */
  folder(folder: string, why: string): void {
    const rel = path.posix.normalize(folder).replace(/\/+$/u, '');
    const files = filesUnder(this.facts, rel).filter((file) => !this.outside(file));
    if (files.length === 0 || this.needs.has(`${rel}/`)) return;
    this.needs.set(`${rel}/`, { input: `${rel}/`, files, why });
  }

  /** The image builds the workspace `workspace`: all of its files, then every workspace it depends on. */
  build(workspace: Workspace, why: string): void {
    if (this.built.has(workspace.dir)) return;
    this.built.set(workspace.dir, why);
    this.folder(workspace.dir, why);
    for (const dep of workspace.deps) {
      const target = this.facts.byName.get(dep);
      if (target !== undefined) this.build(target, `${workspace.name} depends on ${dep} (${workspace.dir}/${MANIFEST})`);
    }
  }
}

/** A turbo `--filter` selector resolved to the workspaces it names (a name or a name glob, a `./path` glob, with `...` and `^` stripped); an exclusion names none. */
function filterTargets(facts: RepoFacts, selector: string, cwd: string): Workspace[] {
  if (selector.startsWith('!') || selector.startsWith('[')) return [];
  const bare = selector.replace(/^\.\.\.\^?/u, '').replace(/\.\.\.$/u, '').replace(/^\{(.*)\}$/u, '$1');
  if (bare.startsWith('.')) {
    const glob = globToRegExp(path.posix.normalize(path.posix.join(cwd, bare)).replace(/\/+$/u, ''));
    return facts.workspaces.filter((entry) => glob.test(entry.dir));
  }
  const glob = globToRegExp(bare);
  return facts.workspaces.filter((entry) => glob.test(entry.name));
}

/** The `--filter` selectors and the task names of a `turbo run` command (words after `turbo`). */
function turboArgs(args: readonly string[]): { filters: string[]; tasks: string[] } {
  const filters: string[] = [];
  const tasks: string[] = [];
  for (let at = args[0] === 'run' ? 1 : 0; at < args.length; at += 1) {
    const arg = args[at] as string;
    if (arg.startsWith('--filter=')) filters.push(arg.slice('--filter='.length));
    else if (arg === '--filter' || arg === '-F') { filters.push(args[at + 1] ?? ''); at += 1; } else if (!arg.startsWith('-')) tasks.push(arg);
  }
  return { filters, tasks };
}

/** The tool a command runs: `npx turbo` and `node_modules/.bin/turbo` both run turbo. */
const toolOf = (words: readonly string[]): { tool: string; args: string[] } => {
  const first = words[0] ?? '';
  if (first === 'npx' || first === 'exec') return { tool: path.posix.basename(words[1] ?? ''), args: words.slice(2) };
  return { tool: path.posix.basename(first), args: words.slice(1) };
};

/** The workspace an `npm run` names with `-w <name>`, `--workspace <name>` or `--workspace=<name>`. */
const workspaceFlag = (args: readonly string[]): string | undefined => {
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] as string;
    if (arg === '-w' || arg === '--workspace') return args[at + 1];
    if (arg.startsWith('--workspace=') || arg.startsWith('-w=')) return arg.slice(arg.indexOf('=') + 1);
  }
  return undefined;
};

/** The value of the flag `-p`/`--project` among `args`. */
const projectFlag = (args: readonly string[]): string | undefined => {
  for (let at = 0; at < args.length; at += 1) {
    const arg = args[at] as string;
    if (arg === '-p' || arg === '--project') return args[at + 1];
    if (arg.startsWith('--project=')) return arg.slice('--project='.length);
  }
  return undefined;
};

/** Reads the commands of one shell text (a RUN or an npm script) as the build would run them, from the folder `cwd` (repository-relative). */
class CommandReader {
  /** The turbo tasks the image runs, with where each was first run. */
  private readonly tasks = new Map<string, string>();
  /** The `<workspace dir> <task>` pairs whose scripts were read. */
  private readonly read = new Set<string>();

  private readonly facts: RepoFacts;
  private readonly needs: NeedSet;

  constructor(facts: RepoFacts, needs: NeedSet) {
    this.facts = facts;
    this.needs = needs;
  }

  /** The commands of `text`, a `cd` moving the folder for the commands after it; a `cd` out of the context stops the reading. */
  text(text: string, cwd: string, where: string, depth: number): void {
    this.commands(shellCommands(text), cwd, where, depth);
  }

  /** The commands `commands`, run in order from `start`. */
  commands(commands: readonly (readonly string[])[], start: string, where: string, depth: number): void {
    let cwd = start;
    for (const words of commands) {
      if (words[0] === 'cd') {
        const target = words[1] ?? '';
        if (target.startsWith('/') || target.startsWith('~')) return;
        cwd = path.posix.normalize(path.posix.join(cwd, target));
        if (cwd.startsWith('..')) return;
        continue;
      }
      this.command(words, cwd, where, depth);
    }
  }

  private command(words: readonly string[], cwd: string, where: string, depth: number): void {
    const { tool, args } = toolOf(words);
    if (tool === 'npm') this.npm(args, cwd, where, depth);
    else if (tool === 'turbo') this.turbo(args, cwd, where, depth);
    else if (tool === 'tsc' || tool === 'tsc-alias') this.tsc(tool, args, cwd, where);
    else if (tool === 'node') this.node(args, cwd, where);
  }

  private npm(args: readonly string[], cwd: string, where: string, depth: number): void {
    const verb = args[0] ?? '';
    if ((verb === 'ci' || verb === 'install' || verb === 'i') && cwd === '.') {
      this.needs.file(MANIFEST, `${where} installs with npm`);
      this.needs.file(LOCKFILE, `${where} installs with npm`);
      return;
    }
    if (verb !== 'run' && verb !== 'run-script') return;
    const script = args.slice(1).find((arg, at, rest) => !arg.startsWith('-') && rest[at - 1] !== '-w' && rest[at - 1] !== '--workspace');
    if (script === undefined || depth >= SCRIPT_DEPTH) return;
    const named = workspaceFlag(args);
    const workspace = named === undefined ? workspaceOf(this.facts, `${cwd}/${MANIFEST}`) : (this.facts.byName.get(named) ?? this.facts.workspaces.find((entry) => entry.dir === path.posix.normalize(named)));
    const scripts = workspace === undefined ? this.facts.rootScripts : workspace.scripts;
    const home = workspace === undefined ? '.' : workspace.dir;
    for (const name of [`pre${script}`, script, `post${script}`]) {
      const body = scripts[name];
      if (body !== undefined) this.text(body, home, `${where} (npm run ${name}${workspace === undefined ? '' : ` in ${workspace.name}`})`, depth + 1);
    }
  }

  private turbo(args: readonly string[], cwd: string, where: string, depth: number): void {
    this.needs.file(TURBO_CONFIG, `${where} runs turbo`);
    const { filters, tasks } = turboArgs(args);
    const targets = filters.length === 0 ? this.facts.workspaces : filters.flatMap((selector) => filterTargets(this.facts, selector, cwd));
    for (const target of targets) this.needs.build(target, `${where} runs turbo ${tasks.join(' ')} ${filters.length === 0 ? 'over every workspace' : `--filter=${filters.join(' --filter=')}`}`.replace(/ {2,}/gu, ' '));
    for (const task of tasks) if (!this.tasks.has(task)) this.tasks.set(task, where);
    if (depth < SCRIPT_DEPTH) this.taskScripts(depth + 1);
  }

  /**
   * turbo runs the task's script of every workspace it builds (its dependencies' too, `dependsOn: ["^build"]`), each from its own folder: the scripts of every
   * built workspace not read yet, until reading them builds no further workspace.
   */
  taskScripts(depth: number): void {
    for (let more = true; more;) {
      more = false;
      for (const dir of [...this.needs.built.keys()]) {
        const workspace = this.facts.workspaces.find((entry) => entry.dir === dir);
        if (workspace === undefined) continue;
        for (const [task, where] of this.tasks) {
          if (this.read.has(`${dir} ${task}`)) continue;
          this.read.add(`${dir} ${task}`);
          more = true;
          for (const name of [`pre${task}`, task, `post${task}`]) {
            const body = workspace.scripts[name];
            if (body !== undefined) this.text(body, workspace.dir, `${where} (turbo runs ${name} of ${workspace.name})`, depth);
          }
        }
      }
    }
  }

  private tsc(tool: string, args: readonly string[], cwd: string, where: string): void {
    const project = projectFlag(args);
    if (project === undefined) return;
    const target = path.posix.normalize(path.posix.join(cwd, project));
    if (this.facts.tracked.has(target)) this.needs.file(target, `${where} runs ${tool} -p ${project}`);
    else this.needs.file(`${target}/tsconfig.json`, `${where} runs ${tool} -p ${project}`);
  }

  private node(args: readonly string[], cwd: string, where: string): void {
    if (args.some((arg) => arg === '-e' || arg === '--eval' || arg === '-p' || arg === '--print')) return;
    const script = args.find((arg) => !arg.startsWith('-'));
    if (script !== undefined) this.needs.file(path.posix.join(cwd, script), `${where} runs node ${script}`);
  }
}

/** The candidate files of the module path `base` (repository-relative), in TypeScript's order: the path, its TypeScript twin, an extension added, an index. */
function candidatesOf(base: string): string[] {
  const out = [base];
  const ext = path.posix.extname(base);
  for (const twin of JS_TO_TS[ext] ?? []) out.push(`${base.slice(0, -ext.length)}${twin}`);
  for (const added of RESOLVE_EXTENSIONS) out.push(`${base}${added}`);
  for (const added of RESOLVE_EXTENSIONS) out.push(`${base}/index${added}`);
  return out;
}

/** The module specifiers a source file imports (import, export-from, require, import()), read with TypeScript's pre-processor. */
function importsOf(facts: RepoFacts, file: string): string[] {
  const known = facts.imports.get(file);
  if (known !== undefined) return known;
  const ts = facts.ts;
  const text = ts === null ? null : readText(facts.repoRoot, file);
  const imports = ts === null || text === null ? [] : ts.preProcessFile(text, true, true).importedFiles.map((entry) => entry.fileName);
  facts.imports.set(file, imports);
  return imports;
}

/** The `paths` aliases in force for files of `dir` (the nearest tracked tsconfig.json at or above it, as TypeScript resolves its `extends`). */
function aliasesFor(facts: RepoFacts, dir: string): Alias[] {
  const cached = facts.aliases.get(dir);
  if (cached !== undefined) return cached;
  let aliases: Alias[] = [];
  const config = dir === '.' ? 'tsconfig.json' : `${dir}/tsconfig.json`;
  if (facts.tracked.has(config) && facts.ts !== null) aliases = readAliases(facts.ts, facts.repoRoot, config);
  else if (dir !== '.') aliases = aliasesFor(facts, path.posix.dirname(dir));
  facts.aliases.set(dir, aliases);
  return aliases;
}

/** The `paths` of the tsconfig `config` (repository-relative), each target made repository-relative; a host that lists no folder keeps it cheap. */
function readAliases(ts: Ts, repoRoot: string, config: string): Alias[] {
  const absolute = path.join(repoRoot, config);
  const read = ts.readConfigFile(slash(absolute), ts.sys.readFile);
  if (read.error !== undefined) return [];
  const host = { useCaseSensitiveFileNames: ts.sys.useCaseSensitiveFileNames, readDirectory: (): string[] => [], fileExists: ts.sys.fileExists, readFile: ts.sys.readFile };
  const parsed = ts.parseJsonConfigFileContent(read.config, host, path.dirname(absolute));
  const internal = parsed.options as { pathsBasePath?: unknown };
  const base = typeof internal.pathsBasePath === 'string' ? internal.pathsBasePath : (parsed.options.baseUrl ?? path.dirname(absolute));
  const relativeTo = (target: string): string => path.relative(repoRoot, path.resolve(String(base), target)).split(path.sep).join('/');
  return Object.entries(parsed.options.paths ?? {}).map(([key, targets]) => ({
    prefix: key.endsWith('*') ? key.slice(0, -1) : key,
    exact: !key.endsWith('*'),
    targets: targets.map((target) => relativeTo(target)),
  }));
}

/** The repository-relative bases an aliased specifier maps to, or null when no alias matches it. */
function aliasBases(aliases: readonly Alias[], specifier: string): string[] | null {
  for (const alias of aliases) {
    if (alias.exact ? specifier !== alias.prefix : !specifier.startsWith(alias.prefix)) continue;
    const rest = alias.exact ? '' : specifier.slice(alias.prefix.length);
    return alias.targets.map((target) => target.replace('*', rest));
  }
  return null;
}

/** Each import of the copied source `file` that the build reads: a relative or aliased file it must find, or a workspace it must build. */
function sourceNeeds(facts: RepoFacts, needs: NeedSet, copied: ReadonlySet<string>, file: string): void {
  const dir = path.posix.dirname(file);
  for (const specifier of importsOf(facts, file)) {
    if (isBuiltin(specifier) || specifier.startsWith('/')) continue;
    if (specifier.startsWith('.')) {
      requireModule(facts, needs, copied, [path.posix.normalize(path.posix.join(dir, specifier))], `${file} imports ${specifier}`);
      continue;
    }
    const bases = aliasBases(aliasesFor(facts, dir), specifier);
    if (bases !== null) { requireModule(facts, needs, copied, bases, `${file} imports ${specifier}`); continue; }
    const workspace = facts.byName.get(packageOf(specifier));
    if (workspace !== undefined && !file.startsWith(`${workspace.dir}/`)) needs.build(workspace, `${file} imports ${specifier}`);
  }
}

/** The module at one of `bases` resolves to a copied file; a tracked target that no COPY brings in is a need (an untracked one is generated by the build). */
function requireModule(facts: RepoFacts, needs: NeedSet, copied: ReadonlySet<string>, bases: readonly string[], why: string): void {
  // An image copies tracked files alone.
  const candidates = bases.flatMap((base) => {
    let known = facts.modules.get(base);
    if (known === undefined) facts.modules.set(base, known = candidatesOf(base).filter((candidate) => facts.tracked.has(candidate)));
    return known;
  });
  if (candidates.some((candidate) => copied.has(candidate))) return;
  // The first tracked candidate is the file the build resolves; one the .dockerignore leaves out is a file the image declares it never reads (a test fixture of an excluded entry).
  const tracked = candidates[0];
  if (tracked !== undefined && !needs.outside(tracked)) needs.file(tracked, why);
}

/** A copied tsconfig's relative `extends` and `references` are read with it. */
function configNeeds(facts: RepoFacts, needs: NeedSet, config: string): void {
  const text = readText(facts.repoRoot, config);
  if (text === null || facts.ts === null) return;
  const { config: raw } = facts.ts.parseConfigFileTextToJson(config, text);
  const dir = path.posix.dirname(config);
  const extendsList: unknown[] = Array.isArray(raw?.extends) ? raw.extends : [raw?.extends];
  for (const target of extendsList) {
    if (typeof target !== 'string') continue;
    if (target.startsWith('.')) {
      const file = path.posix.normalize(path.posix.join(dir, target));
      needs.file(file.endsWith('.json') ? file : `${file}.json`, `${config} extends ${target}`);
    } else {
      const workspace = facts.byName.get(packageOf(target));
      if (workspace !== undefined) needs.build(workspace, `${config} extends ${target}`);
    }
  }
  for (const reference of Array.isArray(raw?.references) ? raw.references : []) {
    if (typeof reference?.path !== 'string') continue;
    const file = path.posix.normalize(path.posix.join(dir, reference.path));
    needs.file(file.endsWith('.json') ? file : `${file}/tsconfig.json`, `${config} references ${reference.path}`);
  }
}

/** The needs of one image: its install, its commands, the workspaces it builds with their scripts, its sources and configs, the canon root inputs. */
function imageNeeds(facts: RepoFacts, dockerfile: string, reads: ContextReads): NeedSet {
  const needs = new NeedSet(facts, reads.outside);
  const copied = new Set(reads.copied);
  // A workspace whose sources the image copies is built by it; one whose manifest alone is copied is installed, with the manifests of its workspace dependencies.
  const held = copiedByWorkspace(facts, reads.copied);
  for (const workspace of facts.workspaces) {
    const mine = held.get(workspace.dir) as string[];
    if (mine.some((file) => file !== `${workspace.dir}/${MANIFEST}`)) needs.build(workspace, `the image copies sources of ${workspace.dir}`);
    else if (mine.length > 0) for (const dep of workspace.deps) {
      const target = facts.byName.get(dep);
      if (target !== undefined) needs.file(`${target.dir}/${MANIFEST}`, `npm installs ${workspace.name}, which depends on ${dep}`);
    }
  }
  const reader = new CommandReader(facts, needs);
  const parsed = parseDockerfile(readText(facts.repoRoot, dockerfile) ?? '');
  for (const stage of parsed.stages) {
    // Each RUN starts at the context root (the WORKDIR its COPY instructions fill); a `cd` moves only the commands after it in that RUN.
    const byLine = new Map<number, string[][]>();
    for (const command of commandsOf(stage)) byLine.set(command.line, [...(byLine.get(command.line) ?? []), command.words]);
    for (const [line, commands] of byLine) reader.commands(commands, '.', `${dockerfile}:${String(line)}`, 0);
  }
  for (const file of reads.copied) {
    if (TEST_FILE.test(file)) continue;
    if (SOURCE.test(file)) sourceNeeds(facts, needs, copied, file);
    else if (TSCONFIG.test(file)) configNeeds(facts, needs, file);
  }
  // A workspace the sources import is built too, so turbo runs its task scripts.
  reader.taskScripts(1);
  if (needs.built.size > 0) for (const input of IMAGE_ROOT_INPUTS) {
    if (facts.tracked.has(input)) needs.file(input, 'an image that builds a workspace holds the canon root inputs (`docker-build-context`)');
    else needs.folder(input, 'an image that builds a workspace holds the canon root inputs (`docker-build-context`)');
  }
  return needs;
}

/** The findings of one image: every need with a file that no COPY brings into the image. */
function imageFindings(dockerfile: string, reads: ContextReads, needs: NeedSet): Finding[] {
  const copied = new Set(reads.copied);
  const findings: Finding[] = [];
  const all = [...needs.needs.values()].sort((a, b) => byCodeUnit(a.input, b.input));
  // A file a folder need already holds is named once, by its folder.
  const inFolders = new Set(all.filter((need) => need.input.endsWith('/')).flatMap((need) => need.files));
  for (const need of all) {
    if (!need.input.endsWith('/') && inFolders.has(need.input)) continue;
    const missing = need.files.filter((file) => !copied.has(file));
    if (missing.length === 0) continue;
    const ignored = missing.filter((file) => reads.outside(file));
    const what = need.input.endsWith('/') ? `${need.input} (${String(missing.length)} of its ${String(need.files.length)} files, first ${missing[0] as string})` : need.input;
    const cut = ignored.length > 0 ? `; ${reads.ignoreFile ?? 'the .dockerignore'} leaves ${String(ignored.length)} of them out of the build context, so un-ignore them` : '';
    const copy = need.input.replace(/\/$/u, '');
    findings.push(found(IMAGE_INPUT_MISSING, dockerfile, `${dockerfile} does not copy ${what}, which its build reads: ${need.why}${cut}. Add \`COPY ${copy} ${copy}\` (a file the build never reads is left out of the image and of its source key).`, { input: need.input, missing, reason: need.why }));
  }
  return findings;
}

/**
 * The findings of `image-input-missing` over the tracked paths `files` (app-relative) of the app at `repoRoot`: one per input an image's build reads that its Dockerfile does not copy.
 * `ts` is the app's TypeScript (imports and tsconfigs are not read without it).
 */
export function imageInputFindings({ repoRoot, files, ts }: { repoRoot: string; files: string[]; ts: Ts | null }): Finding[] {
  const dockerfiles = files.filter(isDockerfile).sort(byCodeUnit);
  if (dockerfiles.length === 0) return [];
  const workspaces = workspacesOf(repoRoot, files);
  const root = readJson(repoRoot, MANIFEST);
  const rootScripts = Object.fromEntries(Object.entries<Parsed>(root?.scripts ?? {}).filter(([, value]) => typeof value === 'string'));
  const facts: RepoFacts = { repoRoot, files, tracked: new Set(files), workspaces, byName: new Map(workspaces.map((entry) => [entry.name, entry])), rootScripts, ts, aliases: new Map(), imports: new Map(), modules: new Map(), folders: new Map() };
  const findings: Finding[] = [];
  const cuts: ContextCuts = new Map();
  for (const dockerfile of dockerfiles) {
    let reads: ContextReads;
    try {
      reads = contextReads({ root: repoRoot, dockerfile, files, cuts });
    } catch (error) {
      // A Dockerfile whose context reads cannot be derived (a source outside the context, a remote ADD) is the docker rules' and the key's to refuse.
      if (error instanceof ImageInputsError) continue;
      throw error;
    }
    findings.push(...imageFindings(dockerfile, reads, imageNeeds(facts, dockerfile, reads)));
  }
  return findings;
}
