// app-families.mts - the adapters that run the heavy families (`--types`, `--test`, `--sonar`) on a real app: its tsconfigs for the programs, its own Jest and
// jest-preset for the specs, its owners' files for the baselines. The families themselves (types-family, test-family, quality-baselines) take their tools as seams;
// this module is where the real ones are chosen. Integration, e2e and contract run separately on request, with optional file selection.
import fs from 'node:fs';
import { hashText } from './hash.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { allChildren, completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { planClause } from '../runtime/scripts/api/node/memory-plan.mjs';
import { skillRoot } from '../runtime/engine/runtime-root.mjs';
import { coverageScopeOf, coverageTargetOf } from '../runtime/scripts/gates/sonar-gate.mjs';
import { propertiesOf } from './sonar-scan-family.mjs';
import { coverageFrom } from '../runtime/scripts/hfs/coverage-from.mjs';
import { readWhy, type CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { withWhy } from '../runtime/scripts/hfs/check-results.mjs';
import { createJestEnvironment, installedSpecMerge, runTestFamily, shardArgs, type TestFamilyResult } from './test-family.mjs';
import { createSpecStore, specStoreFolder, type SpecStore } from './spec-store.mjs';
import { inCi } from './distribution-checks.mjs';
import { foreignPackage, installElsewhere } from './install-record.mjs';
import { toolCacheDir } from './run-log.mjs';
import { builtPackagesOf, programsDependingOn, workspacesReadBy } from './built-packages.mjs';
import type { Prepared } from './prepare.mjs';
import { createProgramRun, distinctFindings, runTypesFamily, type ProgramRun, type TypesFamilyResult, type TypesProgram } from './types-family.mjs';
import { changedLinesFromDiff, gitRunner, lineCoverageOf, runQualityFamily, type ChangedLines, type QualityFamilyResult } from './quality-baselines.mjs';
import { CACHE_DIR, type CheckSession, type Finding } from './types.mjs';

const asFinding = (found: Finding, code: string, level: string, engine: string): CheckFinding => ({ code, level, engine, path: found.path, line: found.line || undefined, column: found.column || undefined, message: `${found.path}${found.line ? `:${found.line}` : ''}: ${found.message}` });

/**
 * The tsc programs of the app: the back end, each front-end workspace and each root workspace package (`packages/<pkg>/tsconfig.json`), from the tracked
 * tsconfigs.
 * A workspace whose own `typecheck` script names further tsconfigs (`tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.spec.json`) gets one more
 * program per named tracked tsconfig of its folder (`<folder>/tsconfig.spec`): CI's fast job types exactly what that script names, a package's specs
 * included, so a gate that typed only `tsconfig.json` passed what CI then refused (NIVO v0.0.7, TS2345 in a package spec). `readText` reads an app file.
 */
export function programsOf(tracked: readonly string[], readText: (file: string) => string | undefined = () => undefined): TypesProgram[] {
  const programs: TypesProgram[] = [];
  const trackedSet = new Set(tracked);
  const workspace = (dir: string): void => {
    programs.push({ name: dir, tsconfig: `${dir}/tsconfig.json` });
    for (const tsconfig of typecheckTsconfigs(dir, readText(`${dir}/package.json`))) {
      if (tsconfig !== `${dir}/tsconfig.json` && trackedSet.has(tsconfig)) programs.push({ name: tsconfig.replace(/\.json$/u, ''), tsconfig });
    }
  };
  for (const file of tracked) {
    if (file === 'be/tsconfig.json') programs.push({ name: 'be', tsconfig: file });
    const match = /^(fe\/(?:apps|packages)\/[^/]+)\/tsconfig\.json$/.exec(file);
    if (match?.[1] !== undefined) workspace(match[1]);
    const root = /^(packages\/[^/]+)\/tsconfig\.json$/.exec(file);
    if (root?.[1] !== undefined) workspace(root[1]);
  }
  return programs.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The programs of the app at `repoRoot`. */
function appPrograms(repoRoot: string, tracked: readonly string[]): TypesProgram[] {
  const read = (file: string): string | undefined => { try { return fs.readFileSync(path.join(repoRoot, file), 'utf8'); } catch { return undefined; } };
  return programsOf(tracked, read);
}

const typesFinding = (found: Finding): CheckFinding => asFinding({ ...found, message: `${found.rule} ${found.message}` }, 'TS_DIAGNOSTIC', 'error', 'tsc');

/** The tsconfigs a workspace's `typecheck` script hands `tsc` (`-p <file>`, `--project <file>`, `-p=<file>`, a folder meaning its tsconfig.json), app-relative posix, inside the workspace folder only. */
export function typecheckTsconfigs(dir: string, packageJson: string | undefined): string[] {
  let script: unknown;
  try { script = (JSON.parse(packageJson ?? '{}') as { scripts?: Record<string, unknown> }).scripts?.['typecheck']; } catch { return []; }
  if (typeof script !== 'string') return [];
  const named = [...script.matchAll(/(?:^|\s)(?:-p|--project)(?:\s+|=)(?<file>[^\s&|;'"]+)/gu)].map((match) => match.groups?.['file'] ?? '');
  const files = named.map((file) => path.posix.normalize(path.posix.join(dir, file.endsWith('.json') ? file : `${file}/tsconfig.json`)));
  return [...new Set(files.filter((file) => file.startsWith(`${dir}/`)))];
}

/** `--types`: every program of the app through its native compiler. A program that reads what could not be generated or built (`prepared`) does not run and is named in `unread`. */
export async function runTypesForApp(session: CheckSession, { repoRoot, tracked, execute, prepared, run }: { repoRoot: string; tracked: readonly string[]; execute?: HeavyNodeRun | undefined; prepared?: Prepared | undefined; run?: ProgramRun | undefined }): Promise<{ result: TypesFamilyResult; findings: CheckFinding[]; unread: string[] }> {
  const programs = appPrograms(repoRoot, tracked);
  const failedBuilds = new Set((prepared?.builds?.failed ?? []).map((failed) => failed.pkg.name));
  const blocked = new Set(prepared?.generated?.state === 'failed' ? programs.map((program) => program.name) : programsDependingOn(programs, builtPackagesOf(repoRoot, tracked), failedBuilds, repoRoot));
  const result = await runTypesFamily({ session, programs, blocked, run: run ?? createProgramRun({ appRoot: repoRoot, execute }) });
  return { result, findings: result.findings.map(typesFinding), unread: [...blocked] };
}

/**
 * The type check of the named files (`--gate types --files`): the programs that read one of them, each judged whole, for a changed type shows where it is used.
 * A root manifest or tsconfig reaches every program.
 */
export async function checkTypesOfFiles({ repoRoot, tracked, files, execute, run, explain }: { repoRoot: string; tracked: readonly string[]; files: readonly string[]; execute?: HeavyNodeRun | undefined; run?: ProgramRun | undefined; explain: (reason: string) => void }): Promise<{ findings: CheckFinding[]; expanded: string[]; checked: number }> {
  const programs = appPrograms(repoRoot, tracked);
  const shared = files.some((file) => /^(?:package(?:-lock)?|tsconfig(?:\.[^/]+)?)\.json$/u.test(file));
  const sources = files.filter((file) => /\.(?:[cm]?[jt]sx?|json)$/iu.test(file));
  const reached = programs.filter((program) => {
    const own = path.posix.dirname(program.tsconfig);
    return shared || [own, ...workspacesReadBy(repoRoot, tracked, own)].some((folder) => sources.some((file) => file.startsWith(`${folder}/`)));
  });
  if (reached.length === 0) {
    explain('No TypeScript program covers the selected paths.');
    return { findings: [], expanded: [], checked: 0 };
  }
  explain(`TypeScript judges every program that reads a named file, whole (${String(reached.length)} of ${String(programs.length)} programs).`);
  const judge = run ?? createProgramRun({ appRoot: repoRoot, execute });
  const verdicts = await allChildren(reached.map((program) => () => judge(program)));
  return { findings: distinctFindings(verdicts).map(typesFinding), expanded: reached.map((program) => program.tsconfig).filter((file) => !files.includes(file)), checked: reached.length };
}

/** The kept records of the app's unit specs, or why this run neither reads nor writes any: CI, and an install whose code the lockfile does not name. */
export function specStoreOf(repoRoot: string, env: NodeJS.ProcessEnv): SpecStore | string {
  if (inCi(env)) return 'CI runs every spec';
  const foreign = installElsewhere(repoRoot) ?? foreignPackage(repoRoot);
  return foreign === null ? createSpecStore(specStoreFolder(repoRoot, env)) : `nothing is kept: ${foreign}`;
}

/** `--test`: the unit specs of the back end through the app's own Jest, those a kept record answers for left out; the merged total is judged by `@starci/hfs` (the coverage proof). */
export async function runTestForApp(session: CheckSession, { repoRoot, tracked, execute, env, fresh }: { repoRoot: string; tracked: readonly string[]; execute?: HeavyNodeRun | undefined; env: NodeJS.ProcessEnv; fresh: boolean }): Promise<{ result: TestFamilyResult | null; findings: CheckFinding[] }> {
  if (!tracked.includes('be/package.json') && !tracked.some((file) => file.startsWith('be/'))) return { result: null, findings: [] };
  const jest = await createJestEnvironment({ appRoot: repoRoot, side: 'be', execute });
  let judged: CheckFinding[] = [];
  const result = await runTestFamily({
    session, jest, side: 'be', merge: installedSpecMerge(repoRoot), store: specStoreOf(repoRoot, env), fresh,
    mergeNote: inCi(env) ? undefined : path.join(toolCacheDir(repoRoot, env), 'merged-coverage.json'),
    judge: (lcovPath) => {
      const report = coverageFrom({ repoRoot, lcov: fs.readFileSync(lcovPath, 'utf8'), files: [...tracked] }) as { ok: boolean; findings: CheckFinding[] };
      judged = report.findings.length === 0 ? [] : withWhy(report.findings, readWhy(skillRoot, [...new Set(report.findings.map((found) => found.code))])) as CheckFinding[];
      return { ok: report.ok, findings: report.findings.map((found) => ({ code: found.code, message: String(found.message ?? '') })) };
    },
  });
  const findings: CheckFinding[] = [...judged];
  for (const spec of result.failed) findings.push({ code: 'JEST_SPEC_FAILED', level: 'error', engine: 'jest', path: spec, message: result.changed.includes(spec) ? `${spec}: closure changed during the run (merge or codegen mid-run); run the check again` : `${spec} failed or reported no coverage; run npm test for its output` });
  // The runner's death is one failure of the run, not one per spec it never reached.
  if (result.died !== undefined) findings.push({ code: 'JEST_RUNNER_DIED', level: 'error', engine: 'jest', path: 'be/', message: `jest died before ${String(result.died.unreported)} of its specs reported (${result.died.line}); ${planClause() || "a heap limit is the heavy governor's testRun caps (ops/liveness.yaml)"}, so this is the runner, not those specs` });
  return { result, findings };
}

/** `--gate test --shard i/n`: one shard of the full unit run in the shape the shard merge reads; nothing is recorded. */
export async function runTestShard(repoRoot: string, index: number, total: number, execute?: HeavyNodeRun): Promise<number> {
  const shard = shardArgs(index, total);
  const jestBin = createRequire(path.join(repoRoot, 'be', 'package.json')).resolve('jest/bin/jest');
  const run = completedNode(await runHeavyNode(execute, { kind: 'test', label: `app check test jest shard ${index}/${total}`, args: [jestBin, ...shard.args], cwd: path.join(repoRoot, 'be'), env: { ...process.env, ...shard.env }, maxBuffer: 256 * 1024 * 1024 }), 'jest shard');
  process.stdout.write(run.stdout);
  process.stderr.write(run.stderr);
  return run.status ?? 1;
}

/** The digest of the tree at `base` outside the cache folder: the base's content, which the baselines record instead of its sha (a merge or cache commit that moves the sha alone rewrites nothing). */
export function baseContent(git: (args: readonly string[]) => string | undefined, base: string): string {
  const listed = git(['ls-tree', '-r', base]);
  if (listed === undefined) return base;
  return hashText(listed.split(/\r?\n/u).filter((line) => { const file = line.split('\t')[1]; return file !== undefined && !file.startsWith(`${CACHE_DIR}/`); }).join('\n'));
}

/** The commit new code is measured from: the merge-base of HEAD with main (`origin/main`, else `main`), else HEAD itself, and the lines the work tree changed since it. */
export function newCodeSince(repoRoot: string): { base: string; changed: ChangedLines; git: (args: readonly string[]) => string | undefined } {
  const git = gitRunner(repoRoot);
  const base = ['origin/main', 'main'].map((ref) => git(['merge-base', 'HEAD', ref])?.trim()).find((sha) => sha !== undefined && sha !== '') ?? git(['rev-parse', 'HEAD'])?.trim() ?? 'none';
  const diff = git(['diff', '-U0', '--no-color', base, '--', `:(exclude)${CACHE_DIR}`]);
  return { base, changed: changedLinesFromDiff(diff ?? ''), git };
}

/** `--sonar`: the Sonar and Codecov baselines and the predictions from the merged coverage `lcov` of this run; they never pass or fail a run (a branch profile judges the new-code coverage prediction itself, cache/new-code.mts). */
export function runSonarForApp(session: CheckSession, { repoRoot, lcov, since = newCodeSince(repoRoot) }: { repoRoot: string; lcov: string | undefined; since?: ReturnType<typeof newCodeSince> }): QualityFamilyResult | null {
  const read = (file: string): string | undefined => { try { return fs.readFileSync(path.join(repoRoot, file), 'utf8'); } catch { return undefined; } };
  const properties = read('sonar-project.properties');
  const codecov = read('codecov.yml');
  if (properties === undefined || codecov === undefined) return null;
  const gateYaml = fs.readFileSync(path.join(skillRoot, 'knowledge', 'sonar-gate.yaml'), 'utf8');
  const { base, changed, git } = since;
  // The managed coverage scope is shared by Sonar and Codecov. Duplication has its own exclusions.
  const props = propertiesOf(properties);
  const measured = coverageTargetOf(coverageScopeOf(props));
  const analysed = coverageTargetOf(coverageScopeOf({ ...props, 'sonar.coverage.exclusions': props['sonar.cpd.exclusions'] }));
  return runQualityFamily({
    session, sources: { baseCommit: base, baseContent: baseContent(git, base), sonarGateYaml: gateYaml, sonarProperties: properties, codecovYaml: codecov },
    changed, measured, analysed, clones: [], coverage: lcov === undefined ? {} : lineCoverageOf(fs.readFileSync(lcov, 'utf8')),
  });
}
