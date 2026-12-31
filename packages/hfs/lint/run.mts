// The linters of `starci app check --gate lint`: ESLint over the scripts of each side and of the root workspace packages, stylelint over the front end's
// stylesheets, both through the app's own install.
//
// Every run judges every file it is asked for. A rule judges one file from that file alone, so no TypeScript program stands behind the run and nothing is
// kept from one run to the next. The files of a scope are dealt out to children of at most `PART_FILES` files; all of them are handed to the runner at once,
// and the CLI's pool decides how many run together on this machine.
//
// `lintRepository` is the one entry: the whole app, or the files `--files` names.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { allChildren, completedNode, isDeferred, isMeasured, isNodeExecutionRefusal, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { appRelativeMessages, declaredAppSides, loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { STYLE_GLOB } from '../managed/index.mjs';
import { eslintBudgetMinutes } from '../managed/ci-commands.mjs';
import { byCodeUnit } from './order.mjs';
import { braceVariants, globExpression } from '../runtime/scripts/lib/glob.mjs';
import { grammarLintFor } from '../runtime/scripts/lib/grammar-lint.mjs';

// reason: linter json output (eslint, stylelint), package.json and the installed canon config are parsed or imported from the app's own install; each reader checks the fields it uses
type Dynamic = any;

/** What a linter run answers: its json results, or why it could not complete. */
export interface LinterRun { results?: Dynamic[]; error?: string }
/** One text an ESLint run judges as the file `file`: the base and the current version of a touched file (lint/ratchet.mts). */
export interface LintText { file: string; text: string }
/** One linter run from `cwd`: ESLint over `files` (relative to `cwd`) or `texts`, stylelint over `files` or a glob. */
export interface LinterSpec { linter: 'eslint' | 'stylelint'; cwd: string; files: readonly string[]; texts?: readonly LintText[] | undefined; fix?: boolean | undefined; /** Tells the children of one scope apart. */ part?: string | undefined }
/** The seam that runs a linter through the app's own install. */
export type LinterRunner = (spec: LinterSpec) => Promise<LinterRun>;
/** One finding of the lint report. */
export interface LintFinding {
  engine: string; rule: string; code: string | null; severity: string; path: string | null; line: number | null; column: number | null; message: string;
}
/** What ESLint said of one file. */
export interface EslintResult { filePath: string; messages: { ruleId: string | null; message: string; line?: number; column?: number; severity?: number; fatal?: boolean }[] }
/** The app declaration the slot machine returns (readRepoDeclaration): sides are present at an app root. */
type RepoDeclaration = Dynamic;
/** The answer of the lint: ESLint's findings and stylelint's results, with every reason a file could not be judged. */
export interface LintAnswer {
  eslint: { findings: LintFinding[]; errors: string[]; raw: EslintResult[]; engine: { sides: Record<string, { files: number; skipped?: string }> } };
  stylelint: { results: Dynamic[]; errors: string[] };
  /** The files of packages/ that were judged, app-relative: a project check reads that list. */
  packagesLint: string[];
}

/** The most files one ESLint child judges: starting a child costs about as much as judging a hundred files. */
export const PART_FILES = 400;
/** The most a linter child may print, in bytes: past it the run fails. */
const ANSWER_BYTES = 64 * 1024 * 1024;
/** The side whose stylesheets stylelint judges. */
const STYLE_SIDE = 'fe';
const CODE_PREFIX = /^\[([A-Z][A-Z0-9_]+)\] /;
const SCRIPT = /\.(?:[cm]?[jt]sx?)$/u;
/** The ESLint list runner (eslint-list.cts, built beside this file). */
const LIST_RUNNER = fileURLToPath(new URL('./eslint-list.cjs', import.meta.url));
const posix = (file: string): string => file.replace(/\\/g, '/').replace(/^\.\//, '');
const firstLine = (error: unknown): string => String((error as Error | undefined)?.message ?? error).split('\n')[0] ?? '';
const shown = (text: string): string => text.trim().split('\n').slice(0, 8).join(' | ');

/** The program of a linter in the app's own install; null when it is not there. */
function binOf(linter: LinterSpec['linter'], cwd: string): string | null {
  try {
    const manifest = createRequire(path.join(cwd, 'package.json')).resolve(`${linter}/package.json`);
    const { bin } = JSON.parse(fs.readFileSync(manifest, 'utf8')) as { bin: string | Record<string, string> };
    return path.join(path.dirname(manifest), typeof bin === 'string' ? bin : bin[linter] ?? '');
  } catch { return null; }
}

/** A linter's json results through the app's own install, run from `cwd`. A child that did not complete throws; a report that does not read is an error. */
export async function runLinter({ linter, cwd, files, texts, fix = false, part }: LinterSpec, execute?: HeavyNodeRun): Promise<LinterRun> {
  const bin = binOf(linter, cwd);
  if (bin === null) return { error: `${linter} is not installed for ${cwd}` };
  const isEslint = linter === 'eslint';
  const count = texts?.length ?? files.length;
  const budget = isEslint ? eslintBudgetMinutes(count) : null;
  const what = `${linter} in ${path.basename(cwd)}/ (${String(count)} ${texts === undefined ? 'file(s)' : 'text(s)'})`;
  const folder = isEslint ? makeTempDir('starci-eslint-') : null;
  let run;
  try {
    const job = folder === null ? '' : path.join(folder, 'job.json');
    if (folder !== null) fs.writeFileSync(job, JSON.stringify(texts === undefined ? { files, fix } : { texts }));
    run = completedNode(await runHeavyNode(execute, {
      kind: 'eslint', cacheMode: 'no-cache', label: `app check lint ${linter} ${path.basename(cwd)}${part === undefined ? '' : ` ${part}`}`, cwd, maxBuffer: ANSWER_BYTES,
      args: isEslint ? [LIST_RUNNER, job] : [bin, ...files, '--formatter', 'json', ...(fix ? ['--fix'] : [])],
      ...(fix ? { restartable: false } : {}), ...(budget === null ? {} : { timeoutMs: budget * 60_000 }),
    }), what);
  } finally { if (folder !== null) fs.rmSync(folder, { recursive: true, force: true }); }
  let results: unknown;
  // stylelint writes its report to stderr
  try { results = JSON.parse(run.stdout.trim() || run.stderr); } catch { results = null; }
  if (!Array.isArray(results)) return { error: `${what} gave no json report (exit ${String(run.status)}): ${shown(run.stderr || run.stdout)}` };
  // ESLint tells findings by exit 1, stylelint by exit 2
  const isRed = run.status === (isEslint ? 1 : 2) && results.some((result: Dynamic) => (isEslint ? result?.messages : result?.warnings)?.length > 0);
  return run.status === 0 || isRed ? { results } : { error: `${what} could not complete (exit ${String(run.status)}): ${shown(run.stderr)}` };
}

const eslintFindings = (results: readonly EslintResult[], appRoot: string): LintFinding[] => results.flatMap((result) => result.messages.map((message): LintFinding => ({
  engine: 'eslint', rule: message.ruleId ?? 'eslint-error', code: CODE_PREFIX.exec(message.message)?.[1] ?? null, severity: message.severity === 1 ? 'warning' : 'error',
  path: posix(path.relative(appRoot, result.filePath)), line: message.line ?? null, column: message.column ?? null, message: message.message,
})));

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

/** One folder ESLint runs from (a side, or the app root for the root packages) and the files its installed config selects, named relative to that folder. */
export interface LintScope { cwd: string; selects: (file: string) => boolean; walk: () => string[] }

/** The scope the installed config of a side, or of the root packages, selects. It throws where the config cannot prove one. */
export async function lintScopeOf({ repoRoot, side }: { repoRoot: string; side: string }): Promise<LintScope> {
  const isPackages = side === PACKAGES;
  const cwd = isPackages ? repoRoot : path.join(repoRoot, side);
  const { ignored, source } = canonScope(isPackages ? await packagesConfig(repoRoot) : await installedLintConfig({ repoRoot, cwd, side }));
  const isPruned = (file: string): boolean => ignored(file) || ignored(`${file}/__starci_scope_probe__`);
  const visit = (folder: string, files: string[]): string[] => {
    for (const child of fs.readdirSync(path.join(cwd, folder), { withFileTypes: true })) {
      const file = posix(path.join(folder, child.name));
      if (isPruned(file)) continue;
      if (child.isSymbolicLink()) throw new Error(`cannot enumerate symlink ${file}`);
      if (child.isDirectory()) visit(file, files);
      else if (child.isFile() && source(file)) files.push(file);
    }
    return files;
  };
  return {
    cwd,
    selects: (file) => !ignored(file) && source(file) && !file.split('/').slice(0, -1).some((_, at, folders) => isPruned(folders.slice(0, at + 1).join('/'))),
    walk: () => visit(isPackages ? PACKAGES : '', []).sort(byCodeUnit),
  };
}

/** Deals the files out in turn, so that the parts are of one size and each holds files of every folder. */
export function partsOf(files: readonly string[], most: number = PART_FILES): string[][] {
  const parts: string[][] = Array.from({ length: Math.ceil(files.length / most) }, () => []);
  files.forEach((file, at) => parts[at % parts.length]?.push(file));
  return parts;
}

/** Holds the results against the files that were asked for: each has one well-formed result, and no finding was suppressed. */
function checkedResults(results: readonly Dynamic[], files: readonly string[], cwd: string): { results: EslintResult[]; errors: string[] } {
  const missing = new Map(files.map((file) => [fileKey(path.join(cwd, file)), file]));
  const sound: EslintResult[] = [], errors: string[] = [];
  for (const result of results) {
    const isSound = typeof result?.filePath === 'string' && Array.isArray(result.messages) && result.messages.every((message: Dynamic) => typeof message?.message === 'string');
    if (!isSound) errors.push('eslint produced a malformed file result');
    else if (!missing.delete(fileKey(result.filePath))) errors.push(`eslint answered a file it was not asked for, or one file twice: ${result.filePath}`);
    else {
      if (result.suppressedMessages?.length > 0) errors.push(`eslint suppressed findings for ${result.filePath}`);
      sound.push(result);
    }
  }
  if (missing.size > 0) errors.push(`eslint produced no result for these files: ${[...missing.values()].join(', ')}`);
  return { results: sound, errors };
}

/** A refusal of the host's queue, after which no child would be admitted, and a child that was only measured: the step has no verdict. */
const endsRun = (error: unknown): boolean => isDeferred(error) || isMeasured(error);

/** ESLint over one scope: the files it selects of `named`, or all of them, in several children. A child that reached no verdict is an error of this scope; the others are judged. */
async function lintScope({ repoRoot, side, named, run, fix }: { repoRoot: string; side: string; named: readonly string[] | null; run: LinterRunner; fix: boolean }): Promise<{ results: EslintResult[]; errors: string[] }> {
  if (named?.length === 0) return { results: [], errors: [] };
  let scope: LintScope, files: string[];
  try { scope = await lintScopeOf({ repoRoot, side }); files = named?.filter(scope.selects) ?? scope.walk(); }
  catch (error) { return { results: [], errors: [`eslint source scope is unavailable in ${side}/: ${firstLine(error)}`] }; }
  const { cwd } = scope, parts = partsOf(files);
  const answers = await allChildren(parts.map((part, at) => async () => {
    try {
      const { results = [], error } = await run({ linter: 'eslint', cwd, files: part, fix, ...(parts.length > 1 ? { part: `part ${String(at + 1)} of ${String(parts.length)}` } : {}) });
      return error === undefined ? checkedResults(results, part, cwd) : { results: [], errors: [error] };
    } catch (error) {
      if (endsRun(error)) throw error;
      return { results: [], errors: [`eslint ${isNodeExecutionRefusal(error) ? 'did not complete' : 'could not start'} in ${side}/: ${firstLine(error)}`] };
    }
  }));
  const results = answers.flatMap((answer) => answer.results).sort((a, b) => byCodeUnit(a.filePath, b.filePath));
  // the paths of a side's messages are side-relative and become app-relative; those of the packages are already
  const appRelative = side === PACKAGES ? (message: string): string => message : appRelativeMessages(side, cwd);
  for (const { messages } of results) for (const message of messages) message.message = appRelative(message.message);
  return { results, errors: answers.flatMap((answer) => answer.errors) };
}

const stylePatterns = (braceVariants(STYLE_GLOB) as string[]).map(globExpression);
const isStylesheet = (file: string): boolean => stylePatterns.some((pattern) => pattern.test(file));

/** stylelint over the stylesheets of the front end: all of them where it has any, or the named ones, each of which must be answered. */
async function lintStyles({ repoRoot, named, run, fix }: { repoRoot: string; named: readonly string[] | null; run: LinterRunner; fix: boolean }): Promise<LintAnswer['stylelint']> {
  const cwd = path.join(repoRoot, STYLE_SIDE);
  if ((named ?? fs.globSync(STYLE_GLOB, { cwd })).length === 0) return { results: [], errors: [] };
  let answer: LinterRun;
  try { answer = await run({ linter: 'stylelint', cwd, files: named ?? [STYLE_GLOB], fix }); }
  catch (error) {
    if (endsRun(error)) throw error;
    answer = { error: `stylelint did not complete in ${STYLE_SIDE}/: ${firstLine(error)}` };
  }
  const { results = [], error } = answer;
  if (error !== undefined) return { results: [], errors: [error] };
  const answered = new Set(results.map((result) => fileKey(String(result?.source))));
  const missing = (named ?? []).filter((file) => !answered.has(fileKey(path.join(cwd, file))));
  const appRelative = appRelativeMessages(STYLE_SIDE, cwd);
  for (const result of results) for (const warning of result.warnings ?? []) warning.text = appRelative(warning.text);
  return { results, errors: missing.length === 0 ? [] : [`stylelint produced no result for these files: ${missing.join(', ')}`] };
}

/**
 * The lint of an app: its sides and its root packages at once, folded in that order.
 *
 * @param side - Judges this scope alone (`be`, `fe` or `packages`).
 * @param files - Judges these files alone (app-relative): those of them the installed configs select.
 * @param fix - Lets the linters mend what they can.
 */
export async function lintRepository({ repoRoot, side, files = null, fix = false, run = runLinter }: {
  repoRoot: string; side?: string | undefined; files?: readonly string[] | null; fix?: boolean; run?: LinterRunner | undefined;
}): Promise<LintAnswer> {
  const app: RepoDeclaration = readRepoDeclaration(loadSlotManifest(), repoRoot);
  if (!app.sides) throw new Error('ESLint runs at the app root, the folder of hfs.json');
  const sides = [...declaredAppSides(app) as string[], ...(hasPackagesLint(repoRoot) ? [PACKAGES] : [])].filter((name) => side === undefined || name === side);
  const named = (name: string): string[] | null => files === null ? null : files.filter((file) => file.startsWith(`${name}/`)).map((file) => name === PACKAGES ? file : file.slice(name.length + 1));
  const [answers, stylelint] = await Promise.all([
    allChildren(sides.map((name) => () => lintScope({ repoRoot, side: name, named: named(name)?.filter((file) => SCRIPT.test(file)) ?? null, run, fix }))),
    sides.includes(STYLE_SIDE) ? lintStyles({ repoRoot, named: named(STYLE_SIDE)?.filter(isStylesheet) ?? null, run, fix }) : { results: [], errors: [] },
  ]);
  const raw = answers.flatMap((answer) => answer.results);
  const packages = answers[sides.indexOf(PACKAGES)];
  return {
    eslint: {
      raw, findings: eslintFindings(raw, repoRoot), errors: answers.flatMap((answer) => answer.errors),
      engine: { sides: Object.fromEntries(answers.map(({ results, errors }, at) => [sides[at], { files: results.length, ...(results.length + errors.length === 0 ? { skipped: 'no source file' } : {}) }])) },
    },
    stylelint,
    packagesLint: packages === undefined || packages.errors.length > 0 ? [] : packages.results.map((result) => posix(path.relative(repoRoot, result.filePath))),
  };
}
