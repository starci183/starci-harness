// app-families.mts - the adapters that run the heavy families (`--types`, `--test`, `--sonar`) on a real app: its tsconfigs for the programs, its own Jest and
// jest-preset for the specs, its owners' files for the baselines. The families themselves (types-family, test-family, quality-baselines) take their tools as seams;
// this module is where the real ones are chosen. The integration, e2e and contract specs are not run here: they need a world (`npm run test:integration`, ...) and
// always run in full wherever they run, so no cache key could hold them.
import fs from 'node:fs';
import { hashText } from './hash.mjs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { completedNode, runHeavyNode, type HeavyNodeRun } from '../runtime/scripts/api/node/run-node.mjs';
import { planClause } from '../runtime/scripts/api/node/memory-plan.mjs';
import { skillRoot } from '../runtime/engine/runtime-root.mjs';
import { coverageScopeOf, coverageTargetOf } from '../runtime/scripts/gates/sonar-gate.mjs';
import { propertiesOf } from './sonar-scan-family.mjs';
import { coverageFrom } from '../runtime/scripts/hfs/coverage-from.mjs';
import { readWhy, type CheckFinding } from '../runtime/scripts/hfs/check.mjs';
import { withWhy } from '../runtime/scripts/hfs/check-results.mjs';
import { git as runGitText } from './git.mjs';
import { toolCacheDir } from './run-log.mjs';
import { untrackedProgramInputs } from './side-key.mjs';
import { createJestEnvironment, installedSpecMerge, runTestFamily, shardArgs, type TestFamilyResult } from './test-family.mjs';
import { builtPackagesOf, programsDependingOn, programsWithBuiltReads } from './built-packages.mjs';
import { programSettings } from './build-info.mjs';
import { generatedFiles } from './codegen.mjs';
import type { Prepared } from './prepare.mjs';
import { createTscRunner, readsOf, runTypesFamily, type TypesFamilyResult, type TypesProgram } from './types-family.mjs';
import { changedLinesFromDiff, gitRunner, lineCoverageOf, recordsAtCommit, runQualityFamily, type ChangedLines, type QualityFamilyResult } from './quality-baselines.mjs';
import { CACHE_DIR, type CheckSession, type Finding } from './types.mjs';

const asFinding = (found: Finding, code: string, level: string, engine: string): CheckFinding => ({ code, level, engine, path: found.path, line: found.line || undefined, column: found.column || undefined, message: `${found.path}${found.line ? `:${found.line}` : ''}: ${found.message}` });

/** The folder of the app's root workspace packages. */
const ROOT_PACKAGES = 'packages';

/**
 * The tsc programs of the app: the back end, each front-end workspace and each root workspace package (`packages/<pkg>/tsconfig.json`), from the tracked
 * tsconfigs. A root package is typechecked through its own tsconfig, as CI's `npm run typecheck` does (turbo runs each package's `tsc --noEmit`). It reads
 * the dist of its sibling packages (`exports`), which no tracked path holds, so its key covers every root package: a change in one reruns them all.
 * A workspace whose own `typecheck` script names further tsconfigs (`tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.spec.json`) gets one more
 * program per named tracked tsconfig of its folder (`<folder>/tsconfig.spec`): CI's fast job types exactly what that script names, a package's specs
 * included, so a gate that typed only `tsconfig.json` passed what CI then refused (NIVO v0.0.7, TS2345 in a package spec). `readText` reads an app file.
 */
export function programsOf(tracked: readonly string[], readText: (file: string) => string | undefined = () => undefined): TypesProgram[] {
  const programs: TypesProgram[] = [];
  const trackedSet = new Set(tracked);
  const workspace = (dir: string, reads: readonly string[]): void => {
    programs.push({ name: dir, tsconfig: `${dir}/tsconfig.json`, reads: [...reads] });
    for (const tsconfig of typecheckTsconfigs(dir, readText(`${dir}/package.json`))) {
      if (tsconfig !== `${dir}/tsconfig.json` && trackedSet.has(tsconfig)) programs.push({ name: tsconfig.replace(/\.json$/u, ''), tsconfig, reads: [...reads] });
    }
  };
  for (const file of tracked) {
    if (file === 'be/tsconfig.json') programs.push({ name: 'be', tsconfig: file, reads: ['be'] });
    const match = /^(fe\/(?:apps|packages)\/[^/]+)\/tsconfig\.json$/.exec(file);
    if (match?.[1] !== undefined) workspace(match[1], [match[1]]);
    const root = /^(packages\/[^/]+)\/tsconfig\.json$/.exec(file);
    if (root?.[1] !== undefined) workspace(root[1], [ROOT_PACKAGES]);
  }
  return programs.sort((a, b) => (a.name < b.name ? -1 : 1));
}

/** The tsconfigs a workspace's `typecheck` script hands `tsc` (`-p <file>`, `--project <file>`, `-p=<file>`, a folder meaning its tsconfig.json), app-relative posix, inside the workspace folder only. */
export function typecheckTsconfigs(dir: string, packageJson: string | undefined): string[] {
  let script: unknown;
  try { script = (JSON.parse(packageJson ?? '{}') as { scripts?: Record<string, unknown> }).scripts?.['typecheck']; } catch { return []; }
  if (typeof script !== 'string') return [];
  const named = [...script.matchAll(/(?:^|\s)(?:-p|--project)(?:\s+|=)(?<file>[^\s&|;'"]+)/gu)].map((match) => match.groups?.['file'] ?? '');
  const files = named.map((file) => path.posix.normalize(path.posix.join(dir, file.endsWith('.json') ? file : `${file}/tsconfig.json`)));
  return [...new Set(files.filter((file) => file.startsWith(`${dir}/`)))];
}

/** `--types`: `tsc --noEmit` per workspace program through the app's TypeScript, reused by program key. A program that reads what could not be generated or built (`prepared`) does not run and is named in `unread`. */
export async function runTypesForApp(session: CheckSession, { repoRoot, tracked, env, execute, prepared, tsc }: { repoRoot: string; tracked: readonly string[]; env: NodeJS.ProcessEnv; execute?: HeavyNodeRun | undefined; prepared?: Prepared | undefined; tsc?: Parameters<typeof runTypesFamily>[0]['run'] | undefined }): Promise<{ result: TypesFamilyResult; findings: CheckFinding[]; unread: readonly string[] }> {
  const built = builtPackagesOf(repoRoot, tracked);
  const readApp = (file: string): string | undefined => { try { return fs.readFileSync(path.join(repoRoot, file), 'utf8'); } catch { return undefined; } };
  const programs = programsWithBuiltReads(programsOf(tracked, readApp), built, repoRoot);
  const trackedSet = new Set(tracked);
  // Git walks every ignored folder to list the generated files, so the step lists them once, after `prepare` made them, and every program filters that list.
  const listed = programs.length === 0 ? [] : generatedFiles(repoRoot);
  // A built dependency can supply generated imports to a consumer outside its own folder.
  const generatedUnder = (program: TypesProgram): string[] => listed
    .filter((file) => readsOf(program).some((folder) => file === folder || file.startsWith(`${folder}/`)));
  const generated = prepared?.generated;
  const failedBuilds = prepared?.builds?.failed ?? [];
  const ready = new Set([...(prepared?.builds?.built ?? []), ...(prepared?.builds?.skipped ?? [])]);
  const preparedDirs = new Set(built.filter((pkg) => ready.has(pkg.name)).map((pkg) => pkg.dir));
  const blocked = new Set(generated?.state === 'failed' ? programs.map((program) => program.name) : programsDependingOn(programs, built, new Set(failedBuilds.map((failed) => failed.pkg.name)), repoRoot));
  const result = await runTypesFamily({
    session, programs, blocked, generatedOutputs: listed, run: tsc ?? createTscRunner({ appRoot: repoRoot, execute }), toolCacheDir: toolCacheDir(repoRoot, env),
    settingsOf: (program) => {
      const settings = programSettings(session.root, path.resolve(session.root, program.tsconfig), (file) => session.index.hashOf(file) !== undefined);
      const required = settings?.needsContent;
      const dependencies = readsOf(program).slice(1).filter((dir) => preparedDirs.has(dir));
      if (settings === null || required === undefined || dependencies.length === 0) return settings;
      // A prepared dependency can expose just a declaration. Keep the names of its sources and let --listFiles
      // supply the content of those actually read. Explicit roots, configs and aliased paths stay conservative.
      return { ...settings, needsContent: (file, generated) => required(file, generated)
        && (generated === true || !dependencies.some((dir) => file.startsWith(`${dir}/`)) || required(file, true)) };
    },
    inputsOf: (program) => {
      const rootPackage = program.name.startsWith(`${ROOT_PACKAGES}/`);
      // A root package's script-named tsconfig (`packages/x/tsconfig.spec.json`) reads the untracked inputs its own config includes, in its own folder.
      const side = program.name.startsWith('be') ? 'be' : rootPackage ? path.posix.dirname(program.tsconfig) : 'fe';
      const prefix = `${program.reads?.[0] ?? side}/`;
      const staged = runGitText(repoRoot, ['ls-files', '-s', '-z', '--', prefix]).stdout.split('\0').filter(Boolean).map((line) => line.replace(/^\d+ ([0-9a-f]+) (\d)\t(.*)$/u, '$3:$1:$2'));
      return { staged, untracked: [...new Set([...untrackedProgramInputs(repoRoot, side, trackedSet, rootPackage ? path.posix.basename(program.tsconfig) : undefined).filter((file) => file.startsWith(prefix)), ...generatedUnder(program)])].sort() };
    },
  });
  return { result, findings: result.findings.map((found) => asFinding(found, 'TS_DIAGNOSTIC', 'error', 'tsc')), unread: [...blocked] };
}

/** `--test`: the unit specs of the back end through the app's own Jest, reused by closure key; the merged total is judged by `@starci/hfs` (the coverage proof). */
export async function runTestForApp(session: CheckSession, { repoRoot, tracked, execute }: { repoRoot: string; tracked: readonly string[]; execute?: HeavyNodeRun | undefined }): Promise<{ result: TestFamilyResult | null; findings: CheckFinding[] }> {
  if (!tracked.includes('be/package.json') && !tracked.some((file) => file.startsWith('be/'))) return { result: null, findings: [] };
  const jest = await createJestEnvironment({ appRoot: repoRoot, side: 'be', execute });
  let judged: CheckFinding[] = [];
  const result = await runTestFamily({
    session, jest, side: 'be', merge: installedSpecMerge(repoRoot),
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

/** `--sonar`: the Sonar and Codecov baselines and the predictions from the merged coverage records; they never pass or fail a run (a branch profile judges the new-code coverage prediction itself, cache/new-code.mts). */
export function runSonarForApp(session: CheckSession, { repoRoot, since = newCodeSince(repoRoot) }: { repoRoot: string; since?: ReturnType<typeof newCodeSince> }): QualityFamilyResult | null {
  const read = (file: string): string | undefined => { try { return fs.readFileSync(path.join(repoRoot, file), 'utf8'); } catch { return undefined; } };
  const properties = read('sonar-project.properties');
  const codecov = read('codecov.yml');
  if (properties === undefined || codecov === undefined) return null;
  const gateYaml = fs.readFileSync(path.join(skillRoot, 'knowledge', 'sonar-gate.yaml'), 'utf8');
  const { base, changed, git } = since;
  const baseRecords = recordsAtCommit(base, git);
  // The managed coverage scope is shared by Sonar and Codecov. Duplication has its own exclusions.
  const props = propertiesOf(properties);
  const measured = coverageTargetOf(coverageScopeOf(props));
  const analysed = coverageTargetOf(coverageScopeOf({ ...props, 'sonar.coverage.exclusions': props['sonar.cpd.exclusions'] }));
  return runQualityFamily({
    session, sources: { baseCommit: base, baseContent: baseContent(git, base), sonarGateYaml: gateYaml, sonarProperties: properties, codecovYaml: codecov },
    changed, measured, analysed, clones: [], baseCoverage: baseRecords.length > 0 ? lineCoverageOf(baseRecords) : undefined,
  });
}
