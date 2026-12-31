// oxlint-family.mts - the `oxlint` step of `app check` (contexts/work/lane.md): the rules any TypeScript project wants, by the app's own oxlint under the one configuration this
// package carries (oxlint/oxlintrc.json); no app has a configuration of its own. The rules that need types run in tsgolint, which oxlint starts itself, on TypeScript 7.
// Each side of the app is one child of the CLI's pool, all asked for at once; the root packages are a side of their own. Every run judges every file and keeps nothing.
// A comment that switches a rule off is refused where every other one is (runtime/scripts/lib/bypass-markers.mts): oxlint has no flag that ignores them.
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { allChildren, completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { sortFindings } from './jsonl.mjs';
import type { CheckSession, FamilyReport, Finding } from './types.mjs';

/** The configuration of every app. */
export const OXLINT_CONFIG = fileURLToPath(new URL('../oxlint/oxlintrc.json', import.meta.url));

/** The rules that judge the front end alone, and those that judge the back end alone; the root packages may hold code of either, so they answer to both. */
export const FRONT_END_RULES = ['react/jsx-key', 'react/no-array-index-key', 'react/no-unstable-nested-components', 'react/rules-of-hooks', 'react/exhaustive-deps', 'react/jsx-no-useless-fragment', 'react/no-children-prop', 'react/hook-use-state', 'jsx-a11y/media-has-caption', 'jsx-a11y/prefer-tag-over-role'] as const;
export const BACK_END_RULES = ['typescript/no-unsafe-function-type', 'typescript/no-implied-eval', 'typescript/no-unnecessary-type-parameters', 'eslint/no-eval', 'eslint/no-new-func', 'eslint/preserve-caught-error', 'oxc/no-const-enum'] as const;

/** What a spec is not held to: a loop that awaits its cases in turn, and the rules of plain style. */
export const NOT_IN_SPECS: ReadonlySet<string> = new Set(['eslint/no-await-in-loop', 'unicorn/prefer-code-point', 'unicorn/prefer-string-raw', 'unicorn/prefer-export-from', 'eslint/no-nested-ternary', 'eslint/no-void', 'eslint/no-unused-vars', 'eslint/max-params', 'import/no-duplicates', 'eslint/no-warning-comments', 'react/jsx-no-useless-fragment', 'react/no-children-prop', 'react/hook-use-state', 'jsx-a11y/prefer-tag-over-role', 'oxc/no-const-enum']);
const SPEC = /\.(?:e2e-)?spec\.[cm]?[jt]sx?$/u;

/** One part of the app oxlint judges in a run of its own. */
export interface OxlintScope {
  readonly side: 'be' | 'fe' | 'packages';
  /** The folders or files handed to oxlint, app-relative posix. */
  readonly targets: readonly string[];
}

/** Which tracked files each side has judged, and the folder of a file that is handed over whole. */
const SIDES: readonly { readonly side: OxlintScope['side']; readonly judged: RegExp }[] = [
  { side: 'be', judged: /^(?<folder>be)\/.+\.[cm]?[jt]s$/u },
  { side: 'fe', judged: /^(?<folder>fe\/(?:apps|packages)\/[^/]+\/src)\/.+\.tsx?$/u },
  { side: 'packages', judged: /^(?<folder>packages\/[^/]+\/src)\/.+\.[cm]?[jt]sx?$/u },
];
const GENERATED = /(?:^|\/)__generated__\//u;

/** The scopes of the app: the folders of every side that holds a judged file, or the judged ones of `files` alone. */
export function oxlintScopes(tracked: readonly string[], files?: readonly string[]): OxlintScope[] {
  const asked = (files ?? tracked).filter((file) => !GENERATED.test(file));
  return SIDES.flatMap(({ side, judged }) => {
    const targets = asked.flatMap((file) => { const folder = judged.exec(file)?.groups?.['folder']; return folder === undefined ? [] : [files === undefined ? folder : file]; });
    return targets.length === 0 ? [] : [{ side, targets: [...new Set(targets)].sort() }];
  });
}

/** What oxlint found in one scope. */
export interface OxlintVerdict { readonly files: number; readonly findings: readonly Finding[] }

/** Judges one scope; it throws when oxlint gave no verdict. */
export type OxlintRun = (scope: OxlintScope) => Promise<OxlintVerdict>;

/** One diagnostic of `oxlint --format json`, as far as it is read. */
interface OxlintDiagnostic { readonly message: string; readonly code?: string; readonly filename: string; readonly help?: string; readonly labels?: readonly { readonly span?: { readonly line?: number; readonly column?: number } }[] }

/** The plugin as the configuration names it, for the names oxlint prints of the ones it took over. */
const PLUGIN: Readonly<Record<string, string>> = { 'typescript-eslint': 'typescript', 'eslint-plugin-unicorn': 'unicorn', 'eslint-plugin-import': 'import', 'eslint-plugin-jest': 'jest', 'eslint-plugin-react': 'react', 'eslint-plugin-react-hooks': 'react', 'react-hooks': 'react', 'eslint-plugin-jsx-a11y': 'jsx-a11y', 'jsx_a11y': 'jsx-a11y' };

/** `plugin(rule)` as the configuration writes the rule; a diagnostic without one is a file oxlint could not read. */
export function ruleOf(code: string | undefined): string {
  const named = /^(?<plugin>[^()]+)\((?<rule>[^()]+)\)$/u.exec(code ?? '')?.groups;
  return named === undefined ? 'oxlint/unreadable' : `${PLUGIN[named['plugin'] ?? ''] ?? named['plugin'] ?? ''}/${named['rule'] ?? ''}`;
}

/** What `oxlint --format json` printed, or undefined when it is no verdict. */
export function verdictOf(stdout: string, root: string): OxlintVerdict | undefined {
  let printed: { readonly diagnostics?: readonly OxlintDiagnostic[]; readonly number_of_files?: number };
  try { printed = JSON.parse(stdout) as typeof printed; } catch { return undefined; }
  if (!Array.isArray(printed.diagnostics) || !Number.isInteger(printed.number_of_files)) return undefined;
  const findings = (printed.diagnostics as readonly OxlintDiagnostic[]).map((diagnostic) => {
    const span = diagnostic.labels?.[0]?.span;
    return { path: path.relative(root, path.resolve(root, diagnostic.filename)).split(path.sep).join('/'), line: span?.line ?? 1, column: span?.column ?? 1, rule: ruleOf(diagnostic.code), message: diagnostic.message };
  });
  return { files: printed.number_of_files as number, findings: findings.filter((finding) => !(NOT_IN_SPECS.has(finding.rule) && SPEC.test(finding.path))) };
}

/** The entry of the app's own oxlint; its type-aware half must be installed beside it. */
export function oxlintBin(appRoot: string): string {
  const installed = createRequire(path.join(appRoot, 'package.json'));
  try {
    installed.resolve('oxlint-tsgolint/package.json');
    return path.join(path.dirname(installed.resolve('oxlint/package.json')), 'bin', 'oxlint');
  } catch (cause) {
    throw new Error('oxlint and oxlint-tsgolint are not installed: declare both in the devDependencies of the app root at their pins and run npm install', { cause });
  }
}

/** The scopes of the app at `appRoot` in children of the CLI's pool, by the oxlint at `bin`; the app's own by default. */
export function createOxlintRun({ appRoot, execute, bin }: { appRoot: string; execute?: HeavyNodeRun | undefined; bin?: string | undefined }): OxlintRun {
  return async ({ side, targets }) => {
    const label = `app check oxlint ${side}`;
    const off = side === 'be' ? FRONT_END_RULES : side === 'fe' ? BACK_END_RULES : [];
    const result = completedNode(await runHeavyNode(execute, {
      kind: 'tsc', cacheMode: 'no-cache', label, cwd: appRoot, workloadDir: path.join(appRoot, side), maxBuffer: 256 * 1024 * 1024,
      args: [bin ?? oxlintBin(appRoot), '--config', OXLINT_CONFIG, '--disable-nested-config', '--type-aware', '--format', 'json', ...off.flatMap((rule) => ['--allow', rule]), ...targets],
    }), label);
    const verdict = result.status === 0 || result.status === 1 ? verdictOf(result.stdout, appRoot) : undefined;
    // Exit 1 with nothing found is a run that broke, and a scope of no file is no scope: the caller hands over only what holds one.
    if (verdict === undefined || verdict.files === 0 || (result.status === 1 && !/"diagnostics":\s*\[\s*\{/u.test(result.stdout))) throw new Error(`oxlint gave no verdict for ${side} (exit ${String(result.status)}): ${(result.stderr.trim() || result.stdout.trim()).split('\n').slice(-3).join(' | ')}`);
    return verdict;
  };
}

export interface OxlintFamilyResult { readonly checked: number; readonly findings: readonly CheckFinding[]; readonly report: FamilyReport }

/** The findings as the check reports them. */
const findingsOf = (verdicts: readonly OxlintVerdict[]): CheckFinding[] => sortFindings(verdicts.flatMap((verdict) => verdict.findings))
  .map((found) => ({ code: found.rule, level: 'error', engine: 'oxlint', path: found.path, line: found.line, column: found.column, message: `${found.path}:${String(found.line)}: ${found.message}` }));

/** Judges every side of the app. */
export async function runOxlintFamily({ session, scopes, run }: { readonly session: CheckSession; readonly scopes: readonly OxlintScope[]; readonly run: OxlintRun }): Promise<OxlintFamilyResult> {
  const progress = session.progress.step('oxlint', 'oxlint', scopes.length);
  let ended = 0;
  try {
    const verdicts = await allChildren(scopes.map((scope) => async () => {
      const verdict = await run(scope);
      ended += 1;
      progress.tick(ended, 0, ended);
      return verdict;
    }));
    const findings = findingsOf(verdicts);
    const checked = verdicts.reduce((sum, verdict) => sum + verdict.files, 0);
    const report: FamilyReport = { family: 'oxlint', mode: 'full', reason: 'every file, every run', checked, reused: 0, newFindings: findings.length, knownFindings: 0, fixedFindings: 0 };
    session.report(report);
    return { checked, findings, report };
  } finally {
    progress.end();
  }
}

/** `--gate oxlint` of the app at `repoRoot`. */
export const runOxlintForApp = (session: CheckSession, { repoRoot, tracked, execute, run }: { repoRoot: string; tracked: readonly string[]; execute?: HeavyNodeRun | undefined; run?: OxlintRun | undefined }): Promise<OxlintFamilyResult> =>
  runOxlintFamily({ session, scopes: oxlintScopes(tracked), run: run ?? createOxlintRun({ appRoot: repoRoot, execute }) });

/** The named files alone (`--gate oxlint --files`). */
export async function oxlintFiles({ repoRoot, files, execute, run, explain }: { repoRoot: string; files: readonly string[]; execute?: HeavyNodeRun | undefined; run?: OxlintRun | undefined; explain: (reason: string) => void }): Promise<{ findings: CheckFinding[]; expanded: string[]; checked: number }> {
  const scopes = oxlintScopes([], files);
  if (scopes.length === 0) {
    explain('oxlint judges none of the selected paths.');
    return { findings: [], expanded: [], checked: 0 };
  }
  const judge = run ?? createOxlintRun({ appRoot: repoRoot, execute });
  const verdicts = await allChildren(scopes.map((scope) => () => judge(scope)));
  return { findings: findingsOf(verdicts), expanded: [], checked: verdicts.reduce((sum, verdict) => sum + verdict.files, 0) };
}
