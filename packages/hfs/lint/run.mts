// The linters of `starci app check --gate lint`: ESLint once per side (and once for the root workspace packages) and stylelint over the fe stylesheets, through the app's own install.
//
//   1. Each side's ESLint checks file rules. APP CHECK runs the shared architecture machine in HFS.
//   1b. the root workspace packages (packages/<pkg>/src/**) are a third scope: ESLint runs from the app root with the managed root eslint.config.mjs (sync renders it), the files
//      app-relative, whole on every run (no result records), the project graph left to the sides;
//   2. stylelint judges the fe side's stylesheets (sync STYLE_GLOB) from fe/ with its stylelint.config.mjs.
// `cachedLinters` is the one entry of `app check`: per side it judges only what the records of `.starcistacks/cache/lint/<side>/` cannot
// vouch for (cache/lint-family.mts, contexts/work/lane.md), and `eslintRepository` is the launcher it and the cacheless run share.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { allChildren, completedNode, isDeferred, isMeasured, isNodeExecutionRefusal, runHeavyNode, type HeavyNodeResult, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { appRelativeMessages, declaredAppSides, loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { HFS_EDITOR_RULES, NATIVE_ENFORCERS, TS_SOURCE } from '../runtime/scripts/hfs/architecture/surface.mjs';
import { STYLE_GLOB } from '../managed/index.mjs';
import { eslintBudgetMinutes } from '../managed/ci-commands.mjs';
import { byCodeUnit } from './order.mjs';
import { braceVariants, globExpression } from '../runtime/scripts/lib/glob.mjs';
import { grammarLintFor } from '../runtime/scripts/lib/grammar-lint.mjs';
import { mergeBase } from '../runtime/scripts/api/git/merge-base.mjs';
import { ruleTable, toolDigest } from '../cache/rule-digest.mjs';
import { combineHashes, hashText } from '../cache/hash.mjs';
import { STREAM_BATCH, lintFamilyReport, manifestIdentity, lintSide, loadAppTypeScript, type CanonDeclarations, type EslintAsk, type EslintResult, type GraphSnapshot, type LintSideInput, type RuleGroup, type LintJournal, type LintSideStats, type LinterOutcome, type StylelintResult } from '../cache/lint-family.mjs';
import { generatedFilesOf } from '../cache/codegen.mjs';
import type { CheckSession } from '../cache/types.mjs';

// reason: linter json output (eslint, stylelint), package.json and the installed canon config are parsed or imported from the app's own install; each reader checks the fields it uses
type Dynamic = any;

/**
 * The project-graph findings of one canon, as its `projectGraphSnapshot` answers them: by side-relative posix path.
 * The ESLint child builds this graph for the canon's graph rules, so it hands the snapshot out instead of the cache building the same graph again.
 */
export type GraphSnapshotParts = Readonly<Record<string, GraphSnapshot>>;
/**
 * What a linter run answers: its json results, or why it could not complete (both when the run was partial), and the graph snapshots its child handed out, by canon name.
 * `left` are the files of the list a child that stopped did not judge, named as the list named them; only a completed run hands it over.
 */
export interface LinterRun { results?: Dynamic[]; error?: string; graph?: GraphSnapshotParts; left?: string[] }
/**
 * What a linter run is asked for. `list` is the files an ESLint run lints (cwd-relative, posix) when they are named one by one: they go to the child
 * through a file, never the command line, and `args` then holds the options alone. `files` is the number of source files the child's work is made of,
 * which the time budget of the child scales with (`eslintBudgetMinutes`, counted from its start): the typed program and the project graph of a side are built whole for a named list
 * too, so a list run of a side whose scope is known names the side's count; without `files` a list names its own count.
 */
export interface LinterSpec { cacheMode?: 'cache' | 'no-cache' | undefined; /** Groups of `list` that owe some rules only. */ only?: readonly RuleGroup[] | undefined; cwd: string; /** The folder whose source sizes the run, when it is not `cwd`. */ workloadDir?: string | undefined; pkg: string; bin: string; args: string[]; bound?: string | null; list?: readonly string[] | undefined; files?: number | undefined; graph?: readonly GraphCanon[] | undefined; texts?: readonly LintText[] | undefined; stream?: LintStream | undefined; part?: string | undefined; /** Set, an ESLint list run may stop between two batches of `batch` files when its heap or its answer is half full and answer the rest as `left`. */ stop?: LintStop | undefined }
/** How a child that may stop judges its list: `batch` files at a time, looking at its heap and at the size of its answer between them (lint/eslint-list.cts). */
export interface LintStop { batch: number }
/**
 * A journal file an ESLint list run appends its results to as it goes (cache/journal.mts): the list runner judges `batch` files at a time and appends one
 * `{ key, messages }` line per file after each batch, so a run killed part way keeps what it had judged.
 */
export interface LintStream { file: string; batch: number }
/**
 * One text an ESLint run lints in place of a file's content (ESLint's lintText with the file's path, so the side's typed config judges it as that file):
 * the lint ratchet's base and current version of a touched file. The child answers one result per text, in order.
 */
export interface LintText { file: string; text: string }
/** An installed canon whose graph snapshot the ESLint child hands out: its package name and the entry file the child imports. */
export interface GraphCanon { name: string; entry: string }
/** The seam that runs a linter through the app's own install from cwd. */
export type LinterRunner = (spec: LinterSpec) => Promise<LinterRun>;
/** One finding of the lint report. */
export interface LintFinding {
  engine: string; rule: string; code: string | null; severity: string; path: string | null; line: number | null; column: number | null; message: string;
}
/** The app declaration the slot machine returns (readRepoDeclaration): sides are present at an app root. */
type RepoDeclaration = Dynamic;
/** What an ESLint launch of one side records. */
interface EslintLaunch { side: string; skipped?: string; scopeError?: string; cwd?: string; expected?: string[]; run?: Promise<LinterRun> }

/** The side whose stylesheets stylelint judges. */
const STYLE_SIDE = 'fe';
const CODE_PREFIX = /^\[([A-Z][A-Z0-9_]+)\] /;
const posix = (file: unknown): string => String(file).replace(/\\/g, '/').replace(/^\.\//, '');
/** The typed ESLint run reads nothing above the app root: its TypeScript `sys` is bound by this preload (3.3, bound-sys.cjs). */
const BOUND_ENV = 'STARCI_LINT_BOUND';
/** The environment of a bound run: what node preloads goes in NODE_OPTIONS (slashes and quotes as it reads them), since a child is named as `node <file>`. */
const boundEnv = (bound: string): NodeJS.ProcessEnv => ({ ...process.env, [BOUND_ENV]: bound, NODE_OPTIONS: `${process.env['NODE_OPTIONS'] ?? ''} --require "${posix(fileURLToPath(new URL('./bound-sys.cjs', import.meta.url)))}"`.trim() });
/** The most a linter child may print, in bytes: past it the run fails. One that may stop does so at half of it. */
const ANSWER_BYTES = 64 * 1024 * 1024;
/** The ESLint list runner (eslint-list.cts, built beside this file). */
const LIST_RUNNER = fileURLToPath(new URL('./eslint-list.cjs', import.meta.url));

/** The snapshots an ESLint child wrote, by canon name; undefined when it wrote none or a file that is not a snapshot list (the cache then builds the graph itself). */
function readGraphSnapshots(file: string): GraphSnapshotParts | undefined {
  try {
    const written: Dynamic = JSON.parse(fs.readFileSync(file, 'utf8'));
    const snapshots = written?.snapshots;
    if (snapshots === null || typeof snapshots !== 'object' || Array.isArray(snapshots)) return undefined;
    const sound = Object.values(snapshots).every((snapshot: Dynamic) => snapshot !== null && typeof snapshot === 'object' && snapshot.byFile !== null && typeof snapshot.byFile === 'object' && !Array.isArray(snapshot.byFile)
      && Object.values(snapshot.byFile).every((findings) => Array.isArray(findings)));
    return sound ? snapshots : undefined;
  } catch { return undefined; }
}

/** The files a child that stopped wrote as not judged: undefined when it wrote no such file (it claims it judged all), null when what it wrote does not read. */
function readLeft(file: string): string[] | null | undefined {
  if (!fs.existsSync(file)) return undefined;
  try {
    const left: unknown = (JSON.parse(fs.readFileSync(file, 'utf8')) as Dynamic)?.left;
    return Array.isArray(left) && left.every((entry) => typeof entry === 'string') ? left : null;
  } catch { return null; }
}

// Match the fatal banner on stderr, never a diagnostic in the JSON report, an arbitrary signal or a host refusal.
const V8_HEAP = /^FATAL ERROR: (?:Reached heap limit |Ineffective mark-compacts near heap limit )?Allocation failed - JavaScript heap out of memory\s*$/mu;
class EslintHeapFailure extends Error {
  readonly code = 'HFS_NODE_INCOMPLETE';
}

/** A linter's json results through the app's own install, run from `cwd` (a side folder): `{ results }` or `{ error }`. The child runs while the caller goes on. */
export async function runLinter({ cacheMode, cwd, workloadDir, pkg, bin, args, bound = null, list, files, graph, texts, stream, part, only, stop }: LinterSpec, execute?: HeavyNodeRun): Promise<LinterRun> {
  let entry: string;
  try {
    const manifest = createRequire(path.join(cwd, 'package.json')).resolve(`${pkg}/package.json`);
    const declared = JSON.parse(fs.readFileSync(manifest, 'utf8')).bin;
    entry = path.join(path.dirname(manifest), typeof declared === 'string' ? declared : declared[bin]);
  } catch {
    return { error: `${pkg} is not installed for ${cwd}` };
  }
  // A named list, or a run that hands its project graph out, goes through the list runner: the job is a file it reads (ESLint lints all of it in one
  // process, no command line holds a path), the whole side is the list `.`, and the graph snapshots come back in a file beside the job.
  const listed = pkg === 'eslint' && (bound !== null || list !== undefined || graph !== undefined || texts !== undefined || stream !== undefined || stop !== undefined) ? makeTempDir('starci-eslint-') : null;
  let childArgs: string[] = [entry, ...args];
  const snapshotFile = listed === null || graph === undefined ? null : path.join(listed, 'graph.json');
  const leftFile = listed === null || stop === undefined || texts !== undefined || args.includes('--fix') ? null : path.join(listed, 'left.json');
  if (listed !== null) {
    const job = path.join(listed, 'job.json');
    fs.writeFileSync(job, JSON.stringify({ exclude: [...HFS_EDITOR_RULES], files: texts === undefined ? list ?? [args.at(-1) === PACKAGES ? PACKAGES : '.'] : [], fix: args.includes('--fix'), ...(texts === undefined ? {} : { texts }), ...(snapshotFile === null || graph === undefined ? {} : { graph: { out: snapshotFile, canons: graph } }), ...(stream === undefined || texts !== undefined || args.includes('--fix') ? {} : { stream }), ...(only === undefined || only.length === 0 ? {} : { only }), ...(leftFile === null || stop === undefined ? {} : { stop: { batch: stop.batch, bytes: ANSWER_BYTES / 2, out: leftFile } }) }));
    childArgs = [LIST_RUNNER, job];
  }
  const count = files ?? texts?.length ?? list?.length;
  const budget = pkg === 'eslint' && count !== undefined ? eslintBudgetMinutes(count) : null;
  let run: HeavyNodeResult;
  let handed: GraphSnapshotParts | undefined;
  let left: string[] | null | undefined;
  try {
    const child = await runHeavyNode(execute, { kind: 'eslint', cacheMode: cacheMode ?? 'no-cache', label: `app check lint ${pkg} ${path.basename(cwd)}${part === undefined ? '' : ` ${part}`}`, args: childArgs, cwd, workloadDir, maxBuffer: ANSWER_BYTES, ...(args.includes('--fix') ? { restartable: false } : {}), ...(budget === null ? {} : { timeoutMs: Math.round(budget * 60_000) }), ...(bound ? { env: boundEnv(bound) } : {}) });
    // Windows exits an aborted node with a code; elsewhere it is a signal, which the CLI answers as an incomplete run with what the child wrote.
    const aborted = child.error === undefined ? child.signal === 'SIGABRT' || (child.signal === null && child.status !== null && Math.abs(child.status) > 2) : child.error.code === 'CLI_TOOL_INCOMPLETE';
    if (pkg === 'eslint' && aborted && V8_HEAP.test(child.stderr)) {
      throw new EslintHeapFailure('ESLint exhausted its V8 heap');
    }
    run = completedNode(child, `${pkg} in ${path.basename(cwd)}/ (${texts === undefined ? `${String(count ?? 'all')} file(s)` : `the lint ratchet, ${String(texts.length)} text(s)`})`);
    handed = snapshotFile === null ? undefined : readGraphSnapshots(snapshotFile);
    left = leftFile === null ? undefined : readLeft(leftFile);
  } finally {
    if (listed !== null) fs.rmSync(listed, { recursive: true, force: true });
  }
  // ESLint reports violations with status 1. Stylelint reserves 1 for fatal errors and reports violations with 2.
  let results: Dynamic;
  try { results = JSON.parse(run.stdout.trim() || run.stderr); } catch { return { error: `${pkg} produced no json report in ${path.basename(cwd)}/ (exit ${run.status}): ${String(run.stderr || run.stdout).trim().split('\n').slice(0, 8).join(' | ')}` }; }
  if (!Array.isArray(results)) return { error: `${pkg} produced a report that is not a result list` };
  const violations = pkg === 'stylelint'
    ? run.status === 2 && results.some((result: Dynamic) => Array.isArray(result?.warnings) && result.warnings.length > 0)
    : run.status === 1 && results.some((result: Dynamic) => result?.messages?.length || result?.warnings?.length);
  const completed = !run.error && !run.signal && (run.status === 0 || violations);
  if (completed && left === null) return { results, error: `${pkg} wrote a list of unjudged files that does not read in ${path.basename(cwd)}/` };
  return { results, ...(handed === undefined || !completed ? {} : { graph: handed }), ...(!left || !completed ? {} : { left }), ...(completed ? {} : { error: `${pkg} could not complete in ${path.basename(cwd)}/ (exit ${run.status}, signal ${run.signal ?? 'none'}): ${String(run.error?.message || run.stderr || run.stdout || '').trim().split('\n')[0]}` }) };
}

const eslintFindings = (results: readonly Dynamic[], appRoot: string): LintFinding[] => results.flatMap((result) => (result.messages ?? []).map((message: Dynamic): LintFinding => ({
  engine: 'eslint', rule: message.ruleId ?? 'eslint-error', code: CODE_PREFIX.exec(message.message ?? '')?.[1] ?? null, severity: message.severity === 1 ? 'warning' : 'error',
  path: posix(path.relative(appRoot, result.filePath)), line: message.line ?? null, column: message.column ?? null, message: message.message,
})));

/** The files of `changed` (app-relative) below `side`/, relative to the side folder. */
const onSide = (changed: readonly string[], side: string): string[] => changed.filter((file) => file.startsWith(`${side}/`)).map((file) => file.slice(side.length + 1));

/**
 * The root workspace packages of an app (`packages/<pkg>/src/**`) are linted by the managed `eslint.config.mjs` of the app root, as a third scope beside
 * the two sides: its files are app-relative and its working directory is the app root. It has a scope only while the config is there.
 */
export const PACKAGES = 'packages';
export const PACKAGES_CONFIG = 'eslint.config.mjs';
export const hasPackagesLint = (repoRoot: string): boolean => fs.existsSync(path.join(repoRoot, PACKAGES_CONFIG)) && fs.existsSync(path.join(repoRoot, PACKAGES));

/** The root config of the app, its default export awaited: the flat config the packages are linted by. */
export async function packagesConfig(repoRoot: string): Promise<Dynamic[]> {
  const loaded = await import(`${pathToFileURL(path.join(repoRoot, PACKAGES_CONFIG)).href}?scope=${Date.now()}`);
  const config = await loaded.default;
  if (!Array.isArray(config)) throw new Error(`${PACKAGES_CONFIG} did not export a flat config`);
  return config;
}

/** The package sources the root config selects, app-relative: the walk stays below `packages/`, where the config's selectors point. */
async function packageSources(repoRoot: string): Promise<string[]> {
  const scope = canonScope(await packagesConfig(repoRoot));
  const files: string[] = [];
  const visit = (folder: string): void => {
    for (const child of fs.readdirSync(path.join(repoRoot, folder), { withFileTypes: true })) {
      const file = posix(path.join(folder, child.name));
      if (scope.ignored(file) || scope.ignored(`${file}/__starci_scope_probe__`)) continue;
      if (child.isSymbolicLink()) throw new Error(`cannot enumerate symlink ${file}`);
      if (child.isDirectory()) visit(file);
      else if (child.isFile() && scope.source(file)) files.push(file);
    }
  };
  visit(PACKAGES);
  return files.sort(byCodeUnit);
}

const fileKey = (file: string): string => process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file);
const inside = (root: string, file: string): boolean => { const rel = path.relative(root, file); return rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel); };

/**
 * The lint scope a flat config declares: `ignored(file)` for its global ignores (a block holding only `ignores` and `name`), which prune
 * the walk, and `source(file)` for a file some block's `files` select while that block's own `ignores` do not (standard flat-config
 * semantics: the Sonar-way block of the canons narrows itself to the scanned files). A `files` entry that is a list of globs selects a file all of them match (the
 * packages config narrows a declared slot to its script files so). Negated or non-string selectors cannot prove a scope and are refused.
 */
export function canonScope(config: readonly Dynamic[]): { ignored: (file: string) => boolean; source: (file: string) => boolean } {
  // One `files` selector: a glob (any of its brace variants), or a list of globs the file must match all of (flat-config AND).
  type Selector = RegExp[][];
  const blocks: { files: Selector[]; ignores: RegExp[] }[] = [], ignored: RegExp[] = [];
  const plain = (glob: unknown): glob is string => typeof glob === 'string' && !glob.startsWith('!');
  const expressions = (glob: string): RegExp[] => (braceVariants(glob) as string[]).map(globExpression);
  for (const block of config) {
    if (!block || typeof block !== 'object') throw new Error('the installed canon returned an invalid config block');
    if (block.ignores !== undefined && !(Array.isArray(block.ignores) && block.ignores.every(plain))) throw new Error('unsupported canon ignores selectors');
    if (block.files !== undefined && !(Array.isArray(block.files) && block.files.every((glob: unknown) => plain(glob) || (Array.isArray(glob) && glob.length > 0 && glob.every(plain))))) throw new Error('unsupported canon files selectors');
    const patterns = (globs: string[] | undefined): RegExp[] => (globs ?? []).flatMap(expressions);
    const global = block.ignores !== undefined && Object.keys(block).every((key) => ['ignores', 'name'].includes(key));
    if (global) ignored.push(...patterns(block.ignores));
    else if (block.files !== undefined) blocks.push({ files: (block.files as (string | string[])[]).map((glob) => (typeof glob === 'string' ? [glob] : glob).map(expressions)), ignores: patterns(block.ignores) });
  }
  if (!blocks.length) throw new Error('the installed canon has no source selectors');
  const matches = (list: readonly RegExp[], file: string): boolean => list.some((pattern) => pattern.test(file));
  const selects = (selector: Selector, file: string): boolean => selector.every((glob) => matches(glob, file));
  return {
    ignored: (file) => matches(ignored, file),
    source: (file) => blocks.some((block) => block.files.some((selector) => selects(selector, file)) && !matches(block.ignores, file)),
  };
}

/** The conditions the import below resolves with: `node` and `import`, plus `default` as exports' terminal fallback. */
const IMPORT_CONDITIONS = new Set(['node', 'import', 'default']);

/** The first import target of an exports entry: a string, a fallback array, or a conditions object matched in its own key order. */
function exportsTarget(entry: unknown): string | null {
  if (typeof entry === 'string') return entry;
  if (Array.isArray(entry)) {
    for (const item of entry) {
      const target = exportsTarget(item);
      if (target !== null) return target;
    }
  } else if (entry !== null && typeof entry === 'object') {
    for (const [condition, target] of Object.entries(entry as Record<string, unknown>)) {
      if (IMPORT_CONDITIONS.has(condition)) {
        const resolved = exportsTarget(target);
        if (resolved !== null) return resolved;
      }
    }
  }
  return null;
}

/** The import entry of a package found by the app's own node_modules lookup (the folders require.resolve.paths lists from cwd). */
function importEntry(require: NodeJS.Require, packageName: string): string {
  for (const dir of require.resolve.paths(packageName) ?? []) {
    const manifest = path.join(dir, packageName, 'package.json');
    if (!fs.existsSync(manifest)) continue;
    const published: Dynamic = JSON.parse(fs.readFileSync(manifest, 'utf8'));
    if (published.exports === undefined) return path.join(dir, packageName, published.main ?? 'index.js');
    const exports = published.exports;
    const entry = exports !== null && typeof exports === 'object' && !Array.isArray(exports)
      && Object.keys(exports).some((key) => key.startsWith('.')) ? exports['.'] : exports;
    const target = exportsTarget(entry);
    if (target === null) throw new Error(`no "exports" import target for "." in ${manifest}`);
    const file = path.join(dir, packageName, target);
    if (!fs.existsSync(file)) throw new Error(`the "exports" import target of ${manifest} does not exist: ${target}`);
    return file;
  }
  throw new Error(`Cannot find package '${packageName}'`);
}

/** Resolve one canon from this app's install; a package from an enclosing repository cannot prove its lint contract. */
export function ownCanonEntry({ repoRoot, cwd }: { repoRoot: string; cwd: string }, packageName: string): string {
  const require = createRequire(path.join(cwd, 'package.json'));
  // The entry is imported below, so the package's import condition applies; require.resolve cannot be told so on every
  // supported Node (its registerHooks resolve hook skips require.resolve before Node 24), so "." is matched directly.
  const entry = importEntry(require, packageName);
  // The canon must be the app's own install: resolved inside the app root, or inside the app's node_modules when that folder is a link to the install
  // (the runtime's examples lint in a sealed copy whose node_modules links the example's own install, scripts/hfs/example-secrets.mts).
  const ownInstall = [repoRoot, path.join(repoRoot, 'node_modules')].filter((dir) => fs.existsSync(dir)).map((dir) => fs.realpathSync(dir));
  if (!ownInstall.some((root) => inside(root, fs.realpathSync(entry)))) throw new Error('the installed canon is outside the app root');
  return entry;
}

/** Both installed FE canons supply the source config; family selection is explicit and an unavailable factory fails closed. */
export async function installedLintConfig({ repoRoot, cwd, side }: { repoRoot: string; cwd: string; side: string }): Promise<Dynamic[]> {
  const entry = ownCanonEntry({ repoRoot, cwd }, `@starci/eslint-canon-${side}`);
  const canon = await import(pathToFileURL(entry).href);
  const factory = side === 'be' ? canon.starciBeConfig : canon.starciFeConfig;
  if (typeof factory !== 'function' || typeof canon.loadHfs !== 'function') throw new Error('the installed canon has no supported config factory');
  const hfs = canon.loadHfs(pathToFileURL(path.join(cwd, 'eslint.config.mjs')).href);
  const config = await factory({ hfs });
  if (!Array.isArray(config)) throw new Error('the installed canon did not return a flat config');
  if (side !== 'fe') return config;
  const family = grammarLintFor(hfs.grammar);
  if (family.package === null) return config;
  const familyCanon = await import(pathToFileURL(ownCanonEntry({ repoRoot, cwd }, family.package)).href);
  if (typeof familyCanon[family.factory] !== 'function') throw new Error(`${family.package} has no supported ${family.factory} factory`);
  const familyConfig = await familyCanon[family.factory]({ hfs });
  if (!Array.isArray(familyConfig)) throw new Error(`${family.package} did not return a flat config`);
  return [...config, ...familyConfig];
}

/** Only unambiguous error blocks for the side's native rule proves its scope. */
export function nativeLintScope(config: readonly Dynamic[], side: string): (file: string) => boolean {
  const owners = NATIVE_ENFORCERS.filter((owner) => owner.plugins.includes(side));
  if (owners.length !== 1) return () => false;
  const rule = `starci-${side}/${owners[0]?.id}`;
  const blocks = config.filter((block) => block.rules?.[rule] !== undefined);
  if (blocks.length === 0 || blocks.some((block) => {
    const setting = block.rules[rule];
    return !block.files || !['error', 2].includes(Array.isArray(setting) ? setting[0] : setting);
  })) return () => false;
  const scope = canonScope(blocks);
  return (file) => TS_SOURCE.test(file) && scope.source(file);
}

/**
 * The files of `scope` (the ones the native rule of the side blocks on) this lint really judged: the machine's finding of that rule is left out for these and no other.
 * A file ESLint could not parse is not judged (its message names no rule), and a lint with an error, such as a part that ran out of heap, judged none.
 */
export function judgedByLint({ errors, eslint }: { readonly errors: readonly string[]; readonly eslint: readonly EslintResult[] }, scope: ReadonlySet<string>, sideRoot: string): Set<string> {
  if (errors.length > 0) return new Set();
  return new Set(eslint.filter((item) => item.messages.every((message) => Boolean(message.ruleId))).map((item) => posix(path.relative(sideRoot, item.filePath))).filter((file) => scope.has(file)));
}

/** Read both installed canons' source selectors, then enumerate that scope; unavailable selectors cannot prove coverage. */
async function sourceFiles({ repoRoot, cwd, side, native, config: loaded }: { repoRoot: string; cwd: string; side: string; native?: Set<string>; config?: Dynamic[] }): Promise<string[]> {
  const config = loaded ?? await installedLintConfig({ repoRoot, cwd, side });
  const scope = canonScope(config);
  const covers = native === undefined ? undefined : nativeLintScope(config, side);
  const files: string[] = [];
  const visit = (folder: string): void => {
    for (const child of fs.readdirSync(path.join(cwd, folder), { withFileTypes: true })) {
      const file = posix(path.join(folder, child.name));
      // Ask the canon's global ignore patterns before entering output or installed-package trees.
      if (scope.ignored(file) || scope.ignored(`${file}/__starci_scope_probe__`)) continue;
      if (child.isSymbolicLink()) throw new Error(`cannot enumerate symlink ${file}`);
      if (child.isDirectory()) visit(file);
      else if (child.isFile() && scope.source(file)) {
        files.push(file);
        if (covers?.(file)) native?.add(file);
      }
    }
  };
  visit('');
  return files.sort(byCodeUnit);
}

/**
 * Whether the installed config of `side` lints `file` (app-relative posix): the canon scope a whole-side run enumerates (`sourceFiles`,
 * `packageSources`), asked of one file. A diff-scoped run names ESLint only such files: a file the config selects no block for (a
 * `next.config.ts` beside an app) is no canon source, and ESLint would answer it "File ignored because no matching configuration was supplied".
 */
export async function lintScopeOf({ repoRoot, side }: { repoRoot: string; side: string }): Promise<(file: string) => boolean> {
  const packages = side === PACKAGES;
  const scope = canonScope(packages ? await packagesConfig(repoRoot) : await installedLintConfig({ repoRoot, cwd: path.join(repoRoot, side), side }));
  return (file) => {
    const relative = packages ? file : file.slice(side.length + 1);
    const folders = relative.split('/').slice(0, -1);
    for (let at = 1; at <= folders.length; at += 1) {
      const folder = folders.slice(0, at).join('/');
      if (scope.ignored(folder) || scope.ignored(`${folder}/__starci_scope_probe__`)) return false;
    }
    return !scope.ignored(relative) && scope.source(relative);
  };
}

/** Every requested source needs an explicit, well-formed result; suppressed findings and foreign paths cannot witness a completed lint. */
function checkedEslintResults({ results, expected, cwd, changed }: { results: readonly Dynamic[]; expected: readonly string[]; cwd: string; changed: boolean }): { results: Dynamic[]; errors: string[] } {
  const required = new Set(expected.map((file) => fileKey(path.join(cwd, file))));
  const seen = new Set<string>(), valid: Dynamic[] = [], errors: string[] = [];
  for (const result of results) {
    if (!result || typeof result.filePath !== 'string' || !path.isAbsolute(result.filePath) || !Array.isArray(result.messages)
      || result.messages.some((message: Dynamic) => !message || typeof message.message !== 'string')
      || (result.suppressedMessages !== undefined && !Array.isArray(result.suppressedMessages))) {
      errors.push('eslint produced a malformed file result'); continue;
    }
    const key = fileKey(result.filePath);
    if (!inside(cwd, result.filePath) || (changed && !required.has(key))) {
      errors.push(`eslint produced a result outside the requested scope: ${result.filePath}`); continue;
    }
    if (seen.has(key)) errors.push(`eslint produced duplicate results for ${result.filePath}`);
    seen.add(key);
    if (result.suppressedMessages?.length) errors.push(`eslint suppressed findings for ${result.filePath}`);
    valid.push(result);
  }
  const missing = expected.filter((file) => !seen.has(fileKey(path.join(cwd, file))));
  if (missing.length) errors.push(`eslint produced no result for requested source files: ${missing.join(', ')}`);
  return { results: valid, errors };
}

/**
 * What a child that stopped left, taken off what it was asked for. A `left` that names a file not asked for, a file that also has a result, or the whole
 * list (no progress, so the next child would be asked the same) is an error, and nothing is left then.
 */
function takeLeft({ results, expected, left, cwd }: { results: readonly Dynamic[]; expected: readonly string[]; left: readonly string[]; cwd: string }): { expected: string[]; rest: string[]; error?: string } {
  const keyOf = (file: string): string => fileKey(path.join(cwd, file));
  const asked = new Set(expected.map(keyOf)), unjudged = new Set(left.map(keyOf));
  const refused = (error: string) => ({ expected: [...expected], rest: [], error });
  const foreign = left.filter((file) => !asked.has(keyOf(file)));
  if (foreign.length) return refused(`eslint left files it was not asked for: ${foreign.join(', ')}`);
  const both = results.flatMap((result) => (typeof result?.filePath === 'string' && unjudged.has(fileKey(result.filePath)) ? [result.filePath as string] : []));
  if (both.length) return refused(`eslint answered and left the same files: ${both.join(', ')}`);
  const rest = expected.filter((file) => unjudged.has(keyOf(file)));
  if (rest.length > 0 && rest.length === expected.length) return refused(`eslint judged none of the ${String(expected.length)} files it was asked for and left them all`);
  return { expected: expected.filter((file) => !unjudged.has(keyOf(file))), rest };
}

/** A launch that threw instead of returning a record is a tool error of the run (exit 2), not a crash of the CLI. */
const spawnFailure = (error: unknown) => {
  if (isNodeExecutionRefusal(error)) throw error;
  return { error: `could not start eslint: ${String((error as Error | undefined)?.message ?? error)}` };
};

/** The installed canon of `side`, which publishes the project-graph rules, as the child imports it; undefined when it cannot be resolved (the cache then builds the graph itself). */
function graphCanonsOf(repoRoot: string, cwd: string, side: string): GraphCanon[] | undefined {
  const name = `@starci/eslint-canon-${side}`;
  try { return [{ name, entry: ownCanonEntry({ repoRoot, cwd }, name) }]; } catch { return undefined; }
}

/** Starts the ESLint child of every side that has work and returns one record per side: skipped, a scope error, or the running child. */
async function launchEslint({ app, repoRoot, opts, changed, existing, run = runLinter, scopes = {}, handOutGraph = false, stream, part, only, stop }: {
  app: RepoDeclaration; repoRoot: string; opts: { side?: string | undefined; fix?: boolean }; changed: unknown; existing: readonly string[]; run?: LinterRunner | undefined; scopes?: Readonly<Record<string, readonly string[]>>; handOutGraph?: boolean; stream?: LintStream | undefined; part?: string | undefined; only?: readonly RuleGroup[] | undefined; stop?: LintStop | undefined;
}): Promise<EslintLaunch[]> {
  const launches: EslintLaunch[] = [];
  // The app sides hfs.json declares (contexts/app/stack.md); an undeclared side has no folder to lint.
  const scopesToLint = app ? [...declaredAppSides(app), ...(hasPackagesLint(repoRoot) ? [PACKAGES] : [])].filter((candidate: string) => opts.side === undefined || opts.side === candidate) : [];
  for (const side of scopesToLint) {
    const packages = side === PACKAGES;
    const sources = (packages ? existing.filter((file) => file.startsWith(`${PACKAGES}/`)) : onSide(existing, side)).filter((file) => /\.(?:[cm]?[jt]sx?)$/.test(file));
    if (changed !== null && !sources.length) { launches.push({ side, skipped: 'no changed source file' }); continue; }
    const cwd = packages ? repoRoot : path.join(repoRoot, side);
    let expected: string[];
    // a caller that enumerated the side's scope already (the cache) hands it over: the canon config is loaded and the folders walked once per run
    const known = scopes[side];
    try { expected = changed ? sources : known !== undefined ? [...known] : packages ? await packageSources(repoRoot) : await sourceFiles({ repoRoot, cwd, side }); }
    catch (error) { launches.push({ side, scopeError: `eslint source scope is unavailable in ${packages ? `${PACKAGES}/` : `${side}/`}: ${String((error as Error | undefined)?.message ?? error)}` }); continue; }
    // nothing the root config selects below packages/ is a scope with no file, not a run
    if (packages && !expected.length) { launches.push({ side, skipped: 'no package source' }); continue; }
    const head = ['--format', 'json', '--max-warnings=0', ...(opts.fix ? ['--fix'] : [])];
    // the child that builds the canon's project graph for its rules hands the snapshot out when the caller keeps the graph findings (the cache); the packages are no side folder and have no graph
    const graph = handOutGraph && !packages ? graphCanonsOf(repoRoot, cwd, side) : undefined;
    // The files of a named list go to ONE child through a file (a list of hundreds of long paths outgrows the Windows command line, and each extra
    // child would build the whole TypeScript program again); the whole side is a single directory argument, which cannot stop part way. Either child builds the typed program
    // and the project graph of the whole side, so its liveness budget scales with the side's scope when the caller knows it, never with the diff alone.
    const programFiles = known?.length ?? expected.length;
    const named = { ...(part === undefined ? {} : { part }), ...(only === undefined ? {} : { only }), ...(packages ? { workloadDir: path.join(repoRoot, PACKAGES) } : {}) };
    const launch = Promise.resolve().then(() => run(changed ? { cwd, pkg: 'eslint', bin: 'eslint', args: head, list: sources, files: programFiles, bound: repoRoot, ...named, ...(graph === undefined ? {} : { graph }), ...(stream === undefined ? {} : { stream }), ...(stop === undefined ? {} : { stop }) } : { cwd, pkg: 'eslint', bin: 'eslint', args: [...head, packages ? PACKAGES : '.'], files: programFiles, bound: repoRoot, ...named, ...(graph === undefined ? {} : { graph }) }));
    launches.push({ side, cwd, expected, run: launch.catch(spawnFailure) });
  }
  return launches;
}

/** Execute each side's installed ESLint config once, whole or over a named list; the cached and the cacheless run share scope, coverage and tool-failure judgment. */
export async function eslintRepository({ repoRoot, app = readRepoDeclaration(loadSlotManifest(), repoRoot), opts = {}, changed = null, existing = [], run, scopes, handOutGraph, stream, part, only, stop }: {
  repoRoot: string; app?: RepoDeclaration; opts?: { side?: string | undefined; fix?: boolean }; changed?: readonly string[] | null; existing?: readonly string[]; run?: LinterRunner | undefined; scopes?: Readonly<Record<string, readonly string[]>> | undefined; handOutGraph?: boolean | undefined; only?: readonly RuleGroup[] | undefined; stream?: LintStream | undefined; part?: string | undefined; stop?: LintStop | undefined;
}): Promise<{ findings: LintFinding[]; errors: string[]; raw: Dynamic[]; engine: { sides: Record<string, { files: number; skipped?: string }> }; graphs: Record<string, GraphSnapshotParts>; /** By side, the files its child stopped before, relative to the side. */ left: Record<string, string[]> }> {
  const findings: LintFinding[] = [], errors: string[] = [], raw: Dynamic[] = [], graphs: Record<string, GraphSnapshotParts> = {}, left: Record<string, string[]> = {};
  const engine: { sides: Record<string, { files: number; skipped?: string }> } = { sides: {} };
  if (!app.sides) throw new Error('ESLint runs at the app root, the folder of hfs.json');
  const launches = await launchEslint({ app, repoRoot, opts, changed, existing, run, ...(scopes === undefined ? {} : { scopes }), ...(handOutGraph === true ? { handOutGraph } : {}), ...(stream === undefined ? {} : { stream }), ...(part === undefined ? {} : { part }), ...(only === undefined ? {} : { only }), ...(stop === undefined ? {} : { stop }) });
  const settled = await Promise.allSettled(launches.map(launch => Promise.resolve(launch.run ?? null)));
  const rejected = settled.filter((run): run is PromiseRejectedResult => run.status === 'rejected');
  const failed = rejected.find(run => isDeferred(run.reason)) ?? rejected[0];
  if (failed !== undefined) throw failed.reason;
  const runs = settled.map(run => run.status === 'fulfilled' ? run.value : null) as (LinterRun | null)[];
  launches.forEach((launch, at) => {
    const { side } = launch;
    if (launch.skipped) { engine.sides[side] = { files: 0, skipped: launch.skipped }; return; }
    if (launch.scopeError) { errors.push(launch.scopeError); engine.sides[side] = { files: 0 }; return; }
    const linted = runs[at] as LinterRun;
    if (linted.error) errors.push(linted.error);
    if (linted.results) {
      let expected = launch.expected as string[];
      if (linted.left !== undefined && !linted.error) {
        const taken = takeLeft({ results: linted.results, expected, left: linted.left, cwd: launch.cwd as string });
        if (taken.error !== undefined) errors.push(taken.error);
        expected = taken.expected;
        if (taken.rest.length > 0) left[side] = taken.rest;
      }
      const checked = checkedEslintResults({ results: linted.results, expected, cwd: launch.cwd as string, changed: changed !== null });
      errors.push(...checked.errors);
      linted.results = checked.results;
      // the paths of a side's messages are side-relative and become app-relative; the packages' are app-relative already
      const appRelative = side === PACKAGES ? ((message: string): string => message) : appRelativeMessages(side, path.join(repoRoot, side));
      for (const result of linted.results) for (const message of result.messages ?? []) message.message = appRelative(message.message);
      raw.push(...linted.results);
      findings.push(...eslintFindings(linted.results, repoRoot));
    }
    engine.sides[side] = { files: linted.results?.length ?? 0 };
    if (linted.graph !== undefined) graphs[side] = linted.graph;
  });
  return { findings, errors, raw, engine, graphs, left };
}

// ------------------------------------------------------------------------------------------------ the cached lint

/** A `crossFileInputs` export that has the shape the cache reads, or null (an installed canon without it, or with a broken one, is linted whole). */
function declaredInputs(value: unknown, view?: unknown): CanonDeclarations['crossFileInputs'] {
  if (!Array.isArray(value)) return null;
  const sound = value.every((entry: Dynamic) => entry && typeof entry.rule === 'string' && (entry.kind === 'content' || entry.kind === 'exists' || entry.kind === 'git' || entry.kind === 'program') && (entry.mentions === undefined || (Array.isArray(entry.mentions) && entry.mentions.every((word: unknown) => typeof word === 'string'))) && (entry.relativeTo === 'file' || entry.relativeTo === 'side')
    && (entry.targets === undefined || (typeof entry.targets === 'function' && view !== undefined && entry.kind === 'content' && entry.relativeTo === 'side'))
    && Array.isArray(entry.globs) && entry.globs.every((glob: unknown) => typeof glob === 'string') && Array.isArray(entry.appliesTo) && entry.appliesTo.every((glob: unknown) => typeof glob === 'string'));
  return sound ? value.map((entry: Dynamic) => entry.targets === undefined ? entry : { ...entry, targets: (file: string) => entry.targets(file, view) }) : null;
}

/** The rule levels an installed canon publishes (`levels`, else `recommended`), each `error` or `warn`; an entry at another level or of another shape is left out. */
function declaredLevels(installed: Dynamic): CanonDeclarations['levels'] {
  const source: unknown = installed?.levels ?? installed?.recommended;
  if (source === null || typeof source !== 'object' || Array.isArray(source)) return undefined;
  const levels = Object.entries(source as Record<string, unknown>).flatMap(([rule, entry]) => {
    const level = Array.isArray(entry) ? entry[0] : entry;
    return level === 'error' || level === 'warn' ? [[rule, level] as const] : [];
  });
  return Object.fromEntries(levels);
}

const declarationOf = (name: string, installed: Dynamic, graphRules: boolean, view?: unknown): CanonDeclarations => {
  const levels = declaredLevels(installed);
  return {
    name, crossFileInputs: declaredInputs(installed?.crossFileInputs, view), graphRules, projectGraph: graphRules && typeof installed?.projectGraph === 'function' ? installed.projectGraph : null,
    ...(levels === undefined ? {} : { levels }),
  };
};

/** What the cache reads of the canons a side lints with: the ESLint canon (which publishes the project-graph rules) and the grammar family of the fe side. */
export async function canonDeclarations({ repoRoot, cwd, side }: { repoRoot: string; cwd: string; side: string }): Promise<CanonDeclarations[]> {
  const name = `@starci/eslint-canon-${side}`;
  const canon = await import(pathToFileURL(ownCanonEntry({ repoRoot, cwd }, name)).href);
  // Other plugins may own graph rules of their own. Only the canonical StarCi editor graph moves to HFS.
  const customGraph = canon.default?.meta?.name !== `eslint-plugin-starci-${side}` && typeof canon.projectGraph === 'function';
  const declarations = [declarationOf(name, canon, customGraph)];
  if (side !== 'fe') return declarations;
  const view = canon.loadHfs(pathToFileURL(path.join(cwd, 'eslint.config.mjs')).href);
  const family = grammarLintFor(view.grammar);
  if (family.package !== null) declarations.push(declarationOf(family.package, await import(pathToFileURL(ownCanonEntry({ repoRoot, cwd }, family.package)).href), false, view));
  return declarations;
}

/** The stylelint canon's declaration; one that cannot be imported has none, so every stylesheet is judged. */
async function styleDeclaration({ repoRoot, cwd }: { repoRoot: string; cwd: string }): Promise<CanonDeclarations> {
  const name = '@starci/stylelint-canon';
  try { return declarationOf(name, await import(pathToFileURL(ownCanonEntry({ repoRoot, cwd }, name)).href), false); }
  catch { return declarationOf(name, null, false); }
}

const stylePatterns = (braceVariants(STYLE_GLOB) as string[]).map(globExpression)
const isStylesheet = (file: string): boolean => stylePatterns.some(pattern => pattern.test(file))

/**
 * Name only files the installed canons select. No lint session, history or graph records are written. The files of a side go to the same children as in the whole
 * lint (chunkedEslint), so a long list is judged by one child after another and outgrows neither the heap of a child nor what one may answer. `recorded` is what the records hold of files that are not
 * linted then: their findings stand beside the others.
 */
export async function lintSelectedFiles(repoRoot: string, files: string[], run: LinterRunner, explain: (reason: string) => void,
    scopes?: Map<string, (file: string) => boolean>, app: RepoDeclaration = readRepoDeclaration(loadSlotManifest(), repoRoot), recorded: ReadonlyMap<string, EslintResult> = new Map()) {
    const sides = declaredAppSides(app)
    const sources: string[] = []
    for (const side of [...sides, ...(hasPackagesLint(repoRoot) ? [PACKAGES] : [])]) {
        const candidates = files.filter(file => file.startsWith(side + "/") && /\.(?:[cm]?[jt]sx?)$/u.test(file))
        if (!candidates.length) continue
        const key = path.join(repoRoot, side)
        const scope = scopes?.get(key) ?? await lintScopeOf({ repoRoot, side })
        scopes?.set(key, scope)
        sources.push(...candidates.filter(scope))
    }
    if (sources.length) explain("ESLint checks the selected sources and may read their TypeScript programs for context.")
    const packaged = sources.filter(file => file.startsWith(PACKAGES + "/"))
    const answers = await Promise.all([
        ...sides.map(side => ({ side, own: onSide(sources, side) })).filter(({ own }) => own.length > 0)
            .map(({ side, own }) => chunkedEslint({ repoRoot, app, side, scope: own, files: own, journal: undefined, run })),
        ...(packaged.length ? [eslintRepository({ repoRoot, app, opts: { side: PACKAGES }, changed: files, existing: packaged, run }).then(({ raw, errors }) => ({ results: raw as EslintResult[], errors }))] : [])
    ])
    const errors = answers.flatMap(answer => answer.errors), raw = answers.flatMap(answer => answer.results)
    if (errors.length) throw new Error(errors.join("\n"))
    if (raw.length !== sources.length) throw new Error("ESLint did not return one result per selected source.")
    const styles = sides.includes("fe") ? onSide(files, "fe").filter(isStylesheet) : []
    const cwd = path.join(repoRoot, "fe")
    const style = styles.length ? await run({ cwd, cacheMode: "no-cache", pkg: "stylelint", bin: "stylelint", args: [...styles, "--formatter", "json"] }) : undefined
    if (style?.error) throw new Error(style.error)
    const expected = new Set(styles.map(file => fileKey(path.join(cwd, file))))
    const results = style?.results ?? []
    for (const result of results) {
        if (typeof result?.source !== "string" || !path.isAbsolute(result.source) || !expected.delete(fileKey(result.source))
            || result.ignored || !Array.isArray(result.warnings) || result.warnings.some((warning: Dynamic) => typeof warning?.text !== "string")) {
            throw new Error("stylelint returned an invalid or unexpected file result.")
        }
    }
    if (expected.size) throw new Error("stylelint did not return one result per selected stylesheet.")
    return { eslint: eslintFindings([...raw, ...recorded.values()], repoRoot), stylelint: results, checked: sources.length + styles.length, linted: sources }
}

/** The stylesheets of the fe side (sync STYLE_GLOB), side-relative, from the disk. */
function stylesheetsOf(cwd: string): string[] {
  const found: string[] = [];
  const visit = (folder: string): void => {
    let children: fs.Dirent[];
    try { children = fs.readdirSync(path.join(cwd, folder), { withFileTypes: true }); } catch { return; }
    for (const child of children) {
      if (child.name === 'node_modules' || child.name.startsWith('.git')) continue;
      const file = posix(path.join(folder, child.name));
      if (child.isDirectory()) visit(file);
      else if (child.isFile() && isStylesheet(file)) found.push(file)
    }
  };
  for (const container of ['apps', 'packages']) visit(container);
  return found.sort(byCodeUnit);
}

/**
 * What the size-growth rules compare an over-budget file with: the merge-base of HEAD with the base branch (STARCI_BASE_REF, origin/main, then
 * main), the same lookup the rules make. The cache keys the files those rules read history for on it, so a base that moved judges them again.
 */
export function gitBaseToken(repoRoot: string): string {
  const named = process.env['STARCI_BASE_REF'];
  for (const ref of named ? [named] : ['origin/main', 'main']) {
    const sha = mergeBase(repoRoot, 'HEAD', ref);
    if (sha) return sha;
  }
  return 'no-base';
}

/** What the cached linters answer: the ESLint answer in the shape of eslintRepository's, the stylelint results, and each side's counts. */
export interface CachedLinters {
  nativeLint: ReadonlyMap<string, ReadonlySet<string>>;
  packagesLint: string[];
  eslint: Omit<Awaited<ReturnType<typeof eslintRepository>>, 'graphs' | 'left'>;
  stylelint: { results: Dynamic[]; errors: string[]; ran: boolean };
  sides: { side: string; stats: LintSideStats }[];
}

/**
 * A scope whose linter reached no complete measurement (a child ended by its liveness budget, a capture cut short) is a tool error of that scope, and the
 * next scope still runs: the root packages are judged whatever became of the back end. Nothing of the failed scope is recorded (its records are written
 * only after its child completed). A refusal of the host's queue (HEAVY_DEFERRED) still ends the run, since no scope would be admitted either.
 */
function scopeFailure(error: unknown, scope: string): string {
  if (!isNodeExecutionRefusal(error) || isDeferred(error)) throw error;
  return `eslint did not complete in ${scope}/: ${String((error as Error).message).split('\n')[0]}`;
}

/**
 * The ESLint children of one side's judged files. One typed child is asked for all of them: it builds the side's typed program once, judges in batches and
 * stops when its heap or its answer is half full (lint/eslint-list.cts), and only then is a fresh child asked for what it left, so the children of a side run strictly one
 * after another and never hold two programs at once. The files whose rules need no program go to a child of their own beside it, which never builds one.
 * A child that exhausted its heap all the same has its list bisected, down to one file. Each child streams to its own journal file; a side with a child that
 * was only measured answers an error, so nothing of it is recorded.
 */
export async function chunkedEslint({ repoRoot, app, side, scope, files, journal, run, ask = { only: [], graph: true } }: {
  repoRoot: string; app: RepoDeclaration; side: string; scope: readonly string[]; files: readonly string[] | null; journal: LintJournal | undefined;
  run: LinterRunner | undefined; ask?: EslintAsk | undefined;
}): Promise<LinterOutcome<EslintResult>> {
  const cacheMode = files !== null && files.length < scope.length ? 'cache' : 'no-cache';
  const scoped: LinterRunner = (spec) => (run ?? runLinter)({ ...spec, cacheMode });
  const free = new Set(ask.only.filter((group) => group.untyped).flatMap((group) => group.files));
  const sided = (list: readonly string[]): string[] => list.map((file) => `${side}/${file}`);
  // always a named list, the whole side too: `.` cannot stop part way
  const typed = sided((files ?? scope).filter((file) => !free.has(file)));
  const untyped = sided([...free].sort(byCodeUnit));
  const onlyOf = (paths: readonly string[]): RuleGroup[] => {
    const here = new Set(paths);
    return ask.only.map((group) => ({ ...group, files: group.files.filter((file) => here.has(`${side}/${file}`)) })).filter((group) => group.files.length > 0);
  };
  const scopes = { [side]: scope };
  let children = 0;
  type Answer = Awaited<ReturnType<typeof eslintRepository>>;
  const attempt = async (paths: string[], label: string | undefined): Promise<Answer | undefined> => {
    const journaled = journal?.part(children++);
    const stream = journaled === undefined ? {} : { stream: { file: journaled, batch: STREAM_BATCH } };
    try {
      return await eslintRepository({ repoRoot, app, opts: { side }, changed: paths, existing: paths, run: scoped, scopes, ...stream, stop: { batch: STREAM_BATCH }, part: label, ...(ask.only.length === 0 ? {} : { only: onlyOf(paths) }) });
    } catch (error) {
      // What a measured child had streamed is no record either.
      if (isMeasured(error) && journaled !== undefined) fs.rmSync(journaled, { force: true });
      if (!(error instanceof EslintHeapFailure)) throw error;
      if (paths.length <= 1) throw new EslintHeapFailure(`${paths[0] ?? side}: ${error.message}`, { cause: error });
      return undefined;
    }
  };
  /** The children of one list, one after another; `retried` marks a half of a list that exhausted a heap. */
  const judge = async (paths: string[], name: string | undefined, retried = false): Promise<Answer[]> => {
    const answers: Answer[] = [];
    let rest = paths;
    for (let turn = 1; rest.length > 0; turn += 1) {
      const answer = await attempt(rest, retried ? `retry ${String(rest.length)} files` : turn > 1 ? `chunk ${String(turn)}` : name);
      if (answer === undefined) {
        const mid = Math.floor(rest.length / 2);
        const first = await judge(rest.slice(0, mid), name, true);
        return [...answers, ...first, ...await judge(rest.slice(mid), name, true)];
      }
      answers.push(answer);
      rest = sided(answer.left[side] ?? []);
    }
    return answers;
  };
  let subs: Answer[];
  try {
    subs = (await allChildren([() => judge(typed, undefined), () => judge(untyped, typed.length > 0 ? 'untyped' : undefined)])).flat();
  } catch (error) {
    if (!isMeasured(error)) throw error;
    return { results: [], errors: [scopeFailure(error, side)] };
  }
  const graph = subs[0]?.graphs[side];
  const results = subs.flatMap((sub) => sub.raw as EslintResult[]), errors = subs.flatMap((sub) => sub.errors);
  // Each child is held to its own list; this holds them together to the list of the side, so a file no child was asked for is named and never green.
  const answered = new Set(results.map((result) => fileKey(result.filePath)));
  const unasked = errors.length > 0 ? [] : (files ?? scope).filter((file) => !answered.has(fileKey(path.join(repoRoot, side, file))));
  if (unasked.length > 0) errors.push(`eslint was never asked for these files of ${side}/: ${unasked.join(', ')}`);
  return { results, errors, ...(graph === undefined ? {} : { graph }) };
}

/** What the rules of a side are made of now; an error text when a package cannot be read, for which the family judges the side whole. */
async function installedRules({ repoRoot, cwd, side, config, session }: { repoRoot: string; cwd: string; side: string; config: readonly Dynamic[]; session: CheckSession }): Promise<NonNullable<LintSideInput['rules']>> {
  // the records follow the tsconfig.json files the parser's project service reads; one that a config names itself is followed by nothing
  if (config.some((block) => ['string', 'object'].includes(typeof (block?.languageOptions?.parserOptions?.project ?? undefined)))) return { error: 'the config names compiler files of its own (parserOptions.project)' };
  try {
    const ts = loadAppTypeScript(cwd);
    const names = [`@starci/eslint-canon-${side}`];
    const canon = await import(pathToFileURL(ownCanonEntry({ repoRoot, cwd }, names[0] as string)).href);
    const family = side === 'fe' ? grammarLintFor(canon.loadHfs(pathToFileURL(path.join(cwd, 'eslint.config.mjs')).href).grammar).package : null;
    if (family !== null) names.push(family);
    const packages = await Promise.all(names.map(async (name) => { const entry = ownCanonEntry({ repoRoot, cwd }, name); return { name, entry: fs.realpathSync(entry), loaded: await import(pathToFileURL(entry).href) }; }));
    const manifests = session.index.paths.filter((file) => path.posix.basename(file) === 'package.json').map((file) => {
      const text = fs.readFileSync(path.join(repoRoot, file), 'utf8');
      return [file, manifestIdentity(text) ?? hashText(text)] as const;
    });
    return await ruleTable({ ts, packages, config, sideRoot: cwd, appRoot: repoRoot, manifests: combineHashes(Object.fromEntries(manifests)) });
  } catch (error) {
    return { error: String((error as Error | undefined)?.message ?? error).split('\n')[0] ?? '' };
  }
}

/** The digest of the stylesheet judge installed in `cwd`; one that cannot be read answers a text no record holds, so every stylesheet is judged. */
function installedStyleRules({ repoRoot, cwd }: { repoRoot: string; cwd: string }): string {
  try { return toolDigest({ ts: loadAppTypeScript(cwd), entry: fs.realpathSync(ownCanonEntry({ repoRoot, cwd }, '@starci/stylelint-canon')), sideRoot: cwd, tools: ['stylelint'] }); }
  catch (error) { return `unread ${String(Date.now())}: ${String((error as Error | undefined)?.message ?? error).split('\n')[0] ?? ''}`; }
}

interface LintRun {
  repoRoot: string; app: RepoDeclaration; side?: string | undefined; run?: LinterRunner | undefined; session: CheckSession;
}

/**
 * ESLint and stylelint through the result cache: per side, the files the records cannot vouch for go to the very launcher, children and result
 * validation of a full run (eslintRepository), the rest take their records; the root packages are linted whole. The sides and the packages run at once,
 * each on its own (scopeFailure), and are folded in side order. The answer has the shape of eslintRepository's, plus the stylelint results,
 * so the lint report is built the same way from either. The staged guard can instead ask for the hashes of clean files in an unchanged side.
 * That read-only probe produces no verdict and never calls either linter. Nor does the other one, `held`: the results the records of a side answer for this very tree,
 * by app-relative file, which are those the gate itself would reuse; a side that cannot say gives none.
 */
export function cachedLinters(input: LintRun & { side: string; clean: Map<string, string> }): Promise<void>;
export function cachedLinters(input: LintRun & { side: string; held: Map<string, EslintResult> }): Promise<void>;
export function cachedLinters(input: LintRun): Promise<CachedLinters>;
export async function cachedLinters({ repoRoot, app, side: only, run, session, clean, held }: LintRun & { clean?: Map<string, string>; held?: Map<string, EslintResult> }): Promise<CachedLinters | void> {
  const eslint: CachedLinters['eslint'] = { findings: [], errors: [], raw: [], engine: { sides: {} } };
  const style: CachedLinters['stylelint'] = { results: [], errors: [], ran: false };
  const sides: CachedLinters['sides'] = [];
  const gitToken = gitBaseToken(repoRoot);
  const generated = generatedFilesOf(session, repoRoot);
  const nativeLint = new Map<string, ReadonlySet<string>>();
  const packagesLint: string[] = [];
  interface SideAnswer { side: string; styled: boolean; native?: Set<string>; error?: string; outcome?: Awaited<ReturnType<typeof lintSide>> }
  const lintOne = async (side: string): Promise<SideAnswer> => {
    const cwd = path.join(repoRoot, side);
    let scope: string[], canons: CanonDeclarations[], rules: NonNullable<LintSideInput['rules']>;
    const native = new Set<string>();
    try {
      const config = await installedLintConfig({ repoRoot, cwd, side });
      scope = await sourceFiles({ repoRoot, cwd, side, native, config });
      canons = await canonDeclarations({ repoRoot, cwd, side });
      rules = await installedRules({ repoRoot, cwd, side, config, session });
    }
    catch (error) { return { side, styled: false, error: `eslint source scope is unavailable in ${side}/: ${String((error as Error | undefined)?.message ?? error)}` }; }
    const styled = side === STYLE_SIDE;
    const stylesheets = styled ? stylesheetsOf(cwd) : [];
    const decision = session.decide('lint', side);
    const full = decision.mode === 'full' ? decision.reason : null;
    try {
      const input: LintSideInput = {
        session, side, sideRoot: cwd, scope, stylesheets,
        canons, styleCanon: styled ? await styleDeclaration({ repoRoot, cwd }) : null, typescript: () => loadAppTypeScript(cwd), generated, gitToken, full, write: true,
        relativize: appRelativeMessages(side, cwd), rules, ...(styled ? { styleRules: installedStyleRules({ repoRoot, cwd }) } : {}),
        eslint: (files, journal, ask) => chunkedEslint({ repoRoot, app, side, scope, files, journal, run, ask }),
        stylelint: styled ? async (files): Promise<LinterOutcome<StylelintResult>> => {
          const linted = await (run ?? runLinter)({ cwd, cacheMode: files !== null && files.length < stylesheets.length ? 'cache' : 'no-cache', pkg: 'stylelint', bin: 'stylelint', args: [...(files ?? [STYLE_GLOB]), '--formatter', 'json'] });
          const appRelative = appRelativeMessages(STYLE_SIDE, cwd);
          for (const result of linted.results ?? []) for (const warning of result.warnings ?? []) warning.text = appRelative(warning.text);
          return { results: (linted.results ?? []) as StylelintResult[], errors: linted.error ? [linted.error] : [] };
        } : null,
      };
      if (clean !== undefined) { await lintSide(input, clean); return { side, styled }; }
      if (held !== undefined) {
        const answered = new Map<string, EslintResult>();
        await lintSide(input, undefined, answered);
        for (const [file, result] of answered) held.set(`${side}/${file}`, result);
        return { side, styled };
      }
      return { side, styled, outcome: await lintSide(input), native };
    } catch (error) {
      return { side, styled, error: scopeFailure(error, side) };
    }
  };
  // The root packages are small and have no result records: they are linted whole on every run, through the same launcher.
  const packagesRun = clean === undefined && held === undefined && (only === undefined || only === PACKAGES) && hasPackagesLint(repoRoot)
    ? eslintRepository({ repoRoot, app, opts: { side: PACKAGES }, run }).then((linted) => ({ linted }), (error: unknown) => ({ error: scopeFailure(error, PACKAGES) }))
    : null;
  // Both are awaited together, so a refusal of the queue one of them meets never leaves the other's promise unobserved.
  const [answers, packaged] = await Promise.all([Promise.all(declaredAppSides(app).filter((candidate: string) => only === undefined || only === candidate).map(lintOne)), packagesRun]);
  if (clean !== undefined) {
    if (answers.some((answer) => answer.error !== undefined)) clean.clear();
    return;
  }
  if (held !== undefined) return;
  for (const answer of answers) {
    const { side, outcome } = answer;
    if (outcome === undefined) { eslint.errors.push(answer.error ?? `eslint did not complete in ${side}/`); eslint.engine.sides[side] = { files: 0 }; continue; }
    const covered = answer.native === undefined ? new Set<string>() : judgedByLint(outcome, answer.native, path.join(repoRoot, side));
    if (covered.size > 0) nativeLint.set(side, covered);
    sides.push({ side, stats: outcome.stats });
    for (const message of outcome.errors) (message.startsWith('stylelint ') ? style.errors : eslint.errors).push(message);
    eslint.raw.push(...outcome.eslint);
    eslint.findings.push(...eslintFindings(outcome.eslint, repoRoot));
    eslint.engine.sides[side] = { files: outcome.eslint.length };
    if (answer.styled) { style.results.push(...outcome.stylelint); style.ran = true; }
  }
  if (packaged !== null) {
    if ('error' in packaged) { eslint.errors.push(packaged.error); eslint.engine.sides[PACKAGES] = { files: 0 }; }
    else {
      if (packaged.linted.errors.length === 0 && packaged.linted.engine.sides[PACKAGES]?.skipped === undefined) {
        for (const item of packaged.linted.raw) {
          const file = posix(path.relative(repoRoot, item.filePath));
          if (file.startsWith('packages/') && item.messages.every((message: Dynamic) => Boolean(message.ruleId))) packagesLint.push(file);
        }
      }
      eslint.errors.push(...packaged.linted.errors);
      eslint.raw.push(...packaged.linted.raw);
      eslint.findings.push(...packaged.linted.findings);
      eslint.engine.sides[PACKAGES] = packaged.linted.engine.sides[PACKAGES] ?? { files: 0 };
    }
  }
  session.report(lintFamilyReport(sides));
  return { eslint, stylelint: style, sides, nativeLint, packagesLint };
}
