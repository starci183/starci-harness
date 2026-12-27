import fs from 'node:fs';
import path from 'node:path';
import { workspaceOutputs } from '../../lib/workspace-outputs.mjs';
import { containedPath } from '../../lib/path-key.mjs';
import { unpinnedManifestOr } from '../../lib/unpinned-manifest.mjs';
import { parseWorkflow } from '../runtime-rules/workflow-source.mjs';
import { shellCommands } from '../../lib/dockerfile.mjs';
import { readTextFile } from '../../lib/read-text.mjs';

// Integration, e2e and contract (the world layers) run only when a person asks for them, on a local machine (`npm run test:e2e`); no release gate row runs them. No hook, default typecheck,
// coverage run or CI workflow, whatever its trigger, may include those trees or run those projects. Linting the e2e files is not running them: ESLint reads them
// as syntax in the one repository-wide lint run (the factory's e2e block), so no `lint:e2e` command exists to judge.
const UNIT_RUN_SCRIPTS = ['test', 'test:unit', 'test:ci', 'test:coverage', 'test:cov'];
const WORLD = /^(?:integration|e2e|contract)$/u;
const AUTOMATIC_SCRIPTS = [...UNIT_RUN_SCRIPTS, 'install', 'prepare', 'prepublish', 'codegen', 'build:modules', 'typecheck', 'lint', 'format:check', 'build:be', 'build:fe', 'db:lint'];

const NPM_VALUE = /^(?:--prefix|--cwd|-w|--workspace|-p|--package)$/u;
const NODE_VALUE = /^(?:-r|--require|--import|--loader|--experimental-loader|--env-file|--env-file-if-exists|-C|--conditions|--max[-_]old[-_]space[-_]size|--max[-_]semi[-_]space[-_]size|--stack[-_]size|--icu-data-dir|--openssl-config|--title|--redirect-warnings|--diagnostic-dir)$/u;

/** Node consumes its options before the entry. An eval string has no entry, and --test owns the following test paths. */
function nodeEntry(words: readonly string[], at: number): number {
  while (words[at]?.startsWith('-')) {
    const word = words[at] ?? '';
    if (word === '--') return at + 1;
    if (/^(?:-|--test|-e|-p|--eval|--print)(?:=|$)/u.test(word)) return at;
    at += NODE_VALUE.test(word) ? 2 : 1;
  }
  return at;
}

function afterOptions(words: readonly string[], at: number): number {
  while (words[at]?.startsWith('-')) {
    if (words[at] === '--') return at + 1;
    at += NPM_VALUE.test(words[at] ?? '') ? 2 : 1;
  }
  return at;
}

/** Inspect the executable and npm action, never an example among another program's arguments. */
function invocation(words: readonly string[]): { at: number; script?: string | undefined; tail?: number; install?: boolean } {
  let at = 0;
  while (/^(?:[A-Za-z_]\w*=|(?:env|cross-env|exec|then|do|if|!)$)/u.test(words[at] ?? '')) at++;
  const manager = words[at]?.replace(/\.cmd$/iu, '');
  if (manager === 'npx' || manager === 'bunx') return { at: afterOptions(words, at + 1) };
  if (manager !== 'npm' && manager !== 'pnpm' && manager !== 'yarn') return { at };
  const action = afterOptions(words, at + 1);
  const verb = words[action];
  if (verb === 'exec' || verb === 'x' || verb === 'dlx') return { at: afterOptions(words, action + 1) };
  if (manager === 'npm' && (verb === 'ci' || verb === 'install' || verb === 'i')) return { at, install: true };
  if (verb === 'test' || verb === 't' || verb === 'tst') return { at, script: 'test', tail: action + 1 };
  if (verb === 'run' || verb === 'run-script') {
    const name = afterOptions(words, action + 1);
    return { at, script: words[name], tail: name + 1 };
  }
  return manager === 'npm' ? { at } : { at: action, script: verb, tail: action + 1 };
}

/** Each Jest invocation must select the unit project when the app config includes the other projects. */
function manualCall(words: readonly string[], requireUnit: boolean): boolean {
  const { at, script } = invocation(words);
  if (words.includes('--help') || words.includes('-h')) return false;
  if (script === 'typecheck:tests' || (script !== 'contract:emit' && script?.split(':').some((part) => WORLD.test(part)))) return true;
  const node = /(?:^|[\\/])node(?:\.exe)?$/iu.test(words[at] ?? '');
  const index = node ? nodeEntry(words, at + 1) : at;
  const bin = (words[index] ?? '').replaceAll('\\', '/');
  if ((node ? /(?:^|\/)starci-harness\/dist\/main\.js$/u : /(?:^|\/)starci(?:\.cmd|\.exe)?$/iu).test(bin))
    return words[index + 1] === 'test' && WORLD.test(words[index + 2] ?? '');
  if (/(?:^|\/)tsc(?:\.js|\.cmd)?$/u.test(bin))
    return words.some((word) => /(?:^|\/)src\/tests\/(?:world|integration|e2e|contract|tsconfig\.json)\b/u.test(word.replaceAll('\\', '/')));
  const jest = /(?:^|\/)jest(?:\.js|\.cmd)?$/u.test(bin);
  const runner = (node && words.includes('--test')) || /(?:^|\/)(?:vitest|mocha|playwright|cypress)(?:\.js|\.cmd)?$/u.test(bin);
  if (!jest && !runner && script === undefined) return false;
  let projects = false, unit = false;
  for (const word of words.slice(index + 1)) {
    if (word.startsWith('-')) projects = /^--selectProjects(?:=|$)/u.test(word);
    if (projects) {
      const project = word.replace(/^--selectProjects=/u, '');
      if (WORLD.test(project)) return true;
      if (project === 'unit') unit = true;
    }
    if (/(?:^|\/)tests\/(?:integration|e2e|contract)(?:\/|$)|\.(?:integration|e2e|contract)-spec\b/u.test(word.replaceAll('\\', '/'))) return true;
  }
  return requireUnit && jest && !unit && !words.includes('--version');
}

/** Commands from a hook, an npm script or the parsed run value of a workflow step. */
export function runsManualSuite(text: string, requireUnit = false): boolean {
  return shellCommands(withoutComments(text), true).some((words) => manualCall(words, requireUnit));
}

interface ScriptCall { script: string; cwd: string; words: readonly string[]; chain?: ReadonlySet<string> }
interface ScriptFinding { file: string; name: string; unresolved?: boolean }

function calledScripts(words: readonly string[], cwd: string): ScriptCall[] {
  const { script, install } = invocation(words);
  const names = install ? ['install', 'prepare', 'prepublish'] : script === undefined ? [] : [script];
  return names.map(name => ({ script: name, cwd, words }));
}

// npm forwards positional arguments and everything after -- to the named script only.
function scriptArguments(words: readonly string[]): string[] {
  const { tail } = invocation(words);
  if (tail === undefined) return [];
  const args: string[] = [];
  for (let i = tail; i < words.length; i++) {
    const word = words[i] ?? '';
    if (word === '--') return [...args, ...words.slice(i + 1)];
    if (NPM_VALUE.test(word)) i++;
    else if (!word.startsWith('-')) args.push(word);
  }
  return args;
}

function scriptCalls(command: string | string[][], cwd = '.'): ScriptCall[] {
  const calls: ScriptCall[] = [];
  for (const words of typeof command === 'string' ? shellCommands(withoutComments(command), true) : command) {
    if (words[0] === 'cd') cwd = directory(cwd, words.at(-1) ?? '');
    calls.push(...calledScripts(words, cwd));
  }
  return calls;
}

function directory(cwd: string, value: string): string {
  if (!cwd || !value || /^(?:[\\/]|[a-z]:)|[$%]/iu.test(value)) return '';
  const dir = path.posix.join(cwd, value.replaceAll('\\', '/')).replace(/\/+$/u, '');
  return dir === '..' || dir.startsWith('../') ? '' : dir;
}

/** Keep npm options separate from arguments forwarded to the script after --. */
function targets(call: ScriptCall, workspaces: () => Map<string, string>, manifest: (dir: string) => GatePackage | null): string[] {
  let cwd = call.cwd, prefix = false, all = false, includeRoot = false;
  const selected: string[] = [];
  const words = call.words;
  for (let i = 0; i < words.length && words[i] !== '--'; i++) {
    const word = words[i] ?? '';
    if (word === '--workspaces' || word === '--workspaces=true' || word === '-ws') all = true;
    if (word === '--include-workspace-root' || word === '--include-workspace-root=true') includeRoot = true;
    const option = /^(--prefix|--cwd|-w|--workspace)(?:=(.*))?$/u.exec(word);
    if (!option) continue;
    const value = option[2] ?? words[++i] ?? '';
    if (option[1] === '--prefix' || option[1] === '--cwd') { cwd = directory(call.cwd, value); prefix = true; }
    else selected.push(value);
  }
  if (!cwd) return [];
  if (!prefix) while (cwd !== '.' && !manifest(cwd)) cwd = path.posix.dirname(cwd);
  if (!all && !selected.length) return [cwd];
  const packages = workspaces();
  const dirs = new Set<string>(includeRoot ? ['.'] : []);
  for (const [dir, name] of packages) {
    if (all || selected.some(value => {
      const requested = directory(cwd, value);
      return name === value || dir === requested || dir.startsWith(requested + '/');
    })) dirs.add(dir);
  }
  return [...dirs];
}

/** Resolve package-relative npm edges before deduplicating lifecycle names. */
function manualScripts(scripts: Record<string, unknown>, roots: ScriptCall[], requireUnit: boolean, root?: string, files?: () => string[]): ScriptFinding[] {
  const manifests = new Map<string, GatePackage | null>();
  const manifest = (dir: string): GatePackage | null => {
    if (!manifests.has(dir)) {
      try { manifests.set(dir, root ? unpinnedManifestOr(containedPath(root, path.posix.join(dir, 'package.json'))) : null); }
      catch { manifests.set(dir, null); }
    }
    return manifests.get(dir) ?? null;
  };
  let packages: Map<string, string> | undefined;
  const workspaces = (): Map<string, string> => {
    if (packages) return packages;
    packages = new Map();
    const declared = manifest('.')?.workspaces;
    const entries = Array.isArray(declared) ? declared : declared?.packages;
    const patterns = (Array.isArray(entries) ? entries : []).filter(item => typeof item === 'string' && directory('.', item)).map(item => directory('.', item));
    if (!patterns.length || !root) return packages;
    // Architecture has the tracked file list. Release only needs the declared workspace manifests.
    const paths = files?.() ?? fs.globSync(patterns.map(pattern => pattern + '/package.json'), { cwd: root, exclude: ['**/node_modules/**'] });
    for (const file of paths) {
      const relative = file.replaceAll('\\', '/');
      if (!relative.endsWith('/package.json')) continue;
      const dir = path.posix.dirname(relative);
      if (!patterns.some(pattern => path.posix.matchesGlob(dir, pattern))) continue;
      if (directory('.', dir) !== dir) continue;
      const pkg = manifest(dir);
      if (pkg) packages.set(dir, pkg.name ?? '');
    }
    return packages;
  };
  const pending = [...roots];
  if (files) {
    // npm ci at the repository root also runs lifecycle scripts in linked workspaces.
    const tracked = files();
    const trackedSet = new Set(tracked);
    for (const [cwd, name] of workspaces()) {
      const pkg = manifest(cwd);
      if (name && typeof pkg?.scripts?.['build'] === 'string' && workspaceOutputs(pkg, cwd, tracked, trackedSet).length > 0) {
        pending.push({ cwd, script: 'build', words: [] });
      }
      for (const script of ['install', 'prepare']) pending.push({ cwd, script, words: [] });
    }
  }
  const seen = new Set<string>();
  const found: ScriptFinding[] = [];
  for (const call of pending) {
    const dirs = targets(call, workspaces, manifest);
    if (!dirs.length) found.push({ file: 'package.json', name: call.script, unresolved: true });
    for (const dir of dirs) {
      const file = path.posix.join(dir, 'package.json');
      const pkg = dir === '.' ? { scripts } : manifest(dir);
      if (!pkg) { found.push({ file: 'package.json', name: call.script, unresolved: true }); continue; }
      for (const name of ['pre' + call.script, call.script, 'post' + call.script]) {
        const script = file + '\0' + name;
        // A cycle can add arguments forever. Bound recursion by script, and distinguish independent calls by arguments.
        if (call.chain?.has(script)) continue;
        const args = name === call.script ? scriptArguments(call.words) : [];
        const key = JSON.stringify([script, args]);
        if (seen.has(key)) continue;
        seen.add(key);
        const command = pkg.scripts?.[name];
        if (typeof command !== 'string') continue;
        const commands = shellCommands(withoutComments(command), true);
        // Append already tokenized words. A quoted argument containing shell syntax is still one argument.
        commands.at(-1)?.push(...args);
        if (commands.some(words => manualCall(words, requireUnit))) found.push({ file, name });
        const chain = new Set(call.chain).add(script);
        for (const next of scriptCalls(commands, dir)) pending.push({ ...next, chain });
      }
    }
  }
  return found;
}

/** A release declaration is an automatic entry point, including its custom rows. */
export function runsManualGate(argv: readonly string[], scripts: Record<string, unknown>, root?: string): boolean {
  return manualCall(argv, true) || manualScripts(scripts, calledScripts(argv, '.'), true, root).length > 0;
}

/** The tracked-file view the callers hand in. */
interface GateTree { files(): string[]; hasFile(file: string): boolean }

/** Records one finding of `rule` at `file`. */
type GateFinding = (rule: string, file: string, message: string) => void;

/** The package.json fields this check reads. */
interface GatePackage extends Record<string, unknown> { name?: string; workspaces?: string[] | { packages?: string[] }; 'lint-staged'?: Record<string, string[]>; scripts?: Record<string, unknown> }

/** The tsconfig.json fields this check reads. */
interface TsconfigShape { exclude?: string[]; include?: string[]; files?: string[] }

/** The facts one `e2eInAutomaticGate` run gathers while it follows hooks into scripts. */
interface GateState {
  root: string;
  tree: GateTree;
  jestConfig: string | null;
  finding: GateFinding;
  rule: string;
  pkg: GatePackage | null;
  scripts: Record<string, unknown>;
  pending: ScriptCall[];
}

const withoutComments = (text: string) => text.split('\n').filter(line => !/^\s*#/u.test(line)).join('\n');

const hasProjects = (state: GateState): boolean => state.jestConfig !== null && state.tree.hasFile(state.jestConfig);

function inspectHooks(state: GateState) {
  for (const hook of ['.husky/pre-commit', '.husky/pre-push']) {
    const text = readTextFile(state.root, hook);
    if (text === null) continue;
    const body = withoutComments(text);
    if (runsManualSuite(body, hasProjects(state))) state.finding(state.rule, hook, `${hook} runs integration, e2e or contract. They run only on request, on a local machine; hooks run unit, lint and typecheck.`);
    state.pending.push(...scriptCalls(body));
  }
}

function inspectLintStaged(state: GateState) {
  const lintStaged = state.pkg?.['lint-staged'];
  if (lintStaged) state.pending.push(...scriptCalls(Object.values(lintStaged).flat().join('\n')));
  if (lintStaged && runsManualSuite(Object.values(lintStaged).flat().join('\n'), hasProjects(state)))
    state.finding(state.rule, 'package.json', 'lint-staged runs an integration, e2e or contract command. They run on a local machine by hand.');
}

function inspectAutomaticScripts(state: GateState) {
  for (const { file, name, unresolved } of manualScripts(state.scripts, state.pending, hasProjects(state), state.root, () => state.tree.files())) {
    if (unresolved) {
      state.finding(state.rule, file, `Cannot resolve the package of automatic script ${name}. Use a declared workspace or a repository-relative npm prefix.`);
      continue;
    }
    state.finding(state.rule, file, `Automatic script ${name} invokes integration, e2e or contract. Keep these suites in manual commands only.`);
  }
}

function inspectUnitGates(state: GateState) {
  if (state.jestConfig === null || !state.tree.hasFile(state.jestConfig)) return;
  const jestText = readTextFile(state.root, state.jestConfig) ?? '';
  if (/collectCoverageFrom/u.test(jestText) && !/!src\/tests\/(?:\*\*|e2e)/u.test(jestText))
    state.finding(state.rule, state.jestConfig, 'collectCoverageFrom must exclude src/tests/** so no integration, e2e or contract file counts toward coverage.');
}

interface WorkflowDirectory { 'working-directory'?: string }
interface WorkflowJob { defaults?: { run?: WorkflowDirectory }; steps?: (WorkflowDirectory & { run?: unknown })[] }

function inspectWorkflows(state: GateState) {
  for (const file of state.tree.files().filter((entry: string) => /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(entry))) {
    const text = readTextFile(state.root, file);
    if (text === null) continue;
    const doc = parseWorkflow(text);
    let runs = false;
    for (const job of Object.values(doc?.jobs ?? {}) as WorkflowJob[]) {
      if (!Array.isArray(job?.steps)) continue;
      for (const step of job.steps) {
        if (typeof step?.run !== 'string') continue;
        if (runsManualSuite(step.run, hasProjects(state))) runs = true;
        else {
          const cwd = step['working-directory'] ?? job.defaults?.run?.['working-directory'] ?? doc?.defaults?.run?.['working-directory'] ?? '.';
          state.pending.push(...scriptCalls(step.run, directory('.', typeof cwd === 'string' ? cwd : '')));
        }
      }
    }
    if (runs)
      state.finding(state.rule, file, `${file} runs integration, e2e or contract. No workflow runs them, whatever its trigger: remove the step: they run only on request, on the local machine (npm run test:e2e), and are no part of CI.`);
  }
}

/** Check hooks, transitive hook scripts, unit scripts, coverage and every workflow. */
export function e2eInAutomaticGate({ root, tree, jestConfig, finding }: { root: string; tree: GateTree; jestConfig: string | null; finding: GateFinding }) {
  const rule = 'HFS_E2E_IN_AUTOMATIC_GATE';
  let pkg: GatePackage | null = null;
  try { pkg = JSON.parse(readTextFile(root, 'package.json') ?? ''); } catch { /* the package checks own invalid JSON */ }
  const state: GateState = { root, tree, jestConfig, finding, rule, pkg, scripts: pkg?.scripts ?? {}, pending: AUTOMATIC_SCRIPTS.map(script => ({ script, cwd: '.', words: [] })) };
  inspectHooks(state);
  inspectLintStaged(state);
  inspectUnitGates(state);
  inspectWorkflows(state);
  inspectAutomaticScripts(state);
}

/** The be side's default tsconfig excludes the world, integration, e2e and contract trees (they are checked by src/tests/tsconfig.json). */
export function testTreesOutOfDefaultProgram({ root, tree, finding }: { root: string; tree: GateTree; finding: GateFinding }) {
  const rule = 'HFS_E2E_IN_AUTOMATIC_GATE';
  const tsconfigText = readTextFile(root, 'tsconfig.json');
  let tsconfig: TsconfigShape | null = null;
  try { tsconfig = tsconfigText === null ? null : JSON.parse(tsconfigText); } catch { /* the typecheck itself owns parsing */ }
  if (tsconfig) {
    const excludedText = JSON.stringify(tsconfig.exclude ?? []);
    const excludesTestTrees = ['world', 'integration', 'e2e', 'contract'].every(tree => excludedText.includes(`src/tests/${tree}`));
    const defaultAll = tsconfig.include === undefined && tsconfig.files === undefined;
    const files = tree.files();
    if (files.some((file: string) => /^src\/tests\/(?:world|integration|e2e|contract)\/.+\.[cm]?tsx?$/u.test(file)) && !excludesTestTrees &&
        (defaultAll || JSON.stringify(tsconfig.include ?? []).includes('src')))
      finding(rule, 'tsconfig.json', 'The default tsconfig includes src/tests/{world,integration,e2e,contract}/**. Exclude those trees and check them with src/tests/tsconfig.json (typecheck:tests).');
  }
}
