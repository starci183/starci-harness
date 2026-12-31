// quality-predictions.mts - the `sonar` family of `starci app check`: from the merged coverage of the run, the gate's conditions and codecov.yml it predicts what the servers will
// say, and every prediction is labelled as one: Sonar's new-code coverage and duplication on the lines changed since the base commit, and Codecov's patch coverage. What the
// whole project gained or lost against its base only Codecov can say. The servers stay the judges: a prediction never passes or fails a run, and nothing of it is kept.
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { byCodeUnit } from '../lint/order.mjs';
import { parseYaml } from '../runtime/engine/yaml.mjs';
import { parseLcov } from '../runtime/scripts/hfs/rules/test/coverage-below.mjs';
import type { CheckSession, FamilyReport } from './types.mjs';

/** The label every prediction carries and every printed line states. */
export const PREDICTION = 'prediction';

// ---- targets ---------------------------------------------------------------------------------------------------------------------------------------

/** The new-code conditions of the Sonar quality gate, as its owner (`runtime/knowledge/sonar-gate.yaml`) states them. */
export interface SonarGate {
  readonly coverageMinPercent: number;
  readonly duplicationMaxPercent: number;
}
/**
 * The targets of codecov.yml, in percent. The project target may be `auto`, the canon's ratchet (`knowledge/sonar-gate.yaml`
 * `overall.coverage`, `project: ratchet`): the project never drops below its base commit. The patch target is always a number.
 */
export interface CodecovTargets {
  readonly project: number | typeof RATCHET;
  readonly patch: number;
}
/** The project target of a ratchet: codecov.yml's `target: auto`. */
export const RATCHET = 'auto';

function numberAt(document: unknown, keys: readonly string[], what: string): number {
  const value = valueAt(document, keys);
  const parsed = typeof value === 'string' ? Number.parseFloat(value) : value;
  if (typeof parsed !== 'number' || !Number.isFinite(parsed)) throw new Error(`${what} is not declared at ${keys.join('.')}`);
  return parsed;
}

/** The gate conditions the predictions are compared with, read from the gate document (`newCode.coverage.minPercent`, `newCode.duplication.maxPercent`). */
export function readSonarGate(gateYaml: string): SonarGate {
  const document: unknown = parseYaml(gateYaml);
  return { coverageMinPercent: numberAt(document, ['newCode', 'coverage', 'minPercent'], 'the Sonar gate'), duplicationMaxPercent: numberAt(document, ['newCode', 'duplication', 'maxPercent'], 'the Sonar gate') };
}

/** The value at a key path of a parsed document, undefined when a step is missing. */
function valueAt(document: unknown, keys: readonly string[]): unknown {
  let value: unknown = document;
  for (const key of keys) value = typeof value === 'object' && value !== null ? (value as Record<string, unknown>)[key] : undefined;
  return value;
}

const PROJECT_TARGET = ['coverage', 'status', 'project', 'default', 'target'] as const;

/**
 * The patch and project targets of codecov.yml (`coverage.status.{project,patch}.default.target`, `90%`). The project target may be `auto` (the ratchet the
 * managed codecov.yml renders); `auto` on the patch is no bar (the loosening check flags it) and is refused here like any other non-number.
 */
export function readCodecovTargets(codecovYaml: string): CodecovTargets {
  const document: unknown = parseYaml(codecovYaml);
  const project = valueAt(document, PROJECT_TARGET);
  return {
    project: typeof project === 'string' && project.trim().toLowerCase() === RATCHET ? RATCHET : numberAt(document, PROJECT_TARGET, 'codecov.yml'),
    patch: numberAt(document, ['coverage', 'status', 'patch', 'default', 'target'], 'codecov.yml'),
  };
}

/** The owners' files as they stand. */
export interface QualitySources {
  readonly sonarGateYaml: string;
  readonly codecovYaml: string;
}

// ---- changed lines ----------------------------------------------------------------------------------------------------------------------------------------

/** Per file, the lines added or changed since the base commit (new-code lines). */
export type ChangedLines = Readonly<Record<string, readonly number[]>>;

/** The lines a `git diff -U0 <base>` adds or changes, per file (`+++ b/path`, hunk headers `@@ -a,b +c,d @@`); a deleted file has none. */
export function changedLinesFromDiff(diff: string): ChangedLines {
  const out: Record<string, number[]> = {};
  let file: string | undefined;
  for (const line of diff.split(/\r?\n/u)) {
    if (line.startsWith('+++ ')) {
      const target = line.slice(4).trim();
      file = target === '/dev/null' ? undefined : target.replace(/^b\//u, '');
      if (file !== undefined) out[file] = out[file] ?? [];
      continue;
    }
    const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/u.exec(line);
    if (hunk !== null && file !== undefined) {
      const start = Number(hunk[1]);
      const count = hunk[2] === undefined ? 1 : Number(hunk[2]);
      for (let i = 0; i < count; i += 1) out[file]?.push(start + i);
    }
  }
  return out;
}

// ---- coverage by line --------------------------------------------------------------------------------------------------------------------------------------

/** Per source, its instrumented lines and the lines the whole suite covers. */
export type LineCoverage = Readonly<Record<string, { readonly instrumented: readonly number[]; readonly covered: readonly number[] }>>;

/** The line coverage an lcov stands for, by app-relative source; its sources are relative to `side`, the folder that holds `coverage/`. */
export function lineCoverageOf(lcov: string, side = 'be'): LineCoverage {
  return Object.fromEntries(parseLcov(lcov).records.map((record) => {
    const points = Array.from(record.lines as ReadonlyMap<string, number>).map(([line, hits]) => [Number(line), hits] as const).sort(([a], [b]) => a - b);
    return [path.posix.normalize(`${side}/${String(record.source).replaceAll('\\', '/')}`), { instrumented: points.map(([line]) => line), covered: points.filter(([, hits]) => hits > 0).map(([line]) => line) }] as const;
  }).sort(([a], [b]) => byCodeUnit(a, b)));
}

/** `git` run in `cwd`, undefined when it fails (an unreadable base commit is no crash). */
export function gitRunner(cwd: string): (args: readonly string[]) => string | undefined {
  return (args) => {
    const result = spawnSync('git', [...args], { cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024 });
    return result.status === 0 ? result.stdout : undefined;
  };
}

// ---- predictions --------------------------------------------------------------------------------------------------------------------------------------------

/** A duplicated block of a source: where the clones step found it. */
export interface CloneBlock {
  readonly path: string;
  readonly startLine: number;
  readonly endLine: number;
}

export interface QualityInputs {
  readonly changed: ChangedLines;
  readonly coverage: LineCoverage;
  readonly clones: readonly CloneBlock[];
  readonly gate: SonarGate;
  readonly targets: CodecovTargets;
  /** The files Sonar and Codecov measure (the coverage scope), or every covered file when absent. */
  readonly measured?: (path: string) => boolean;
  /** The files Sonar counts new code in (its sources minus its exclusions), or every changed file when absent. */
  readonly analysed?: (path: string) => boolean;
}

/** One prediction. `value` is undefined when nothing in the change could be measured; it is never a verdict. */
export interface Prediction {
  readonly label: typeof PREDICTION;
  readonly provider: 'sonar' | 'codecov';
  readonly metric: string;
  readonly value: number | undefined;
  /** The numbers the percentage comes from, as text (`28 of 30 changed lines`). */
  readonly basis: string;
  /** What the server holds the metric to. */
  readonly target: string;
  /** The minimum percent the metric must reach, for the metric a branch profile judges locally (the Sonar new-code coverage); absent for the others. */
  readonly minPercent?: number;
}

const percent = (part: number, whole: number): number | undefined => (whole === 0 ? undefined : Math.round((part / whole) * 10000) / 100);

/** Covered and coverable lines among the changed lines of the measured sources. */
function changedCoverage(inputs: QualityInputs): { covered: number; coverable: number } {
  let covered = 0;
  let coverable = 0;
  for (const [file, lines] of Object.entries(inputs.changed)) {
    const coverage = inputs.coverage[file];
    if (coverage === undefined || inputs.measured?.(file) === false) continue;
    const instrumented = new Set(coverage.instrumented);
    const hit = new Set(coverage.covered);
    for (const line of new Set(lines)) {
      if (!instrumented.has(line)) continue;
      coverable += 1;
      if (hit.has(line)) covered += 1;
    }
  }
  return { covered, coverable };
}

/** Sonar's new-code coverage and duplication and Codecov's patch coverage, each labelled as a prediction. */
export function predict(inputs: QualityInputs): Prediction[] {
  const patch = changedCoverage(inputs);
  const out: Prediction[] = [
    { label: PREDICTION, provider: 'sonar', metric: 'new-code coverage', value: percent(patch.covered, patch.coverable), basis: `${patch.covered} of ${patch.coverable} coverable changed lines`, target: `>= ${inputs.gate.coverageMinPercent}%`, minPercent: inputs.gate.coverageMinPercent },
  ];
  let newLines = 0;
  let duplicated = 0;
  for (const [file, lines] of Object.entries(inputs.changed)) {
    if (inputs.analysed?.(file) === false) continue;
    const changed = new Set(lines);
    newLines += changed.size;
    const inClone = new Set<number>();
    for (const block of inputs.clones) if (block.path === file) for (let line = block.startLine; line <= block.endLine; line += 1) if (changed.has(line)) inClone.add(line);
    duplicated += inClone.size;
  }
  out.push({ label: PREDICTION, provider: 'sonar', metric: 'new-code duplication', value: percent(duplicated, newLines), basis: `${duplicated} of ${newLines} changed lines`, target: `<= ${inputs.gate.duplicationMaxPercent}%` });
  out.push({ label: PREDICTION, provider: 'codecov', metric: 'patch coverage', value: percent(patch.covered, patch.coverable), basis: `${patch.covered} of ${patch.coverable} changed lines with coverage`, target: `>= ${inputs.targets.patch}%` });
  return out;
}

/** The lines a run prints: each states that it is a local prediction and what the server holds the metric to. */
export function formatPredictions(predictions: readonly Prediction[]): string[] {
  return predictions.map((entry) => `${entry.provider}: ${entry.metric} ${entry.value === undefined ? 'not measurable' : `${entry.value}%`} (${entry.basis}) [${entry.label} from the local run, not the server's result; the server holds it to ${entry.target}]`);
}

export interface QualityFamilyResult {
  readonly predictions: readonly Prediction[];
  readonly lines: readonly string[];
  readonly report: FamilyReport;
}

/**
 * The `sonar` family predicts from the merged coverage. It never fails a run: `ok` does not exist here, the servers judge.
 */
export function runQualityFamily({ session, sources, changed, coverage, clones, measured, analysed }: {
  session: CheckSession;
  sources: QualitySources;
  changed: ChangedLines;
  /** The merged coverage of this run, none when the unit specs did not run. */
  coverage: LineCoverage;
  clones: readonly CloneBlock[];
  measured?: (path: string) => boolean;
  analysed?: (path: string) => boolean;
}): QualityFamilyResult {
  const predictions = predict({
    changed,
    coverage,
    clones,
    gate: readSonarGate(sources.sonarGateYaml),
    targets: readCodecovTargets(sources.codecovYaml),
    ...(measured === undefined ? {} : { measured }),
    ...(analysed === undefined ? {} : { analysed }),
  });
  const report: FamilyReport = { family: 'sonar', reason: 'predicted from the merged coverage', checked: predictions.length, reused: 0, findings: 0 };
  session.report(report);
  return { predictions, lines: formatPredictions(predictions), report };
}
