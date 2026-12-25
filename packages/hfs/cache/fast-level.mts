// fast-level.mts - `starci app check --level dev`, the FAST level of the two-level gate (contexts/lane/check/levels.yaml). The levels split by COST
// (gate-cost.mts): every static gate (the hfs rules, the plaintext secret scan, the managed-file sync, the declaration schemas, the docs paths, Prettier, the
// database rules, the ui-audit list; file reads that settle in seconds against the committed cache) runs here as it runs at the main cut, and of the heavy ones
// only what breaks dev for everyone at once: the type check (the packages it reads built and the app's codegen first, as the types family does) and the lane's own
// business tests (the unit specs its diff adds or touches and the specs whose closure reaches a changed file, Jest's --findRelatedTests by the closure resolver the
// test family keys on). The CLI adds the deps check. The hfs family runs without its heavy parts (HEAVY_HFS_PARTS: the contract emit, the architecture machine, the
// unused-symbol analysis), whose committed records it reuses when they still hold. Everything heavy else (the project and nivoos package checks, the whole unit suite
// and its coverage, lint, wiring, sonar, the CI build and the audit) runs ONCE at the main cut, `--level full`. The fast level keeps no test records and judges no
// coverage: the full level owns both.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { allChildren, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import type { CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { DEV_LEVEL_FAMILIES, FAMILY_COST, FULL_ONLY_FAMILIES, HEAVY_HFS_PARTS } from './gate-cost.mjs';
import { git, gitBytes } from './git.mjs';
import { createJestEnvironment, type JestEnvironment } from './test-family.mjs';
import type { FamilyId } from './types.mjs';
import { takersOf, type ChangedText } from './changed-names.mjs';
import { graphHost, loadAppTypeScript } from './lint-family.mjs';
import { PACKAGES, eslintRepository, hasPackagesLint, lintScopeOf, runLinter, type LinterRunner } from '../lint/run.mjs';
import { appRelativeMessages, declaredAppSides, loadSlotManifest, readRepoDeclaration } from '../runtime/scripts/hfs/slots.mjs';
import { stylelintFindings } from '../lint/stylelint-findings.mjs';

/** The levels of `app check`: `full` (the default, every gate, the main cut and the release verbs) and `dev` (the fast level of a landing on dev). */
export const CHECK_LEVELS = ['full', 'dev'] as const;
export type CheckLevel = (typeof CHECK_LEVELS)[number];

/** The level a `--level` value names, undefined for an unknown one; no value is the full level. */
export const checkLevelOf = (value: string | undefined): CheckLevel | undefined => (value === undefined ? 'full' : CHECK_LEVELS.find((level) => level === value));

/** The families the fast level runs: every static family (gate-cost.mts) and the lane's own heavy ones, the type check and the lane's tests. */
export const FAST_FAMILIES: readonly FamilyId[] = DEV_LEVEL_FAMILIES;

/** How the start line names a family the fast level runs. */
const RUN_NAMES: Readonly<Partial<Record<FamilyId, string>>> = {
  hfs: 'hfs rules (structure, sync, schemas, docs paths; without the heavy parts)',
  secrets: 'secrets',
  format: 'format',
  db: 'db',
  uiaudit: 'ui-audit list',
  types: 'types (package builds, codegen, tsc)',
  lint: "the lane's own lint (changed TS/TSX, CSS, importers of a changed signature and of a changed Grammar)",
  test: "the lane's own tests (changed and related unit specs)",
};

/** How the start line names a family only the main cut runs. */
const SKIP_NAMES: Readonly<Partial<Record<FamilyId, string>>> = { test: 'whole-repo tests and coverage', lint: 'whole-repo lint' };

/** What the fast level runs, by name, in the order of the start line: the CLI's deps check is the last. */
export const FAST_GATES: readonly string[] = [...FAST_FAMILIES.map((family) => RUN_NAMES[family] ?? family), 'deps (the CLI)'];

/** What the fast level skips, each run once at the main cut (`app check --level full`): the heavy families, the heavy hfs parts and the heavy steps. */
export const FAST_SKIPPED: readonly string[] = [
  `heavy hfs parts (${Object.keys(HEAVY_HFS_PARTS).join(', ')}; reused from the committed cache when unchanged)`,
  'project and nivoos package checks (checks)',
  'whole-repo lint',
  'whole-repo tests and coverage',
  ...FULL_ONLY_FAMILIES.filter((family) => FAMILY_COST[family].cost === 'heavy').map((family) => SKIP_NAMES[family] ?? family),
];

/** The one line the fast level prints first: what it runs, what it skips, and that the skipped gates run at the main cut. */
export const fastLevelLine = (): string => `check --level dev (fast): runs ${FAST_GATES.join(', ')}; skips ${FAST_SKIPPED.join(', ')}: they run once at the main cut (app check --level full)`;

/** A changed path as the closure lists it: app-relative posix. */
const posix = (file: string): string => file.replaceAll('\\', '/');

/**
 * The lane's own specs of `jest`: every spec the diff adds or touches, and every spec whose closure (what Jest's resolver reaches from it, the project's setup
 * files included) holds a changed file. A setup file every spec loads relates every spec: its change runs them all, as Jest's --findRelatedTests would.
 */
export function laneSpecs(jest: Pick<JestEnvironment, 'specs' | 'closureOf'>, changed: readonly string[]): string[] {
  const touched = new Set(changed.map(posix));
  if (touched.size === 0) return [];
  return jest.specs.filter((spec) => touched.has(spec) || jest.closureOf(spec).some((file) => touched.has(file)));
}

/** What the lane's tests came to: the specs run, the ones that failed and the lines the run prints. */
export interface LaneTests {
  readonly ran: readonly string[];
  readonly failed: readonly string[];
  readonly findings: CheckFinding[];
  readonly lines: string[];
}

/**
 * Runs the lane's own unit specs of the back end through the app's Jest (`--runTestsByPath`), judged by the per-spec verdict the preset's reporter writes; a spec
 * that wrote no verdict failed. No record is stored and no coverage threshold judged. `jest` is a seam for the specs.
 */
export async function runLaneTests({ repoRoot, tracked, changed, execute, jest: given }: { repoRoot: string; tracked: readonly string[]; changed: readonly string[]; execute?: HeavyNodeRun | undefined; jest?: JestEnvironment }): Promise<LaneTests> {
  if (given === undefined && !tracked.some((file) => file.startsWith('be/'))) return { ran: [], failed: [], findings: [], lines: ['  lane tests: no be/ side, nothing to run'] };
  const jest = given ?? (await createJestEnvironment({ appRoot: repoRoot, side: 'be', execute }));
  const specs = laneSpecs(jest, changed);
  if (specs.length === 0) return { ran: [], failed: [], findings: [], lines: [`  lane tests: none of ${String(jest.specs.length)} unit spec(s) is changed or reaches a changed file`] };
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'starci-lane-tests-'));
  try {
    const outcome = await jest.run(specs, scratch);
    const passed = new Set(jest.readCoverage(scratch).filter((file) => file.passed).map((file) => posix(path.posix.join('be', file.spec))));
    const failed = specs.filter((spec) => !passed.has(spec));
    const findings: CheckFinding[] = failed.map((spec) => ({ code: 'JEST_SPEC_FAILED', level: 'error', engine: 'jest', path: spec, message: `${spec} failed or reported no verdict (exit ${String(outcome.status)}); run npm test -- ${spec} for its output` }));
    return { ran: specs, failed, findings, lines: [`  lane tests: ran ${String(specs.length)} of ${String(jest.specs.length)} unit spec(s) the diff touches or reaches, ${String(failed.length)} failed`] };
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

// --- diff-scoped lint at the fast level (A08) -------------------------------------------------------------------------------------------------------------

const LINT_CODE_FILE = /\.(?:[cm]?[jt]sx?)$/;
const LINT_CSS_FILE = /\.css$/;
const LINT_IGNORED_DIR = /(?:^|\/)(?:node_modules|__generated__|dist|\.next|coverage)\//;
const GRAMMAR_MANIFESTS = new Set(['package.json', 'fe/package.json', 'package-lock.json', 'fe/package-lock.json']);
const GRAMMAR_IMPORT_RE = /\b(?:import|export)\s+([\s\S]*?)\s+from\s+['"]@starci\/grammar(?:\/[^'"]*)?['"]/g;
const GRAMMAR_SIDE_EFFECT_RE = /\bimport\s+['"]@starci\/grammar(?:\/[^'"]*)?['"]/;
const EXPORTED_SYMBOL_RE = /^[+-]\s*export\s+(?:default\s+)?(?:declare\s+)?(?:const|let|var|function|class|type|interface|enum)\s+([A-Za-z_$][\w$]*)/gm;

/** Whether `file` (app-relative posix) is a lintable TS/JS source file outside ignored directories. */
export const isLintableCode = (file: string): boolean => LINT_CODE_FILE.test(file) && !LINT_IGNORED_DIR.test(file);

/** Whether `file` (app-relative posix) is a lintable CSS stylesheet under fe/ outside ignored directories. */
export const isLintableCss = (file: string): boolean => file.startsWith('fe/') && LINT_CSS_FILE.test(file) && !LINT_IGNORED_DIR.test(file);

/** What a diff reveals about `@starci/grammar`: whether Grammar was bumped, and which exports changed (`'all'` when bumped via manifest/lockfile or barrel). */
export interface GrammarBump {
  readonly bumped: boolean;
  readonly changedExports: readonly string[] | 'all';
}

/** Detects whether the lane diff bumped `@starci/grammar` (manifest/lockfile version change or `packages/grammar/` source change). */
export function detectGrammarBump({ repoRoot, changed, base, diffOf }: {
  repoRoot: string;
  changed: readonly string[];
  base?: string | null | undefined;
  diffOf?: ((file: string) => string) | undefined;
}): GrammarBump {
  const normalized = changed.map(posix);
  const readDiff = diffOf ?? ((file: string): string => {
    if (!base) return '';
    const answer = git(repoRoot, ['diff', base, '--', file]);
    return answer.ok ? answer.stdout : '';
  });
  const grammarFiles = normalized.filter((file) => file.startsWith('packages/grammar/'));
  if (grammarFiles.length > 0) {
    const exports = new Set<string>();
    let whole = false;
    for (const file of grammarFiles) {
      const diff = readDiff(file);
      if (diff === '' || /(?:^|\/)index\.tsx?$/.test(file)) { whole = true; continue; }
      for (const match of diff.matchAll(EXPORTED_SYMBOL_RE)) {
        if (match[1]) exports.add(match[1]);
      }
    }
    return { bumped: true, changedExports: whole || exports.size === 0 ? 'all' : [...exports].sort() };
  }
  for (const file of normalized) {
    if (!GRAMMAR_MANIFESTS.has(file)) continue;
    const diff = readDiff(file);
    if (/^[+-].*"@starci\/grammar"/m.test(diff)) return { bumped: true, changedExports: 'all' };
  }
  return { bumped: false, changedExports: [] };
}

/** Extracts the imported symbol names (or `'*'` for namespace/side-effect imports) from `@starci/grammar` imports in `source`. */
export function importedGrammarSymbols(source: string): { names: string[]; wildcard: boolean } {
  const names = new Set<string>();
  let wildcard = GRAMMAR_SIDE_EFFECT_RE.test(source);
  for (const match of source.matchAll(GRAMMAR_IMPORT_RE)) {
    const clause = (match[1] ?? '').trim();
    if (clause.startsWith('*') || clause.includes('* as ')) { wildcard = true; continue; }
    const brace = /\{([^}]*)\}/.exec(clause);
    if (brace?.[1]) {
      for (const part of brace[1].split(',')) {
        const cleaned = part.replace(/\btype\s+/g, '').trim();
        const imported = cleaned.split(/\s+as\s+/)[0]?.trim();
        if (imported) names.add(imported);
      }
    } else if (clause) {
      wildcard = true;
    }
  }
  return { names: [...names].sort(), wildcard };
}

/** Every tracked `fe/` TS/TSX file importing `@starci/grammar` (or any changed Grammar export when `changedExports` is a subset). */
export function grammarImporters({ repoRoot, tracked, changedExports, readFile }: {
  repoRoot: string;
  tracked: readonly string[];
  changedExports: readonly string[] | 'all';
  readFile?: ((file: string) => string | null) | undefined;
}): string[] {
  if (changedExports !== 'all' && changedExports.length === 0) return [];
  const wanted = changedExports === 'all' ? null : new Set(changedExports);
  const read = readFile ?? ((file: string): string | null => {
    try { return fs.readFileSync(path.join(repoRoot, file), 'utf8'); } catch { return null; }
  });
  const hits: string[] = [];
  for (const raw of tracked) {
    const file = posix(raw);
    if (!file.startsWith('fe/') || !isLintableCode(file)) continue;
    const text = read(file);
    if (text === null || !text.includes('@starci/grammar')) continue;
    const imported = importedGrammarSymbols(text);
    if (imported.wildcard || imported.names.length > 0 && (wanted === null || imported.names.some((name) => wanted.has(name)))) {
      hits.push(file);
    }
  }
  return hits.sort();
}

/** The diff-scoped lint targets of a lane: changed TS/TSX files, changed CSS files, and Grammar importers when Grammar is bumped. */
export interface LaneLintTargets {
  readonly eslint: readonly string[];
  readonly stylelint: readonly string[];
  readonly grammarBumped: boolean;
  readonly grammarImporters: readonly string[];
}

/** Computes the diff-scoped lint targets for `app check --level dev`. */
export function laneLintTargets({ repoRoot, tracked, changed, base, changedExports, readFile, diffOf }: {
  repoRoot: string;
  tracked: readonly string[];
  changed: readonly string[];
  base?: string | null | undefined;
  changedExports?: readonly string[] | 'all' | undefined;
  readFile?: ((file: string) => string | null) | undefined;
  diffOf?: ((file: string) => string) | undefined;
}): LaneLintTargets {
  const allChanged = changed.map(posix);
  const existing = new Set(tracked.map(posix));
  const normalized = allChanged.filter((file) => existing.size === 0 || existing.has(file));
  const code = new Set(normalized.filter(isLintableCode));
  const stylelint = [...new Set(normalized.filter(isLintableCss).map((file) => file.slice('fe/'.length)))].sort();
  const bump = changedExports !== undefined
    ? { bumped: changedExports === 'all' || changedExports.length > 0, changedExports }
    : detectGrammarBump({ repoRoot, changed: allChanged, base, diffOf });
  const importers = bump.bumped ? grammarImporters({ repoRoot, tracked, changedExports: bump.changedExports, readFile }) : [];
  for (const file of importers) code.add(file);
  return { eslint: [...code].sort(), stylelint, grammarBumped: bump.bumped, grammarImporters: importers };
}

/** The texts of `files` (app-relative) at commit `base`: null for one it does not hold. One `git cat-file --batch`, however many files. */
function textsAt(repoRoot: string, base: string, files: readonly string[]): Map<string, string | null> {
  const blobs = gitBytes(repoRoot, ['cat-file', '--batch'], files.map((file) => `${base}:${file}\n`).join(''));
  if (!blobs.ok) throw new Error(`git cannot read the files of ${base}`);
  const texts = new Map<string, string | null>();
  let at = 0;
  for (const file of files) {
    const end = blobs.stdout.indexOf(0x0a, at);
    // `<sha> blob <size>` and the bytes, or one line that ends in `missing`
    const size = /^[0-9a-f]+ blob (\d+)$/u.exec(blobs.stdout.subarray(at, end).toString('utf8'))?.[1];
    const start = end + 1;
    texts.set(file, size === undefined ? null : blobs.stdout.subarray(start, start + Number(size)).toString('utf8'));
    at = size === undefined ? start : start + Number(size) + 1;
  }
  return texts;
}

/** The unchanged and changed files of `sides` that import a name whose declared type is another than at `base` (changed-names.mts), app-relative. */
function signatureImporters({ repoRoot, tracked, changed, base, sides }: { repoRoot: string; tracked: readonly string[]; changed: readonly string[]; base: string; sides: readonly string[] }): string[] {
  const code = changed.map(posix).filter(isLintableCode);
  return sides.flatMap((side) => {
    const ofSide = (file: string): boolean => file.startsWith(`${side}/`);
    const mine = code.filter(ofSide);
    if (mine.length === 0) return [];
    const sideRoot = path.join(repoRoot, side);
    const host = graphHost(loadAppTypeScript(sideRoot), sideRoot, () => null);
    const relative = (file: string): string => file.slice(side.length + 1);
    const changes = new Map<string, ChangedText>([...textsAt(repoRoot, base, mine)].map(([file, before]) => [relative(file), { before, after: host.readText(path.join(repoRoot, file)) }]));
    return takersOf(host, tracked.map(posix).filter((file) => ofSide(file) && isLintableCode(file)).map(relative), changes).map((file) => `${side}/${file}`);
  });
}

/** The lane's ESLint targets that their side's installed config lints, and an error for each side whose scope cannot be read (the run is then red). */
async function inLintScope({ repoRoot, files, sides, scopeOf }: {
  repoRoot: string;
  files: readonly string[];
  sides: readonly string[];
  scopeOf: (input: { repoRoot: string; side: string }) => Promise<(file: string) => boolean>;
}): Promise<{ files: string[]; errors: string[] }> {
  const kept: string[] = [], errors: string[] = [];
  const scopes = new Map<string, ((file: string) => boolean) | null>();
  for (const file of files) {
    const side = sides.find((candidate) => file.startsWith(`${candidate}/`));
    if (side === undefined) continue;
    if (!scopes.has(side)) {
      try { scopes.set(side, await scopeOf({ repoRoot, side })); }
      catch (error) { scopes.set(side, null); errors.push(`eslint source scope is unavailable in ${side}/: ${String((error as Error | undefined)?.message ?? error)}`); }
    }
    if (scopes.get(side)?.(file) === true) kept.push(file);
  }
  return { files: kept, errors };
}

/** `files` (app-relative posix) grouped by their workspace: the nearest folder above each that holds a package.json, in path order. */
export function workspaceGroups(repoRoot: string, files: readonly string[]): string[][] {
  const owners = new Map<string, string>();
  const ownerOf = (folder: string): string => {
    const known = owners.get(folder);
    if (known !== undefined) return known;
    const parent = folder.includes('/') ? folder.slice(0, folder.lastIndexOf('/')) : '';
    const owner = folder === '' || fs.existsSync(path.join(repoRoot, folder, 'package.json')) ? folder : ownerOf(parent);
    owners.set(folder, owner);
    return owner;
  };
  const groups = new Map<string, string[]>();
  for (const file of files) {
    const owner = ownerOf(file.includes('/') ? file.slice(0, file.lastIndexOf('/')) : '');
    const group = groups.get(owner);
    if (group === undefined) groups.set(owner, [file]);
    else group.push(file);
  }
  return [...groups.keys()].sort().map((owner) => groups.get(owner) as string[]);
}

/** What the lane's diff-scoped lint came to: ESLint + stylelint results, errors, duration and summary lines. */
export interface LaneLint {
  readonly targets: LaneLintTargets;
  readonly eslint: Omit<Awaited<ReturnType<typeof eslintRepository>>, 'graphs'>;
  readonly stylelint: { results: unknown[]; errors: string[] };
  readonly durationMs: number;
  readonly lines: string[];
}

/**
 * Runs diff-scoped lint for `app check --level dev`: ESLint (`--max-warnings=0`) on changed TS/TSX, the files that import a name whose type the lane changed
 * against `base`, and Grammar importers when Grammar is bumped; stylelint on changed `fe/` CSS. No other unchanged file is linted.
 */
export async function runLaneLint({ repoRoot, tracked, changed, base, run, changedExports, readFile, diffOf, scopeOf = lintScopeOf }: {
  repoRoot: string;
  tracked: readonly string[];
  changed: readonly string[];
  base?: string | null | undefined;
  run?: LinterRunner | undefined;
  changedExports?: readonly string[] | 'all' | undefined;
  readFile?: ((file: string) => string | null) | undefined;
  diffOf?: ((file: string) => string) | undefined;
  /** The lint scope of a side (`lintScopeOf`: the installed config's), injectable for a spec. */
  scopeOf?: ((input: { repoRoot: string; side: string }) => Promise<(file: string) => boolean>) | undefined;
}): Promise<LaneLint> {
  const started = Date.now();
  const targets = laneLintTargets({ repoRoot, tracked, changed, base, changedExports, readFile, diffOf });
  const eslint: Omit<Awaited<ReturnType<typeof eslintRepository>>, 'graphs'> = { findings: [], errors: [], raw: [], engine: { sides: {} } };
  let workspaces = 0, linting = 0, reached = 0;
  if (targets.eslint.length > 0) {
    const app = readRepoDeclaration(loadSlotManifest(), repoRoot);
    const sides = [...declaredAppSides(app), ...(hasPackagesLint(repoRoot) ? [PACKAGES] : [])];
    const files = new Set(targets.eslint);
    if (base) {
      try { for (const file of signatureImporters({ repoRoot, tracked, changed, base, sides })) files.add(file); }
      catch (error) { eslint.errors.push(`the importers of the changed signatures cannot be read: ${String((error as Error | undefined)?.message ?? error)}`); }
    }
    reached = files.size - targets.eslint.length;
    const linted = await inLintScope({ repoRoot, files: [...files].sort(), sides, scopeOf });
    eslint.errors.push(...linted.errors);
    // One child per workspace: a child holds the TypeScript programs of the tsconfig projects its files open, so a diff across every workspace of a side in
    // one child holds them all in one heap (a typed fe lint of 3,600 files across five apps outgrew an 8 GB heap). The children are handed over together and the
    // CLI's pool decides how many run at once; their answers are folded in workspace order.
    linting = linted.files.length;
    const groups = workspaceGroups(repoRoot, linted.files);
    workspaces = groups.length;
    for (const ran of await allChildren(groups.map((group) => () => eslintRepository({ repoRoot, app, changed: group, existing: group, run })))) {
      eslint.findings.push(...ran.findings);
      eslint.errors.push(...ran.errors);
      eslint.raw.push(...ran.raw);
      for (const [side, entry] of Object.entries(ran.engine.sides)) {
        const known = eslint.engine.sides[side];
        if (entry.skipped !== undefined && known === undefined) eslint.engine.sides[side] = entry;
        else if (entry.skipped === undefined) eslint.engine.sides[side] = { files: (known?.skipped === undefined ? known?.files ?? 0 : 0) + entry.files };
      }
    }
  }
  const stylelint: { results: unknown[]; errors: string[] } = { results: [], errors: [] };
  if (targets.stylelint.length > 0) {
    const feRoot = path.join(repoRoot, 'fe');
    const ran = await (run ?? runLinter)({ cwd: feRoot, pkg: 'stylelint', bin: 'stylelint', args: [...targets.stylelint, '--formatter', 'json'] });
    const appRelative = appRelativeMessages('fe', feRoot);
    for (const result of ran.results ?? []) for (const warning of result.warnings ?? []) warning.text = appRelative(warning.text);
    stylelint.results = ran.results ?? [];
    if (ran.error) stylelint.errors.push(ran.error);
  }
  const durationMs = Date.now() - started;
  const styleCount = stylelintFindings(stylelint.results as Parameters<typeof stylelintFindings>[0], repoRoot).length;
  const totalFindings = eslint.findings.length + styleCount;
  const reasons = [...(reached > 0 ? [`${String(reached)} importer(s) of a changed signature`] : []), ...(targets.grammarBumped ? [`${String(targets.grammarImporters.length)} Grammar importer(s)`] : [])];
  const note = reasons.length === 0 ? '' : ` (includes ${reasons.join(', ')})`;
  const summary = targets.eslint.length === 0 && targets.stylelint.length === 0
    ? `  lane lint: no changed TS/TSX or CSS files (${(durationMs / 1000).toFixed(2)}s)`
    : `  lane lint: eslint ${String(linting)} file(s)${workspaces > 1 ? ` in ${String(workspaces)} workspace children` : ''}, stylelint ${String(targets.stylelint.length)} file(s)${note}, ${String(totalFindings)} finding(s) (${(durationMs / 1000).toFixed(2)}s)`;
  return { targets, eslint, stylelint, durationMs, lines: [summary] };
}
