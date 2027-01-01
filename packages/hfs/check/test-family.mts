// test-family.mts - the unit specs of an app through its own Jest: every spec on every run for the `test` family of the app check, the named ones for `--files`, one part of them
// for a shard of CI. All three run Jest in the one form a shard has (STARCI_COVERAGE_SHARD): it measures the files its specs load, writes coverage-final.json and judges no
// threshold. The merge of the installed preset turns that into the lcov, and the coverage proof judges the lcov: here after the run, on CI after the shards are merged. What a
// spec did is read from Jest's own JSON report. Nothing of a run is kept for the next. Integration, e2e and contract specs are not this family's: they run on request.
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { stripVTControlCharacters } from 'node:util';
import { installedMerge, type MergeCoverage } from '../coverage/merge.mjs';
import { makeTempDir } from '../runtime/scripts/api/fs/make-temp-dir.mjs';
import { completedNode, HEAP_EXHAUSTED, runHeavyNode, type HeavyNodeRun, type OnOutput } from '../runtime/scripts/api/node/run-node.mjs';
import type { CheckSession, FamilyReport } from './types.mjs';

/** The Jest root of every app: its back end, whose config also names the specs of the root packages. */
export const JEST_ROOT = 'be';
const PROJECT = ['--selectProjects', 'unit', '--ci'] as const;
const SHARD_FORM = { STARCI_COVERAGE_SHARD: '1' } as const;
/** The output one run may print, in bytes. */
const OUTPUT_BYTES = 256 * 1024 * 1024;
/** The paths one command line carries: longer does not fit on Windows. */
const ARGUMENT_CHARACTERS = 24_000;

const jestBin = (appRoot: string): string => createRequire(path.join(appRoot, JEST_ROOT, 'package.json')).resolve('jest/bin/jest');

/** What Jest says of one spec file in its JSON report. */
interface SpecResult { readonly name: string; readonly status: string; readonly message?: string }

/** What a run of the unit specs came to. */
export interface UnitRun {
  /** Every spec Jest reported, app-relative posix, and whether it passed. */
  readonly specs: ReadonlyMap<string, boolean>;
  /** The line that says the runner itself died: a heap it ran out of, a worker that was killed. What it did not reach is in no spec's verdict. */
  readonly died: string | undefined;
  /** The coverage reports the run wrote (coverage-final.json), none when it measured nothing. */
  readonly coverage: readonly string[];
  readonly output: string;
}

/** What Jest writes for a spec whose worker died under it: no verdict of the spec. */
const DEAD_WORKER = /^.*(?:jest worker process \(pid=[^)]*\) (?:was terminated|crashed)|Jest worker (?:ran out of memory|encountered \d+ child process exceptions)|ERR_WORKER_OUT_OF_MEMORY).*$/mu;
/** What a process leaves that ended without its own word: V8's last line, or the signal that took it. */
const DEAD_RUNNER = new RegExp(`^.*(?:${HEAP_EXHAUSTED.source}|SIGABRT|SIGKILL|SIGSEGV|Segmentation fault|Aborted).*$`, 'mu');
const lastLines = (output: string): string => output.trim().split(/\r?\n/u).slice(-5).join(' | ');

/** The verdicts of one Jest run. A run that wrote no report died, or never began: the second has no verdict and throws. */
function verdictsOf({ appRoot, report, output, status }: { appRoot: string; report: string; output: string; status: number | null }): Pick<UnitRun, 'specs' | 'died'> {
  if (!fs.existsSync(report)) {
    const died = DEAD_RUNNER.exec(output)?.[0].trim();
    if (died === undefined) throw new Error(`Jest gave no verdict (exit ${String(status)}): ${lastLines(output)}`);
    return { specs: new Map(), died };
  }
  const { testResults } = JSON.parse(fs.readFileSync(report, 'utf8')) as { testResults: readonly SpecResult[] };
  const specs = new Map<string, boolean>();
  let died: string | undefined;
  for (const { name, status: verdict, message = '' } of testResults) {
    const dead = verdict === 'failed' ? DEAD_WORKER.exec(message)?.[0].trim() : undefined;
    if (dead === undefined) specs.set(path.relative(fs.realpathSync(appRoot), name).split(path.sep).join('/'), verdict !== 'failed');
    else died ??= dead;
  }
  if (status !== 0 && died === undefined && ![...specs.values()].includes(false)) throw new Error(`Jest exited with ${String(status)} though no spec failed: ${lastLines(output)}`);
  return { specs, died };
}

/** The specs in as few command lines as hold them; one without a path runs every spec. */
function commandLines(only: readonly string[] | undefined): readonly (readonly string[])[] {
  if (only === undefined) return [[]];
  const lines: string[][] = [];
  for (const spec of only) {
    const last = lines.at(-1);
    const own = path.posix.relative(JEST_ROOT, spec);
    if (last !== undefined && last.join(' ').length + own.length < ARGUMENT_CHARACTERS) last.push(own);
    else lines.push([own]);
  }
  return lines;
}

/** Counts the spec files Jest says it has finished, one `PASS` or `FAIL` line each on stderr; its closing summary names the failed ones a second time. */
function countingSpecs(onCount: (done: number) => void): OnOutput {
  const finished = new Set<string>();
  let rest = '';
  return (chunk, stream) => {
    if (stream !== 'stderr') return;
    const lines = (rest + chunk.toString('latin1')).split('\n');
    rest = lines.pop() ?? '';
    const before = finished.size;
    for (const line of lines) {
      const spec = /^ ?(?:PASS|FAIL) +(.+?)(?: \([^()]*\))?\s*$/u.exec(stripVTControlCharacters(line))?.[1];
      if (spec !== undefined) finished.add(spec);
    }
    if (finished.size > before) onCount(finished.size);
  };
}

/** Runs the unit specs of the app at `appRoot`, all of them or `only` the named ones (app-relative), measured unless `coverage` is false. What it writes goes into `scratch`; `onOutput` hears it as it runs. */
export async function runUnitSpecs({ appRoot, execute, scratch, only, coverage = true, workers, onOutput }: { appRoot: string; execute?: HeavyNodeRun | undefined; scratch: string; only?: readonly string[] | undefined; coverage?: boolean; workers?: number | undefined; onOutput?: OnOutput | undefined }): Promise<UnitRun> {
  const specs = new Map<string, boolean>(), reports: string[] = [];
  let died: string | undefined, output = '';
  for (const [at, paths] of commandLines(only).entries()) {
    const folder = path.join(scratch, String(at)), report = path.join(folder, 'report.json'), measured = path.join(folder, 'coverage-final.json');
    const args = [jestBin(appRoot), ...PROJECT, '--json', '--outputFile', report, ...(coverage ? ['--coverage', '--coverageDirectory', folder] : ['--coverage=false']), ...(paths.length === 0 ? ['--passWithNoTests'] : ['--runTestsByPath', ...paths])];
    const ran = completedNode(await runHeavyNode(execute, { kind: 'test', label: 'app check test jest unit', args, cwd: path.join(appRoot, JEST_ROOT), env: { ...process.env, ...SHARD_FORM }, workers, maxBuffer: OUTPUT_BYTES, onOutput }), 'jest');
    const said = `${ran.stdout}${ran.stderr}`;
    const verdicts = verdictsOf({ appRoot, report, output: said, status: ran.status });
    for (const [spec, passed] of verdicts.specs) specs.set(spec, passed);
    died ??= verdicts.died;
    output += said;
    if (!coverage || verdicts.specs.size === 0) continue;
    if (fs.existsSync(measured)) reports.push(measured);
    else if (verdicts.died === undefined) throw new Error(`Jest ran ${String(verdicts.specs.size)} spec(s) and wrote no coverage report: ${lastLines(said)}`);
  }
  return { specs, died, coverage: reports, output };
}

/** The lcov of a run, written with its merged report into `outDir`. Its sources are named from the Jest root, as a run of Jest alone names them. */
export function writeLcov({ appRoot, coverage, outDir, merge = installedMerge(appRoot) }: { appRoot: string; coverage: readonly string[]; outDir: string; merge?: MergeCoverage }): string {
  const previous = process.cwd();
  // The merge names the sources from the working directory; it is one synchronous call, so nothing else of this process sees the change.
  process.chdir(path.join(appRoot, JEST_ROOT));
  try { merge({ inputs: [...coverage], outDir }); } finally { process.chdir(previous); }
  return path.join(outDir, 'lcov.info');
}

/** The coverage proof of an lcov (`coverage-below`); `starci app check --coverage-from` is this judgement. */
export type JudgeCoverage = (lcov: string) => { readonly ok: boolean; readonly findings: readonly unknown[] };

/** The outcome of the family: green when every spec passed and the coverage holds. */
export interface TestFamilyResult {
  readonly ok: boolean;
  readonly failed: readonly string[];
  readonly died: string | undefined;
  /** The lcov of the run, undefined when nothing was measured. */
  readonly lcov: string | undefined;
  readonly report: FamilyReport;
}

/** What the preset's runner says of a spec that passes only in an environment of its own. */
const SHARED_STATE = /JEST_PRESET_SHARED_STATE/gu;

/** Runs every unit spec, writes `be/coverage/lcov.info` and judges it. `expected` is how many specs the tree holds, for the progress alone. */
export async function runTestFamily({ session, execute, judge, expected }: { readonly session: CheckSession; readonly execute?: HeavyNodeRun | undefined; readonly judge: JudgeCoverage; readonly expected: number }): Promise<TestFamilyResult> {
  const { root } = session;
  const outDir = path.join(root, JEST_ROOT, 'coverage');
  const progress = session.progress.step('test', 'unit specs', expected);
  // The tick keeps the running line of the step alive between two finished specs.
  const alive = setInterval(() => progress.tick(), 5_000);
  const scratch = makeTempDir('app-unit-');
  try {
    // A report of an earlier run is never read as this one's.
    for (const name of ['coverage-final.json', 'lcov.info']) fs.rmSync(path.join(outDir, name), { force: true });
    const { specs, died, coverage, output } = await runUnitSpecs({ appRoot: root, execute, scratch, onOutput: countingSpecs((done) => progress.tick(done)) });
    const failed = [...specs].flatMap(([spec, passed]) => (passed ? [] : [spec])).sort();
    const lcov = coverage.length === 0 ? undefined : writeLcov({ appRoot: root, coverage, outDir });
    // A failed spec leaves its sources short in the total, so the coverage is judged only when every spec passed.
    const threshold = lcov === undefined || failed.length > 0 || died !== undefined ? undefined : judge(lcov);
    const alone = output.match(SHARED_STATE)?.length ?? 0;
    const reason = `every spec, every run${alone === 0 ? '' : ` (${String(alone)} passed only in an environment of its own, JEST_PRESET_SHARED_STATE in the output of npm test: a library keeps what an earlier spec did)`}`;
    const report: FamilyReport = { family: 'test', reason, checked: specs.size, findings: failed.length + (died === undefined ? 0 : 1) + (threshold?.findings.length ?? 0) };
    session.report(report);
    return { ok: failed.length === 0 && died === undefined && threshold?.ok !== false, failed, died, lcov, report };
  } finally {
    clearInterval(alive);
    progress.end();
    fs.rmSync(scratch, { recursive: true, force: true });
  }
}

/** `--gate test --shard i/n`: one shard of the full run, its output as it is. It writes `be/coverage/coverage-final.json`; the merge job joins the shards (`starci app coverage merge`) and judges the total. */
export async function runTestShard(appRoot: string, index: number, total: number, execute?: HeavyNodeRun): Promise<number> {
  const run = completedNode(await runHeavyNode(execute, {
    kind: 'test', label: `app check test jest shard ${String(index)}/${String(total)}`, args: [jestBin(appRoot), `--shard=${String(index)}/${String(total)}`, '--coverage', ...PROJECT],
    cwd: path.join(appRoot, JEST_ROOT), env: { ...process.env, ...SHARD_FORM }, maxBuffer: OUTPUT_BYTES,
  }), 'jest shard');
  process.stdout.write(run.stdout);
  process.stderr.write(run.stderr);
  return run.status ?? 1;
}
