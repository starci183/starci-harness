import { shellCommands } from '../../lib/dockerfile.mjs';
import { readTextFile } from '../../lib/read-text.mjs';

// Integration, e2e and contract (the world layers) run only when a person asks for them, on a local machine (`npm run test:e2e`); no release gate row runs them. No hook, default typecheck,
// coverage run or CI workflow, whatever its trigger, may include those trees or run those projects. Linting the e2e files is not running them: ESLint reads them
// as syntax in the one repository-wide lint run (the factory's e2e block), so no `lint:e2e` command exists to judge.
/** Only an invoked CLI can run a suite. A help argument or a quoted example is inert. */
export function runsManualSuite(text: string): boolean {
  return shellCommands(text.replace(/^\s*(?:-\s*)?run:\s*/gmu, ''), true).some((words) => {
    let at = 0;
    while (/^(?:[A-Za-z_]\w*=|(?:env|cross-env|exec|then|do|if|!)$)/u.test(words[at] ?? '')) at += 1;
    if (/^(?:npx|pnpm|yarn|bunx)$/u.test(words[at] ?? '') || (words[at] === 'npm' && words[at + 1] === 'exec')) {
      at += 1;
      if (words[at] === 'exec' || words[at] === 'dlx') at += 1;
      while (words[at]?.startsWith('-')) at += /^(?:-p|--package)$/u.test(words[at] ?? '') ? 2 : 1;
    }
    const node = words[at] === 'node';
    if (node) at += 1;
    const bin = (words[at] ?? '').replaceAll('\\', '/');
    if (!(node ? /(?:^|\/)starci-harness\/dist\/main\.js$/u : /(?:^|\/)starci(?:\.cmd|\.exe)?$/iu).test(bin)) return false;
    return words[at + 1] === 'test' && /^(?:integration|e2e|contract)$/u.test(words[at + 2] ?? '')
      && !words.slice(at + 3).some((arg) => arg === '--help' || arg === '-h');
  });
}

const E2E_COMMAND = new RegExp([
  String.raw`\btest:(?:e2e|integration|contract)\b|`,
  String.raw`\btypecheck:tests\b|`,
  String.raw`--selectProjects\s+(?:e2e|integration|contract)\b|`,
  String.raw`src\/tests\/(?:world|integration|e2e|contract)\b|`,
  String.raw`jest[^\n|&;]*(?:e2e|integration|contract)`,
].join(''), 'u');
const UNIT_RUN_SCRIPTS = ['test', 'test:unit', 'test:ci', 'test:coverage', 'test:cov'];

/** The tracked-file view the callers hand in. */
interface GateTree { files(): string[]; hasFile(file: string): boolean }

/** Records one finding of `rule` at `file`. */
type GateFinding = (rule: string, file: string, message: string) => void;

/** The package.json fields this check reads. */
interface GatePackage { 'lint-staged'?: Record<string, string[]>; scripts?: Record<string, unknown> }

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
  pending: string[];
  called: Set<string>;
}

const runsE2e = (text: unknown) => runsManualSuite(String(text)) || E2E_COMMAND.test(String(text).replace(/--ignore-pattern[= ]+(?:"[^"]*"|'[^']*'|\S+)/gu, ''));
const withoutComments = (text: string) => text.split('\n').filter(line => !/^\s*#/u.test(line)).join('\n');

function inspectHooks(state: GateState) {
  for (const hook of ['.husky/pre-commit', '.husky/pre-push']) {
    const text = readTextFile(state.root, hook);
    if (text === null) continue;
    const body = withoutComments(text);
    if (runsE2e(body)) state.finding(state.rule, hook, `${hook} runs integration, e2e or contract. They run only on request, on a local machine; hooks run unit, lint and typecheck.`);
    for (const match of body.matchAll(/npm\s+run\s+([\w:.-]+)/gu)) state.pending.push(match[1] as string);
  }
}

function inspectLintStaged(state: GateState) {
  const lintStaged = state.pkg?.['lint-staged'];
  if (lintStaged && runsE2e(Object.values(lintStaged).flat().join('\n')))
    state.finding(state.rule, 'package.json', 'lint-staged runs an integration, e2e or contract command. They run on a local machine by hand.');
}

function inspectHookScripts(state: GateState) {
  for (const name of state.pending) {
    if (state.called.has(name)) continue;
    state.called.add(name);
    const command = state.scripts[name];
    if (typeof command !== 'string') continue;
    if (runsE2e(command)) state.finding(state.rule, 'package.json', `Script ${name} is run by a husky hook and touches integration, e2e or contract. They run on a local machine by hand.`);
    for (const match of command.matchAll(/npm\s+run\s+([\w:.-]+)/gu)) state.pending.push(match[1] as string);
  }
}

function inspectUnitGates(state: GateState) {
  if (state.jestConfig === null || !state.tree.hasFile(state.jestConfig)) return;
  for (const name of UNIT_RUN_SCRIPTS) {
    const command = state.scripts[name];
    if (typeof command === 'string' && runsManualSuite(command)) state.finding(state.rule, 'package.json', `Script ${name} runs an on-demand suite through the CLI.`);
    if (typeof command === 'string' && /\bjest\b/u.test(command) && !/--selectProjects\s+unit\b/u.test(command))
      state.finding(state.rule, 'package.json', `Script ${name} runs jest without --selectProjects unit and would run the integration, e2e or contract project.`);
  }
  const jestText = readTextFile(state.root, state.jestConfig) ?? '';
  if (/collectCoverageFrom/u.test(jestText) && !/!src\/tests\/(?:\*\*|e2e)/u.test(jestText))
    state.finding(state.rule, state.jestConfig, 'collectCoverageFrom must exclude src/tests/** so no integration, e2e or contract file counts toward coverage.');
}

function inspectWorkflows(state: GateState) {
  for (const file of state.tree.files().filter((entry: string) => /^\.github\/workflows\/[^/]+\.ya?ml$/u.test(entry))) {
    const text = readTextFile(state.root, file);
    if (text === null) continue;
    if (runsE2e(withoutComments(text)))
      state.finding(state.rule, file, `${file} runs integration, e2e or contract. No workflow runs them, whatever its trigger: remove the step: they run only on request, on the local machine (npm run test:e2e), and are no part of CI.`);
  }
}

/** Check hooks, transitive hook scripts, unit scripts, coverage and every workflow. */
export function e2eInAutomaticGate({ root, tree, jestConfig, finding }: { root: string; tree: GateTree; jestConfig: string | null; finding: GateFinding }) {
  const rule = 'HFS_E2E_IN_AUTOMATIC_GATE';
  let pkg: GatePackage | null = null;
  try { pkg = JSON.parse(readTextFile(root, 'package.json') ?? ''); } catch { /* the package checks own invalid JSON */ }
  const state: GateState = { root, tree, jestConfig, finding, rule, pkg, scripts: pkg?.scripts ?? {}, pending: [], called: new Set() };
  inspectHooks(state);
  inspectLintStaged(state);
  inspectHookScripts(state);
  inspectUnitGates(state);
  inspectWorkflows(state);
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
